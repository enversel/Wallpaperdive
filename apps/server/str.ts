/** STR: local restored candidates remain immutable; edits affect only native masks. */
import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {z} from 'zod'
import {hash,uid,type Project,type Asset} from '../../packages/schema.ts'
import {wpdlSchema,makeUecoPlan,uecoRaster,layerFromMask,type Wpdl,type UMask} from '../../packages/ueco.ts'
import {pruneStrCornerMask,strCornerGuard} from '../../packages/str-corner.ts'
import {wholeSeamMask,extendWholeMask,fillWholeSeams} from '../../packages/str-whole-seam.ts'
import {compositeParts,semanticPlan,type DecomposedPart} from '../../packages/decomposition.ts'
import {strEyePreflight,type StrEyePreflight} from '../../packages/str-eye-preflight.ts'
import {MAX_SEMANTIC_PARTS} from '../../packages/rig-limits.ts'
import {runStrSeeThrough} from './sam.ts'
import {isSeeThroughEngineId} from '../../packages/see-through.ts'
import {writeLayeredPsd} from './psd.ts'
import {bytes,local,atomic,read,check,Problem} from './storage.ts'
import {logEvent} from './diagnostics.ts'
import {changedMask,readRepair,mergeRepair,generateStrRepair,applyWholeVisible} from './str-repair.ts'
import {request} from './providers.ts'
import type {RigEvidenceLayer} from './rig-evidence.ts'

const ref=z.strictObject({id:uid,revision:z.int().nonnegative(),asset:hash})
const id64=z.string().regex(/^[a-f0-9]{64}$/)
const layerId=z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
const startSchema=ref.extend({engineId:z.string().refine(isSeeThroughEngineId),resolution:z.union([z.literal(1024),z.literal(1280)]).default(1280),groupOffload:z.boolean().default(false),brief:z.string().trim().max(4000).default(''),confirmed:z.literal(true)})
const reviewSchema=ref.extend({document:wpdlSchema})
const exportSchema=ref.extend({job:id64,review:id64,confirmed:z.literal(true),allowMissing:z.boolean().default(false),allowExcluded:z.boolean().default(false),allowIncomplete:z.boolean().default(false),allowWhole:z.boolean().default(false)})
const metaSchema=z.strictObject({document:wpdlSchema,candidates:z.array(layerId).min(1),engineId:z.string(),resolution:z.number(),groupOffload:z.boolean()})
const resultSchema=z.strictObject({document:wpdlSchema,parts:z.array(layerId).min(1),usable:z.array(layerId).optional(),missing:z.int().nonnegative(),empty:z.array(z.string()),unfinished:z.array(z.string())})
type Meta=z.infer<typeof metaSchema>
export type StrRow={id:string,name:string,role:string,visible:number,hidden:number,missing:number,excluded:number,weak:number,candidate:boolean,candidateId?:string,changed:boolean,repaired:boolean,whole:boolean,regenerated:number,sourceFallback:number,seamPixels:number,width:number,height:number}
export type StrReview={job:string,review:string,rows:StrRow[],unassigned:number,foreground:number,empty:string[],unfinished:string[],missing:number,excluded:number,partial:number,ready:boolean,eyeReadiness:StrEyePreflight}
const err=(s:string):never=>{throw new Problem('STR · '+s)}
const dir=(job:string)=>'str-'+id64.parse(job)
const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
const pathFor=(p:Project,job:string,...names:string[])=>local(p.id,dir(job),...names)
const MAX_DOC=16*1024**2,MAX_CANDIDATES=512*1024**2
function asset(p:Project,q:z.infer<typeof ref>){check(p);if(q.id!==p.id||q.revision!==p.revision)err('프로젝트가 변경되었습니다.');const a=p.assets.find(a=>a.id===q.asset);if(!a)err('원본 없음');return a!}
async function src(p:Project,a:Asset){const r=await sharp(bytes(p.id,a.id),{limitInputPixels:12_000_000}).ensureAlpha().raw().toBuffer({resolveWithObject:true});if(r.info.width!==a.width||r.info.height!==a.height)err('원본 크기 불일치');return r.data}
function meta(p:Project,j:string):Meta{return metaSchema.parse(JSON.parse(read(MAX_DOC,p.id,dir(j),'meta.json').toString()))}
function verifyDoc(p:Project,a:Asset,d:Wpdl){if(d.asset!==a.id||d.width!==a.width||d.height!==a.height)err('WPDL 원본·해상도 불일치');if(!d.strJob)err('STR 후보가 포함된 WPDL이 필요합니다.');const m=meta(p,d.strJob!);if(m.document.asset!==a.id)err('다른 원본의 복원 후보');return m}
const png=(rgba:Uint8Array,w:number,h:number)=>sharp(rgba,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
function write(p:Project,j:string,file:string,data:Buffer){const dest=pathFor(p,j,file),temp=pathFor(p,j,randomUUID()+'.tmp');try{fs.writeFileSync(temp,data,{flag:'wx',flush:true});fs.renameSync(temp,dest)}finally{fs.rmSync(temp,{force:true})}}
// Exported for deterministic fixture tests. No source pixels are substituted for hidden candidates.
export function strInitialDocument(a:Asset,job:string,brief:string,parts:Awaited<ReturnType<typeof runStrSeeThrough>>['parts']):Wpdl{
 const w=a.width,h=a.height,n=w*h
 const layers:Wpdl['layers']=[]
 const masks=parts.map(part=>{
  if(part.rgba.length!==n*4||part.depth.length!==n)err('복원 후보 해상도 불일치')
  const mask=new Uint8Array(n)
  for(let i=0;i<n;i++){
   const alpha=part.rgba[i*4+3];if(!alpha)continue
   const x=i%w,y=Math.floor(i/w)
   // Preserve a one-pixel antialiased fringe alongside real alpha support,
   // but do not allocate isolated near-transparent diffusion noise to a layer.
   const supported=alpha>=16||[[x-1,y],[x+1,y],[x,y-1],[x,y+1]].some(([u,v])=>u>=0&&u<w&&v>=0&&v<h&&part.rgba[(v*w+u)*4+3]>=16)
   if(supported)mask[i]=1
  }
  return mask
 })
 const guard=strCornerGuard(masks,w,h)
 for(const [j,part] of parts.entries()){
  const mask=masks[j];pruneStrCornerMask(mask,w,h,guard)
  let xx=0,count=0
  for(let i=0;i<n;i++)if(mask[i]){xx+=i%w;count++}
  if(!count)continue
  // See-through predicts semantic eye/brow classes, not one eye per side.
  // A centroid of the pair is not evidence of left/right; the editor can split and label them.
  const side=['upper_arm','forearm','hand','leg','thigh','shin','foot','boot','sleeve'].includes(part.role)?xx/count<w/2?'left':'right':'center'
  layers.push({id:layerId.parse(part.id),name:part.name.slice(0,80),strCandidate:part.id,role:part.role,side,...layerFromMask(mask,w,h),strokes:[]})
 }
 if(!layers.length)err('See-through가 유효한 복원 레이어를 생성하지 못했습니다.')
 return wpdlSchema.parse({format:'WPDL',version:1,asset:a.id,width:w,height:h,layers,excludeUnassigned:true,initialCap:11,boundaryPx:3,strJob:job,strBrief:brief})
}
export async function startStr(p:Project,input:unknown,signal:AbortSignal){
 const q=startSchema.parse(input),a=asset(p,q),source=await src(p,a),job=digest(randomUUID()+a.id)
 logEvent('str-inference',{outcome:'start'})
 const result=await runStrSeeThrough(source,a.width,a.height,q.engineId,{resolution:q.resolution,groupOffload:q.groupOffload},signal)
 signal.throwIfAborted();check(p)
 if(result.width!==a.width||result.height!==a.height)err('See-through 원본 좌표 불일치')
 const document=strInitialDocument(a,job,q.brief,result.parts)
 fs.mkdirSync(pathFor(p,job),{recursive:false})
 try{
  let used=0
  for(const part of result.parts){signal.throwIfAborted()
   // Keep the untouched raw candidate even if its initial mask was all corner noise.
   const data=await png(part.rgba,a.width,a.height);used+=data.length;if(used>MAX_CANDIDATES)err('후보 저장 용량 512 MiB 초과');write(p,job,part.id+'-raw.png',data)
   // Keep depth evidence for inspection; editing never reruns inference.
   const depth=await sharp(part.depth,{raw:{width:a.width,height:a.height,channels:1}}).png().toBuffer();used+=depth.length;if(used>MAX_CANDIDATES)err('후보 저장 용량 512 MiB 초과');write(p,job,part.id+'-depth.png',depth)
  }
  atomic(JSON.stringify({document,candidates:result.parts.map(l=>l.id),engineId:q.engineId,resolution:q.resolution,groupOffload:q.groupOffload}),p.id,dir(job),'meta.json')
 }catch(e){fs.rmSync(pathFor(p,job),{recursive:true,force:true});throw e}
 logEvent('str-inference',{outcome:'ok',stats:{parts:document.layers.length}})
 return {document,engineId:q.engineId,candidates:document.layers.map(({id,name,role,side})=>({id,name,role,side}))}
}
function candidateId(m:Meta,part:UMask){const id=part.layer.strCandidate===null?undefined:part.layer.strCandidate??part.layer.id;return id&&m.candidates.includes(id)?id:undefined}
async function candidate(p:Project,j:string,m:Meta,part:UMask){
 const id=candidateId(m,part);if(!id)return
 const b=part.box,file=read(MAX_CANDIDATES,p.id,dir(j),id+'-raw.png')
 return sharp(file,{limitInputPixels:12_000_000}).extract({left:b.x,top:b.y,width:b.width,height:b.height}).ensureAlpha().raw().toBuffer()
}
async function build(p:Project,a:Asset,d:Wpdl,m:Meta,includeCandidatePreview=false){
 const source=await src(p,a),plan=makeUecoPlan({...d,excludeUnassigned:true},source,null),baseline=includeCandidatePreview?makeUecoPlan(m.document,source,null):undefined,parts:DecomposedPart[]=[],candidateParts:DecomposedPart[]=[],previousParts:DecomposedPart[]=[],rows:StrRow[]=[]
 let missing=0,partial=0
 for(const [i,original] of plan.parts.entries()){
  const x0=original
  const raw=await candidate(p,d.strJob!,m,x0),patch=await readRepair(p,d.strJob!,a,x0),prior=mergeRepair(raw,patch,x0),whole=await readRepair(p,d.strJob!,a,x0,true)
  const bridge=whole?wholeSeamMask(x0,plan.owner,source,a.width,d.layers.findIndex(v=>v.id===x0.layer.id)+1):undefined
  const x=bridge?extendWholeMask(x0,bridge):x0,seam=whole&&bridge?fillWholeSeams(x0,whole,bridge):undefined,c=seam?.rgba??prior
  const r=uecoRaster(source,a.width,x,plan.parts.length-i,c?{rgba:c,box:x.box}:undefined)
  const coverage=whole?applyWholeVisible(x,r.part.rgba,whole):{replaced:0,fallback:0}
  if(whole&&includeCandidatePreview)previousParts.push(uecoRaster(source,a.width,x0,plan.parts.length-i,prior?{rgba:prior,box:x.box}:undefined).part)
  let weak=0
  if(c)for(let k=0;k<x.hidden.length;k++)if(x.hidden[k]&&!x.padding?.[k]&&c[k*4+3]>=32&&c[k*4+3]<224)weak++
  // No accidental source pixel graft into hidden regions; actual alpha and RGBA are preserved.
  let requiredMissing=0;for(let k=0;k<x.hidden.length;k++)if(x.hidden[k]&&!x.padding?.[k]&&r.part.rgba[k*4+3]===0)requiredMissing++
  parts.push(r.part);missing+=requiredMissing;partial+=x.partialHidden
  if(includeCandidatePreview){
   // Diagnostic only: use the generated RGBA (including its real alpha) in
   // the approved visible/hidden region. An explicitly unlinked manual layer
   // remains original-only. Never feed these preview pixels to PSD/export.
   if(whole)candidateParts.push(r.part)
   else if(raw){const rgba=new Uint8Array(c!.length);for(let k=0;k<x.visible.length;k++)if(x.visible[k]||x.hidden[k])rgba.set(c!.subarray(k*4,k*4+4),k*4);candidateParts.push({...r.part,rgba})}
   else candidateParts.push(r.part)
  }
  rows.push({id:x.layer.id,name:x.layer.name,role:x.layer.role,visible:x.visibleCount,hidden:x.hiddenCount,missing:requiredMissing,excluded:x.invalidHidden,weak,candidate:!!raw,candidateId:candidateId(m,x),changed:!!baseline&&changedMask(x0,baseline.parts.find(v=>v.layer.id===x.layer.id)),repaired:!!patch,whole:!!whole,regenerated:coverage.replaced,sourceFallback:coverage.fallback,seamPixels:(seam?.filled??0)+(seam?.generated??0),width:x.box.width,height:x.box.height})
 }
 return {source,plan,parts,candidateParts,previousParts,rows,missing,partial}
}
export async function reviewStr(p:Project,input:unknown):Promise<StrReview>{
 const q=reviewSchema.parse(input),a=asset(p,q),document=wpdlSchema.parse({...q.document,excludeUnassigned:true}),m=verifyDoc(p,a,document),job=document.strJob!
 const review=digest(JSON.stringify(document)),r=await build(p,a,document,m,true)
 // makeUecoPlan already excludes strokes that have no valid upper owner. They are
 // warnings, not empty layers; the valid mask remains safe for inpainting and export.
 const empty=[...r.plan.empty,...r.parts.filter(p=>!p.visiblePixels&&!p.repairFilledPixels).map(p=>p.name)]
 const excluded=r.rows.reduce((n,x)=>n+x.excluded,0),usable=r.parts.filter(p=>p.visiblePixels||p.repairFilledPixels).map(p=>p.id)
 const eyeReadiness=strEyePreflight(a.width,a.height,r.parts,document.layers,r.rows)
 logEvent('str-eye-preflight',{outcome:eyeReadiness.status==='compatible'?'ok':'warning',stats:{parts:eyeReadiness.eyeParts,eyeIrisCount:eyeReadiness.components[0].count,eyeWhiteCount:eyeReadiness.components[1].count,eyeLashCount:eyeReadiness.components[2].count,eyeGroups:eyeReadiness.groups,blocked:eyeReadiness.status==='compatible'?0:1,warnings:eyeReadiness.issues.length}})
 if(!r.parts.length)err('유효 레이어가 없습니다. 편집 범위를 확인하세요.')
 if(r.parts.length>MAX_SEMANTIC_PARTS)err('PSD·OpenBone 안전 한도 '+MAX_SEMANTIC_PARTS+'개를 초과했습니다.')
 // Keep only the most recent computed review; immutable raw candidates and WPDL remain.
 const out=pathFor(p,job,'review-'+review);fs.mkdirSync(out,{recursive:true})
 try{
  write(p,job,'review-'+review+'.png',await png(compositeParts(a.width,a.height,r.parts),a.width,a.height))
  fs.writeFileSync(pathFor(p,job,'review-'+review,'_candidate-composite.png'),await png(compositeParts(a.width,a.height,r.candidateParts),a.width,a.height))
  for(const v of r.parts)fs.writeFileSync(pathFor(p,job,'review-'+review,v.id+'.png'),await png(v.rgba,v.box.width,v.box.height))
  for(const v of r.previousParts)fs.writeFileSync(pathFor(p,job,'review-'+review,'_previous-'+v.id+'.png'),await png(v.rgba,v.box.width,v.box.height))
  atomic(JSON.stringify({document,parts:r.parts.map(p=>p.id),usable,missing:r.missing,empty,unfinished:r.plan.unfinished}),p.id,dir(job),'review-'+review+'.json')
  for(const f of fs.readdirSync(pathFor(p,job)))if(/^review-[a-f0-9]{64}(\.(json|png))?$/.test(f)&&!f.startsWith('review-'+review))fs.rmSync(pathFor(p,job,f),{recursive:true,force:true})
 }catch(e){throw e}
 logEvent('str-review',{outcome:'ok',stats:{parts:r.parts.length,sourcePixels:r.plan.foreground,unassignedPixels:r.plan.unassigned,repairPixels:r.rows.reduce((n,x)=>n+x.hidden,0),repairFilledPixels:r.rows.reduce((n,x)=>n+x.hidden-x.missing,0),invalidHiddenPixels:excluded,wholeSeamPixels:r.rows.reduce((n,x)=>n+x.seamPixels,0),sourceFallbackPixels:r.rows.reduce((n,x)=>n+x.sourceFallback,0),regeneratedVisiblePixels:r.rows.reduce((n,x)=>n+x.regenerated,0)}})
 return {job,review,rows:r.rows,unassigned:r.plan.unassigned,foreground:r.plan.foreground,empty,unfinished:r.plan.unfinished,missing:r.missing,excluded,partial:r.partial,ready:usable.length>0,eyeReadiness}
}
/** One confirmed call for one changed layer. Bind it to the reviewed snapshot. */
export async function repairStr(p:Project,input:unknown,signal:AbortSignal){
 const q=ref.extend({job:id64,review:id64,layer:layerId,mode:z.enum(['partial','full']).default('partial'),confirmed:z.literal(true),provider:z.literal('codex'),model:request.shape.model,effort:request.shape.effort}).parse(input),a=asset(p,q)
 const snapshot=resultSchema.parse(JSON.parse(read(MAX_DOC,p.id,dir(q.job),'review-'+q.review+'.json').toString())),d=snapshot.document,m=verifyDoc(p,a,d)
 if(d.strJob!==q.job||digest(JSON.stringify(d))!==q.review)err('검수본 불일치')
 const r=await build(p,a,d,m,true),row=r.rows.find(v=>v.id===q.layer),part=r.plan.parts.find(v=>v.layer.id===q.layer)
 if(!part||!row)err('검수본에 해당 레이어가 없습니다.')
 if(!row!.changed)err('변경된 레이어만 추가 복원할 수 있습니다.')
 if(q.mode==='partial'&&!row!.missing)err('유효한 미복원 가림이 없습니다.')
 if(q.mode==='full'&&!row!.visible&&!row!.hidden)err('전체 복원할 유효 영역이 없습니다.')
 if(row!.excluded)logEvent('str-repair-excluded',{outcome:'ok',stats:{invalidHiddenPixels:row!.excluded,repairPixels:row!.missing}})
 const prior=await readRepair(p,q.job,a,part!,true)??mergeRepair(await candidate(p,q.job,m,part!),await readRepair(p,q.job,a,part!),part!)
 const target=q.mode==='full'||part!.layer.strFullRepair?extendWholeMask(part!,wholeSeamMask(part!,r.plan.owner,r.source,a.width,d.layers.findIndex(v=>v.id===q.layer)+1)):part!
 // Every request explicitly authorizes exactly one call. No automatic retry.
 const patch=await generateStrRepair(p,a,q.job,target,r.source,prior,{model:q.model,effort:q.effort},signal,q.mode)
 const document=wpdlSchema.parse({...d,layers:d.layers.map(v=>v.id===q.layer?(q.mode==='full'||v.strFullRepair?{...v,strFullRepair:patch.id}:{...v,strRepair:patch.id}):v)})
 const status=await reviewStr(p,{id:q.id,revision:q.revision,asset:q.asset,document})
 return {document,status,filled:patch.filled}
}
export function strPreview(p:Project,aId:string,job:string,review:string,kind:string){
 const a=asset(p,{id:p.id,revision:p.revision,asset:aId}),m=meta(p,job);if(m.document.asset!==a.id)err('원본 불일치')
 if(kind.startsWith('raw-')||kind.startsWith('depth-')){const depth=kind.startsWith('depth-'),id=layerId.parse(kind.slice(depth?6:4));if(!m.candidates.includes(id))err('후보 없음');return read(MAX_CANDIDATES,p.id,dir(job),id+(depth?'-depth.png':'-raw.png'))}
 const r=id64.parse(review),v=resultSchema.parse(JSON.parse(read(MAX_DOC,p.id,dir(job),'review-'+r+'.json').toString()))
 if(kind==='composite')return read(MAX_CANDIDATES,p.id,dir(job),'review-'+r+'.png')
 if(kind==='_candidate-composite')return read(MAX_CANDIDATES,p.id,dir(job),'review-'+r,'_candidate-composite.png')
 if(kind.startsWith('_previous-')){const id=layerId.parse(kind.slice(10));if(!v.parts.includes(id)||!v.document.layers.find(l=>l.id===id)?.strFullRepair)err('이전 복원본 없음');return read(MAX_CANDIDATES,p.id,dir(job),'review-'+r,kind+'.png')}
 if(!v.parts.includes(kind))err('레이어 없음')
 return read(MAX_CANDIDATES,p.id,dir(job),'review-'+r,layerId.parse(kind)+'.png')
}
export async function openStr(p:Project,input:unknown){const q=reviewSchema.parse(input),a=asset(p,q);const m=verifyDoc(p,a,q.document);return {document:wpdlSchema.parse({...q.document,excludeUnassigned:true}),candidates:m.document.layers.map(({id,name,role,side})=>({id,name,role,side}))}}
export async function exportStr(p:Project,input:unknown){
 const q=exportSchema.parse(input),a=asset(p,q),saved=resultSchema.parse(JSON.parse(read(MAX_DOC,p.id,dir(q.job),'review-'+q.review+'.json').toString())),d=saved.document,m=verifyDoc(p,a,d)
 if(d.strJob!==q.job||digest(JSON.stringify(d))!==q.review)err('검수본 불일치')
 const r=await build(p,a,d,m)
 const usable=r.parts.filter(p=>p.visiblePixels||p.repairFilledPixels)
 if(!usable.length)err('내보낼 유효한 레이어가 없습니다.')
 if(saved.usable&&JSON.stringify(saved.usable)!==JSON.stringify(usable.map(p=>p.id)))err('검수본의 유효 레이어가 변경되었습니다. 다시 검수하세요.')
 if((saved.empty.length||saved.unfinished.length||r.plan.empty.length||r.plan.unfinished.length||usable.length!==r.parts.length)&&!q.allowIncomplete)err('빈 또는 미완성 레이어를 제외한 결과를 승인하세요.')
 if(r.missing&&!q.allowMissing)err('복원되지 않은 픽셀을 검토하고 명시적으로 승인하세요.')
 if(r.rows.some(x=>x.excluded>0)&&!q.allowExcluded)err('가림 범위 밖의 칠을 제외한 검수 결과를 승인하세요.')
 if(r.rows.some(x=>x.whole)&&!q.allowWhole)err('전체 생성된 파츠의 가시 픽셀 교체를 승인하세요.')
 const plan=semanticPlan.parse({parts:usable.map(p=>({id:p.id,name:p.name,role:p.role,side:p.side,parentId:null,zOrder:p.zOrder,halfOccludedBy:p.halfOccludedBy?.filter(id=>usable.some(v=>v.id===id)),pivot:p.pivot,points:[[p.box.x/a.width,p.box.y/a.height],[(p.box.x+p.box.width)/a.width,p.box.y/a.height],[(p.box.x+p.box.width)/a.width,(p.box.y+p.box.height)/a.height],[p.box.x/a.width,(p.box.y+p.box.height)/a.height]]}))})
 return writeLayeredPsd(a.width,a.height,a.id,plan,usable,true)
}

/** Link approved native masks and immutable Marigold maps to the exact PSD
 * layers being analyzed. No inference or reconstruction is performed here. */
export async function strRigMasks(p:Project,a:Asset,reference:{job:string;review:string},layers:{id:string;box:DecomposedPart['box'];rgba:Uint8Array}[],signal:AbortSignal){
 const job=id64.parse(reference.job),review=id64.parse(reference.review)
 const saved=resultSchema.parse(JSON.parse(read(MAX_DOC,p.id,dir(job),'review-'+review+'.json').toString())),d=saved.document,m=verifyDoc(p,a,d)
 if(d.strJob!==job||digest(JSON.stringify(d))!==review)err('관절 분석용 STR 검수본 불일치')
 const source=await src(p,a),plan=makeUecoPlan(d,source,null)
 const included=saved.usable??saved.parts
 const masks=plan.parts.filter(x=>included.includes(x.layer.id))
 if(masks.length!==layers.length||included.length!==layers.length||masks.some((x,i)=>x.layer.id!==included[i]))err('PSD 레이어와 STR 검수본 불일치')
 const byId=new Map(layers.map(l=>[l.id,l])),evidence:RigEvidenceLayer[]=[]
 for(const original of masks){
  signal.throwIfAborted()
  const x=original.layer.strFullRepair?extendWholeMask(original,wholeSeamMask(original,plan.owner,source,a.width,d.layers.findIndex(v=>v.id===original.layer.id)+1)):original
  const l=byId.get(x.layer.id),b=x.box
  if(!l||!saved.parts.includes(x.layer.id)||JSON.stringify(l.box)!==JSON.stringify(b)||l.rgba.length!==b.width*b.height*4)err('PSD 파트와 STR 원본 좌표 불일치')
  const reviewed=await sharp(read(MAX_CANDIDATES,p.id,dir(job),'review-'+review,x.layer.id+'.png')).ensureAlpha().raw().toBuffer()
  if(reviewed.length!==l!.rgba.length)err('PSD 파트 크기 불일치')
  // RGB under zero alpha is not visual evidence and may be normalized by a PSD reader.
  for(let k=0;k<reviewed.length;k+=4){if(reviewed[k+3]!==l!.rgba[k+3]||reviewed[k+3]&&[0,1,2].some(c=>reviewed[k+c]!==l!.rgba[k+c]))err('PSD 픽셀과 승인된 STR 검수본 불일치')}
  const cid=candidateId(m,x),n=b.width*b.height
  let depth:Uint8Array|undefined,depthValid:Uint8Array|undefined
  if(cid){
   depth=await sharp(read(MAX_CANDIDATES,p.id,dir(job),cid+'-depth.png'),{limitInputPixels:12_000_000}).extract({left:b.x,top:b.y,width:b.width,height:b.height}).greyscale().raw().toBuffer()
   const rgba=await candidate(p,job,m,x)
   depthValid=new Uint8Array(n)
   for(let k=0;k<n;k++)if(rgba![k*4+3]>=16&&(x.visible[k]||x.hidden[k]))depthValid[k]=1
  }
  evidence.push({id:x.layer.id,box:b,rgba:l!.rgba,visible:x.visible,hidden:x.hidden,depth,depthValid,candidateId:cid})
 }
 // Map document indices to the exported nonempty layer order, without moving
 // pixels. A skipped layer must not own any visible source pixels.
 const indices=new Map(evidence.map((l,i)=>[l.id,i+1])),remap=new Uint32Array(d.layers.length+1)
 for(const [i,l] of d.layers.entries())remap[i+1]=indices.get(l.id)??0
 const owner=new Uint32Array(plan.owner.length)
 for(let j=0;j<owner.length;j++){const old=plan.owner[j];if(old&&!remap[old])err('제외 레이어에 원본 소유 픽셀이 있습니다.');owner[j]=remap[old]}
 return {layers:evidence,owner}
}
