import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {z} from 'zod'
import {hash,uid,type Project,type Asset} from '../../packages/schema.ts'
import {wpdlSchema,makeUecoPlan,uecoRaster,type UPlan,type UMask} from '../../packages/ueco.ts'
import {layoutTile,type SheetGroup} from '../../packages/dday-source-first.ts'
import {extractCrop,type Tile} from '../../packages/parallel-dday.ts'
import {compositeParts,type DecomposedPart} from '../../packages/decomposition.ts'
import {ddaySemanticPlan,type DdayState} from '../../packages/dday.ts'
import {writeLayeredPsd} from './psd.ts'
import {bytes,local,atomic,read,inspect,check,Problem} from './storage.ts'
import {produceImage,request} from './providers.ts'
import {logEvent} from './diagnostics.ts'

const ref=z.strictObject({id:uid,revision:z.int().nonnegative(),asset:hash})
const jobId=z.string().regex(/^[a-f0-9]{64}$/)
const jobRef=ref.extend({job:jobId})
const file=z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
const prepareSchema=ref.extend({document:wpdlSchema,cap:z.int().min(1).max(30).default(11)})
const restoreSchema=jobRef.extend({provider:z.literal('codex'),model:request.shape.model,effort:request.shape.effort,confirmed:z.literal(true),retry:z.boolean().default(false),cap:z.int().min(1).max(30).optional()})
const metaSchema=z.strictObject({document:wpdlSchema,cap:z.int().min(1).max(30),layoutCap:z.int().min(1).max(30),used:z.int().nonnegative(),attempted:z.array(z.int().nonnegative()).max(100),completed:z.array(file).max(30),errors:z.record(file,z.string().max(300))})
type Meta=z.infer<typeof metaSchema>
export type UecoStatus={job:string,cap:number,used:number,expectedSheets:number,unassigned:number,foreground:number,empty:string[],unfinished:string[],ready:boolean,canRestore:boolean,rows:{id:string;name:string;visible:number;hidden:number;invalid:number;partial:number;done:boolean;error?:string}[]}
const digest=(x:string|Uint8Array)=>createHash('sha256').update(x).digest('hex')
const fail=(s:string):never=>{throw new Problem('UECO · '+s)}
const root=(job:string)=>'ueco-'+jobId.parse(job)
function sourceAsset(p:Project,q:z.infer<typeof ref>){if(q.id!==p.id||q.revision!==p.revision)fail('프로젝트가 변경되었습니다.');check(p);const a=p.assets.find(x=>x.id===q.asset);if(!a)fail('원본 없음');return a!}
async function source(p:Project,a:Asset){const {data,info}=await sharp(bytes(p.id,a.id),{limitInputPixels:12_000_000}).ensureAlpha().raw().toBuffer({resolveWithObject:true});if(info.width!==a.width||info.height!==a.height)fail('원본 크기 불일치');return data}
const readMeta=(p:Project,j:string)=>metaSchema.parse(JSON.parse(read(2e6,p.id,root(j),'meta.json').toString()))
const save=(p:Project,j:string,m:Meta)=>atomic(JSON.stringify(m),p.id,root(j),'meta.json')
function write(p:Project,j:string,name:string,data:Buffer){const d=root(j),tmp=randomUUID()+'.tmp';const used=fs.readdirSync(local(p.id,d)).reduce((n,f)=>n+fs.statSync(local(p.id,d,f)).size,0);if(used+data.length>512*1024**2)fail('UECO 작업 저장 한도 512 MiB');try{fs.writeFileSync(local(p.id,d,tmp),data,{flag:'wx',flush:true});fs.renameSync(local(p.id,d,tmp),local(p.id,d,name))}finally{fs.rmSync(local(p.id,d,tmp),{force:true})}}
function status(j:string,m:Meta,plan:UPlan):UecoStatus{
 const rows=plan.parts.map(x=>({id:x.layer.id,name:x.layer.name,visible:x.visibleCount,hidden:x.hiddenCount,invalid:x.invalidHidden,partial:x.partialHidden,done:!x.hiddenCount||m.completed.includes(x.layer.id),error:m.errors[x.layer.id]}))
 const canRestore=!!plan.parts.length&&!plan.unfinished.length&&!plan.empty.length&&!rows.some(x=>x.invalid)&&(!plan.unassigned||m.document.excludeUnassigned)&&plan.groups.length<=m.cap
 return {job:j,cap:m.cap,used:m.used,expectedSheets:plan.groups.length,unassigned:plan.unassigned,foreground:plan.foreground,empty:plan.empty,unfinished:plan.unfinished,canRestore,ready:canRestore&&rows.every(x=>x.done),rows}
}
async function get(p:Project,q:z.infer<typeof jobRef>){const a=sourceAsset(p,q),m=readMeta(p,q.job);if(m.document.asset!==a.id||m.document.width!==a.width||m.document.height!==a.height)fail('WPDL 원본 불일치');const src=await source(p,a),plan=makeUecoPlan(m.document,src,m.layoutCap);return {a,m,src,plan}}
export async function prepareUeco(p:Project,input:unknown){
 const q=prepareSchema.parse(input),a=sourceAsset(p,q),d=q.document
 if(d.asset!==a.id||d.width!==a.width||d.height!==a.height)fail('WPDL 원본과 해상도가 다릅니다.')
 const src=await source(p,a),plan=makeUecoPlan(d,src,q.cap),job=digest(JSON.stringify({document:d,layoutCap:q.cap}))
 // Reopening the identical WPDL/initial layout reuses successful hidden patches.
 const dir=local(p.id,root(job));fs.mkdirSync(dir,{recursive:true})
 let m:Meta={document:d,cap:q.cap,layoutCap:q.cap,used:0,attempted:[],completed:[],errors:{}}
 if(fs.existsSync(local(p.id,root(job),'meta.json')))m=readMeta(p,job);else save(p,job,m)
 logEvent('ueco-mask',{outcome:status(job,m,plan).canRestore?'ok':'warning',stats:{parts:plan.parts.length,sourcePixels:plan.foreground,unassignedPixels:plan.unassigned,outputCount:plan.groups.length}})
 return status(job,m,plan)
}
export async function uecoStatus(p:Project,input:unknown){const q=jobRef.parse(input),{m,plan}=await get(p,q);return status(q.job,m,plan)}
const png=(rgba:Uint8Array,w:number,h:number)=>sharp(rgba,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
async function sheet(tiles:Tile[],rawFor:(t:Tile)=>Uint8Array){
 const out=new Uint8Array(1024*1024*4)
 for(const t of tiles){const b=t.crop,f=t.frame,raw=rawFor(t),scaled=await sharp(raw,{raw:{width:b.width,height:b.height,channels:4}}).resize(f.width,f.height,{fit:'fill',kernel:'nearest'}).raw().toBuffer()
  for(let y=0;y<f.height;y++)out.set(scaled.subarray(y*f.width*4,(y+1)*f.width*4),((f.y+y)*1024+f.x)*4)}
 return png(out,1024,1024)
}
function guide(src:Uint8Array,w:number,t:Tile,p:UMask,mask:boolean){
 const b=t.crop,out=mask?extractCrop(src,w,b):new Uint8Array(b.width*b.height*4),v=p.box
 for(let y=0;y<v.height;y++)for(let x=0;x<v.width;x++){const j=y*v.width+x,xx=x+v.x,yy=y+v.y,k=((yy-b.y)*b.width+xx-b.x)*4
  if(p.visible[j]){if(!mask){const s=(yy*w+xx)*4;out.set(src.subarray(s,s+4),k)}}
  else if(p.hidden[j]){if(mask)out.set([255,30,145,255],k);else out.set([0,0,0,0],k)}
 }
 return out
}
async function restoreGroup(p:Project,j:string,a:Asset,m:Meta,src:Uint8Array,plan:UPlan,g:SheetGroup,gi:number,q:z.infer<typeof restoreSchema>,signal:AbortSignal){
 const tiles=g.indices.map((i,k)=>layoutTile(plan.tiles.find(t=>t.index===i)!,g.layout,k))
 const refs=[await sheet(tiles,t=>extractCrop(src,a.width,t.crop)),await sheet(tiles,t=>guide(src,a.width,t,plan.parts[t.index],false)),await sheet(tiles,t=>guide(src,a.width,t,plan.parts[t.index],true)),bytes(p.id,a.id)]
 const records:Asset[]=[],transient=new Map<string,Buffer>()
 for(let i=0;i<refs.length;i++){const r=await inspect(refs[i],'ueco-reference-'+i+'.png','UECO 원본/마스크');if(!transient.has(r.id)){transient.set(r.id,refs[i]);records.push(r)}}
 signal.throwIfAborted();check(p)
 if(m.used>=m.cap)fail('ImageGen 호출 상한 도달')
 m.used++;m.attempted.push(gi);save(p,j,m)
 logEvent('ueco-image',{outcome:'start',provider:'codex',stats:{parts:tiles.length,imageCallsUsed:m.used,imageCallsCap:m.cap}})
 try{
  const layouts=tiles.map(t=>({id:plan.parts[t.index].layer.id,name:plan.parts[t.index].layer.name,role:plan.parts[t.index].layer.role,screenSide:plan.parts[t.index].layer.side,frame:t.frame,slot:t.slot,nativeCrop:t.crop}))
  const indices=refs.map(r=>records.findIndex(a=>transient.get(a.id)!.equals(r))+1)
  const result=await produceImage({...p,assets:[...p.assets.filter(x=>!transient.has(x.id)),...records]},{provider:'codex',model:q.model,effort:q.effort,revision:p.revision,attachments:records.map(r=>r.id),resolution:'1024×1024',transparent:true},
   'UECO MASKED INPAINT. Return one square 1024 x 1024 PNG, EXACT fixed sheet coordinates. Reference '+indices[0]+' has original contextual art; reference '+indices[1]+' has only manually selected visible pixels of each layer at exact position; reference '+indices[2]+' shows the USER hidden region in solid magenta; reference '+indices[3]+' is whole original for pose. Restore ONLY the brush-painted hidden portion for the specified named part, continuing the visible reference contour, line color and texture. Do not shift, recenter, enlarge, invent objects or extend beyond frame. Keep the visible reference alignment; no background, checkerboard, magenta, labels or extra layers. The host will copy pixels only at the magenta region; it independently keeps all visible original pixels untouched. Preserve the adjacent pose. Frame positions are in sheet pixels. '+JSON.stringify(layouts),signal,()=>{},transient)
  signal.throwIfAborted();check(p)
  if(!result.output||result.output.length>32*1024**2)fail('ImageGen 출력 없음 또는 크기 초과')
  const output=result.output!;const meta=await sharp(output,{limitInputPixels:12_000_000}).metadata()
  if(meta.format!=='png'||!meta.width||meta.width!==meta.height||meta.width<512||(meta.pages??1)!==1)fail('정사각형 PNG 필요')
  // Preserve source-sized candidate data for this exact frame only; never warp source.
  write(p,j,'sheet-'+gi+'-'+randomUUID()+'.png',output)
  const normalized=await sharp(output,{limitInputPixels:12_000_000}).ensureAlpha().resize(1024,1024,{fit:'fill',kernel:'linear'}).raw().toBuffer()
  for(const t of tiles){const part=plan.parts[t.index],id=part.layer.id;if(m.completed.includes(id))continue
   const f=t.frame,b=t.crop,rgba=await sharp(normalized,{raw:{width:1024,height:1024,channels:4}}).extract({left:f.x,top:f.y,width:f.width,height:f.height}).resize(b.width,b.height,{fit:'fill',kernel:'linear'}).raw().toBuffer()
   const output=uecoRaster(src,a.width,part,plan.parts.length-t.index,{rgba,box:b})
   write(p,j,id+'-candidate.rgba',Buffer.from(output.part.rgba))
   if(output.missing){m.errors[id]='브러시 영역 '+output.missing+'px 복원 미완료 · 해당 시트만 다시 시도'}else{m.completed.push(id);delete m.errors[id]}
  }
  save(p,j,m);logEvent('ueco-image',{outcome:'ok',provider:'codex',stats:{parts:tiles.length,imageCallsUsed:m.used,outputCount:tiles.filter(t=>m.completed.includes(t.id)).length}})
 }catch(e){signal.throwIfAborted();check(p);for(const t of tiles)if(!m.completed.includes(t.id))m.errors[t.id]=(e instanceof Error?e.message:'복원 실패').slice(0,300)
  save(p,j,m);logEvent('ueco-image',{outcome:'warning',provider:'codex',stats:{parts:tiles.length,imageCallsUsed:m.used}});if(/usage.?limit|quota|rate.?limit|429|사용량 한도|사용 한도|한도 초과/i.test(e instanceof Error?e.message:String(e)))throw e
 }
}
export async function restoreUeco(p:Project,input:unknown,signal:AbortSignal){
 const q=restoreSchema.parse(input),{a,m,src,plan}=await get(p,q)
 if(q.cap!==undefined){if(q.cap<m.used||q.cap<m.cap)fail('기존 예산보다 낮출 수 없습니다.');m.cap=q.cap;save(p,q.job,m)}
 const s=status(q.job,m,plan);if(!s.canRestore)fail('미배정 원본, 미완성 올가미, 잘못된 가림 또는 시트 상한을 확인하세요.')
 const pending=plan.groups.map((g,i)=>({g,i})).filter(({g,i})=>g.indices.some(k=>!m.completed.includes(plan.parts[k].layer.id))&&(q.retry||!m.attempted.includes(i)))
 if(pending.length>m.cap-m.used)fail('필요 시트 수가 남은 호출 예산을 초과합니다.')
 for(let i=0;i<pending.length;i+=2){signal.throwIfAborted();check(p);const batch=await Promise.allSettled(pending.slice(i,i+2).map(({g,i})=>restoreGroup(p,q.job,a,m,src,plan,g,i,q,signal)));const error=batch.find(v=>v.status==='rejected');if(error?.status==='rejected')throw error.reason}
 return status(q.job,m,plan)
}
function rasters(p:Project,j:string,src:Uint8Array,w:number,plan:UPlan):DecomposedPart[]{
 return plan.parts.map((part,i)=>{let candidate:Uint8Array|undefined
  if(part.hiddenCount&&fs.existsSync(local(p.id,root(j),part.layer.id+'-candidate.rgba')))candidate=read(96_000_000,p.id,root(j),part.layer.id+'-candidate.rgba');if(candidate&&candidate.length!==part.box.width*part.box.height*4)fail('저장 후보 좌표/크기 불일치')
  // Reapply the user masks and exact source pixels even when loading stored candidate.
  return uecoRaster(src,w,part,plan.parts.length-i,candidate?{rgba:candidate,box:part.box}:undefined).part})
}
export async function uecoPreview(p:Project,j:string,asset:string,kind:string){
 const {a,src,plan}=await get(p,{id:p.id,revision:p.revision,asset,job:j})
 const parts=rasters(p,j,src,a.width,plan)
 if(kind==='composite')return png(compositeParts(a.width,a.height,parts),a.width,a.height)
 if(kind.startsWith('hide-'))return png(compositeParts(a.width,a.height,parts.filter(x=>x.id!==kind.slice(5))),a.width,a.height)
 if(kind==='unassigned'){const rgba=Buffer.from(src);for(let i=0;i<plan.owner.length;i++)if(plan.owner[i])rgba.fill(0,i*4,i*4+4);return png(rgba,a.width,a.height)}
 const part=parts.find(x=>x.id===kind);if(!part)fail('레이어 없음');return png(part!.rgba,part!.box.width,part!.box.height)
}
export async function exportUeco(p:Project,input:unknown){
 const q=jobRef.extend({confirmed:z.literal(true)}).parse(input),{a,m,src,plan}=await get(p,q)
 if(!status(q.job,m,plan).ready)fail('유효 영역 및 모든 가림 복원 확인 후 PSD 저장 가능')
 const parts=rasters(p,q.job,src,a.width,plan)
 if(parts.some(x=>x.repairFilledPixels!==x.repairPixels))fail('저장 후보 무결성 확인 실패')
 const semantic=ddaySemanticPlan({width:a.width,height:a.height,layers:parts} as DdayState)
 return writeLayeredPsd(a.width,a.height,a.id,semantic,parts,true)
}
