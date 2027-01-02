import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {z} from 'zod'
import {uid,type Asset,type Project} from '../../packages/schema.ts'
import {RIG_MAX_PIXELS,RIG_MAX_TEXTURE_PIXELS,RIG_MAX_TEXTURE_DIMENSION} from '../../packages/openbone-contract.ts'
import {getDecompositionDraft,withDecompositionDraft,decompositionBytes,decompositionClosedLashBytes,decompositionCompositeBytes} from './decomposition.ts'
import {randomUUID} from 'node:crypto'
import {check,store,Problem} from './storage.ts'
import {invoke,listSegmentationEngines} from './sam.ts'
import {logEvent} from './diagnostics.ts'
export const upscaleEngine=z.enum(['realesrgan-anime6b','realcugan-2x'])
type Engine=z.infer<typeof upscaleEngine>
const engineName=(id:Engine)=>id==='realcugan-2x'?'Real-CUGAN 2x':'Real-ESRGAN Anime6B'
type Runner=(png:Buffer,w:number,h:number,signal:AbortSignal)=>Promise<Buffer>
/** Extend nearby RGB through transparency BEFORE running the RGB model.
 * Multi-source BFS avoids feeding black/white matte colors into alpha edges.
 * Original alpha is not an input to the neural inference. */
export function extendNeutralRgb(raw:Uint8Array,w:number,h:number){
 const n=w*h;if(raw.length!==n*4)throw Error('RGBA geometry')
 const rgb=new Uint8Array(n*3),seen=new Uint8Array(n),queue=new Uint32Array(n)
 let head=0,tail=0
 const min=raw.some((v,i)=>i%4===3&&v>=16)?16:1
 for(let j=0;j<n;j++)if(raw[j*4+3]>=min){rgb.set(raw.subarray(j*4,j*4+3),j*3);seen[j]=1;queue[tail++]=j}
 if(!tail)throw Error('투명 파츠 업스케일 불가')
 while(head<tail){const j=queue[head++],x=j%w
  if(x>0)add(j-1,j);if(x+1<w)add(j+1,j);if(j>=w)add(j-w,j);if(j+w<n)add(j+w,j)
 }
 function add(k:number,j:number){if(!seen[k]){seen[k]=1;rgb[k*3]=rgb[j*3];rgb[k*3+1]=rgb[j*3+1];rgb[k*3+2]=rgb[j*3+2];queue[tail++]=k}}
 return rgb
}
/** Preserve original alpha support and opaque shared boundaries, while
 * smoothing only originally semitransparent edge pixels. No new alpha islands
 * or inter-part gaps due to AI alpha re-prediction. */
export async function upscaleTexture(input:Buffer,w:number,h:number,signal:AbortSignal,run:Runner,native:2|4=4,target:2|4=2){
 signal.throwIfAborted()
 if(w<1||h<1||Math.max(w,h)>2048||w*h*target**2>40_000_000)throw new Problem('업스케일은 원본 한 변 2048px 이하, 결과 파츠 4000만 픽셀 이하를 지원합니다.')
 const raw=await sharp(input,{limitInputPixels:12_000_000}).ensureAlpha().raw().toBuffer({resolveWithObject:true})
 if(raw.info.width!==w||raw.info.height!==h||raw.info.channels!==4)throw new Problem('원본 텍스처 크기 오류')
 const rgb=extendNeutralRgb(raw.data,w,h)
 // Pad tiny eye/accessory parts without relocating the output sample grid.
 const pw=Math.max(w,32),ph=Math.max(h,32),padded=new Uint8Array(pw*ph*3)
 for(let y=0;y<ph;y++)for(let x=0;x<pw;x++){const i=(Math.min(y,h-1)*w+Math.min(x,w-1))*3,j=(y*pw+x)*3;padded[j]=rgb[i];padded[j+1]=rgb[i+1];padded[j+2]=rgb[i+2]}
 const rgbPng=await sharp(padded,{raw:{width:pw,height:ph,channels:3}}).png().toBuffer()
 // Anime6B already produces native 4×: use its full output instead of
 // downsampling and running the model a redundant second time. Real-CUGAN
 // is native 2×, so run it twice on RGB when 4× is requested.
 let generated:Buffer=rgbPng,actual=1
 while(actual<target){
  signal.throwIfAborted()
  generated=await run(generated,pw*actual,ph*actual,signal)
  signal.throwIfAborted();actual*=native
  const m=await sharp(generated,{limitInputPixels:67_108_864}).metadata()
  if(m.width!==pw*actual||m.height!==ph*actual||m.format!=='png'||(m.pages??1)!==1)throw new Problem('모델 RGB 출력 해상도 오류')
  if(actual<target)generated=await sharp(generated).toColourspace('srgb').removeAlpha().png().toBuffer()
 }
 const out=await sharp(generated,{limitInputPixels:67_108_864}).extract({left:0,top:0,width:w*actual,height:h*actual}).resize(w*target,h*target,{fit:'fill',kernel:'lanczos3'}).toColourspace('srgb').removeAlpha().raw().toBuffer()
 if(out.length!==w*h*target**2*3)throw new Problem('모델 출력 RGB 형식 불일치')
 const a=new Uint8Array(w*h);for(let i=0;i<a.length;i++)a[i]=raw.data[i*4+3]
 const interpolated=await sharp(a,{raw:{width:w,height:h,channels:1}}).resize(w*target,h*target,{fit:'fill',kernel:'linear'}).greyscale().raw().toBuffer()
 const rgba=new Uint8Array(w*h*target**2*4)
 for(let y=0;y<h*target;y++)for(let x=0;x<w*target;x++){
  const i=y*w*target+x,old=a[Math.floor(y/target)*w+Math.floor(x/target)]
  if(!old)continue
  rgba[i*4]=out[i*3];rgba[i*4+1]=out[i*3+1];rgba[i*4+2]=out[i*3+2]
  rgba[i*4+3]=old===255?255:Math.max(1,Math.min(254,interpolated[i]))
 }
 return sharp(rgba,{raw:{width:w*target,height:h*target,channels:4}}).png().toBuffer()
}
async function localUpscale(engine:Engine,png:Buffer,w:number,h:number,signal:AbortSignal){
 const native=engine==='realcugan-2x'?2:4
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'wd-upscale-'))
 try{
  const req=path.join(dir,'request.json'),res=path.join(dir,'response.json')
  await fs.writeFile(path.join(dir,'input.png'),png,{flag:'wx'})
  for(const tile of [128,64]){
   try{
    await fs.writeFile(req,JSON.stringify({engineId:engine,tile}))
    await invoke([engine==='realcugan-2x'?'realcugan':'anime6b',req,res],signal,128000)
    const v=z.strictObject({engineId:z.literal(engine),width:z.literal(w*native),height:z.literal(h*native)}).parse(JSON.parse(await fs.readFile(res,'utf8')))
    if(v.width!==w*native)throw Error('invalid dimensions')
    const out=path.join(dir,'output.png'),st=await fs.lstat(out)
    if(!st.isFile()||st.isSymbolicLink()||st.size>160*1024*1024)throw Error('invalid output')
    return await fs.readFile(out)
   }catch(e){if(signal.aborted)throw signal.reason;await fs.rm(path.join(dir,'output.png'),{force:true});await fs.rm(res,{force:true});if(tile===64)throw new Problem(engineName(engine)+' Vulkan 업스케일 실패. GPU 드라이버와 설치·메모리 상태를 확인하세요. 원본은 유지됩니다.')}
  }
  throw Error('Upscale failed')
 }finally{await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(()=>{})}
}

type UpscaleDraft={project:string;revision:number;job:string;fingerprint:string;engine:Engine;scale:2|4;assets:Asset[];map:Map<string,Asset>;expires:number}
const pending=new Map<string,UpscaleDraft>()
const mark=(d:ReturnType<typeof getDecompositionDraft>)=>d.parts.map(x=>x.id+':'+x.asset.id).join('|')+'|'+(d.closedLashes??[]).map(v=>v.partId+':'+v.asset.id).join('|')
/** Keep the total decoded texture budget at its existing 96M pixels even
 * when a user selects 4×. No implicit reduction or mixed output scales. */
export function checkUpscaleBudget(w:number,h:number,parts:readonly {width:number;height:number}[],assets:readonly {width:number;height:number}[],scale:2|4){
 const pixels=parts.reduce((n,v)=>n+v.width*v.height,0),factor=scale**2
 if(Math.max(w,h)>2048||w*h*factor>40_000_000||pixels>RIG_MAX_PIXELS||pixels*factor>RIG_MAX_TEXTURE_PIXELS||
    parts.some(v=>Math.max(v.width,v.height)>2048||Math.max(v.width,v.height)*scale>RIG_MAX_TEXTURE_DIMENSION||v.width*v.height*factor>40_000_000)||
    assets.length+parts.length*2>128||assets.reduce((n,a)=>n+a.width*a.height,0)+pixels*(1+factor)>200_000_000)
  throw new Problem(scale+'배 확대 텍스처 메모리/에셋 예산 초과. 2배 또는 원본으로 진행하거나 원본 크기/파트 수를 줄이세요.')
}
/** A staged texture conversion never changes the PSD, original canvas, or draft geometry. */
export async function prepareDraftUpscale(p:Project,input:unknown,signal:AbortSignal,run?:Runner){
 const q=z.strictObject({id:uid,revision:z.int().nonnegative(),job:uid,engine:upscaleEngine,scale:z.union([z.literal(2),z.literal(4)]).default(2),confirmed:z.literal(true)}).parse(input)
 if(q.id!==p.id||q.revision!==p.revision)throw new Problem('프로젝트가 변경되었습니다.')
 const native=q.engine==='realcugan-2x'?2:4,scale=q.scale
 if(!run){const status=(await listSegmentationEngines(signal)).engines.find(e=>e.id===q.engine);if(!status?.installed)throw new Problem('실행기 다운로드에서 '+engineName(q.engine)+'를 설치하세요.');run=(png,w,h,s)=>localUpscale(q.engine,png,w,h,s)}
 const runner=run
 return withDecompositionDraft(p.id,q.job,async draft=>{
  const originals=draft.parts.map(part=>({asset:part.asset,png:()=>decompositionBytes(p.id,q.job,part.id)}))
  const variants=(draft.closedLashes??[]).map(v=>({asset:v.asset,png:()=>decompositionClosedLashBytes(p.id,q.job,v.partId)}))
  const images=[...new Map([...originals,...variants].map(v=>[v.asset.id,v])).values()]
  const pixels=images.reduce((n,v)=>n+v.asset.width*v.asset.height,0),w=draft.source.width,h=draft.source.height
  checkUpscaleBudget(w,h,images.map(v=>v.asset),p.assets,scale)
  if(draft.anchored)throw new Problem('이 복원 방식은 텍스처 업스케일을 지원하지 않습니다.')
  const map=new Map<string,Asset>(),assets:Asset[]=[],pngs=new Map<string,Buffer>()
  let total=0
  for(const part of images){
   signal.throwIfAborted();check(p)
   const old=part.asset,png=await upscaleTexture(part.png(),old.width,old.height,signal,runner,native,scale)
   total+=png.length;if(total>96*1024*1024)throw new Problem('확대 텍스처 내보내기 96 MiB 예산 초과')
   const a=await store(p.id,png,old.name.replace(/\.[^.]+$/,'').slice(0,130)+'-'+scale+'x.png',engineName(q.engine)+' · RGB '+scale+'×')
   if(pngs.has(a.id)||p.assets.some(x=>x.id===a.id&&x.derivedFrom!==old.id))throw new Problem('서로 다른 원본의 확대 텍스처가 충돌합니다. 원본은 유지됩니다.')
   const record={...a,derivedFrom:old.id};map.set(old.id,record);pngs.set(a.id,png);assets.push(record)
  }
  const before=await sharp(decompositionCompositeBytes(p.id,q.job)).resize(w*scale,h*scale,{kernel:'nearest'}).png().toBuffer()
  const after=await sharp({create:{width:w*scale,height:h*scale,channels:4,background:'#00000000'}}).composite(draft.parts.slice().sort((a,b)=>a.zOrder-b.zOrder).map(part=>({input:pngs.get(map.get(part.asset.id)!.id)!,left:part.box.x*scale,top:part.box.y*scale}))).png().toBuffer()
  signal.throwIfAborted();check(p)
  const token=randomUUID();if(pending.size>=3)pending.delete(pending.keys().next().value!)
  pending.set(token,{project:p.id,revision:p.revision,job:q.job,fingerprint:mark(draft),engine:q.engine,scale,assets,map,expires:Date.now()+30*60_000})
  setTimeout(()=>pending.delete(token),30*60_000).unref()
  logEvent('rig-upscale',{outcome:'ok',stats:{parts:images.length,sourcePixels:pixels,outputPixels:pixels*scale**2,textureScale:scale,bytes:total}})
  return {token,assets,before:before.toString('base64'),after:after.toString('base64'),parts:images.length,bytes:total,width:w*scale,height:h*scale,scale}
 })
}
export function getDraftUpscale(p:Project,job:string,token:string){
 const d=pending.get(token)
 if(!d||d.project!==p.id||d.revision!==p.revision||d.job!==job||d.expires<Date.now()||d.fingerprint!==mark(getDecompositionDraft(p.id,job)))throw new Problem('업스케일 검수본이 변경되었거나 만료되었습니다. 다시 검수하세요.')
 return d
}
