import fs from 'node:fs/promises'
import {realpathSync} from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawn} from 'node:child_process'
import sharp from 'sharp'
import {z} from 'zod'
import {MAX_SOURCE_PIXELS,semanticPlan,decompositionRoles,type RasterOwnership,type SemanticPart,type SemanticPlan} from '../../packages/decomposition.ts'
import {Problem} from './storage.ts'
import {hash} from '../../packages/schema.ts'
import {SEE_THROUGH_ID,SEE_THROUGH_BF16_ID,isSeeThroughEngineId} from '../../packages/see-through.ts'
import {MAX_SEMANTIC_PARTS,SAM_MAX_TOTAL_PIXELS} from '../../packages/rig-limits.ts'
const engineId=z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/)
export const samEngineId=engineId
const engineStatus=z.object({id:engineId,name:z.string().min(1).max(100),requirements:z.string().max(400),sourceUrl:z.string().url(),downloadBytes:z.int().nonnegative(),installed:z.boolean(),kind:z.enum(['sam','see-through','upscale']).default('sam'),provider:z.enum(['cpu','dml','cuda','vulkan']).optional(),reason:z.string().max(1000).optional()})
const engineList=z.object({engines:z.array(engineStatus).max(32),selected:engineId.nullable(),storePath:z.string().max(4096).optional()})
export type SegmentationEngines=z.infer<typeof engineList>
export const samAudit=z.strictObject({engine:engineId,engineName:z.string().max(100),provider:z.enum(['cpu','dml','cuda']),kind:z.literal('see-through').optional(),depthAsset:hash.optional(),refinementEngine:engineId.optional(),overlapPixels:z.int().nonnegative().max(MAX_SOURCE_PIXELS),unassignedPixels:z.int().nonnegative().max(MAX_SOURCE_PIXELS),nearOpaquePixels:z.int().nonnegative().max(MAX_SOURCE_PIXELS),parts:z.array(z.strictObject({id:z.string().max(48),score:z.number().min(0).max(1),depth:z.number().min(0).max(1).optional(),refined:z.boolean().optional(),pixels:z.int().nonnegative().max(MAX_SOURCE_PIXELS)})).min(1).max(MAX_SEMANTIC_PARTS)})
export type SamAudit=z.infer<typeof samAudit>
const fixedCli=()=>path.resolve('scripts','segmentation-engine.mjs')
// No API parameter is a command, file path or URL. The fixed script is part
// of this checkout. Abort kills its process tree, including the Python worker.
export async function invoke(args:string[],signal:AbortSignal,stdoutLimit=256_000):Promise<string>{
 signal.throwIfAborted()
 return new Promise((resolve,reject)=>{
  const group=process.platform!=='win32'
  const child=spawn(process.execPath,[fixedCli(),...args],{windowsHide:true,detached:group,stdio:['ignore','pipe','ignore']})
  let out='',failed=false
  const stop=()=>{
   if(!child.pid)return
   if(group){try{process.kill(-child.pid,'SIGKILL')}catch{}}
   else {
    const proc=spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'})
    proc.on('error',()=>{try{child.kill()}catch{}})
   }
  }
  const abort=()=>{failed=true;stop()}
  signal.addEventListener('abort',abort,{once:true})
  if(signal.aborted)abort()
  child.stdout.on('data',v=>{if(out.length+v.length>stdoutLimit){failed=true;stop()}else out+=String(v)})
  child.once('error',()=>{signal.removeEventListener('abort',abort);reject(new Problem('로컬 분절 엔진을 실행할 수 없습니다. 실행기의 설치 상태를 확인하세요.'))})
  child.once('close',code=>{
   signal.removeEventListener('abort',abort)
   if(signal.aborted){reject(signal.reason);return}
   if(failed||code!==0){reject(new Problem('로컬 분절 엔진 실행 실패. 실행기의 설치 상태·GPU/메모리를 확인하세요. 다각형 방식으로 자동 전환하지 않았습니다.'));return}
   resolve(out)
  })
 })
}
export async function listSegmentationEngines(signal:AbortSignal=AbortSignal.timeout(120_000)):Promise<SegmentationEngines>{
 try{return engineList.parse(JSON.parse(await invoke(['list'],signal)))}catch(e){if(signal.aborted)throw signal.reason;if(e instanceof Problem)throw e;throw new Problem('분절 엔진 목록을 읽을 수 없습니다. 실행기에서 엔진을 확인하세요.')}
}
type PredictionPart={id:string;box:[number,number,number,number];points:[number,number,number][]}
const within=([x,y]:[number,number],ring:readonly [number,number][])=>{
 let hit=false
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [a,b]=ring[i],[c,d]=ring[j]
  if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)hit=!hit
 }
 return hit
}
const inHint=(x:number,y:number,p:SemanticPart)=>within([x,y],p.points)&&!(p.holes??[]).some(r=>within([x,y],r))
export function roughSamPrompts(plan:SemanticPlan,width:number,height:number):PredictionPart[]{
 if(width<2||height<2)throw new Problem('SAM 분절 원본은 각 변이 2픽셀 이상이어야 합니다.')
 return plan.parts.map(p=>{
  const xs=p.points.map(v=>v[0]),ys=p.points.map(v=>v[1])
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys)
  const x0=Math.min(width-2,Math.max(0,Math.floor(left*width))),y0=Math.min(height-2,Math.max(0,Math.floor(top*height)))
  const x1=Math.min(width-1,Math.max(x0+1,Math.ceil(right*width)-1)),y1=Math.min(height-1,Math.max(y0+1,Math.ceil(bottom*height)-1))
  // Get a positive point well inside the drawing hint, rather than using the
  // joint (which frequently lies on the boundary or in an occluder).
  const points:[number,number,number][]=[]
  const candidates:[number,number,number][]=[]
  for(let j=0;j<15;j++)for(let i=0;i<15;i++){
   const x=left+(i+.5)*(right-left)/15,y=top+(j+.5)*(bottom-top)/15
   if(!inHint(x,y,p))continue
   const border=Math.min((x-left)/(right-left),(right-x)/(right-left),(y-top)/(bottom-top),(bottom-y)/(bottom-top))
   const exclusivity=plan.parts.filter(q=>q.id!==p.id&&q.zOrder>p.zOrder&&inHint(x,y,q)).length
   candidates.push([Math.min(width-1,Math.floor(x*width)),Math.min(height-1,Math.floor(y*height)),border-2*exclusivity])
  }
  candidates.sort((a,b)=>b[2]-a[2])
  if(p.samPoints?.length){for(const [x,y,label] of p.samPoints)points.push([Math.min(width-1,Math.floor(x*width)),Math.min(height-1,Math.floor(y*height)),label])}
  else if(candidates.length&&candidates[0][2]>=0)points.push([candidates[0][0],candidates[0][1],1])
  // Do not require a dubious point if the hint is occluded; the box is still
  // a valid model prompt. No synthetic shape is used as the resulting mask.
  return {id:p.id,box:[x0,y0,x1,y1],points}
 })
}
const prediction=z.object({width:z.int().positive(),height:z.int().positive(),parts:z.array(z.object({id:z.string().max(48),maskPath:z.string().max(4096),score:z.number().min(0).max(1)})).min(1).max(MAX_SEMANTIC_PARTS),engineId:engineId,provider:z.enum(['cpu','dml'])})
async function localOutput(dir:string,file:string,max:number){
 const resolved=path.resolve(dir,file)
 if(path.relative(dir,path.dirname(resolved))!==''||path.relative(dir,resolved)===''||!resolved.toLowerCase().endsWith('.png')&&!resolved.toLowerCase().endsWith('.json'))throw new Problem('SAM 출력 경로가 올바르지 않습니다.')
 const stat=await fs.lstat(resolved)
 if(!stat.isFile())throw new Problem('SAM 출력 파일 검증 실패 · 일반 파일 아님')
 if(stat.nlink!==1)throw new Problem('SAM 출력 파일 검증 실패 · 링크 수 '+stat.nlink)
 if(stat.size>max)throw new Problem('SAM 출력 파일 검증 실패 · 크기 초과')
 // Native realpath expands Windows DOS aliases consistently for both the
 // private output root and each file, without accepting linked outputs.
 const expected=path.join(realpathSync.native(dir),path.basename(resolved))
 if(path.relative(expected,realpathSync.native(resolved))!=='')throw new Problem('SAM 출력 파일 검증 실패 · 실제 경로 불일치')
 return fs.readFile(resolved)
}
export async function predictSamMasks(rgba:Uint8Array,width:number,height:number,plan:SemanticPlan,selected:string,signal:AbortSignal):Promise<{raster:RasterOwnership;audit:SamAudit}>{
 if(width*height*plan.parts.length>SAM_MAX_TOTAL_PIXELS)throw new Problem('SAM 분절 영역 합계가 너무 큽니다. 원본 크기 또는 파트 수를 줄여 주세요.')
 const engine=(await listSegmentationEngines(signal)).engines.find(v=>v.id===selected)
 if(!engine?.installed||engine.kind==='see-through')throw new Problem('선택한 SAM 분절 엔진이 설치되지 않았습니다. 실행기에서 설치 후 다시 시도하세요.')
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wd-sam-'))
 const dir=realpathSync.native(directory)
 try {
  const imagePath=path.join(dir,'source.png'),requestFile=path.join(dir,'request.json'),responseFile=path.join(dir,'response.json')
  await fs.writeFile(imagePath,await sharp(rgba,{raw:{width,height,channels:4}}).png().toBuffer(),{flag:'wx'})
  await fs.writeFile(requestFile,JSON.stringify({engineId:selected,imagePath,parts:roughSamPrompts(plan,width,height)}),{flag:'wx'})
  await invoke(['predict',requestFile,responseFile],signal,2_000_000)
  const parsed=prediction.parse(JSON.parse((await localOutput(dir,responseFile,128_000)).toString()))
  const byId=new Map(parsed.parts.map(p=>[p.id,p]))
  if(parsed.width!==width||parsed.height!==height||parsed.engineId!==selected||byId.size!==plan.parts.length||parsed.parts.length!==plan.parts.length||plan.parts.some(p=>!byId.has(p.id)))throw new Problem('SAM 원본 좌표 또는 파트 ID 불일치')
  const n=width*height,owners=new Uint8Array(n),overlap=new Uint8Array(n)
  const labels=new Map(plan.parts.map((p,i)=>[p.id,i+1]))
  const rawCounts=new Uint32Array(plan.parts.length+1)
  let overlapPixels=0
  let assignedPixels=0
  for(const p of plan.parts.slice().sort((a,b)=>a.zOrder-b.zOrder)){
   signal.throwIfAborted()
   const file=await localOutput(dir,byId.get(p.id)!.maskPath,24*1024*1024)
   const im=sharp(file,{limitInputPixels:MAX_SOURCE_PIXELS,failOn:'warning'})
   const meta=await im.metadata()
   if(meta.format!=='png'||meta.width!==width||meta.height!==height||(meta.pages??1)!==1||meta.hasAlpha)throw new Problem('SAM 마스크 원본 해상도/형식 오류')
   const {data,info}=await im.greyscale().raw().toBuffer({resolveWithObject:true})
   if(info.channels!==1||data.length!==n)throw new Problem('SAM 마스크 크기 불일치')
   const label=labels.get(p.id)!
   for(let i=0;i<n;i++){
    if(data[i]!==0&&data[i]!==255)throw new Problem('SAM 마스크가 이진 픽셀 형식이 아닙니다.')
    if(!data[i]||!rgba[i*4+3])continue
    rawCounts[label]++
    if(owners[i]){if(!overlap[i]){overlap[i]=1;overlapPixels++}}
    else assignedPixels++
    owners[i]=label
   }
  }
  const counts=new Uint32Array(plan.parts.length+1)
  let nearOpaquePixels=0
  for(let i=0;i<n;i++)if(rgba[i*4+3]){counts[owners[i]]++;if(owners[i]&&rgba[i*4+3]>=250&&rgba[i*4+3]<255)nearOpaquePixels++}
  if(!assignedPixels)throw new Problem('SAM이 보이는 파트를 찾지 못했습니다. 위치 힌트를 조정해 다시 시도하세요.')
  if(plan.parts.some((_,i)=>!counts[i+1]))throw new Problem('SAM 마스크 배정 0픽셀: '+plan.parts.flatMap((p,i)=>counts[i+1]?[]:[p.name+' ('+p.id+': '+(rawCounts[i+1]?'앞쪽 파트와 완전히 겹침':'원본 유효 픽셀 없음')+')']).join(', ').slice(0,500)+'. 위치 힌트 또는 가려진 파트를 검토해 주세요.')
  const audit=samAudit.parse({engine:selected,engineName:engine.name,provider:parsed.provider,overlapPixels,unassignedPixels:counts[0],nearOpaquePixels,parts:plan.parts.map((p,i)=>({id:p.id,score:byId.get(p.id)!.score,pixels:counts[i+1]}))})
  return {raster:{ids:plan.parts.map(p=>p.id),owners,overlapPixels},audit}
 }catch(error){
  if(signal.aborted)throw signal.reason
  if(error instanceof Problem)throw error
  throw new Problem('로컬 SAM 마스크 검증 실패. 원본과 분절 엔진 설치 상태를 확인하세요.')
 }finally{await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(()=>{})}
}

const seePrediction=z.strictObject({width:z.int().positive(),height:z.int().positive(),engineId:z.literal(SEE_THROUGH_ID),provider:z.literal('cuda'),
 parts:z.array(z.strictObject({id:z.string().regex(/^st_[a-z_]+$/),name:z.string().min(1).max(80),role:z.enum(decompositionRoles),
 box:z.tuple([z.int().nonnegative(),z.int().nonnegative(),z.int().positive(),z.int().positive()]),pixels:z.int().positive(),depth:z.number().min(0).max(1)})).min(1).max(23),
 overlapPixels:z.int().nonnegative().max(MAX_SOURCE_PIXELS),unassignedPixels:z.int().nonnegative().max(MAX_SOURCE_PIXELS),ownerFile:z.literal('ownership.png'),depthFile:z.literal('depth.png')})
export async function readSeePrediction(dir:string,raw:unknown,rgba:Uint8Array,width:number,height:number,engineName:string){
 const parsed=seePrediction.parse(raw),n=width*height
 if(parsed.width!==width||parsed.height!==height||rgba.length!==4*n||new Set(parsed.parts.map(p=>p.id)).size!==parsed.parts.length)throw new Problem('See-through 원본 좌표/파트 ID 불일치')
 const ownerPng=await localOutput(dir,parsed.ownerFile,24*1024*1024),depthPng=await localOutput(dir,parsed.depthFile,48*1024*1024)
 const ownerImage=sharp(ownerPng,{limitInputPixels:MAX_SOURCE_PIXELS,failOn:'warning'}),ownerMeta=await ownerImage.metadata()
 const depthImage=sharp(depthPng,{limitInputPixels:MAX_SOURCE_PIXELS,failOn:'warning'}),depthMeta=await depthImage.metadata()
 if(ownerMeta.format!=='png'||ownerMeta.width!==width||ownerMeta.height!==height||ownerMeta.hasAlpha||(ownerMeta.pages??1)!==1||
    depthMeta.format!=='png'||depthMeta.width!==width||depthMeta.height!==height||!depthMeta.hasAlpha||(depthMeta.pages??1)!==1)throw new Problem('See-through 마스크·깊이 이미지 형식 오류')
 const owners=await ownerImage.greyscale().raw().toBuffer(),depth=await depthImage.ensureAlpha().raw().toBuffer()
 if(owners.length!==n||depth.length!==n*4)throw new Problem('See-through 픽셀 크기 불일치')
 const counts=new Uint32Array(parsed.parts.length+1),boxes=parsed.parts.map(()=>[width,height,0,0])
 let nearOpaquePixels=0
 for(let i=0;i<n;i++){
  const owner=owners[i],alpha=rgba[i*4+3]
  if(owner>parsed.parts.length||owner&&!alpha||depth[i*4+3]!== (owner?255:0)||depth[i*4]!==depth[i*4+1]||depth[i*4]!==depth[i*4+2])throw new Problem('See-through 원본 픽셀 배정 범위 오류')
  if(!alpha)continue
  counts[owner]++
  if(owner){const x=i%width,y=Math.floor(i/width),b=boxes[owner-1];b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x+1);b[3]=Math.max(b[3],y+1);if(alpha>=250&&alpha<255)nearOpaquePixels++}
 }
 if(counts[0]!==parsed.unassignedPixels||parsed.overlapPixels>n||parsed.parts.some((p,i)=>p.pixels!==counts[i+1]||p.box.some((v,j)=>v!==boxes[i][j])))throw new Problem('See-through 배정 통계/경계 불일치')
 const byDepth=parsed.parts.slice().sort((a,b)=>b.depth-a.depth||a.id.localeCompare(b.id))
 const parts:SemanticPart[]=parsed.parts.map(p=>{
  const [x0,y0,x1,y1]=p.box
  // Bounding rectangle is an editable prompt only. The owner raster is the
  // actual boundary and is never recut using this rectangle.
  const left=x0/width,top=y0/height,right=x1/width,bottom=y1/height
  return {id:p.id,name:p.name,role:p.role,side:'center',parentId:null,zOrder:byDepth.indexOf(p)+1,points:[[left,top],[right,top],[right,bottom],[left,bottom]],pivot:[(left+right)/2,(top+bottom)/2]}
 })
 const plan=semanticPlan.parse({parts})
 const audit=samAudit.parse({engine:SEE_THROUGH_ID,engineName,provider:'cuda',kind:'see-through',overlapPixels:parsed.overlapPixels,unassignedPixels:counts[0],nearOpaquePixels,parts:parsed.parts.map(p=>({id:p.id,score:0,pixels:p.pixels,depth:p.depth}))})
 return {plan,raster:{ids:parts.map(p=>p.id),owners,overlapPixels:parsed.overlapPixels},audit,depthPng}
}
export async function predictSeeThrough(rgba:Uint8Array,width:number,height:number,resolution:1024|1280,signal:AbortSignal){
 const engine=(await listSegmentationEngines(signal)).engines.find(v=>v.id===SEE_THROUGH_ID)
 if(!engine?.installed||engine.kind!=='see-through')throw new Problem('See-through가 설치되지 않았습니다. 실행기에서 CUDA 엔진을 다운로드하고 확인하세요.')
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wd-see-through-')),dir=realpathSync.native(directory)
 try{
  const imagePath=path.join(dir,'source.png'),requestFile=path.join(dir,'request.json'),responseFile=path.join(dir,'response.json')
  await fs.writeFile(imagePath,await sharp(rgba,{raw:{width,height,channels:4}}).png().toBuffer(),{flag:'wx'})
  await fs.writeFile(requestFile,JSON.stringify({engineId:SEE_THROUGH_ID,imagePath,resolution}),{flag:'wx'})
  await invoke(['see-through',requestFile,responseFile],signal,2_000_000)
  signal.throwIfAborted()
  return await readSeePrediction(dir,JSON.parse((await localOutput(dir,responseFile,128000)).toString()),rgba,width,height,engine.name)
 }catch(error){if(signal.aborted)throw signal.reason;if(error instanceof Problem)throw error;throw new Problem('See-through 마스크·깊이 검증 실패. 원본은 그대로입니다.')}
 finally{await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(()=>{})}
}

const strPrediction=z.strictObject({
 width:z.int().positive(),height:z.int().positive(),engineId:z.enum([SEE_THROUGH_ID,SEE_THROUGH_BF16_ID]),provider:z.literal('cuda'),
 parts:z.array(z.strictObject({id:z.string().regex(/^st_[a-z_]+$/),name:z.string().min(1).max(80),role:z.enum(decompositionRoles),
   rgbaFile:z.string().regex(/^st_[a-z_]+\.png$/),depthFile:z.string().regex(/^st_[a-z_]+_depth\.png$/),meanDepth:z.number().min(0).max(1)})).min(1).max(23)
})
/** Unlike the legacy ownership projection, this preserves all native-source
 * RGBA candidates, even layers with no visible source pixels. The rank is a
 * median-depth proposal; per-pixel depth remains available to the editor. */
export async function readStrPrediction(dir:string,raw:unknown,width:number,height:number,engineId:string){
 const parsed=strPrediction.parse(raw),n=width*height
 if(parsed.engineId!==engineId||parsed.width!==width||parsed.height!==height||n>MAX_SOURCE_PIXELS||
    n*parsed.parts.length>180_000_000||new Set(parsed.parts.map(p=>p.id)).size!==parsed.parts.length)
   throw new Problem('STR 원본 크기·엔진·파트 ID 또는 메모리 한도 불일치')
 const parts=[]
 for(const part of parsed.parts){
  if(part.rgbaFile!==part.id+'.png'||part.depthFile!==part.id+'_depth.png')throw new Problem('STR 파트 파일 ID 불일치')
  const rgbaPng=await localOutput(dir,part.rgbaFile,60*1024*1024),depthPng=await localOutput(dir,part.depthFile,24*1024*1024)
  const image=sharp(rgbaPng,{limitInputPixels:MAX_SOURCE_PIXELS,failOn:'warning'}),depthImg=sharp(depthPng,{limitInputPixels:MAX_SOURCE_PIXELS,failOn:'warning'})
  const im=await image.metadata(),dm=await depthImg.metadata()
  if(im.format!=='png'||im.width!==width||im.height!==height||!im.hasAlpha||(im.pages??1)!==1||
    dm.format!=='png'||dm.width!==width||dm.height!==height||dm.hasAlpha||(dm.pages??1)!==1)throw new Problem('STR 복원 후보/깊이 크기 불일치')
  const rgba=await image.ensureAlpha().raw().toBuffer(),depth=await depthImg.greyscale().raw().toBuffer()
  if(rgba.length!==n*4||depth.length!==n)throw new Problem('STR 복원 후보 픽셀 형식 오류')
  let exists=false
  for(let i=3;i<rgba.length;i+=4)if(rgba[i]>=16){exists=true;break}
  if(!exists)throw new Problem('STR 복원 후보가 비어 있습니다: '+part.name)
  parts.push({id:part.id,name:part.name,role:part.role,rgba,depth,meanDepth:part.meanDepth})
 }
 parts.sort((a,b)=>a.meanDepth-b.meanDepth||a.id.localeCompare(b.id))
 return {width,height,engineId:parsed.engineId,parts}
}
export async function runStrSeeThrough(rgba:Uint8Array,width:number,height:number,engineId:string,
 options:{resolution?:1024|1280,groupOffload?:boolean},signal:AbortSignal){
 if(!isSeeThroughEngineId(engineId)||options.groupOffload&&engineId!==SEE_THROUGH_BF16_ID)
  throw new Problem('선택한 See-through 모델에서 지원하지 않는 실행 옵션입니다.')
 const resolution=options.resolution??1280
 if(![1024,1280].includes(resolution)||rgba.length!==width*height*4||width<2||height<2||width*height>MAX_SOURCE_PIXELS||Math.max(width,height)>4096||Math.max(width/height,height/width)>4)
  throw new Problem('See-through 원본 크기 또는 해상도 옵션이 범위를 벗어났습니다.')
 const engine=(await listSegmentationEngines(signal)).engines.find(v=>v.id===engineId)
 if(!engine?.installed||engine.kind!=='see-through')throw new Problem('선택한 See-through 모델이 설치되지 않았습니다. 실행기에서 설치하세요.')
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'wd-str-')),dir=realpathSync.native(directory)
 try{
  const imagePath=path.join(dir,'source.png'),requestFile=path.join(dir,'request.json'),responseFile=path.join(dir,'response.json')
  await fs.writeFile(imagePath,await sharp(rgba,{raw:{width,height,channels:4}}).png().toBuffer(),{flag:'wx'})
  await fs.writeFile(requestFile,JSON.stringify({engineId,imagePath,resolution,groupOffload:!!options.groupOffload,restored:true}),{flag:'wx'})
  await invoke(['see-through',requestFile,responseFile],signal,2_000_000)
  signal.throwIfAborted()
  return await readStrPrediction(dir,JSON.parse((await localOutput(dir,responseFile,128000)).toString()),width,height,engineId)
 }catch(error){if(signal.aborted)throw signal.reason;if(error instanceof Problem)throw error;throw new Problem('See-through 전체 복원 후보 또는 깊이 검증 실패. 원본은 그대로입니다.')}
 finally{await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100}).catch(()=>{})}
}
