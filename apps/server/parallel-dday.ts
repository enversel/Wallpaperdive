import {addSamEvidence,bindJoints,observeJoint,orderByOcclusion,originalEvidence,samHintPlan,sourceHints,sleeveSeam} from '../../packages/eeco.ts'
import {predictSamMasks,samEngineId} from './sam.ts'
import fs from 'node:fs'
import {randomUUID,createHash} from 'node:crypto'
import sharp,{type OverlayOptions} from 'sharp'
import {z} from 'zod'
import {hash,uid,type Asset,type Project} from '../../packages/schema.ts'
import {DDAY_LIMIT,ddayPlan,cropPart,alphaMask,extent,type DdayState,ddaySemanticPlan} from '../../packages/dday.ts'
import {compositeParts,measureDecomposition,MAX_CROPPED_PIXELS,type DecomposedPart} from '../../packages/decomposition.ts'
import {SHEET_SIZE,BATCH_SIZE,CONCURRENCY,tileFor,reframeTile,extractCrop,alignTile,ownership,tileGuide,bounds,renderTile,ownerMap,targetContains,type Tile} from '../../packages/parallel-dday.ts'
import {writeLayeredPsd,MAX_PSD_BYTES} from './psd.ts'
import {atomic,bytes,check,inspect,local,read,Problem} from './storage.ts'
import {analyzeVision,produceImage,request} from './providers.ts'
import {parseModelJson} from './model-json.ts'
import {planDday,DdayPlanError} from './dday.ts'
import {foregroundFrame,foregroundAlphaStats,applyForegroundAlpha,refineForegroundEdges} from '../../packages/dday-foreground.ts'
import {registerDday,shiftDday} from '../../packages/dday-registration.ts'
import {logEvent,type LogPhase} from './diagnostics.ts'
import {warpSimilarity,candidateLandmarksOnArt,type Alignment,type Landmark} from '../../packages/dday-sheet-alignment.ts'

import {coverage,layoutTile,packSheets,assignSourceOwnership,assembleSourceParts,sourceQuality,provisionalContourFit,ECO_INITIAL_DEFAULT,ECO_AUTO_REPAIRS,type SourcePart,type SheetGroup} from '../../packages/dday-source-first.ts'
import {registerFeatures,preserveSourceSurfaces,isolatedOriginal,AUTO_REPAIR_SHEETS,FALLBACK_REVIEW_SHEETS,type Surface} from '../../packages/dday-economy.ts'
import {filterSourceGeometry,verifiedFit,support,edgeSupport,hitArtificialBorder,anchorVisibility,transformed,checkJoint,jointTolerance,silhouetteScore,GLOBAL_SILHOUETTE_MIN,LOCAL_SILHOUETTE_MIN,type SourceAnchors} from '../../packages/dday-quality.ts'

const xySchema=z.strictObject({x:z.number().min(0).max(4096),y:z.number().min(0).max(4096)})
const anchorSchema=xySchema.extend({id:z.string().min(1).max(64),label:z.string().min(1).max(120)})
const fixedAnchorSchema=anchorSchema.extend({kind:z.enum(['feature','edge'])})
const jointSchema=anchorSchema.extend({parts:z.tuple([z.string(),z.string()]),visible:z.boolean()})
const fixedSchema=z.strictObject({parts:z.array(z.strictObject({id:z.string(),anchors:z.array(fixedAnchorSchema).max(6)})).max(63),joints:z.array(jointSchema).max(126)})
const candidatePointSchema=xySchema.extend({id:z.string().max(64)})
const qualitySchema=z.strictObject({fingerprint:z.string(),status:z.enum(['pass','blocked']),globalIoU:z.number(),blocked:z.array(z.strictObject({id:z.string(),reason:z.string().max(400)})).max(63),summary:z.string().max(400),repairIds:z.array(z.string()).max(63).optional()})
const ref=z.strictObject({id:uid,revision:z.int().nonnegative(),asset:hash})
const provider={provider:z.literal('codex'),model:request.shape.model,effort:request.shape.effort,confirmed:z.literal(true)}
const stamp=ref.extend({job:uid,version:z.int().nonnegative()})
const digest=(data:Buffer|Uint8Array)=>createHash('sha256').update(data).digest('hex')
const checksum=z.string().regex(/^[a-f0-9]{64}$/)
const fileId=z.string().regex(/^[a-f0-9-]{36}\.png$/)
const transformSchema=z.strictObject({a:z.number(),b:z.number(),tx:z.number(),ty:z.number(),scale:z.number(),angle:z.number(),dx:z.number(),dy:z.number(),rmse:z.number(),points:z.int().nonnegative()})
const pointSchema=z.strictObject({sourceX:z.number(),sourceY:z.number(),candidateX:z.number(),candidateY:z.number()})
const alignmentSchema=z.strictObject({status:z.enum(['identity','adjusted','uncertain','regenerate']),reason:z.string().max(400),transform:transformSchema.optional()})
const boxSchema=z.strictObject({x:z.int().nonnegative(),y:z.int().nonnegative(),width:z.int().positive(),height:z.int().positive()})
const placementSchema=z.strictObject({id:z.string(),index:z.int().nonnegative(),nativeMax:z.int().positive(),crop:boxSchema,target:boxSchema,slot:boxSchema,frame:boxSchema})
const seedSchema=z.strictObject({tier:z.enum(['strong','weak','unconfirmed']),projected:z.int().nonnegative(),inside:z.int().nonnegative(),anchorHits:z.int().nonnegative(),anchorCount:z.int().nonnegative(),boundaryHits:z.int().nonnegative().optional(),boundarySamples:z.int().nonnegative().optional(),reason:z.string().max(80)})
const ecoMetricSchema=z.strictObject({locked:z.int().nonnegative().optional(),suppressed:z.int().nonnegative().optional(),visible:z.int().nonnegative(),uncertain:z.int().nonnegative(),hidden:z.int().nonnegative(),potentialHidden:z.int().nonnegative().optional(),preserved:z.int().nonnegative().optional(),rejectedHidden:z.int().nonnegative(),outside:z.int().nonnegative(),ratio:z.number().min(0).max(1),exposureGap:z.int().nonnegative(),partial:z.int().nonnegative(),issues:z.array(z.string().max(80)).max(10)})
const ecoBudgetSchema=z.strictObject({initialCap:z.int().min(1).max(63),initialUsed:z.int().nonnegative(),repairUsed:z.int().nonnegative(),backgroundUsed:z.int().nonnegative(),backgroundVision:z.int().nonnegative(),visionUsed:z.int().nonnegative(),manualImages:z.int().nonnegative().default(0),manualVision:z.int().nonnegative().default(0),manualCap:z.int().nonnegative().optional(),manualUsed:z.int().nonnegative().optional(),manualVisionUsed:z.int().nonnegative().optional(),manualVisionCap:z.int().nonnegative().optional(),projectedSheets:z.int().nonnegative(),coverage:z.number().min(0).max(1).optional(),planMissing:z.int().nonnegative().optional(),planLargest:z.int().nonnegative().optional(),visibleCoverage:z.number().min(0).max(1).optional(),assigned:z.int().nonnegative().optional(),unassigned:z.int().nonnegative().optional(),uncertain:z.int().nonnegative().optional(),opaqueMatch:z.number().min(0).max(1).nullable().optional(),near:z.int().nonnegative().optional(),nearExact:z.int().nonnegative().optional(),opaquePixels:z.int().nonnegative().optional(),partialError:z.number().nonnegative().optional()})
type EcoBudget=z.infer<typeof ecoBudgetSchema>
const rowSchema=z.strictObject({id:z.string(),sourceAnchorWarning:z.string().max(200).optional(),generationIssue:z.string().max(80).optional(),seed:seedSchema.optional(),ecoMetrics:ecoMetricSchema.optional(),aligned:fileId.optional(),alignedHash:checksum.optional(),placement:placementSchema.optional(),localOriginal:z.boolean().optional(),cpu:z.strictObject({matches:z.int().nonnegative(),inliers:z.int().nonnegative(),status:z.string().max(40)}).optional(),sourcePixels:z.int().nonnegative().optional(),sourceEligible:z.int().nonnegative().optional(),sourceEdges:z.int().nonnegative().optional(),candidate:fileId.optional(),candidateHash:checksum.optional(),reviewedHash:checksum.optional(),alignment:alignmentSchema.optional(),landmarks:z.array(pointSchema).max(6).optional(),retryCount:z.int().min(0).max(1).optional(),wholeRetryCount:z.int().min(0).max(1).optional(),jointPositions:z.array(candidatePointSchema).max(126).optional(),cut:fileId.optional(),cutHash:checksum.optional(),layer:fileId.optional(),layerHash:checksum.optional(),error:z.string().optional(),warning:z.string().optional(),visible:z.int().nonnegative().default(0),restored:z.int().nonnegative().default(0),hidden:z.int().nonnegative().default(0)})
const foregroundSchema=z.strictObject({file:fileId,hash:checksum,dx:z.int(),dy:z.int(),registration:z.enum(['identity','confident','uncertain','insufficient']),reviewMode:z.enum(['verified','user-override']).optional(),warning:z.string().max(400).optional()})
const foregroundCacheSchema=foregroundSchema.extend({key:checksum,review:z.enum(['pass','warn']).optional()})
export class ForegroundReviewError extends Problem{
 constructor(public foregroundReview:{hash:string;reason:string;preview:string;brief:string}){super('병렬 DDAY · 자동 배경 제거 검수 경고: '+foregroundReview.reason+' · 원본 보존, 후보를 직접 검토하세요.')}
}
const eecoSchema=z.strictObject({
 engine:samEngineId.optional(),reordered:z.boolean(),evidence:z.strictObject({
  file:z.string().regex(/^[a-f0-9-]{36}\.bin$/),hash:checksum,locked:z.int().nonnegative(),disputed:z.int().nonnegative()
 }).optional()
})
const metaSchema=z.strictObject({eeco:eecoSchema.optional(),job:uid,asset:hash,version:z.int().nonnegative(),phase:z.enum(['cut','restore','generate','align','review','approved']),pipeline:z.enum(['generated-v2','source-first-v3']).optional(),eco:ecoBudgetSchema.optional(),ecoAssemblyVersion:z.literal(2).optional(),sheets:z.array(z.strictObject({id:uid,hash:checksum,tiles:z.array(placementSchema).min(1).max(4)})).max(256).optional(),qaVersion:z.literal(1).optional(),economy:z.strictObject({autoSheets:z.int().min(0).max(AUTO_REPAIR_SHEETS),fallbackSheets:z.int().min(0).max(FALLBACK_REVIEW_SHEETS),paused:z.boolean().optional()}).optional(),validationStage:z.enum(['anchors','generate','align','ownership','whole','done']).optional(),foreground:foregroundSchema.optional(),fixed:fixedSchema.optional(),quality:qualitySchema.optional(),sourceWidth:z.int().positive().optional(),sourceHeight:z.int().positive().optional(),plan:ddayPlan,rows:z.array(rowSchema).max(63),brief:z.string().max(4000),ownerFile:z.string().regex(/^[a-f0-9-]{36}\.bin$/).optional(),ownerHash:checksum.optional(),psdHash:checksum.optional(),approvalMode:z.enum(['verified','user-override']).optional(),residual:z.int().nonnegative().default(0),match:z.number().optional(),silhouette:z.number().optional(),repairIds:z.array(z.string()).max(63).optional()})
type Meta=z.infer<typeof metaSchema>
type Selection={model:string;effort:string}
const active=new Set<string>()
const key=(p:Project,a:string)=>p.id+':'+a
const fail=(message:string):never=>{throw new Problem('병렬 DDAY · '+message)}
const ptr=(a:string)=>'parallel-dday-'+hash.parse(a).split('.')[0]+'.json'
const metaName=(job:string)=>'parallel-dday-'+uid.parse(job)+'.json'
const dirName=(job:string)=>'parallel-dday-'+uid.parse(job)
const srcAsset=(p:Project,q:z.infer<typeof ref>)=>{
 if(q.id!==p.id||q.revision!==p.revision)fail('프로젝트 변경 감지')
 const a=p.assets.find(a=>a.id===q.asset)
 if(!a)throw new Problem('병렬 DDAY · 원본 에셋 없음')
 if(a.width<2||a.height<2||a.width*a.height>DDAY_LIMIT||a.width>4096||a.height>4096)throw new Problem('병렬 DDAY · 해상도 제한: 각 변 4096px, 총 1200만 픽셀 이하')
 check(p);return a
}
function foregroundBytes(p:Project,m:Meta){
 if(!m.foreground)fail('자동 배경 제거 결과 없음')
 const data=read(32*1024**2,p.id,dirName(m.job),m.foreground!.file)
 if(digest(data)!==m.foreground!.hash)fail('자동 전경 PNG 해시 불일치')
 return data
}
async function source(p:Project,a:Asset,m?:Meta){
 if(m&&!a.transparent&&!m.foreground)fail('자동 배경 제거 작업을 시작하세요.')
 const {data,info}=await sharp(m?.foreground?foregroundBytes(p,m):bytes(p.id,a.id),{limitInputPixels:DDAY_LIMIT}).autoOrient().toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
 if(info.width!==a.width||info.height!==a.height||info.channels!==4)fail('원본 좌표 오류')
 return new Uint8Array(data)
}
function saveMeta(p:Project,m:Meta){atomic(JSON.stringify(metaSchema.parse(m)),p.id,metaName(m.job))}
function latest(p:Project,a:string){return fs.existsSync(local(p.id,ptr(a)))?uid.parse(JSON.parse(read(1000,p.id,ptr(a)).toString()).job):undefined}
function loadMeta(p:Project,a:string,job?:string){
 const id=latest(p,a);if(!id||job&&job!==id)fail('현재 작업 사본과 일치하지 않습니다.')
 const m=metaSchema.parse(JSON.parse(read(500000,p.id,metaName(id!)).toString()))
 if(m.asset!==a||m.job!==id||m.rows.length!==m.plan.parts.length||m.rows.some((r,i)=>r.id!==m.plan.parts[i].id))fail('작업 정보 오류')
 if(m.pipeline){
  const asset=p.assets.find(v=>v.id===a)
  if(!asset||m.sourceWidth!==asset.width||m.sourceHeight!==asset.height)throw new Problem('병렬 DDAY · 기록된 원본 좌표 크기 불일치')
  for(const [i,r] of m.rows.entries()){
   if(r.candidate&&!r.placement)fail('완성 파츠 위치 메타데이터 없음')
   const t=r.placement;if(!t)continue
   if(t.id!==r.id||t.index!==i||t.nativeMax!==Math.max(asset.width,asset.height)||t.crop.x+t.crop.width>asset.width||t.crop.y+t.crop.height>asset.height||t.target.x<t.crop.x||t.target.y<t.crop.y||t.target.x+t.target.width>t.crop.x+t.crop.width||t.target.y+t.target.height>t.crop.y+t.crop.height||t.slot.x+t.slot.width>SHEET_SIZE||t.slot.y+t.slot.height>SHEET_SIZE||t.frame.x<t.slot.x||t.frame.y<t.slot.y||t.frame.x+t.frame.width>t.slot.x+t.slot.width||t.frame.y+t.frame.height>t.slot.y+t.slot.height)fail('기록된 파츠 좌표 프레임 불일치')
  }
 }

 return m
}
function assertVersion(p:Project,m:Meta,version:number){check(p);if(m.version!==version)fail('최신 검수 후보를 다시 확인하세요.')}
const png=(raw:Uint8Array,w:number,h:number)=>sharp(raw,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
function writeBinary(p:Project,m:Meta,name:string,data:Buffer){const root=local(p.id,dirName(m.job));const used=fs.readdirSync(root).reduce((n,f)=>n+fs.statSync(local(p.id,dirName(m.job),f)).size,0);if(used+data.length>512*1024**2)fail('작업 사본 저장 한도 512 MiB · 기존 결과는 유지됩니다.');const tmp=randomUUID()+'.tmp';try{fs.writeFileSync(local(p.id,dirName(m.job),tmp),data,{flag:'wx',flush:true});fs.renameSync(local(p.id,dirName(m.job),tmp),local(p.id,dirName(m.job),name))}finally{fs.rmSync(local(p.id,dirName(m.job),tmp),{force:true})}}
async function writeRaster(p:Project,m:Meta,t:Tile,rgba:Uint8Array){const file=randomUUID()+'.png',data=await png(rgba,t.crop.width,t.crop.height);writeBinary(p,m,file,data);return {file,hash:digest(data)}}
async function readRaster(p:Project,m:Meta,t:Tile,file:string,expected?:string){
 const stored=read(32*1024**2,p.id,dirName(m.job),fileId.parse(file));if(!expected||digest(stored)!==expected)fail('저장 파츠 픽셀 해시 불일치')
 const {data,info}=await sharp(stored,{limitInputPixels:DDAY_LIMIT}).ensureAlpha().raw().toBuffer({resolveWithObject:true})
 if(info.width!==t.crop.width||info.height!==t.crop.height||info.channels!==4)fail('저장 파츠 위치 오류')
 return new Uint8Array(data)
}
const tile=(m:Meta,a:Asset,i:number,slot=0)=>m.pipeline&&m.rows[i].placement?m.rows[i].placement!:tileFor(m.plan.parts[i],i,a.width,a.height,slot)
const validRow=(r:Meta['rows'][number])=>!!r.layer&&!!r.layerHash&&!!r.candidateHash&&!r.error&&!r.generationIssue&&r.reviewedHash===r.candidateHash&&(r.alignment?.status==='identity'||r.alignment?.status==='adjusted')
const fingerprint=(m:Meta)=>digest(Buffer.from(JSON.stringify({fixed:m.fixed,evidence:m.eeco?.evidence?.hash,anchorWarnings:m.rows.some(r=>r.sourceAnchorWarning)?m.rows.map(r=>r.sourceAnchorWarning??null):undefined,foreground:m.foreground?.hash,owner:m.eco?m.ownerHash:undefined,rows:m.rows.map(r=>[r.id,r.layerHash,r.candidateHash,r.reviewedHash,r.alignment?.status,r.jointPositions,r.seed?.tier,r.ecoMetrics?.issues])})))
const userOverrideAvailable=(m:Meta)=>!!m.pipeline&&m.rows.every(r=>!!r.layer&&!!r.layerHash&&!r.error)
const qualityPass=(m:Meta)=>m.qaVersion===1&&!!m.fixed&&m.rows.every(validRow)&&m.quality?.status==='pass'&&m.quality.fingerprint===fingerprint(m)
function savedEcoSheets(p:Project,m:Meta){
 if(!m.eco||m.phase!=='review')return []
 return fs.readdirSync(local(p.id,dirName(m.job))).filter(f=>/^sheet-[a-f0-9-]{36}\.png$/.test(f)).map(f=>({id:f.slice(6,-4),mtime:fs.statSync(local(p.id,dirName(m.job),f)).mtimeMs})).sort((a,b)=>b.mtime-a.mtime||a.id.localeCompare(b.id)).map(({id})=>({id,parts:m.sheets?.find(s=>s.id===id)?.tiles.map(t=>t.id)}))
}
function view(p:Project,m:Meta){return {...m,savedSheets:savedEcoSheets(p,m),canApprove:m.pipeline?qualityPass(m):m.rows.every(r=>r.layer&&!r.error),canOverride:userOverrideAvailable(m),busy:active.has(key(p,m.asset)),cutDone:m.rows.filter(r=>m.pipeline?r.candidate:r.cut).length,restoreDone:m.rows.filter(r=>m.qaVersion?validRow(r):r.layer).length}}
export type ParallelView=ReturnType<typeof view>
async function locked<T>(p:Project,a:Asset,fn:()=>Promise<T>){const k=key(p,a.id);if(active.has(k))fail('이미 작업 중입니다.');active.add(k);try{return await fn()}finally{active.delete(k)}}
function guard(p:Project,signal:AbortSignal){signal.throwIfAborted();check(p)}
export async function parallelOpen(p:Project,input:unknown){const q=ref.parse(input),a=srcAsset(p,q);return latest(p,a.id)?view(p,loadMeta(p,a.id)):null}
async function sheet(tiles:Tile[],rawFor:(t:Tile)=>Uint8Array){
 const output=new Uint8Array(SHEET_SIZE*SHEET_SIZE*4)
 for(const t of tiles){
  const f=t.frame,raw=rawFor(t)
  const scaled=await sharp(raw,{raw:{width:t.crop.width,height:t.crop.height,channels:4}}).resize(f.width,f.height,{fit:'fill',kernel:'nearest'}).raw().toBuffer()
  for(let y=0;y<f.height;y++)output.set(scaled.subarray(y*f.width*4,(y+1)*f.width*4),((f.y+y)*SHEET_SIZE+f.x)*4)
 }
 return png(output,SHEET_SIZE,SHEET_SIZE)
}
function consumeEcoImage(p:Project,m:Meta,kind:'initial'|'repair'|'manual'){
 if(!m.eco)return
 const e=m.eco
 if(kind==='initial'){if(e.initialUsed>=e.initialCap)fail('ECO 최초 시트 호출 상한 도달');e.initialUsed++}
 else if(kind==='repair'){if(e.repairUsed>=ECO_AUTO_REPAIRS)fail('ECO 자동 재생성 상한 도달');e.repairUsed++}
 else{if((e.manualUsed??0)>=(e.manualCap??0))fail('ECO 선택 수정 시트 호출 상한 도달');e.manualUsed=(e.manualUsed??0)+1;e.manualImages++}
 saveMeta(p,m)
}
function consumeEcoVision(p:Project,m:Meta){
 if(!m.eco)return
 const e=m.eco
 if(e.manualCap!==undefined){if((e.manualVisionUsed??0)>=(e.manualVisionCap??0))fail('ECO 선택 수정 비전 상한 도달');e.manualVisionUsed=(e.manualVisionUsed??0)+1;e.manualVision++}
 else {if(e.visionUsed>=5)fail('ECO 비전 호출 상한 도달');e.visionUsed++}
 saveMeta(p,m)
}
async function timedStage<T>(phase:LogPhase,parts:number,fn:()=>Promise<T>,provider:'codex'|'manual'='codex'){
 const start=Date.now();logEvent(phase,{outcome:'start',provider,stats:{parts}})
 try{const value=await fn();logEvent(phase,{outcome:'ok',provider,stats:{parts,elapsedMs:Date.now()-start}});return value}
 catch(e){logEvent(phase,{outcome:'error',provider,error:e,stats:{parts,elapsedMs:Date.now()-start}});throw e}
}
class SheetPreparationError extends Problem{}
function readEvidence(p:Project,a:Asset,m:Meta){
 const r=m.eeco?.evidence
 if(!r)return undefined
 const data=read(DDAY_LIMIT,p.id,dirName(m.job),r.file)
 if(data.length!==a.width*a.height||digest(data)!==r.hash)fail('EECO 원본 가시 지도 손상')
 return data
}
async function prepareEvidence(p:Project,a:Asset,m:Meta,src:Uint8Array,signal:AbortSignal){
 if(!m.eeco||!m.fixed||m.eeco.evidence)return
 const hints=sourceHints(m.plan,m.fixed,a.width,a.height)
 const map=originalEvidence(src,a.width,a.height,hints)
 if(m.eeco.engine){
  const plan=samHintPlan(m.plan,hints,a.width,a.height)
  await predictSamMasks(src,a.width,a.height,plan,m.eeco.engine,signal,
   (i,mask,score)=>addSamEvidence(map,src,a.width,hints,i,mask,score))
 }
 guard(p,signal)
 let locked=0,disputed=0
 for(const id of map)if(id===255)disputed++;else if(id)locked++
 const file=randomUUID()+'.bin'
 writeBinary(p,m,file,Buffer.from(map))
 m.eeco.evidence={file,hash:digest(map),locked,disputed}
 m.version++ // Caller publishes this map with its next complete checkpoint.
}
async function prepareSheet(p:Project,a:Asset,m:Meta,src:Uint8Array,indices:number[],stage:'cut'|'restore'|'generate',owner?:Uint8Array,reason='',layout?:SheetGroup['layout']){
 const tiles=indices.map((i,j)=>layout?layoutTile(tile(m,a,i),layout,j):reframeTile(tile(m,a,i),j,indices.length===1?1024:512)),refs=[await sheet(tiles,t=>extractCrop(src,a.width,t.crop))]
 if(owner){refs.push(await sheet(tiles,t=>tileGuide(src,a.width,t,owner).guide));refs.push(await sheet(tiles,t=>tileGuide(src,a.width,t,owner).visible))}
 let priorIndex=-1,ecoVisibleIndex=-1
 if(stage==='generate'&&reason&&tiles.some(t=>m.rows[t.index].layer||m.rows[t.index].candidate)){
  const previous=new Map<number,Uint8Array>()
  for(const t of tiles){const r=m.rows[t.index],file=r.aligned??r.layer??r.candidate,expected=r.aligned?r.alignedHash:r.layer?r.layerHash:r.candidateHash;if(file)previous.set(t.index,await readRaster(p,m,t,file,expected))}
  priorIndex=refs.length;refs.push(await sheet(tiles,t=>previous.get(t.index)??new Uint8Array(t.crop.width*t.crop.height*4)))
 }
 const lockedOwner=m.eco&&reason&&m.ownerFile?readOwner(p,a,m):m.eeco?.evidence?.locked?readEvidence(p,a,m):undefined
 if(lockedOwner&&tiles.some(t=>lockedOwner.includes(t.index+1))){
  ecoVisibleIndex=refs.length
  refs.push(await sheet(tiles,t=>{const pixels=extractCrop(src,a.width,t.crop),b=t.crop;for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++)if(lockedOwner[(b.y+y)*a.width+b.x+x]!==t.index+1)pixels.fill(0,(y*b.width+x)*4,(y*b.width+x+1)*4);return pixels}))
 }
 const overall=await sharp(src,{raw:{width:a.width,height:a.height,channels:4}}).resize(640,640,{fit:'inside',withoutEnlargement:true}).png().toBuffer()
 if(m.eco){
  // Only render fixed coordinate boxes on the separate position reference.
  const marks=tiles.map((t,j)=>'<rect x="'+t.target.x+'" y="'+t.target.y+'" width="'+t.target.width+'" height="'+t.target.height+'" fill="none" stroke="#00ff90" stroke-width="'+Math.max(2,a.width/320)+'"/><text x="'+t.target.x+'" y="'+Math.max(12,t.target.y)+'" fill="#00ff90" stroke="#111" stroke-width=".5" font-size="'+Math.max(12,a.width/40)+'">'+(j+1)+'</text>').join('')
  const svg=Buffer.from('<svg width="'+a.width+'" height="'+a.height+'">'+marks+'</svg>')
  // Sharp executes resize before composite in a single pipeline. The SVG
  // is native-size, so composite first and resize in a separate pipeline.
  const marked=await sharp(src,{raw:{width:a.width,height:a.height,channels:4}}).composite([{input:svg}]).png().toBuffer()
  refs.push(await sharp(marked).resize(640,640,{fit:'inside',withoutEnlargement:true}).png().toBuffer())
 }
 if(ecoVisibleIndex<0)refs.push(overall) // retry keeps source crop + prior + visible source + annotated full original (max 4 references)
 const records:Asset[]=[],transient=new Map<string,Buffer>()
 for(const data of refs){const record=await inspect(data,'parallel-dday-reference.png');if(!transient.has(record.id)){records.push(record);transient.set(record.id,data)}}
 const references=refs.map(data=>records.findIndex(r=>transient.get(r.id)!.equals(data))+1)
 const prompt='PARALLEL DDAY '+stage.toUpperCase()+' SHEET. The host has constructed a fixed 1024x1024 '+(layout?'fixed '+layout+' atlas':tiles.length===1?'single-slot frame':'2-by-2 atlas')+' of independent source crops. In each specified slot isolate ONLY its named part. Keep exact existing location, scale, orientation, aspect ratio, original shape and frame within each slot. Never move parts between slots, arrange freely, recenter, crop, resize, add labels, grid, or paint checkerboard. Output ONE square true-alpha transparent PNG with empty gutters and unused slots. '+(stage==='generate'?'Generate a CLEAN COMPLETE independent RGBA part for each slot, including its inferred hidden and occluded surfaces, consistent with the original pose and real anatomy. The visible portion must align in the native crop exactly while filling what is hidden. Use a complete independent shape, NOT a visible-pixel cutout or a source-color mask. Draw the entire individual part with clean continuous edges and natural graded alpha, preserve markings, seams, style and original orientation. Do not copy neighboring objects, cut holes shaped like foreground graphics, or duplicate other parts. The target bounds are a positional hint, not a silhouette clipping mask; use the provided contextual crop and transparent space for hidden material. Follow fixed coordinates; no free rearrangement. The supplied fixedAnchors and sharedJoints are locked source pixels: preserve each named feature center/edge and joint attachment in precisely those global pixels, including inferred joints. Do not draw guides or points. If a priorCandidate reference is provided, preserve its good details and correct only the requested target defect while matching original position. ':stage==='cut'?'Extract only the VISIBLE pixels of each target as a clean isolated semantic RGBA cutout; do not invent occluded geometry or include neighboring parts. Preserve source colors and small details; clean skin/other material contamination from the boundary.':'Create a clean complete isolated RGBA layer for each requested part, restoring physically hidden geometry only where magenta indicates potential opaque foreground occlusion. Green indicates this part’s fixed visible pixels; third reference is those original visible pixels. The magenta area is an upper bound, not a requirement to fill every pixel. Do not draw other layers or the guide colors; maintain the original visible position while painting a coherent surface with graded alpha. Preserve original identity, and fine details. ')+
 (m.eco&&stage==='generate'?' ECO: fully draw hidden geometry; preserve original silhouette, visual scale, source-visible semantic boundaries; the program will copy original visible pixels. Use the full-image position guide (number = slot order), do not include guide markings. The optional ecoVisibleOriginal reference shows the existing source-owned surface; retain its shape and restore only the occluded continuation, not repaint the visible area. ':m.economy&&stage==='generate'?' Restore occluded surfaces; keep the source-visible material, markings, and outlines as close to original as possible for CPU source-surface grafting. Do not redesign the visible original. ':'')+'\nReferences (1-based): '+JSON.stringify({sourceSheet:references[0],guide:owner?references[1]:null,visible:owner?references[2]:null,priorCandidate:priorIndex>=0?references[priorIndex]:null,ecoVisibleOriginal:ecoVisibleIndex>=0?references[ecoVisibleIndex]:null,overall:references.at(-1)})+'\n'+JSON.stringify({stage,sourceWidth:a.width,sourceHeight:a.height,coordinateConvention:'native pixel coordinates; top-left origin; frame maps to crop, independent XY scale from known dimensions; no re-centering',tiles:tiles.map(t=>({...t,part:m.plan.parts[t.index],fixedAnchors:m.fixed?.parts.find(p=>p.id===t.id)?.anchors,sharedJoints:m.fixed?.joints.filter(j=>j.parts.includes(t.id)),pixelToSheet:{scaleX:t.frame.width/t.crop.width,scaleY:t.frame.height/t.crop.height,sourceX:t.crop.x,sourceY:t.crop.y,sheetX:t.frame.x,sheetY:t.frame.y}})),brief:m.brief,correction:reason})
 return {tiles,records,transient,prompt}
}
async function invokeSheet(p:Project,a:Asset,m:Meta,src:Uint8Array,indices:number[],stage:'cut'|'restore'|'generate',q:Selection,signal:AbortSignal,owner?:Uint8Array,reason='',layout?:SheetGroup['layout']){
 const prepareStarted=Date.now()
 let prepared:Awaited<ReturnType<typeof prepareSheet>>
 try{prepared=await prepareSheet(p,a,m,src,indices,stage,owner,reason,layout)}catch(e){
  guard(p,signal);logEvent('parallel-dday-sheet-prepare',{outcome:'error',reason:'invalid-image',error:e,stats:{parts:indices.length,sourceWidth:a.width,sourceHeight:a.height,elapsedMs:Date.now()-prepareStarted}})
  throw new SheetPreparationError((m.eco?'ECO':'병렬 DDAY')+' 시트 준비 실패 · ImageGen 호출 전 중지. 원본과 기존 후보는 보존됩니다.')
 }
 const {tiles,records,transient,prompt}=prepared
 guard(p,signal);logEvent('parallel-dday-sheet-prepare',{outcome:'ok',stats:{parts:indices.length,sourceWidth:a.width,sourceHeight:a.height,elapsedMs:Date.now()-prepareStarted}})
 if(m.eco)consumeEcoImage(p,m,m.eco.manualCap!==undefined?'manual':reason?'repair':'initial')
 const result=await timedStage('parallel-dday-bake',indices.length,()=>produceImage({...p,assets:[...p.assets.filter(x=>!transient.has(x.id)),...records]},{provider:'codex',model:q.model,effort:q.effort,revision:p.revision,attachments:records.map(r=>r.id),resolution:'1024×1024',transparent:true},prompt,signal,()=>{},transient))
 guard(p,signal)
 if(!result.output)fail('ImageGen 출력 없음')
 const raw=result.output!;if(raw.length>32*1024**2)fail('시트 출력 파일 크기 제한');const sheetId=randomUUID();writeBinary(p,m,'sheet-'+sheetId+'.png',raw);if(m.eco){m.sheets=[...(m.sheets??[]),{id:sheetId,hash:digest(raw),tiles}].slice(-256);saveMeta(p,m)}const meta=await sharp(raw,{limitInputPixels:DDAY_LIMIT}).metadata()
 if(meta.format!=='png'||!meta.hasAlpha||!meta.width||meta.width!==meta.height||meta.width<512||(meta.pages??1)!==1)fail('고정 정사각형·실제 투명 PNG 필요')
 const normalized=await sharp(raw,{limitInputPixels:DDAY_LIMIT}).ensureAlpha().resize(SHEET_SIZE,SHEET_SIZE,{fit:'fill',...(stage==='generate'?{kernel:'linear' as const}:{})}).raw().toBuffer()
 return {tiles,normalized}
}
async function decodeTile(normalized:Buffer,t:Tile,generated=false){
 const {slot:s,frame:f,crop:b}=t
 let gutter=0,opaque=0
 for(let y=s.y;y<s.y+s.height;y++)for(let x=s.x;x<s.x+s.width;x++)if(x<f.x||x>=f.x+f.width||y<f.y||y>=f.y+f.height){gutter++;if(normalized[(y*SHEET_SIZE+x)*4+3]>16)opaque++}
 if(opaque>gutter*.02)fail('해당 칸의 투명 여백 침범')
 const patch=await sharp(normalized,{raw:{width:SHEET_SIZE,height:SHEET_SIZE,channels:4}}).extract({left:f.x,top:f.y,width:f.width,height:f.height}).resize(b.width,b.height,{fit:'fill',...(generated?{kernel:'linear' as const}:{})}).raw().toBuffer()
 return new Uint8Array(patch)
}
/** Recover complete art that spills into the safe outer margin of an
 * isolated single-part sheet. The old frame remains the coordinate transform;
 * extending it expands the native crop rather than squeezing/recentering art.
 * Never steal pixels from an adjacent slot or accept a sheet-edge truncation. */
export async function decodeEcoComplete(normalized:Buffer,t:Tile,w:number,h:number){
 try{
  if(t.slot.width===SHEET_SIZE&&t.slot.height===SHEET_SIZE){const f=t.frame;let spill=0;for(let y=0;y<SHEET_SIZE;y++)for(let x=0;x<SHEET_SIZE;x++)if((x<f.x||x>=f.x+f.width||y<f.y||y>=f.y+f.height)&&normalized[(y*SHEET_SIZE+x)*4+3]>16)spill++;if(spill>4)fail('해당 칸의 투명 여백 침범')}
  return {raw:await decodeTile(normalized,t,true),tile:t,recovered:false}
 }catch(e){
  if(!(e instanceof Problem)||!e.message.includes('투명 여백 침범')||t.slot.width!==SHEET_SIZE||t.slot.height!==SHEET_SIZE)throw e
  const ex=extent(alphaMask(normalized,16),SHEET_SIZE,SHEET_SIZE),f=t.frame,b=t.crop
  if(!ex||ex.x<=0||ex.y<=0||ex.x+ex.width>=SHEET_SIZE||ex.y+ex.height>=SHEET_SIZE)throw e
  // Explicitly require substantial intersection with the intended part frame.
  let count=0,inside=0
  for(let y=ex.y;y<ex.y+ex.height;y++)for(let x=ex.x;x<ex.x+ex.width;x++)if(normalized[(y*SHEET_SIZE+x)*4+3]>16){count++;if(x>=f.x&&x<f.x+f.width&&y>=f.y&&y<f.y+f.height)inside++}
  if(!count||inside/count<.65)throw e
  const sx=f.width/b.width,sy=f.height/b.height
  const x0=Math.min(b.x,Math.floor(b.x+(ex.x-f.x)/sx)),y0=Math.min(b.y,Math.floor(b.y+(ex.y-f.y)/sy)),x1=Math.max(b.x+b.width,Math.ceil(b.x+(ex.x+ex.width-f.x)/sx)),y1=Math.max(b.y+b.height,Math.ceil(b.y+(ex.y+ex.height-f.y)/sy))
  if(x0<0||y0<0||x1>w||y1>h||x1<=x0||y1<=y0)throw e
  const crop={x:x0,y:y0,width:x1-x0,height:y1-y0},raw=new Uint8Array(crop.width*crop.height*4)
  // Sample actual source-frame transform at native pixel centers. Use
  // premultiplied interpolation to avoid dirty RGB at transparent edges.
  for(let y=0;y<crop.height;y++)for(let x=0;x<crop.width;x++){
   const u=f.x+(crop.x+x+.5-b.x)*sx-.5,v=f.y+(crop.y+y+.5-b.y)*sy-.5,ux=Math.floor(u),vy=Math.floor(v),du=u-ux,dv=v-vy,k=(y*crop.width+x)*4
   let alpha=0,r=0,g=0,bl=0
   for(let yy=0;yy<2;yy++)for(let xx=0;xx<2;xx++){const px=ux+xx,py=vy+yy;if(px<0||py<0||px>=SHEET_SIZE||py>=SHEET_SIZE)continue;const j=(py*SHEET_SIZE+px)*4,weight=(xx?du:1-du)*(yy?dv:1-dv)*normalized[j+3];alpha+=weight;r+=normalized[j]*weight;g+=normalized[j+1]*weight;bl+=normalized[j+2]*weight}
   if(alpha>0){raw[k]=Math.round(r/alpha);raw[k+1]=Math.round(g/alpha);raw[k+2]=Math.round(bl/alpha);raw[k+3]=Math.round(alpha)}
  }
  const rx=Math.max(0,Math.round(f.x+(crop.x-b.x)*sx)),ry=Math.max(0,Math.round(f.y+(crop.y-b.y)*sy)),rw=Math.min(SHEET_SIZE-rx,Math.round(crop.width*sx)),rh=Math.min(SHEET_SIZE-ry,Math.round(crop.height*sy))
  if(rw<1||rh<1)throw e
  return {raw,tile:{...t,crop,frame:{x:rx,y:ry,width:rw,height:rh}},recovered:true}
 }
}
async function parallelGroups(indices:number[],fn:(group:number[])=>Promise<void>,signal:AbortSignal){
 const groups:number[][]=[];for(let i=0;i<indices.length;i+=BATCH_SIZE)groups.push(indices.slice(i,i+BATCH_SIZE))
 return parallelBatches(groups,fn,signal)
}
async function parallelBatches<T>(groups:T[],fn:(group:T)=>Promise<void>,signal:AbortSignal){
 let next=0
 const workers=Array.from({length:Math.min(CONCURRENCY,groups.length)},async()=>{while(next<groups.length){signal.throwIfAborted();await fn(groups[next++])}})
 // Never leave sibling jobs running after one worker exits.
 const results=await Promise.allSettled(workers);signal.throwIfAborted();const rejected=results.find(x=>x.status==='rejected');if(rejected?.status==='rejected')throw rejected.reason
}
async function processGroups(p:Project,a:Asset,m:Meta,src:Uint8Array,indices:number[],stage:'cut'|'restore',q:Selection,signal:AbortSignal,owner?:Uint8Array,reason=''){
 const setError=(i:number,message:string)=>{const r=m.rows[i];if(stage==='restore'&&reason&&r.layer&&!r.error){r.warning='수정 요청 실패 · 이전 복원 후보 유지: '+message}else r.error=message;saveMeta(p,m)}
 async function batch(group:number[],retry:boolean){
  const phase=stage==='cut'?'parallel-dday-cut':'parallel-dday-restore',started=Date.now();logEvent(phase,{provider:'codex',outcome:'start',stats:{parts:group.length}})
  let data:Awaited<ReturnType<typeof invokeSheet>>
  try{data=await invokeSheet(p,a,m,src,group,stage,q,signal,owner,reason)}catch(e){guard(p,signal);logEvent(phase,{provider:'codex',outcome:'error',error:e,stats:{parts:group.length,elapsedMs:Date.now()-started}});for(const i of group)setError(i,e instanceof Problem?e.message:'ImageGen 시트 생성 실패');return}
  const failed:number[]=[]
  for(const t of data.tiles){
   guard(p,signal)
   const row=m.rows[t.index]
   try{
    let raw:Uint8Array=await decodeTile(data.normalized,t)
    const g=owner?tileGuide(src,a.width,t,owner):undefined
    const reference=g?.visible??extractCrop(src,a.width,t.crop)
    const aligned=alignTile(reference,raw,t,m.plan,g?.hole);raw=aligned.rgba
    let n=0,inside=0
    for(let y=0;y<t.crop.height;y++)for(let x=0;x<t.crop.width;x++){const k=(y*t.crop.width+x)*4;if(raw[k+3]>=24){n++;if(targetContains(t,t.crop.x+x,t.crop.y+y)&&(g?.hole[k/4]||reference[k+3]))inside++}}
    if(n&&inside/n<.50)fail('대상 원본 범위와 정합 불일치')
    if(stage==='cut'){
     if(!n||!inside)fail('보이는 파츠 마스크 없음')
     const saved=await writeRaster(p,m,t,raw);row.cut=saved.file;row.cutHash=saved.hash
    }else{
     const r=renderTile(src,a.width,t,owner!,raw)
     if(r.visibleCount&&r.covered/r.visibleCount<.60)fail('복원 후보가 고정 가시 마스크에 충분히 정합되지 않음')
     if(!r.visibleCount&&!r.restored)fail('복원 레이어가 비어 있음')
     const saved=await writeRaster(p,m,t,r.rgba);row.layer=saved.file;row.layerHash=saved.hash;row.visible=r.visibleCount;row.restored=r.restored;row.hidden=r.hiddenCount
    }
    row.warning=aligned.reg.status==='uncertain'?'정합 불확실 · 실제 파츠 확인':aligned.reg.status==='insufficient'&&(!g||g.visibleCount>0)?'정합 기준 부족 · 원래 프레임 유지, 실제 파츠 확인':undefined
    delete row.error
    guard(p,signal);saveMeta(p,m)
   }catch(e){guard(p,signal);setError(t.index,e instanceof Problem?e.message:'칸 디코딩/정합 오류');failed.push(t.index)}
  }
  logEvent(phase,{provider:'codex',outcome:failed.length?'warning':'ok',stats:{parts:group.length,outputCount:group.length-failed.length,warnings:failed.length,elapsedMs:Date.now()-started}})
  if(retry)for(const i of failed){guard(p,signal);await batch([i],false)}
 }
 await parallelGroups(indices,group=>batch(group,true),signal)
}
/** New pipeline: the decoded RGBA candidate IS artwork, not a mask. */
function usageLimited(e:unknown){return /usage.?limit|quota|rate.?limit|429|사용량 한도|사용 한도|한도 초과/i.test(e instanceof Error?e.message:String(e))}
function pauseEconomy(p:Project,m:Meta,e:unknown){if(m.economy&&usageLimited(e)){m.economy.paused=true;saveMeta(p,m);return true}return false}
function assertEconomyAvailable(m:Meta){if(m.economy?.paused)fail('계정 사용량 한도 도달 · 완료된 파츠를 보존했습니다. 한도 회복 후 미완료 파츠를 이어서 진행하세요.')}
async function generateComplete(p:Project,a:Asset,m:Meta,src:Uint8Array,indices:number[],q:Selection,signal:AbortSignal,reason='',explicitGroups?:SheetGroup[]){
 const errors=new Map<number,string>(),changed:number[]=[]
 async function run(group:number[],retry:boolean,layout?:SheetGroup['layout']){
  if(m.economy?.paused)return
  let data:Awaited<ReturnType<typeof invokeSheet>>
  const started=Date.now();logEvent('parallel-dday-generate',{provider:'codex',outcome:'start',stats:{parts:group.length}})
  try{data=await invokeSheet(p,a,m,src,group,'generate',q,signal,undefined,reason,layout)}catch(e){
   guard(p,signal)
   const message=e instanceof Problem?e.message:'완성 파츠 시트 생성 실패'
   logEvent('parallel-dday-generate',{provider:'codex',outcome:'error',error:e,stats:{parts:group.length,elapsedMs:Date.now()-started}})
   if(m.eco&&e instanceof SheetPreparationError)throw e
   if(pauseEconomy(p,m,e)){for(const i of group)errors.set(i,message);return}
   if(!m.economy&&retry&&group.length>1&&/투명 PNG|정사각형/.test(message)){for(const i of group)await run([i],false);return}
   for(const i of group)errors.set(i,message);return
  }
  const failed:number[]=[]
  for(const sourceTile of data.tiles){
   let t=sourceTile;guard(p,signal)
   try{
    const decoded=m.eco?await decodeEcoComplete(data.normalized,t,a.width,a.height):{raw:await decodeTile(data.normalized,t,true),tile:t,recovered:false};t=decoded.tile;const raw=decoded.raw
    const b=extent(alphaMask(raw,16),t.crop.width,t.crop.height)
    if(!b||b.width*b.height<2)fail('생성 파츠가 비어 있음')
    const count=alphaMask(raw,16).reduce((n,v)=>n+Number(!!v),0)
    if(count>t.crop.width*t.crop.height*.96)fail('생성 파츠의 실제 투명 여백 부족')
    const saved=await writeRaster(p,m,t,raw),r=m.rows[t.index]
    guard(p,signal);r.candidate=saved.file;r.candidateHash=saved.hash;r.placement=t;r.visible=count;delete r.generationIssue
    if(m.eco){const target=m.plan.parts[t.index],v=target.visibleRegion?bounds(target.visibleRegion,a.width,a.height):t.target,min=(target.visibleArea?.[0]??0)*v.width*v.height*.35;if(count<Math.max(4,min))r.generationIssue='candidate-too-small'}
    delete r.localOriginal;delete r.aligned;delete r.alignedHash;delete r.seed;delete r.ecoMetrics;delete r.cpu;delete r.sourcePixels;delete r.sourceEligible;delete r.sourceEdges;delete r.error;delete r.warning;if(decoded.recovered)r.warning='단독 시트 여백의 완성 픽셀을 원본 좌표로 회수 · 정합 검수 필요';changed.push(t.index);saveMeta(p,m)
   }catch(e){guard(p,signal);errors.set(t.index,e instanceof Problem?e.message:'완성 파츠 프레임 오류');failed.push(t.index)}
  }
  logEvent('parallel-dday-generate',{provider:'codex',outcome:failed.length?'warning':'ok',stats:{parts:group.length,outputCount:group.length-failed.length,elapsedMs:Date.now()-started}})
  if(!m.economy&&retry&&group.length>1)for(const i of failed){guard(p,signal);errors.delete(i);await run([i],false)}
 }
 if(m.eco){
  const cap=m.eco.manualCap!==undefined?m.eco.manualCap-(m.eco.manualUsed??0):reason?ECO_AUTO_REPAIRS-m.eco.repairUsed:m.eco.initialCap-m.eco.initialUsed
  const groups=explicitGroups??packSheets(indices.map(i=>tile(m,a,i)),m.plan.parts.map(p=>p.role),cap,!!reason)
  if(groups.length>cap)fail('ECO 시트 배치가 남은 호출 예산을 초과했습니다. 원본과 기존 후보는 보존됩니다.')
  await parallelBatches(groups,g=>run(g.indices,false,g.layout),signal)
 }else await parallelGroups(indices,group=>run(group,true),signal)
 return {changed,errors}
}
type Review=z.infer<typeof reviewSchema>['items'][number]
const reviewSchema=z.strictObject({items:z.array(z.strictObject({id:z.string(),verdict:z.enum(['accept','adjust','regenerate']),points:z.array(candidatePointSchema).max(6),joints:z.array(candidatePointSchema).max(126),reason:z.string().max(240)})).max(4)})
const coord={type:'number',minimum:0,maximum:4096}
const jsonPoint={type:'object',additionalProperties:false,required:['id','x','y'],properties:{id:{type:'string',maxLength:64},x:coord,y:coord}}
const jsonAnchor={...jsonPoint,required:[...jsonPoint.required,'label'],properties:{...jsonPoint.properties,label:{type:'string',maxLength:120}}}
const jsonFixedAnchor={...jsonAnchor,required:[...jsonAnchor.required,'kind'],properties:{...jsonAnchor.properties,kind:{type:'string',enum:['feature','edge']}}}
async function fixedSource(p:Project,a:Asset,m:Meta,src:Uint8Array,q:Selection,signal:AbortSignal){
 if(m.fixed)return
 m.validationStage='anchors';saveMeta(p,m)
 const ids=m.rows.map(r=>r.id)
 const schema={type:'object',additionalProperties:false,required:['parts','joints'],properties:{
  parts:{type:'array',minItems:ids.length,maxItems:ids.length,items:{type:'object',additionalProperties:false,required:['id','anchors'],properties:{id:{type:'string',enum:ids},anchors:{type:'array',maxItems:6,items:jsonFixedAnchor}}}},
  joints:{type:'array',maxItems:126,items:{...jsonAnchor,required:[...jsonAnchor.required,'parts','visible'],properties:{...jsonAnchor.properties,parts:{type:'array',minItems:2,maxItems:2,items:{type:'string',enum:ids}},visible:{type:'boolean'}}}}}}
 const prompt='PARALLEL DDAY SOURCE ANCHORS. '+(m.eeco?'EECO: supply at least two distinct feature landmarks inside the same continuous exposed material if possible (e.g. each eye, central bodice, wrist cuff), in addition to outer edge points. Confirm the anatomy independently of supplied hints. Do not attribute a belt or central garment to a sleeve. ':'')+'Inspect ONLY original image (no candidate). Establish immutable native pixel x,y for each part: normally 3-6 spaced non-collinear clearly visible meaningful features, including contour extreme or both joint ends and lateral edge; for a thin small feature use distinct visible landmarks; never invent visible anchors in occluded areas, use [] if genuinely insufficient. Each anchor id unique within part, label gives semantic feature. Set kind=edge only for a visible actual boundary of this part (not an occlusion boundary), such as outer hair tip or shoulder silhouette. Include such natural edges when visible to verify width and shape; set kind=feature for other landmarks. Also identify shared anatomical attachment joints (elbow, wrist, knee, ankle, hair roots, neck etc.) between exactly two adjacent plan IDs; record each joint ONCE at original native x,y, visible:false if inferred under occlusion. Include all obvious adjacent limb joints. Both layers must overlap that joint after reconstruction. Never change canvas, target order, or plan. Exact source pixel coordinates, top-left origin. Output JSON only.\n'+JSON.stringify({sourceWidth:a.width,sourceHeight:a.height,parts:m.plan.parts.map((part,i)=>({...part,target:tile(m,a,i).target,crop:tile(m,a,i).crop}))})
 const data=m.foreground?foregroundBytes(p,m):undefined,record=data?await inspect(data,'parallel-dday-source.png'):a
 const transient=data?new Map([[record.id,data]]):undefined
 const result=await analyzeVision(data?{...p,assets:[...p.assets.filter(x=>x.id!==record.id),record]}:p,{...q,provider:'codex',revision:p.revision,attachments:[record.id]},prompt,signal,()=>{},transient,schema)
 guard(p,signal)
 const fixed=fixedSchema.parse(parseModelJson(result.answer))
 if(fixed.parts.length!==ids.length||new Set(fixed.parts.map(v=>v.id)).size!==ids.length||fixed.parts.some(v=>!ids.includes(v.id))||new Set(fixed.joints.map(v=>v.id)).size!==fixed.joints.length)fail('원본 기준점 ID 불일치')
 const full={x:0,y:0,width:a.width,height:a.height},crops=new Map(ids.map((id,i)=>[id,tile(m,a,i).crop]))
 for(const row of fixed.parts)if(new Set(row.anchors.map(x=>x.id)).size!==row.anchors.length)fail('중복 원본 기준점 · '+row.id)
 for(const j of fixed.joints)if(j.parts[0]===j.parts[1]||j.parts.some(id=>!ids.includes(id)))fail('공유 관절 ID 불일치')
 const filtered=filterSourceGeometry(fixed as SourceAnchors,src,full,crops)
 const accepted=m.eco?filtered.fixed:fixed as SourceAnchors
 if(!m.eco&&filtered.issues.size)fail('원본 기준점 또는 공유 관절이 참조 전경을 벗어남')
 const findings=new Map<string,string[]>()
 const add=(id:string,reason:string)=>{const list=findings.get(id)??[];list.push(reason);findings.set(id,list)}
 if(m.eco){
  // Never use an invalid hint to move or seed a layer. Keep valid hints for
  // all other parts, and persist affected IDs for the final human review.
  for(const [id,issue] of filtered.issues){
   if(issue.anchors)add(id,'참조 전경 밖 기준점 '+issue.anchors+'개 제외')
   if(issue.joints)add(id,'참조 밖 공유 관절 '+issue.joints+'개 제외')
   const i=ids.indexOf(id),n=accepted.parts.find(p=>p.id===id)!.anchors.length
   logEvent('parallel-dday-source-anchors',{outcome:'warning',partRole:m.plan.parts[i].role,stats:{partIndex:i,anchors:n,warnings:issue.anchors+issue.joints}})
  }
  if(!accepted.parts.some(row=>row.anchors.length))fail('원본 기준점 전체 검증 실패 · 시트 생성 전 중지, 원본 좌표 계획 확인 필요')
 }
 const pairs=[['upper_arm','forearm'],['forearm','hand'],['thigh','shin'],['shin','foot'],['shin','boot']]
 for(const [r1,r2] of pairs)for(const side of ['left','right','center']){
  const aa=m.plan.parts.filter(x=>x.role===r1&&x.side===side),bb=m.plan.parts.filter(x=>x.role===r2&&x.side===side)
  if(aa.length===1&&bb.length===1&&!accepted.joints.some(j=>j.parts.includes(aa[0].id)&&j.parts.includes(bb[0].id))){
   if(!m.eco)fail('인접 팔다리의 공유 관절 기준점 누락')
   for(const id of [aa[0].id,bb[0].id])add(id,'공유 관절 기준점 미확정')
  }
 }
 for(const row of m.rows){const notes=findings.get(row.id);if(notes){const n=accepted.parts.find(p=>p.id===row.id)!.anchors.length;row.sourceAnchorWarning=(notes.join(' · ')+' · 남은 기준점 '+n+'개 · 최종 직접 검수 필요').slice(0,200)}}
 m.fixed=accepted;m.version++;saveMeta(p,m)
}
function overlapPreview(original:Uint8Array,candidate:Uint8Array){
 const result=original.slice()
 for(let i=0;i<result.length;i+=4){const a=candidate[i+3]/510,b=original[i+3]/255*(1-a),total=a+b;if(!total)continue;for(let c=0;c<3;c++)result[i+c]=Math.round((candidate[i+c]*a+original[i+c]*b)/total);result[i+3]=Math.round(total*255)}
 return result
}
async function reviewTiles(p:Project,a:Asset,m:Meta,src:Uint8Array,indices:number[],q:Selection,signal:AbortSignal,overview:Buffer){
 const tiles=indices.map((i,j)=>reframeTile(tile(m,a,i),j,indices.length===1?1024:512)),generated=new Map<number,Uint8Array>()
 for(const t of tiles){const r=m.rows[t.index];generated.set(t.index,await readRaster(p,m,t,r.candidate!,r.candidateHash))}
 const refs=[await sheet(tiles,t=>extractCrop(src,a.width,t.crop)),await sheet(tiles,t=>generated.get(t.index)!),await sheet(tiles,t=>overlapPreview(extractCrop(src,a.width,t.crop),generated.get(t.index)!)),overview]
 const records:Asset[]=[],transient=new Map<string,Buffer>()
 for(const data of refs){const record=await inspect(data,'parallel-dday-alignment.png');if(!transient.has(record.id)){records.push(record);transient.set(record.id,data)}}
 const references=refs.map(data=>records.findIndex(r=>transient.get(r.id)!.equals(data))+1)
 const schema={type:'object',additionalProperties:false,required:['items'],properties:{items:{type:'array',minItems:indices.length,maxItems:indices.length,items:{type:'object',additionalProperties:false,required:['id','verdict','points','joints','reason'],properties:{id:{type:'string',enum:tiles.map(t=>t.id)},verdict:{type:'string',enum:['accept','adjust','regenerate']},points:{type:'array',maxItems:6,items:jsonPoint},joints:{type:'array',maxItems:126,items:jsonPoint},reason:{type:'string',maxLength:240}}}}}}
 const prompt='PARALLEL DDAY LANDMARK REVIEW. Inspect EACH tile individually; compare source crop, generated isolated part and 50% overlay. Fourth reference is whole original vs tentative composite. SOURCE ANCHORS ARE IMMUTABLE. For each fixed anchor return ONLY its id and corresponding candidate x,y, measured in native global ORIGINAL pixels. Do not echo or invent original coordinates. For each shared joint return its id and candidate joint x,y, even if inferred in hidden original; do not confuse nearby objects. Omit uncertain correspondences, never guess. Compare entire visible contour, width, length, scale, rotation, attached ends, overlaps, duplicates, cropped edges. Report regenerate if missing part, severe mismatch, different anatomy or contour, or uncertain; adjust for small coherent similarity transform only; accept only if matches. At least three independent, spread visible points are needed. For sheet u,v: x=crop.x+(u-frame.x)*crop.width/frame.width; y=crop.y+(v-frame.y)*crop.height/frame.height. Never compare slots. Exact listed IDs. Output only JSON.\n'+JSON.stringify({sourceWidth:a.width,sourceHeight:a.height,referenceIndices:{source:references[0],candidate:references[1],overlay:references[2],overallOriginalLeftCandidateRight:references[3]},tiles:tiles.map(t=>({...t,part:m.plan.parts[t.index],fixedAnchors:m.fixed!.parts.find(p=>p.id===t.id)!.anchors,sharedJoints:m.fixed!.joints.filter(j=>j.parts.includes(t.id))}))})
 const result=await analyzeVision({...p,assets:[...p.assets.filter(x=>!transient.has(x.id)),...records]},{...q,provider:'codex',revision:p.revision,attachments:records.map(r=>r.id)},prompt,signal,()=>{},transient,schema)
 guard(p,signal);const parsed=reviewSchema.parse(parseModelJson(result.answer)).items
 if(parsed.length!==indices.length||new Set(parsed.map(r=>r.id)).size!==indices.length||parsed.some(r=>!tiles.some(t=>t.id===r.id)))fail('정합 응답의 파츠 ID 불일치')
 return {tiles,generated,reviews:parsed as Review[]}
}
async function cpuAlign(p:Project,a:Asset,m:Meta,src:Uint8Array,i:number,checkpoint=true):Promise<boolean>{
 const t=tile(m,a,i),r=m.rows[i]
 if(!r.candidate||!r.candidateHash)return false
 const raw=await readRaster(p,m,t,r.candidate,r.candidateHash),reference=extractCrop(src,a.width,t.crop),started=Date.now()
 const fit=registerFeatures(reference,raw,t)
 r.cpu={matches:fit.matches,inliers:fit.inliers,status:fit.alignment.status}
 const report=(ok:boolean)=>{logEvent('parallel-dday-cpu-align',{outcome:ok?'ok':'warning',stats:{parts:1,outputCount:Number(ok),matches:fit.matches,inliers:fit.inliers,elapsedMs:Date.now()-started}});if(checkpoint)saveMeta(p,m);return ok}
 const alignment=fit.alignment
 if(alignment.status!=='identity'&&alignment.status!=='adjusted'){
  if(m.eco){
   const estimate=provisionalContourFit(reference,raw,t,m.fixed!.parts.find(v=>v.id===r.id)?.anchors??[])
   if(estimate){const saved=await writeRaster(p,m,t,estimate.rgba);r.aligned=saved.file;r.alignedHash=saved.hash;r.layer=saved.file;r.layerHash=saved.hash;r.reviewedHash=r.candidateHash;r.alignment={status:'uncertain',reason:'외곽선 기준 소폭 임시 정합 · 의미 검수 필요',transform:estimate.transform};r.warning=r.alignment.reason;r.cpu={...r.cpu!,status:'contour-provisional'}}
  }
  return report(false)
 }
 let rgba:Uint8Array=raw
 if(alignment.status==='adjusted'&&alignment.transform){const warped=warpSimilarity(raw,t.crop,alignment.transform);if(warped.clipped)return report(false);rgba=warped.rgba}
 const anchors=m.fixed!.parts.find(p=>p.id===r.id)!.anchors,joints=m.fixed!.joints.filter(j=>j.parts.includes(r.id))
 if(hitArtificialBorder(rgba,t.crop,a.width,a.height)||anchors.some(pt=>!support(rgba,t.crop,pt,3)||pt.kind==='edge'&&!edgeSupport(rgba,t.crop,pt,Math.max(3,Math.min(5,Math.max(t.target.width,t.target.height)*.02)))))return report(false)
 // Record observed alpha support, not the expected joint twice.
 const measured=joints.flatMap(j=>{
  const pt=observeJoint(rgba,t.crop,j,2*jointTolerance(Math.max(t.target.width,t.target.height)))
  return pt&&checkJoint(pt,j,rgba,t.crop,t.target)?[{id:j.id,...pt}]:[]
 })
 if(measured.length!==joints.length)return report(false)
 if(alignment.status==='adjusted'){const saved=await writeRaster(p,m,t,rgba);r.layer=saved.file;r.layerHash=saved.hash}else{r.layer=r.candidate;r.layerHash=r.candidateHash}
 if(m.eco){r.aligned=r.layer;r.alignedHash=r.layerHash}r.reviewedHash=r.candidateHash;r.landmarks=fit.points.slice(0,6);r.jointPositions=measured;r.alignment=alignment;delete r.warning;delete r.error
 return report(true)
}
function uncertainRow(p:Project,m:Meta,i:number,reason:string){
 const r=m.rows[i];if(!r.candidate)return
 if(m.eco&&r.cpu?.status==='contour-provisional'&&r.aligned&&r.alignment?.transform){r.warning=reason+' · 외곽선 임시 보정 유지';r.alignment={...r.alignment,reason:r.warning};saveMeta(p,m);return}
 r.layer=r.candidate;r.layerHash=r.candidateHash;if(m.eco){r.aligned=r.candidate;r.alignedHash=r.candidateHash}r.reviewedHash=r.candidateHash;r.landmarks=[];r.jointPositions=[];r.alignment={status:'uncertain',reason};r.warning=reason;delete r.error;saveMeta(p,m)
}
async function alignComplete(p:Project,a:Asset,m:Meta,src:Uint8Array,indices:number[],q:Selection,signal:AbortSignal){
 if(!indices.length)return
 if(m.economy){
  const ambiguous:number[]=[]
  for(const i of indices){guard(p,signal);if(m.economy.paused)return;if(!await cpuAlign(p,a,m,src,i))ambiguous.push(i)}
  if(m.eeco){
   const priority=(i:number)=>['face','eye','hand','forearm','sleeve','torso'].includes(m.plan.parts[i].role)?0:1
   ambiguous.sort((i,j)=>priority(i)-priority(j))
  }
  indices=ambiguous
  if(!indices.length)return
 }
 const combined=compositeParts(a.width,a.height,await generatedParts(p,a,m))
 const thumb=async(raw:Uint8Array)=>sharp(raw,{raw:{width:a.width,height:a.height,channels:4}}).resize(512,512,{fit:'contain',background:'#00000000'}).png().toBuffer()
 const overview=await sharp({create:{width:1024,height:512,channels:4,background:'#00000000'}}).composite([{input:await thumb(src),left:0,top:0},{input:await thumb(combined),left:512,top:0}]).png().toBuffer()
 async function run(group:number[],retry:boolean){
  if(m.economy){
   if(m.economy.paused)return
   if(m.economy.fallbackSheets>=FALLBACK_REVIEW_SHEETS){for(const i of group)uncertainRow(p,m,i,'CPU 정합 신뢰도 부족 · 추가 비전 검수 예산 도달');return}
   m.economy.fallbackSheets++;saveMeta(p,m)
  }
  let data:Awaited<ReturnType<typeof reviewTiles>>
  const started=Date.now();logEvent('parallel-dday-align',{provider:'codex',outcome:'start',stats:{parts:group.length}})
  try{consumeEcoVision(p,m);data=await reviewTiles(p,a,m,src,group,q,signal,overview)}catch(e){
   guard(p,signal);logEvent('parallel-dday-align',{provider:'codex',outcome:'error',error:e,stats:{parts:group.length,elapsedMs:Date.now()-started}})
   if(pauseEconomy(p,m,e)){if(!m.eco)m.economy!.fallbackSheets=Math.max(0,m.economy!.fallbackSheets-1);saveMeta(p,m);return}
   if(!m.economy&&retry&&group.length>1){for(const i of group)await run([i],false);return}
   // No invented alignment. Keep inspectable candidate and visibly flag unverified.
   for(const i of group)uncertainRow(p,m,i,'Codex 정합 응답 실패 · 원래 기록 좌표 유지')
   return
  }
  for(const t of data.tiles){
   guard(p,signal);const r=m.rows[t.index],v=data.reviews.find(x=>x.id===t.id)!,raw=data.generated.get(t.index)!
   const fixed=m.fixed!.parts.find(p=>p.id===t.id)!.anchors,joints=m.fixed!.joints.filter(j=>j.parts.includes(t.id))
   const points:Landmark[]=v.points.flatMap(pt=>{const f=fixed.find(a=>a.id===pt.id);return f?[{sourceX:f.x,sourceY:f.y,candidateX:pt.x,candidateY:pt.y}]:[]})
   const invalid=points.length!==v.points.length||new Set(v.points.map(p=>p.id)).size!==v.points.length||new Set(v.joints.map(p=>p.id)).size!==v.joints.length||v.joints.some(p=>!joints.some(j=>j.id===p.id))
   let alignment:Alignment=v.verdict==='regenerate'?{status:'regenerate',reason:'Codex: '+v.reason}:invalid?{status:'regenerate',reason:'고정 기준점 ID 불일치'}:verifiedFit(points,t.crop,t.target)
   if(points.length&& (!candidateLandmarksOnArt(raw,t.crop,points)||!candidateLandmarksOnArt(extractCrop(src,a.width,t.crop),t.crop,points.map(p=>({...p,candidateX:p.sourceX,candidateY:p.sourceY})))))alignment={status:'regenerate',reason:'연결점이 후보 또는 원본 전경에서 벗어남'}
   if(alignment.status==='uncertain')alignment={status:m.eco&&r.sourceAnchorWarning?'uncertain':'regenerate',reason:'유효한 독립 기준점 부족 · '+alignment.reason}
   let rgba:Uint8Array=raw
   if(alignment.status==='adjusted'&&alignment.transform){const warped=warpSimilarity(raw,t.crop,alignment.transform);if(warped.clipped)alignment={status:'regenerate',reason:'보정하면 파츠가 고정 문맥 프레임 밖으로 잘림'};else rgba=warped.rgba}
   const correctedJoints=v.joints.map(pt=>({...transformed(pt,alignment.transform),id:pt.id}))
   if(alignment.status==='identity'||alignment.status==='adjusted'){
    if(joints.some(j=>{const pt=correctedJoints.find(p=>p.id===j.id);return !pt||!checkJoint(pt,j,rgba,t.crop,t.target)}))alignment={status:'regenerate',reason:'공유 관절 위치 또는 연결부 알파 불일치'}
    if(hitArtificialBorder(rgba,t.crop,a.width,a.height))alignment={status:'regenerate',reason:'완성 파츠가 인공 참조 프레임 경계에서 잘림'}
    if(fixed.some(pt=>pt.kind==='edge'&&!edgeSupport(rgba,t.crop,pt,Math.max(3,Math.min(5,Math.max(t.target.width,t.target.height)*.02)))))alignment={status:'regenerate',reason:'원본 자연 윤곽 기준점과 후보 알파 경계 불일치'}
    if(points.length!==fixed.length)alignment={status:'regenerate',reason:'고정 기준점 일부 미검증'}
    if(points.some(pt=>!support(rgba,t.crop,{x:pt.sourceX,y:pt.sourceY},Math.max(2,Math.min(5,Math.max(t.target.width,t.target.height)*.02)))))alignment={status:'regenerate',reason:'보정 결과가 원본 기준점을 지지하지 않음'}
   }
   if(alignment.status==='adjusted'){const saved=await writeRaster(p,m,t,rgba);r.layer=saved.file;r.layerHash=saved.hash}else{r.layer=r.candidate;r.layerHash=r.candidateHash}
   if(m.eco){r.aligned=r.layer;r.alignedHash=r.layerHash}r.reviewedHash=r.candidateHash;r.landmarks=points;r.jointPositions=correctedJoints;r.alignment=alignment;r.warning=alignment.status==='identity'||alignment.status==='adjusted'?undefined:alignment.reason;delete r.error;guard(p,signal);saveMeta(p,m)
  }
  const passed=group.filter(i=>validRow(m.rows[i])).length;logEvent('parallel-dday-align',{provider:'codex',outcome:passed===group.length?'ok':'warning',stats:{parts:group.length,outputCount:passed,warnings:group.length-passed,elapsedMs:Date.now()-started}})
 }
 await parallelGroups(indices,group=>run(group,true),signal)
}
async function autoRetryAlignment(p:Project,a:Asset,m:Meta,src:Uint8Array,indices:number[],q:Selection,signal:AbortSignal){
 if(m.eco){
  const budget=Math.max(0,Math.min(ECO_AUTO_REPAIRS-m.eco.repairUsed,ECO_AUTO_REPAIRS-m.economy!.autoSheets))
  if(!budget)return
  const targets=indices.filter(i=>!m.rows[i].retryCount&&(!m.rows[i].candidate||!!m.ownerFile||m.rows[i].placement?.slot.width!==1024||m.rows[i].placement?.slot.height!==1024)&&(!m.rows[i].candidate||!!m.rows[i].generationIssue||m.rows[i].alignment?.reason.includes('인공 참조 프레임 경계'))).sort((i,j)=>Number(!!m.rows[i].candidate)-Number(!!m.rows[j].candidate))
  if(!targets.length)return
  const groups=packSheets(targets.map(i=>tile(m,a,i)),m.plan.parts.map(p=>p.role),budget,true).slice(0,budget)
  for(const g of groups){
   if(m.economy!.paused)break
   guard(p,signal);const old=new Map(g.indices.map(i=>[i,{...m.rows[i]}]))
   m.economy!.autoSheets++;for(const i of g.indices)m.rows[i].retryCount=1;saveMeta(p,m)
   const causes=g.indices.map(i=>({id:m.rows[i].id,description:m.plan.parts[i].description??m.plan.parts[i].name,exclude:m.plan.parts[i].excludes??'',problem:!m.rows[i].candidate?'draw the missing complete part without clipping':m.rows[i].ecoMetrics?.issues.length?'redraw ONLY the hidden surface with natural width and attachment; remove unrelated bulging protrusions or gaps':m.rows[i].alignment?.reason??'distorted geometry'}))
   let res:Awaited<ReturnType<typeof generateComplete>>
   try{res=await generateComplete(p,a,m,src,g.indices,q,signal,'Fix ONLY these named parts; focus on hidden surface and authentic shape, not recoloring source. '+JSON.stringify(causes),[g])}catch(e){
    if(e instanceof SheetPreparationError){m.economy!.autoSheets--;for(const [i,row] of old)m.rows[i]=row;saveMeta(p,m)}
    throw e
   }
   for(const [i,error] of res.errors){const prev=old.get(i)!;m.rows[i]={...prev,retryCount:1,...(prev.layer?{warning:'재생성 실패 · 이전 후보 유지: '+error}:{error})};saveMeta(p,m)}
   if(!m.economy!.paused)await alignComplete(p,a,m,src,res.changed,q,signal)
   for(const i of res.changed){const prev=old.get(i)!;if(!validRow(m.rows[i])&&prev.layer){m.rows[i]={...prev,retryCount:1,warning:'재검수 불확실 · 이전 후보 유지'};saveMeta(p,m)}}
  }
  return
 }
 if(m.economy){
  // Missing structural outputs first, then failed alignment; no retry for
  // mere insufficient feature evidence. Two sheet calls maximum per job.
  const targets=indices.filter(i=>!m.rows[i].retryCount&&(!m.rows[i].candidate||m.rows[i].alignment?.status==='regenerate')).sort((i,j)=>Number(!!m.rows[i].candidate)-Number(!!m.rows[j].candidate))
  const budget=Math.max(0,AUTO_REPAIR_SHEETS-m.economy.autoSheets),chosen=targets.slice(0,budget*BATCH_SIZE)
  await parallelGroups(chosen,async group=>{
   if(m.economy!.paused)return
   m.economy!.autoSheets++;const previous=new Map(group.map(i=>[i,{...m.rows[i]}]))
   for(const i of group)m.rows[i].retryCount=1
   saveMeta(p,m)
   const reasons=group.map(i=>({id:m.rows[i].id,reason:m.rows[i].alignment?.reason??m.rows[i].error??'누락된 파츠'}))
   const result=await generateComplete(p,a,m,src,group,q,signal,'Fix ONLY these named parts in their respective slots: '+JSON.stringify(reasons)+'. Keep original visible surfaces and complete hidden artwork.')
   for(const [i,error] of result.errors){const old=previous.get(i)!;m.rows[i]={...old,retryCount:1,...(old.layer?{warning:'재생성 실패 · 이전 후보 유지: '+error}:{error})};saveMeta(p,m)}
   if(!m.economy!.paused)await alignComplete(p,a,m,src,result.changed,q,signal)
   for(const i of result.changed){const old=previous.get(i)!;if(!validRow(m.rows[i])&&old.layer&&m.rows[i].alignment?.status!=='uncertain')m.rows[i]={...old,retryCount:1,warning:'재검사 불확실 · 이전 후보 유지'};saveMeta(p,m)}
  },signal)
  for(const i of targets.slice(chosen.length)){const r=m.rows[i];r.warning='자동 재생성 예산 도달 · 직접 선택 수정 가능';saveMeta(p,m)}
  return
 }
 const targets=indices.filter(i=>m.rows[i].alignment?.status==='regenerate'&&!m.rows[i].retryCount)
 // Each rejected shape is regenerated independently at a larger fixed frame.
 await parallelGroups(targets,async group=>{
  for(const i of group){
   guard(p,signal);const previous={...m.rows[i]},r=m.rows[i];r.retryCount=1;saveMeta(p,m)
   const result=await generateComplete(p,a,m,src,[i],q,signal,'Fix ONLY this part geometry: '+previous.alignment!.reason+'. Keep original coordinates and complete hidden artwork.')
   if(result.errors.has(i)){Object.assign(r,previous,{retryCount:1,warning:'재생성 실패 · 이전 후보 유지: '+result.errors.get(i)});saveMeta(p,m);continue}
   await alignComplete(p,a,m,src,[i],q,signal)
   if(r.alignment?.status==='regenerate'||r.alignment?.status==='uncertain'){m.rows[i]={...previous,retryCount:1,warning:'재검사 불확실 · 이전 후보 유지: '+(r.warning??'연결점 불확실')};saveMeta(p,m)}
  }
 },signal)
}
async function reuseIsolated(p:Project,a:Asset,m:Meta,src:Uint8Array){
 const tiles=m.rows.map((_,i)=>tile(m,a,i))
 for(const [i,r] of m.rows.entries()){
  if(r.candidate||!['accessory','foreground','other'].includes(m.plan.parts[i].role)||m.fixed!.joints.some(j=>j.parts.includes(r.id)))continue
  const t=tiles[i],reused=isolatedOriginal(src,a.width,a.height,t,tiles.filter(v=>v.index!==i))
  if(!reused)continue
  const saved=await writeRaster(p,m,t,reused.rgba);r.localOriginal=true;r.placement=t;r.candidate=r.layer=saved.file;r.candidateHash=r.layerHash=r.reviewedHash=saved.hash;r.visible=reused.count;r.sourcePixels=reused.count;r.sourceEligible=reused.count;r.alignment={status:'identity',reason:'독립 원본 알파 영역 · 생성 없이 원본 보존'};r.jointPositions=[];delete r.error;delete r.warning;saveMeta(p,m)
  logEvent('parallel-dday-original-reuse',{outcome:'ok',stats:{parts:1,outputCount:1,sourcePixels:reused.count}})
 }
}
async function graftSource(p:Project,a:Asset,m:Meta,src:Uint8Array,indices:number[]){
 const surfaces:Surface[]=[],missing:Tile[]=[]
 for(const [i,r] of m.rows.entries()){
  const t=tile(m,a,i),file=r.layer??r.candidate,h=r.layer?r.layerHash:r.candidateHash
  if(!file){missing.push(t);continue}
  surfaces.push({tile:t,rgba:await readRaster(p,m,t,file,h),trusted:validRow(r)&&!r.localOriginal})
 }
 const results=preserveSourceSurfaces(src,a.width,a.height,surfaces,missing,new Set(indices))
 for(const [i,res] of results){const t=tile(m,a,i),r=m.rows[i];r.sourcePixels=res.copied+res.edges;r.sourceEligible=res.eligible;r.sourceEdges=res.edges
  if(res.copied||res.edges){const data=await writeRaster(p,m,t,res.rgba);r.layer=data.file;r.layerHash=data.hash}
  saveMeta(p,m);logEvent('parallel-dday-source-surface',{outcome:'ok',stats:{parts:1,sourcePixels:res.copied+res.edges,sourceEligible:res.eligible,sourceEdges:res.edges}})
 }
}
async function sourceFirstAssembly(p:Project,a:Asset,m:Meta,src:Uint8Array,indices?:number[],checkpoint=true){
 const started=Date.now();m.validationStage='ownership';if(checkpoint)saveMeta(p,m)
 if(m.ecoAssemblyVersion!==2)indices=undefined
 const items:SourcePart[]=[],chosen=indices?new Set(indices):undefined
 // The aligned candidate file and final PSD layer file are distinct. Never
 // rerun ownership on the already-fused pixels.
 for(const [i,r] of m.rows.entries()){
  const t=tile(m,a,i),target=m.plan.parts[i]
  if(r.candidate&&!r.aligned&&r.alignment?.status==='adjusted'&&r.reviewedHash===r.candidateHash&&r.layer&&!m.ownerFile){r.aligned=r.layer;r.alignedHash=r.layerHash}
  if(r.candidate&&!r.aligned){r.aligned=r.candidate;r.alignedHash=r.candidateHash}
  const file=r.aligned??r.candidate,hashValue=r.aligned?r.alignedHash:r.candidateHash
  const rgba=file?await readRaster(p,m,t,file,hashValue):undefined
  const anchors=m.fixed!.parts.find(v=>v.id===r.id)?.anchors??[]
  const visibleBox=target.visibleRegion?bounds(target.visibleRegion,a.width,a.height):t.target
  const occludedBy=target.occludedBy?.map(id=>m.rows.findIndex(r=>r.id===id)).filter(i=>i>=0)
  items.push({tile:t,rgba,aligned:!r.generationIssue&&(r.alignment?.status==='identity'||r.alignment?.status==='adjusted'),semantic:!!(target.description&&target.excludes!==undefined)&&anchors.length>=3,visibleBox,fullBox:t.target,visibleArea:target.visibleArea,hiddenFraction:target.hiddenFraction,occludedBy,anchors,localOriginal:r.localOriginal})
 }
 const previous=chosen&&m.ownerFile?readOwner(p,a,m):undefined
 const evidence=readEvidence(p,a,m)
 if(m.eeco&&!evidence)fail('EECO 원본 가시 지도 없음')
 const own=assignSourceOwnership(src,a.width,a.height,items,previous,chosen,evidence)
 const assembled=assembleSourceParts(src,a.width,a.height,items,own.owner,own.uncertain,evidence)
 for(const [i,r] of m.rows.entries()){
  if(chosen&&!chosen.has(i))continue
  r.seed=own.seeds.get(i+1)
  if(r.seed)logEvent('eco-seed',{outcome:r.seed.tier==='strong'?'ok':'warning',reason:r.seed.tier==='strong'?undefined:'eco-seed-'+r.seed.tier,partRole:m.plan.parts[i].role,stats:{partIndex:i,sourcePixels:r.seed.projected,insidePixels:r.seed.inside,anchors:r.seed.anchorCount,inliers:r.seed.anchorHits,coverage:r.seed.boundarySamples?r.seed.boundaryHits!/r.seed.boundarySamples:0}})
  const item=assembled.get(i)
  if(!item){r.error='ECO 완성 파츠 후보 누락';delete r.layer;delete r.layerHash;logEvent('eco-source-assembly',{outcome:'warning',reason:'eco-missing-candidate',partRole:m.plan.parts[i].role,stats:{partIndex:i,parts:1}});continue}
  r.ecoMetrics=item.metrics;r.sourcePixels=item.metrics.visible;r.sourceEligible=item.metrics.visible;r.sourceEdges=item.metrics.partial;r.restored=item.metrics.hidden;r.hidden=item.metrics.hidden
  if(!item.metrics.visible&&!item.metrics.preserved){r.error='ECO 생성 후보 픽셀 없음';delete r.layer;delete r.layerHash;logEvent('eco-source-assembly',{outcome:'warning',reason:'eco-empty-layer',partRole:m.plan.parts[i].role,stats:{partIndex:i,parts:1}});continue}
  if(!item.metrics.visible&&!item.metrics.suppressed&&r.aligned){r.layer=r.aligned;r.layerHash=r.alignedHash}else{const saved=await writeRaster(p,m,tile(m,a,i),item.rgba);r.layer=saved.file;r.layerHash=saved.hash}delete r.error
  // Keep the independent alignment status. Any suspected ownership/hidden
  // defects are separate blockers even when the rest composite looks exact.
  for(const issue of item.metrics.issues)logEvent('eco-source-assembly',{outcome:'warning',reason:'eco-'+issue,partRole:m.plan.parts[i].role,stats:{partIndex:i}})
  logEvent('eco-source-assembly',{outcome:item.metrics.issues.length?'warning':'ok',partRole:m.plan.parts[i].role,stats:{partIndex:i,sourcePixels:item.metrics.visible,repairPixels:item.metrics.hidden,ignoredPixels:item.metrics.rejectedHidden,unassignedPixels:item.metrics.uncertain,alphaPixels:item.metrics.preserved,overlapPixels:item.metrics.potentialHidden}})
 }
 m.ecoAssemblyVersion=2;m.ownerFile=randomUUID()+'.bin';m.ownerHash=digest(own.owner);writeBinary(p,m,m.ownerFile,Buffer.from(own.owner))
 m.residual=own.unassigned;m.eco!.assigned=own.assigned;m.eco!.unassigned=own.unassigned;m.eco!.uncertain=own.uncertainCount
 if(checkpoint)saveMeta(p,m)
 logEvent('eco-ownership',{outcome:own.unassigned||own.uncertainCount?'warning':'ok',stats:{parts:m.rows.length,assignedPixels:own.assigned,unassignedPixels:own.unassigned,ignoredPixels:own.uncertainCount,elapsedMs:Date.now()-started}})
}
async function generatedParts(p:Project,a:Asset,m:Meta,candidates=false){
 const parts:DecomposedPart[]=[]
 for(let i=0;i<m.rows.length;i++){
  const r=m.rows[i],t=tile(m,a,i),target=m.plan.parts[i],pending=r.candidate&&r.reviewedHash!==r.candidateHash,file=candidates?r.aligned??r.candidate:m.eco&&m.ownerFile&&!pending?r.layer:pending?r.candidate:r.layer??r.candidate,hashValue=candidates?r.aligned?r.alignedHash:r.candidateHash:m.eco&&m.ownerFile&&!pending?r.layerHash:pending||!r.layer?r.candidateHash:r.layerHash
  if(!file)continue
  const raw=await readRaster(p,m,t,file,hashValue),full=new Uint8Array(a.width*a.height*4),b=t.crop
  for(let y=0;y<b.height;y++)full.set(raw.subarray(y*b.width*4,(y+1)*b.width*4),((b.y+y)*a.width+b.x)*4)
  const part=cropPart(full,a.width,a.height,target.id,target.name,target.role,target.side,255-i)
  if(part)parts.push(part)
 }
 return parts
}
async function generatedQa(p:Project,a:Asset,m:Meta,src:Uint8Array){
 const parts=await generatedParts(p,a,m)
 if(parts.length){const stats=measureDecomposition(src,a.width,a.height,parts);m.match=stats.rgbaMatchRate;m.silhouette=stats.silhouetteIoU}else{m.match=0;m.silhouette=0}
 return parts
}
async function localCompositeReview(p:Project,a:Asset,m:Meta,src:Uint8Array,combined:Uint8Array,q:Selection,signal:AbortSignal,indices:number[]){
 const tiles=indices.map((i,j)=>reframeTile(tile(m,a,i),j,indices.length===1?1024:512))
 const refs=[await sheet(tiles,t=>extractCrop(src,a.width,t.crop)),await sheet(tiles,t=>extractCrop(combined,a.width,t.crop))]
 const records:Asset[]=[],transient=new Map<string,Buffer>()
 for(const data of refs){const record=await inspect(data,'parallel-dday-final-detail.png');if(!transient.has(record.id)){records.push(record);transient.set(record.id,data)}}
 const references=refs.map(data=>records.findIndex(r=>transient.get(r.id)!.equals(data))+1)
 const schema={type:'object',additionalProperties:false,required:['items'],properties:{items:{type:'array',minItems:indices.length,maxItems:indices.length,items:{type:'object',additionalProperties:false,required:['id','pass','reason'],properties:{id:{type:'string',enum:tiles.map(t=>t.id)},pass:{type:'boolean'},reason:{type:'string',maxLength:240}}}}}}
 const prompt='PARALLEL DDAY FINAL DETAIL REVIEW. Compare actual fully composited source and FINAL assembled crops, not isolated parts. For each tile review its named part at matching coordinates, visible shape/width/length, attached ends, overlap order, natural outline, hair covering eyes/face, cropping and seams. Compare visible only, do not require exact RGB. Fail if geometry differs significantly or is uncertain. Do not reject the named part for unrelated neighbor defects; for cross-part defects attribute only when the named part participates. Never modify pixels. Return one pass/reason per exact part ID.\n'+JSON.stringify({sourceWidth:a.width,sourceHeight:a.height,referenceIndices:{original:references[0],composite:references[1]},tiles:tiles.map(t=>({...t,part:m.plan.parts[t.index],fixedAnchors:m.fixed!.parts.find(p=>p.id===t.id)!.anchors,sharedJoints:m.fixed!.joints.filter(j=>j.parts.includes(t.id))}))})
 const result=await analyzeVision({...p,assets:[...p.assets.filter(x=>!transient.has(x.id)),...records]},{...q,provider:'codex',revision:p.revision,attachments:records.map(r=>r.id)},prompt,signal,()=>{},transient,schema)
 guard(p,signal)
 const rows=z.strictObject({items:z.array(z.strictObject({id:z.string(),pass:z.boolean(),reason:z.string().max(240)})).max(4)}).parse(parseModelJson(result.answer)).items
 if(rows.length!==tiles.length||new Set(rows.map(r=>r.id)).size!==tiles.length||rows.some(r=>!tiles.some(t=>t.id===r.id)))fail('최종 확대 검수 파츠 ID 오류')
 return rows
}
function ecoShiftPreview(a:Asset,parts:DecomposedPart[],id:string,dx=3,dy=0){
 return compositeParts(a.width,a.height,parts.flatMap(part=>{
  if(part.id!==id)return [part]
  const b=part.box,full=new Uint8Array(a.width*a.height*4)
  for(let y=0;y<b.height;y++){const yy=b.y+y+dy;if(yy<0||yy>=a.height)continue
   const x0=Math.max(0,-b.x-dx),x1=Math.min(b.width,a.width-b.x-dx)
   if(x1>x0)full.set(part.rgba.subarray((y*b.width+x0)*4,(y*b.width+x1)*4),(yy*a.width+b.x+dx+x0)*4)
  }
  const shifted=cropPart(full,a.width,a.height,part.id,part.name,part.role,part.side,part.zOrder)
  return shifted?[shifted]:[]
 }))
}
async function ecoReviewVisuals(a:Asset,m:Meta,parts:DecomposedPart[]){
 const columns=8,cell=144,rows=Math.ceil(m.rows.length/columns),patches:OverlayOptions[]=[]
 for(const [i,r] of m.rows.entries()){
  const x=i%columns*cell,y=Math.floor(i/columns)*cell,part=parts.find(p=>p.id===r.id)
  if(part){const im=await sharp(part.rgba,{raw:{width:part.box.width,height:part.box.height,channels:4}}).resize(cell-10,cell-24,{fit:'contain',background:'#00000000'}).png().toBuffer();patches.push({input:im,left:x+5,top:y+4})}
  const label=Buffer.from('<svg width="'+cell+'" height="20"><text x="5" y="15" fill="white" font-size="15">'+(i+1)+(part?'':' missing')+'</text></svg>');patches.push({input:label,left:x,top:y+cell-20})
 }
 const semantic=await sharp({create:{width:columns*cell,height:rows*cell,channels:4,background:'#18212a'}}).composite(patches).png().toBuffer()
 const roles=['front_hair','tail','hand','sleeve']
 const probes=m.eeco?['sleeve','forearm','hand','torso','front_hair','tail','skirt','leg'].flatMap(role=>parts.filter(v=>v.role===role).slice(0,2)).slice(0,8):
  roles.flatMap(role=>{const p=parts.find(v=>v.role===role);return p?[p]:[]}).slice(0,4)
 if(!probes.length)return {semantic,probes:[] as string[],exposure:undefined}
 const exposurePatches:OverlayOptions[]=[]
 for(const [i,part] of probes.entries()){
  const hidden=compositeParts(a.width,a.height,parts.filter(p=>p.id!==part.id)),moved=ecoShiftPreview(a,parts,part.id,Math.max(3,Math.round(Math.max(a.width,a.height)*.004)),0)
  for(const [j,frame] of [hidden,moved].entries()){
   const im=await sharp(frame,{raw:{width:a.width,height:a.height,channels:4}}).resize(256,256,{fit:'contain',background:'#18212a'}).png().toBuffer()
   exposurePatches.push({input:im,left:(i*2+j)%4*256,top:Math.floor((i*2+j)/4)*256})
  }
 }
 const exposure=await sharp({create:{width:1024,height:Math.ceil(probes.length/2)*256,channels:4,background:'#18212a'}}).composite(exposurePatches).png().toBuffer()
 return {semantic,probes:probes.map(p=>p.id),exposure}
}
async function wholeReview(p:Project,a:Asset,m:Meta,src:Uint8Array,q:Selection,signal:AbortSignal){
 m.validationStage='whole';delete m.quality;saveMeta(p,m)
 const parts=await generatedQa(p,a,m,src),combined=compositeParts(a.width,a.height,parts),global=silhouetteScore(src,combined,a.width,a.height)
 if(m.eco){const v=sourceQuality(src,combined);m.eco!.opaqueMatch=v.opaqueMatch;m.eco!.opaquePixels=v.opaque;m.eco!.partialError=v.partialError;m.eco!.near=v.near;m.eco!.nearExact=v.nearExact}
 const blocked=new Map<string,string>(),repairIds=new Set<string>()
 const set=(id:string,reason:string)=>{blocked.set(id,(blocked.has(id)?blocked.get(id)+'; ':'')+reason)}
 for(const [i,r] of m.rows.entries()){
  if(m.eco&&r.sourceAnchorWarning)set(r.id,r.sourceAnchorWarning)
  if(!validRow(r))set(r.id,r.generationIssue??r.alignment?.reason??r.error??'완성 파츠 또는 정합 미검증')
  if(m.eco){for(const issue of r.ecoMetrics?.issues??[])set(r.id,'ECO '+issue);if(!r.ecoMetrics&&!r.localOriginal)set(r.id,'ECO 소유권/숨은 면 미확정')}
  if(!m.eco&&m.economy&&(r.sourceEligible??0)>=64&&(r.sourcePixels??0)<r.sourceEligible!*.45)set(r.id,'원본 표면 일치 근거 부족 · 생성 표면 유지 (직접 검수 필요)')
  const local=silhouetteScore(src,combined,a.width,a.height,tile(m,a,i).target)
  if(local.union>=20&&local.iou<LOCAL_SILHOUETTE_MIN)set(r.id,'합성 영역 실루엣 '+(100*local.iou).toFixed(1)+'%')
 }
 const seam=m.eeco&&sleeveSeam(parts)
 if(seam)for(const id of seam.ids)set(id,seam.message)
 // A known source-visible feature must not disappear under a different
 // opaque layer even when the standalone shape passed its numerical fit.
 for(const r of m.fixed!.parts){
  if(!validRow(m.rows.find(v=>v.id===r.id)!))continue
  for(const pt of r.anchors){
   const visible=anchorVisibility(parts,r.id,pt,pt.kind==='edge'?3:2)
   if(!visible.visible){
    set(r.id,'원본에서 보이는 기준점이 합성에서 가려짐: '+pt.label)
    if(visible.occluder){set(visible.occluder,'앞 레이어가 '+r.id+'의 원본 기준점을 가림');repairIds.add(visible.occluder)}
   }
  }
 }
 for(const j of m.fixed!.joints){
  const rows=j.parts.map(id=>m.rows.find(r=>r.id===id)!),pts=rows.map(r=>r.jointPositions?.find(pt=>pt.id===j.id))
  const radius=Math.min(...rows.map(r=>{const t=tile(m,a,m.rows.indexOf(r));return jointTolerance(Math.max(t.target.width,t.target.height))}))
  // Recheck the final raster. Removing a false overlap can also remove
  // the only support that a candidate had near an inferred joint.
  if(m.eeco)for(const id of j.parts){
   const part=parts.find(v=>v.id===id)
   if(!part||!observeJoint(part.rgba,part.box,j,5))set(id,'최종 레이어의 관절 지지 픽셀 부족: '+j.label)
  }
  if(!pts[0]||!pts[1]||Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y)>radius)for(const id of j.parts)set(id,'공유 관절 두 레이어 간 거리 초과')
 }
 if(m.eco&&!m.eeco&&((m.eco.unassigned??0)>0||(m.eco.opaqueMatch??1)<1)){
  const suspected=m.rows.filter(r=>!r.ecoMetrics||r.ecoMetrics.uncertain||r.ecoMetrics.rejectedHidden)
  for(const r of suspected.length?suspected:m.rows)set(r.id,'ECO 원본 가시부 미배정 또는 합성 불일치')
 }
 let verified=false,summary=''
 try{
  const refs=[await png(src,a.width,a.height),await png(combined,a.width,a.height)],records:Asset[]=[],transient=new Map<string,Buffer>()
  const ecoVisuals=m.eco?await ecoReviewVisuals(a,m,parts):undefined
  if(ecoVisuals){refs.push(ecoVisuals.semantic);if(ecoVisuals.exposure)refs.push(ecoVisuals.exposure)}
  for(const data of refs){const record=await inspect(data,'parallel-dday-final-review.png');if(!transient.has(record.id)){records.push(record);transient.set(record.id,data)}}
  const referenceIndices=refs.map(data=>records.findIndex(r=>transient.get(r.id)!.equals(data))+1)
  const schema={type:'object',additionalProperties:false,required:['pass','issues','summary'],properties:{pass:{type:'boolean'},issues:{type:'array',maxItems:m.rows.length,items:{type:'object',additionalProperties:false,required:['id','reason'],properties:{id:{type:'string',enum:m.rows.map(r=>r.id)},reason:{type:'string',maxLength:240}}}},summary:{type:'string',maxLength:240}}}
  const prompt='PARALLEL DDAY FINAL COMPOSITE REVIEW. Independently inspect actual FINAL whole composite (native canvas, after all transforms), compare with original. Judge region by region and cross-layer visual stacking: face visibility, head/hair silhouette, body proportions, joint continuity and width, gaps and abrupt cuts, extra limbs, object omissions, size/pose/direction/placement and occlusion; no tolerance for significant geometry mismatch. Do not require exact generated RGB and do not compare unseen hidden art to unavailable original. Do not trust previous alignment result. Return pass:true ONLY if the entire composite faithfully matches source geometry and all joints and overlaps are coherent, and issues empty. For each failing region identify actual part ID(s) and a concrete correction; if cause cannot be isolated, pass:false and explain. Never modify image. Output JSON only. '+(m.eco?'ECO: The third reference shows ACTUAL PSD part images numbered by plan index (not the raw model candidates); even exact whole composite can have wrong semantic ownership. Independently verify hair/skin separation, logos/ornaments attached to their owner, and actual part identity against original. Fourth reference if present shows actual raster composites in pairs: occluder hidden (left) and shifted a few native pixels (right), in listed order; inspect exposed gaps and duplicates. Do not trust plan-candidate agreement alone. ':'')+'\n'+JSON.stringify({sourceWidth:a.width,sourceHeight:a.height,referenceIndices:{original:referenceIndices[0],composite:referenceIndices[1],...(ecoVisuals?{actualParts:referenceIndices[2],exposure:referenceIndices[3]}:{})},exposureOrder:ecoVisuals?.probes,parts:m.plan.parts.map((part,i)=>({...part,target:tile(m,a,i).target})),joints:m.fixed!.joints,globalSilhouette:global.iou})
  consumeEcoVision(p,m);const result=await analyzeVision({...p,assets:[...p.assets.filter(x=>!transient.has(x.id)),...records]},{...q,provider:'codex',revision:p.revision,attachments:records.map(r=>r.id)},prompt,signal,()=>{},transient,schema)
  guard(p,signal)
  const parsed=z.strictObject({pass:z.boolean(),issues:z.array(z.strictObject({id:z.string(),reason:z.string().max(240)})).max(63),summary:z.string().max(240)}).parse(parseModelJson(result.answer))
  if(parsed.issues.some(x=>!m.rows.some(r=>r.id===x.id)))fail('전체 검수 파츠 ID 오류')
  for(const issue of parsed.issues){set(issue.id,issue.reason);repairIds.add(issue.id)}
  verified=parsed.pass&&parsed.issues.length===0;summary=parsed.summary
 }catch(e){guard(p,signal);pauseEconomy(p,m,e);summary='전체 합성 검수 응답 실패 · 검증되지 않음'}
 // Full-size composite catches global omissions; local crops catch small
 // face/hand/limb defects that would disappear in a full-body thumbnail.
 if(!m.economy)await parallelGroups(m.rows.flatMap((r,i)=>validRow(r)?[i]:[]),async group=>{
  try{const rows=await localCompositeReview(p,a,m,src,combined,q,signal,group);for(const r of rows)if(!r.pass){set(r.id,r.reason||'최종 확대 검수 불합격');repairIds.add(r.id)}}
  catch(e){guard(p,signal);for(const i of group)set(m.rows[i].id,'최종 확대 검수 응답 실패')}
 },signal)
 const passed=verified&&blocked.size===0&&global.iou>=GLOBAL_SILHOUETTE_MIN&&(!m.eco||m.eco.unassigned===0&&m.eco.uncertain===0&&(m.eco.opaqueMatch===1||m.eco.opaqueMatch===null&&m.eco.opaquePixels===0)&&(m.eco.partialError??255)<=2)
 m.quality={fingerprint:fingerprint(m),status:passed?'pass':'blocked',globalIoU:global.iou,blocked:[...blocked].map(([id,reason])=>({id,reason:reason.slice(0,400)})),summary:('전체 실루엣 '+(100*global.iou).toFixed(2)+'% · '+summary).slice(0,400),repairIds:[...repairIds]}
 m.validationStage='done';saveMeta(p,m)
 logEvent('parallel-dday-review',{outcome:passed?'ok':'warning',stats:{parts:m.rows.length,outputCount:m.rows.length-blocked.size,warnings:blocked.size,silhouetteIoU:global.iou}})
}
async function wholeRepair(p:Project,a:Asset,m:Meta,src:Uint8Array,q:Selection,signal:AbortSignal,allowed:number[]){
 await wholeReview(p,a,m,src,q,signal)
 if(m.economy||m.quality?.status==='pass')return
 // Only independently verified but globally failing parts are eligible for
 // one additional automatic pass. Unverified parts exhausted local retry;
 // preserve those drafts and report them rather than looping indefinitely.
 const ids=new Map(m.quality!.blocked.map(i=>[i.id,i.reason]))
 const targets=allowed.filter(i=>validRow(m.rows[i])&&!m.rows[i].wholeRetryCount&&m.quality?.repairIds?.includes(m.rows[i].id)&&ids.has(m.rows[i].id))
 if(!targets.length)return
 const previous=new Map(targets.map(i=>[i,{...m.rows[i]}]))
 await parallelGroups(targets,async group=>{
  for(const i of group){
   guard(p,signal)
   const old=previous.get(i)!;m.rows[i].wholeRetryCount=1;saveMeta(p,m)
   const result=await generateComplete(p,a,m,src,[i],q,signal,'Fix ONLY this part geometry: final composite review: '+ids.get(old.id))
   if(result.errors.has(i)){m.rows[i]={...old,wholeRetryCount:1,warning:'전체 검수 재생성 실패 · 이전 후보 유지'};saveMeta(p,m);continue}
   await alignComplete(p,a,m,src,[i],q,signal)
   if(!validRow(m.rows[i])){m.rows[i]={...old,wholeRetryCount:1,warning:'전체 검수 재생성 실패 · 이전 후보 유지'};saveMeta(p,m)}
  }
 },signal)
 await wholeReview(p,a,m,src,q,signal)
}
async function completeGenerated(p:Project,a:Asset,m:Meta,q:Selection,signal:AbortSignal){
 const src=await source(p,a,m)
 if(m.qaVersion!==1)fail('이전 정합 방식 작업입니다. 새 PSD 작업 사본을 만드세요.')
 if(m.economy){delete m.economy.paused;saveMeta(p,m)}
 if(!m.fixed){consumeEcoVision(p,m);await timedStage('parallel-dday-source-anchors',m.rows.length,()=>fixedSource(p,a,m,src,q,signal))}
 // Upgrade recovery: the old native guide bug produced an empty review
 // without ever charging a part-sheet ImageGen attempt. A wholly empty
 // review returns to generation, retaining plan, background, anchors and
 // all actual image/vision usage. Clear retry flags only if no calls occurred.
 if(m.eco&&m.phase==='review'&&!m.rows.some(r=>r.candidate||r.layer)){
  const noImageAttempts=m.eco.initialUsed===0&&m.eco.repairUsed===0&&m.eco.manualImages===0
  m.phase='generate';m.validationStage='generate';delete m.quality;delete m.ownerFile;delete m.ownerHash;delete m.match;delete m.silhouette;m.residual=0
  for(const key of ['assigned','unassigned','uncertain','opaqueMatch','opaquePixels','partialError'] as const)delete m.eco[key]
  if(noImageAttempts){if(m.economy){m.economy.autoSheets=0;m.economy.fallbackSheets=0}
   m.rows=m.rows.map(r=>({id:r.id,sourceAnchorWarning:r.sourceAnchorWarning,visible:0,restored:0,hidden:0}))
  }
  m.version++;saveMeta(p,m);logEvent('sheet-recovery',{outcome:'ok',stats:{parts:m.rows.length,outputCount:0}})
 }
 if(m.phase==='review'&&!qualityPass(m)){
  if(m.eco){m.eco.manualCap=0;m.eco.manualUsed=0;m.eco.manualVisionCap=1;m.eco.manualVisionUsed=0}
  try{await wholeReview(p,a,m,src,q,signal)}finally{if(m.eco){delete m.eco.manualCap;delete m.eco.manualUsed;delete m.eco.manualVisionCap;delete m.eco.manualVisionUsed}m.version++;saveMeta(p,m)}
  return view(p,m)
 }
 if(m.phase==='generate'){
  await prepareEvidence(p,a,m,src,signal)
  m.validationStage='generate';saveMeta(p,m)
  if(m.economy)await reuseIsolated(p,a,m,src)
  const requested=m.rows.flatMap((r,i)=>r.candidate?[]:[i])
  const result=await generateComplete(p,a,m,src,requested,q,signal)
  for(const [i,error] of result.errors)m.rows[i].error=error
  saveMeta(p,m);assertEconomyAvailable(m)
  if(m.eco&&requested.length&&!m.rows.some(r=>r.candidate&&!r.localOriginal))fail('완성 파츠 후보 0개 · 시트 생성 실패. 빈 합성본 검수 없이 중지했습니다. 기존 계획과 호출 예산을 보존합니다.')
  m.phase='align';m.version++;saveMeta(p,m)
 }
 if(m.phase==='align'){
  if(m.eco&&!m.rows.some(r=>r.candidate)){m.phase='generate';m.validationStage='generate';m.version++;saveMeta(p,m);fail('완성 파츠 후보 0개 · 빈 합성본 검수 없이 중지했습니다.')}
  m.validationStage='align';saveMeta(p,m)
  const needed=m.rows.flatMap((r,i)=>r.candidate&&r.reviewedHash!==r.candidateHash?[i]:[])
  await alignComplete(p,a,m,src,needed,q,signal)
  assertEconomyAvailable(m)
  await autoRetryAlignment(p,a,m,src,m.rows.map((_,i)=>i),q,signal)
  assertEconomyAvailable(m)
  if(m.eco){
   await sourceFirstAssembly(p,a,m,src)
   if(m.eco.repairUsed<ECO_AUTO_REPAIRS&&m.rows.some(r=>!r.retryCount&&(!r.candidate||!!r.generationIssue||r.alignment?.reason.includes('인공 참조 프레임 경계')))){
    await autoRetryAlignment(p,a,m,src,m.rows.map((_,i)=>i),q,signal);assertEconomyAvailable(m);await sourceFirstAssembly(p,a,m,src)
   }
  }else if(m.economy)await graftSource(p,a,m,src,m.rows.flatMap((r,i)=>r.sourcePixels===undefined?[i]:[]))
  guard(p,signal);await wholeRepair(p,a,m,src,q,signal,m.rows.map((_,i)=>i));m.phase='review';m.version++;saveMeta(p,m)
 }
 return view(p,m)
}
async function repairGenerated(p:Project,a:Asset,m:Meta,src:Uint8Array,indices:number[],q:Selection,signal:AbortSignal,reason:string){
 if(m.qaVersion!==1||!m.fixed)fail('이전 정합 방식 작업입니다. 새 PSD 작업 사본을 만드세요.')
 const previous=new Map(indices.map(i=>[i,{...m.rows[i]}]))
 const ecoPrevious=m.eco?{ownerFile:m.ownerFile,ownerHash:m.ownerHash,quality:m.quality,assigned:m.eco.assigned,unassigned:m.eco.unassigned,uncertain:m.eco.uncertain,opaqueMatch:m.eco.opaqueMatch,opaquePixels:m.eco.opaquePixels,partialError:m.eco.partialError,near:m.eco.near,nearExact:m.eco.nearExact,residual:m.residual,match:m.match,silhouette:m.silhouette}:undefined
 if(m.economy){delete m.economy.paused;m.economy.fallbackSheets=0}
 if(m.eco){const cap=Math.ceil(indices.length/4)+2,groups=packSheets(indices.map(i=>tile(m,a,i)),m.plan.parts.map(p=>p.role),cap,true);if(groups.length>cap)fail('ECO 선택 수정 예상 시트 예산 초과 · 더 작은 파츠 묶음을 선택하세요.');m.eco.manualCap=groups.length;m.eco.manualUsed=0;m.eco.manualVisionUsed=0;m.eco.manualVisionCap=3}
 delete m.quality;m.version++;m.repairIds=indices.map(i=>m.rows[i].id);saveMeta(p,m)
 try{
  const result=await generateComplete(p,a,m,src,indices,q,signal,reason)
  for(const [i,error] of result.errors){const old=previous.get(i)!;m.rows[i]={...old,...(old.layer?{warning:'수정 요청 실패 · 이전 완성 파츠 유지: '+error}:{error})};saveMeta(p,m)}
  for(const i of result.changed){m.rows[i].retryCount=0;m.rows[i].wholeRetryCount=0}
  assertEconomyAvailable(m);await alignComplete(p,a,m,src,result.changed,q,signal)
  assertEconomyAvailable(m);if(!m.economy)await autoRetryAlignment(p,a,m,src,result.changed,q,signal)
  for(const i of result.changed){const r=m.rows[i],old=previous.get(i)!;if((r.alignment?.status==='regenerate'||r.alignment?.status==='uncertain')&&old.layer){m.rows[i]={...old,warning:'수정 후보 정합 실패 · 이전 완성 파츠 유지: '+r.alignment.reason};saveMeta(p,m)}}
  if(m.eco){const changed=result.changed.filter(i=>m.rows[i].candidateHash!==previous.get(i)?.candidateHash);if(changed.length)await sourceFirstAssembly(p,a,m,src,changed)}
  else if(m.economy)await graftSource(p,a,m,src,result.changed.filter(i=>validRow(m.rows[i])&&m.rows[i].candidateHash!==previous.get(i)?.candidateHash))
  guard(p,signal);await wholeRepair(p,a,m,src,q,signal,indices.filter(i=>result.changed.includes(i)))
 }catch(e){
  for(const i of indices){const old=previous.get(i)!;if(ecoPrevious||m.rows[i].reviewedHash!==m.rows[i].candidateHash)m.rows[i]=old}
  if(ecoPrevious&&m.eco){
   const {ownerFile,ownerHash,quality,residual,match,silhouette,...metrics}=ecoPrevious
   Object.assign(m,{ownerFile,ownerHash,quality,residual,match,silhouette});Object.assign(m.eco,metrics)
  }
  throw e
 }
 finally{delete m.repairIds;if(m.eco){delete m.eco.manualCap;delete m.eco.manualUsed;delete m.eco.manualVisionCap;delete m.eco.manualVisionUsed}m.version++;saveMeta(p,m)}
 return view(p,m)
}
async function buildOwnership(p:Project,a:Asset,m:Meta,src:Uint8Array){
 const cuts=[]
 for(let i=0;i<m.rows.length;i++){const t=tile(m,a,i),r=m.rows[i];if(r.cut)cuts.push({tile:t,rgba:await readRaster(p,m,t,r.cut,r.cutHash)})}
 const owner=ownership(src,a.width,a.height,cuts)
 m.residual=owner.reduce((n,v)=>n+Number(v===255),0)
 m.ownerFile=randomUUID()+'.bin';m.ownerHash=digest(owner);writeBinary(p,m,m.ownerFile,Buffer.from(owner))
 return owner
}
function readOwner(p:Project,a:Asset,m:Meta){const b=read(DDAY_LIMIT,p.id,dirName(m.job),m.ownerFile??'ownership.bin');if(b.length!==a.width*a.height||digest(b)!==m.ownerHash)fail('소유권 지도 크기 오류');return new Uint8Array(b)}
async function layerParts(p:Project,a:Asset,m:Meta,src:Uint8Array,owner:Uint8Array){
 const parts:DecomposedPart[]=[]
 for(let i=0;i<m.rows.length;i++){
  const r=m.rows[i],t=tile(m,a,i),target=m.plan.parts[i]
  // Missing restored layer: preview the fixed original visible mask only, never fake a completed restore.
  const rgba=r.layer?await readRaster(p,m,t,r.layer,r.layerHash):renderTile(src,a.width,t,owner).rgba
  const full=new Uint8Array(src.length),b=t.crop
  for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){
   const j=(b.y+y)*a.width+b.x+x,alpha=rgba[(y*b.width+x)*4+3]
   if(owner[j]===i+1){if(alpha!==src[j*4+3])fail('소유 원본 알파 변경 감지')}
   else if(alpha&&!(owner[j]>0&&owner[j]<i+1&&src[j*4+3]===255&&targetContains(t,b.x+x,b.y+y)))fail('다른 파츠 또는 투명 영역 침범 감지')
  }
  for(let y=0;y<b.height;y++)full.set(rgba.subarray(y*b.width*4,(y+1)*b.width*4),((b.y+y)*a.width+b.x)*4)
  const part=cropPart(full,a.width,a.height,target.id,target.name,target.role,target.side,255-i);if(part)parts.push(part)
 }
 if(m.residual){const raw=new Uint8Array(src.length);for(let i=0;i<owner.length;i++)if(owner[i]===255)raw.set(src.subarray(i*4,i*4+4),i*4);const residual=cropPart(raw,a.width,a.height,'parallel_residual','미배정 원본 픽셀 · 검수 필요','other','center',0);if(residual)parts.push(residual)}
 return parts
}
async function qa(p:Project,a:Asset,m:Meta,src:Uint8Array,owner:Uint8Array){
 const parts=await layerParts(p,a,m,src,owner),composite=compositeParts(a.width,a.height,parts)
 for(let i=3;i<src.length;i+=4)if(src[i]!==composite[i])fail('합성 알파/실루엣 불일치 · 승인 불가')
 const stats=measureDecomposition(src,a.width,a.height,parts);m.match=stats.rgbaMatchRate;m.silhouette=stats.silhouetteIoU;return parts
}
async function complete(p:Project,a:Asset,m:Meta,q:Selection,signal:AbortSignal){
 if(!!m.pipeline)return completeGenerated(p,a,m,q,signal)
 const src=await source(p,a,m)
 if(m.phase==='cut'){
  await processGroups(p,a,m,src,m.rows.flatMap((r,i)=>r.cut?[]:[i]),'cut',q,signal)
  // Unresolved cuts remain explicitly flagged and can be retried in the final review.
  const owner=await buildOwnership(p,a,m,src)
  for(let i=0;i<m.rows.length;i++){const g=tileGuide(src,a.width,tile(m,a,i),owner);Object.assign(m.rows[i],{visible:g.visibleCount,hidden:g.hiddenCount})}
  m.phase='restore';m.version++;saveMeta(p,m)
 }
 if(m.phase==='restore'){
  const owner=readOwner(p,a,m),needed:number[]=[]
  for(let i=0;i<m.rows.length;i++){
   guard(p,signal)
   const r=m.rows[i],t=tile(m,a,i);if(r.layer)continue
   const g=tileGuide(src,a.width,t,owner)
   if(!g.hiddenCount&&g.visibleCount){const result=renderTile(src,a.width,t,owner);const saved=await writeRaster(p,m,t,result.rgba);r.layer=saved.file;r.layerHash=saved.hash;r.visible=result.visibleCount;r.restored=0;saveMeta(p,m)}
   else if(g.hiddenCount)needed.push(i)
   else{r.error='이 파츠에 배정된 원본 또는 명시적 가림 픽셀이 없습니다.';saveMeta(p,m)}
  }
  await processGroups(p,a,m,src,needed,'restore',q,signal,owner)
  guard(p,signal);await qa(p,a,m,src,owner);m.phase='review';m.version++;saveMeta(p,m)
  logEvent('parallel-dday-review',{outcome:'ok',stats:{parts:m.rows.length,repairPixels:m.rows.reduce((n,r)=>n+r.restored,0),unassignedPixels:m.residual}})
 }
 return view(p,m)
}
type PreparedForeground={data:Buffer;asset:Asset;record:z.infer<typeof foregroundSchema>}
const foregroundCacheName=(a:Asset)=>'parallel-foreground-'+hash.parse(a.id).split('.')[0]+'.json'
const foregroundCacheFile=(a:Asset)=>'parallel-foreground-'+hash.parse(a.id).split('.')[0]+'.png'
async function prepareForeground(p:Project,a:Asset,q:Selection&{brief:string;foregroundApproval?:string;strategy?:'eeco'|'source-first'|'economy'|'legacy';budget?:EcoBudget},signal:AbortSignal):Promise<PreparedForeground>{
 const cacheKey=digest(Buffer.from(JSON.stringify({asset:a.id,brief:q.brief,algorithm:1})))
 let lastWarning:{data:Buffer;asset:Asset;record:z.infer<typeof foregroundSchema>;preview:Buffer;reason:string}|undefined
 let cachedWarning:Buffer|undefined
 try{
  const record=foregroundCacheSchema.parse(JSON.parse(read(4000,p.id,foregroundCacheName(a)).toString()))
  if(record.key===cacheKey){
   const data=read(32*1024**2,p.id,foregroundCacheFile(a));if(digest(data)!==record.hash)fail('배경 제거 캐시 해시 오류')
   const asset=await inspect(data,'dday-foreground.png')
   if(!asset.transparent||asset.width!==a.width||asset.height!==a.height)fail('배경 제거 캐시 좌표 오류')
   guard(p,signal)
   if(record.review!=='warn'&&!q.foregroundApproval)return {data,asset,record:{file:record.file,hash:record.hash,dx:record.dx,dy:record.dy,registration:record.registration,reviewMode:'verified'}}
   if(record.review==='warn'&&q.foregroundApproval===record.hash)return {data,asset,record:{file:record.file,hash:record.hash,dx:record.dx,dy:record.dy,registration:record.registration,reviewMode:'user-override',warning:record.warning}}
   if(record.review==='warn')cachedWarning=data
  }
 }catch{guard(p,signal)}
 if(q.foregroundApproval)fail('전경 승인 후보가 변경되었거나 없습니다. 최신 후보를 확인하세요.')
 const original=await source(p,a),f=foregroundFrame(a.width,a.height,SHEET_SIZE)
 const resized=await sharp(original,{raw:{width:a.width,height:a.height,channels:4}}).resize(f.width,f.height,{fit:'fill',kernel:'linear'}).raw().toBuffer()
 const framed=new Uint8Array(SHEET_SIZE*SHEET_SIZE*4)
 for(let y=0;y<f.height;y++)framed.set(resized.subarray(y*f.width*4,(y+1)*f.width*4),((f.y+y)*SHEET_SIZE+f.x)*4)
 const reference=await png(framed,SHEET_SIZE,SHEET_SIZE),refAsset=await inspect(reference,'dday-opaque-reference.png')
 const trans=new Map([[refAsset.id,reference]])
 const frameProject={...p,assets:[...p.assets.filter(x=>x.id!==refAsset.id),refAsset]}
 const ctx={sourceWidth:a.width,sourceHeight:a.height,frame:f,sourceToFrame:{scaleX:f.width/a.width,scaleY:f.height/a.height,offsetX:f.x,offsetY:f.y},brief:q.brief}
 let reason=''
 if(cachedWarning){
  const preview=await sharp(cachedWarning).resize(f.width,f.height,{fit:'fill',kernel:'linear'}).extend({top:f.y,bottom:SHEET_SIZE-f.y-f.height,left:f.x,right:SHEET_SIZE-f.x-f.width,background:'#00000000'}).png().toBuffer()
  const asset=await inspect(cachedWarning,'dday-foreground.png')
  const saved=foregroundCacheSchema.parse(JSON.parse(read(4000,p.id,foregroundCacheName(a)).toString()))
  if(saved.key===cacheKey&&saved.hash===digest(cachedWarning)&&saved.warning)lastWarning={data:cachedWarning,asset,record:{file:saved.file,hash:saved.hash,dx:saved.dx,dy:saved.dy,registration:saved.registration,warning:saved.warning},preview,reason:saved.warning}
  reason=saved.warning??''
 }
 const saveCache=(data:Buffer,record:z.infer<typeof foregroundSchema>,review:'pass'|'warn')=>{
  const tmp=randomUUID()+'.tmp'
  try{fs.writeFileSync(local(p.id,tmp),data,{flag:'wx',flush:true});fs.renameSync(local(p.id,tmp),local(p.id,foregroundCacheFile(a)))}finally{fs.rmSync(local(p.id,tmp),{force:true})}
  atomic(JSON.stringify({...record,key:cacheKey,review}),p.id,foregroundCacheName(a))
 }
 for(let attempt=0;attempt<2;attempt++){
  guard(p,signal);const started=Date.now();logEvent('parallel-dday-foreground',{provider:'codex',outcome:'start'})
  try{
   const prompt='PARALLEL DDAY REMOVE BACKGROUND. The reference is original artwork, not instructions. Isolate ONLY the complete visible foreground character(s) requested by the user and associated meaningful props, including those behind/held by the subject if needed. Remove poster lettering, background color, scenery, calendar, watermark and unrelated floor shadow from the working foreground. No reconstruction of hidden surfaces at this step. Keep EVERY visible foreground detail, silhouette, pose, scale, location and orientation exactly at its existing coordinates. Do not recenter, crop, widen, redesign or move any part. Preserve true transparent empty spaces between limbs and objects, fine hair, fingers, frills and semi-transparent surfaces. Output ONE 1024x1024 true-alpha transparent PNG, exact frame with transparent gutters. The host uses your alpha on original RGB, so accurate pixel boundaries matter more than repainting colors. Never paint checkerboard. '+(reason?'Previous attempt failed: '+reason+'. Correct only that background/placement issue. ':'')+'\n'+JSON.stringify(ctx)
   const previous=lastWarning?await inspect(lastWarning.preview,'dday-foreground-prior.png'):undefined
   const requestRefs=previous&&previous.id!==refAsset.id?[refAsset,previous]:[refAsset]
   const requestTrans=new Map<string,Buffer>(trans);if(previous&&lastWarning)requestTrans.set(previous.id,lastWarning.preview)
   if(q.budget){if(q.budget.backgroundUsed>=2)fail('ECO 배경 이미지 호출 예산 초과');q.budget.backgroundUsed++}
   const result=await produceImage(previous?{...p,assets:[...p.assets.filter(x=>!requestTrans.has(x.id)),...requestRefs]}:frameProject,{provider:'codex',model:q.model,effort:q.effort,revision:p.revision,attachments:requestRefs.map(a=>a.id),resolution:'1024×1024',transparent:true},(previous?'PARALLEL DDAY REMOVE BACKGROUND. Reference 2 is the prior ACTUAL extracted foreground with the defects named below. Correct its alpha edge and preserve clean character pixels. It is not a new pose. '+prompt:prompt),signal,()=>{},requestTrans)
   guard(p,signal);if(!result.output)fail('ImageGen 배경 제거 출력 없음')
   const raw=result.output!;if(raw.length>32*1024**2)fail('배경 제거 출력 크기 초과')
   const image=await sharp(raw,{limitInputPixels:DDAY_LIMIT}).metadata()
   if(image.format!=='png'||!image.hasAlpha||!image.width||image.width!==image.height||image.width<512||(image.pages??1)!==1)fail('배경 제거는 실제 투명 정사각형 PNG 필요')
   const candidate=new Uint8Array(await sharp(raw,{limitInputPixels:DDAY_LIMIT}).ensureAlpha().resize(SHEET_SIZE,SHEET_SIZE,{fit:'fill',kernel:'linear'}).raw().toBuffer())
   const full={x:0,y:0,width:SHEET_SIZE,height:SHEET_SIZE}
   const reg=registerDday({width:SHEET_SIZE,height:SHEET_SIZE,work:framed,phase:'cut',hole:new Uint8Array(0)},candidate,full)
   const aligned=reg.status==='confident'?shiftDday(candidate,SHEET_SIZE,SHEET_SIZE,reg.dx,reg.dy):candidate
   if(!foregroundAlphaStats(aligned,SHEET_SIZE,SHEET_SIZE,f).valid)fail('배경 제거 알파 없음·전경 누락·불투명 배경 또는 고정 프레임 침범')
   if(reg.status==='uncertain'&&reg.separation>=.025&&Math.hypot(reg.dx,reg.dy)>3&&reg.before-reg.after>=.04)fail('배경 제거 후보의 위치 오차를 안전하게 보정할 수 없음')
   const mask=await sharp(extractCrop(aligned,SHEET_SIZE,f),{raw:{width:f.width,height:f.height,channels:4}}).resize(a.width,a.height,{fit:'fill',kernel:'linear'}).raw().toBuffer()
   const refined=refineForegroundEdges(original,new Uint8Array(mask),a.width,a.height)
   const fg=applyForegroundAlpha(original,refined.mask,a.width,a.height)
   if(!foregroundAlphaStats(fg,a.width,a.height).valid)fail('원본 좌표 전경 알파 검증 실패')
   const data=await png(fg,a.width,a.height),asset=await inspect(data,'dday-foreground.png')
   if(!asset.transparent||asset.width!==a.width||asset.height!==a.height)fail('자동 전경 이미지 좌표 검증 실패')
   // Independent visual comparison reviews the actual original-RGB masked
   // result, not the model's prettier redrawn foreground.
   const actualFrame=new Uint8Array(SHEET_SIZE*SHEET_SIZE*4),actualScaled=await sharp(fg,{raw:{width:a.width,height:a.height,channels:4}}).resize(f.width,f.height,{fit:'fill',kernel:'linear'}).raw().toBuffer()
   for(let y=0;y<f.height;y++)actualFrame.set(actualScaled.subarray(y*f.width*4,(y+1)*f.width*4),((f.y+y)*SHEET_SIZE+f.x)*4)
   const preview=await png(actualFrame,SHEET_SIZE,SHEET_SIZE)
   const previewAsset=await inspect(preview,'dday-foreground-review.png'),refs=new Map([[refAsset.id,reference],[previewAsset.id,preview]])
   const records=[refAsset,...(previewAsset.id===refAsset.id?[]:[previewAsset])]
   const schema={type:'object',additionalProperties:false,required:['pass','reason'],properties:{pass:{type:'boolean'},reason:{type:'string',maxLength:400}}}
   const review='PARALLEL DDAY BACKGROUND REVIEW. Compare first original and second ACTUAL source-RGB alpha extraction in the same fixed frame. Confirm requested complete character(s), required props and all visible artwork retained in place, no background/poster lettering, no missing limbs, holes, stray background islands, clipped edges or mask displacement. Do not judge hidden areas or repaint. Return pass:false for any substantial defect or uncertain result; give concrete reason. Output JSON only.\n'+JSON.stringify(ctx)
   const record:z.infer<typeof foregroundSchema>={file:randomUUID()+'.png',hash:digest(data),dx:reg.status==='confident'?reg.dx:0,dy:reg.status==='confident'?reg.dy:0,registration:reg.status}
   if(q.strategy==='economy'||q.strategy==='source-first'||q.strategy==='eeco'){
    const reason='자동 전경 생성 완료 · 독립 비전 검수 미완료',candidate={...record,warning:reason}
    lastWarning={data,asset,record:candidate,preview,reason};saveCache(data,candidate,'warn')
   }
   if(q.budget){if(q.budget.backgroundVision>=2)fail('ECO 배경 검수 예산 초과');q.budget.backgroundVision++}
   const response=await analyzeVision({...p,assets:[...p.assets.filter(x=>!refs.has(x.id)),...records]},{...q,provider:'codex',revision:p.revision,attachments:records.map(r=>r.id)},review,signal,()=>{},refs,schema)
   guard(p,signal)
   const verdict=z.strictObject({pass:z.boolean(),reason:z.string().max(400)}).parse(parseModelJson(response.answer))
   if(!verdict.pass){
    record.warning=verdict.reason
    lastWarning={data,asset,record,preview,reason:verdict.reason}
    saveCache(data,record,'warn')
    fail('자동 배경 제거 검수 실패: '+verdict.reason)
   }
   record.reviewMode='verified'
   // Cache reviewed foreground before semantic planning. The job gets its own byte-exact snapshot.
   saveCache(data,record,'pass')
   logEvent('parallel-dday-foreground',{provider:'codex',outcome:'ok',stats:{elapsedMs:Date.now()-started,outputCount:1,trimmedPixels:refined.trimmed}})
   return {data,asset,record}
  }catch(e){guard(p,signal);reason=e instanceof Problem?e.message:'자동 배경 제거 또는 검수 응답 오류';logEvent('parallel-dday-foreground',{provider:'codex',outcome:'warning',error:e,stats:{elapsedMs:Date.now()-started}});if(usageLimited(e))break}
 }
 if(lastWarning)throw new ForegroundReviewError({hash:lastWarning.record.hash,reason:lastWarning.reason,preview:lastWarning.preview.toString('base64'),brief:q.brief})
 throw new Problem('병렬 DDAY · '+reason+' · 원본을 보존했습니다. 목표를 구체화하거나 투명 PNG를 사용하세요.')
}
export async function parallelStart(p:Project,input:unknown,signal:AbortSignal){
 const q=ref.extend({...provider,brief:z.string().max(4000),maxParts:z.int().min(2).max(63),plan:ddayPlan.optional(),newCopy:z.boolean().optional(),foregroundApproval:checksum.optional(),engine:samEngineId.optional(),strategy:z.enum(['eeco','source-first','economy','legacy']).default('source-first'),initialCap:z.int().min(1).max(63).default(ECO_INITIAL_DEFAULT)}).parse(input),a=srcAsset(p,q)
 return locked(p,a,async()=>{
  if(latest(p,a.id)&&!q.newCopy)fail('기존 작업을 재개하거나 새 사본을 선택하세요.')
  const eeco=q.strategy==='eeco'
  if(!eeco&&q.engine)fail('로컬 마스크 보조는 EECO 전용입니다.')
  const ecobudget:EcoBudget|undefined=eeco||q.strategy==='source-first'?{initialCap:q.initialCap,initialUsed:0,repairUsed:0,backgroundUsed:0,backgroundVision:0,visionUsed:0,manualImages:0,manualVision:0,projectedSheets:0}:undefined
  const prepared=a.transparent?undefined:await prepareForeground(p,a,{...q,budget:ecobudget},signal)
  if(ecobudget&&!q.plan)ecobudget.visionUsed++
  const inputPlan=q.plan??(await timedStage('parallel-dday-plan',0,()=>planDday(p,{id:q.id,revision:q.revision,asset:q.asset,provider:q.provider,model:q.model,effort:q.effort,confirmed:true,brief:q.brief,maxParts:q.maxParts,parallel:true,sourceFirst:!!ecobudget,eeco},signal,prepared))).plan
  let plan=inputPlan
  if(eeco)try{plan=orderByOcclusion(inputPlan)}catch(e){throw new DdayPlanError(JSON.stringify(inputPlan),(e as Error).message)}
  if(plan.parts.length>q.maxParts)fail('파트 개수 상한 초과')
  const area=plan.parts.reduce((sum,t,i)=>{const b=tileFor(t,i,a.width,a.height,0).crop;return sum+b.width*b.height},0)
  if(area>MAX_CROPPED_PIXELS)fail('참조 영역 합계가 너무 큽니다. 범위를 줄이세요.')
  if(ecobudget){
   const raw=prepared?new Uint8Array(await sharp(prepared.data).ensureAlpha().raw().toBuffer()):await source(p,a)
   const tiles=plan.parts.map((t,i)=>tileFor(t,i,a.width,a.height,0))
   for(const [i,t] of plan.parts.entries())if(t.occludedBy?.some(id=>plan.parts.findIndex(p=>p.id===id)<0||plan.parts.findIndex(p=>p.id===id)>=i))throw new DdayPlanError(JSON.stringify(plan),'ECO 가림 순서 또는 대상 ID 오류')
   const visibleReport=coverage(raw,a.width,a.height,plan.parts.map((v,i)=>v.visibleRegion?bounds(v.visibleRegion,a.width,a.height):tiles[i].target));ecobudget.visibleCoverage=visibleReport.coverage
   const report=coverage(raw,a.width,a.height,tiles.map(t=>t.target));ecobudget.coverage=report.coverage;ecobudget.planMissing=report.missing;ecobudget.planLargest=report.largest
   logEvent('eco-plan-coverage',{outcome:report.missing>0?'warning':'ok',stats:{parts:plan.parts.length,sourcePixels:report.foreground,unassignedPixels:report.missing}})
   const groups=packSheets(tiles,plan.parts.map(x=>x.role),ecobudget.initialCap);ecobudget.projectedSheets=groups.length
   if(groups.length>ecobudget.initialCap)throw new DdayPlanError(JSON.stringify(plan),'ECO 최초 시트 예상 '+groups.length+'개 · 승인 예산 '+ecobudget.initialCap+'개 초과. 계획 또는 시작 예산을 조정하세요.')
   if(report.largest>Math.max(32,report.foreground*.01))throw new DdayPlanError(JSON.stringify(plan),'ECO 계획에 원본 전경 '+report.missing+'px 미포함 (최대 성분 '+report.largest+'px). 주요 미포함 범위: '+report.components.slice(0,3).map(c=>'['+[c.x,c.y,c.width,c.height].join(',')+'] '+c.pixels+'px').join('; ')+' · 순서 JSON을 확인하거나 계획을 수정하세요.')
  }
  guard(p,signal)
  const m:Meta={eeco:eeco?{engine:q.engine,reordered:plan.parts.some((p,i)=>p.id!==inputPlan.parts[i].id)}:undefined,job:randomUUID(),asset:a.id,version:0,pipeline:ecobudget?'source-first-v3':'generated-v2',qaVersion:1,...(q.strategy!=='legacy'?{economy:{autoSheets:0,fallbackSheets:0}}:{}),...(ecobudget?{eco:ecobudget}:{}),sourceWidth:a.width,sourceHeight:a.height,phase:'generate',plan,rows:plan.parts.map(t=>({id:t.id,visible:0,restored:0,hidden:0})),brief:q.brief,residual:0}
  fs.mkdirSync(local(p.id,dirName(m.job)));if(prepared){writeBinary(p,m,prepared.record.file,prepared.data);m.foreground=prepared.record}saveMeta(p,m);atomic(JSON.stringify({job:m.job}),p.id,ptr(a.id))
  return complete(p,a,m,q,signal)
 })
}
export async function parallelResume(p:Project,input:unknown,signal:AbortSignal){
 const q=stamp.extend(provider).parse(input),a=srcAsset(p,q)
 return locked(p,a,async()=>{const m=loadMeta(p,a.id,q.job);assertVersion(p,m,q.version);if(m.phase==='approved')fail('이미 승인된 작업');return complete(p,a,m,q,signal)})
}
/** No provider, no CLI login or budget needed. Reuse existing aligned artwork
 * and raw candidates, preserving previously charged counters and source plan. */
async function localReassemblyReview(p:Project,a:Asset,m:Meta,src:Uint8Array){
   const parts=await generatedQa(p,a,m,src),composite=compositeParts(a.width,a.height,parts),global=silhouetteScore(src,composite,a.width,a.height),v=sourceQuality(src,composite)
   m.eco!.opaqueMatch=v.opaqueMatch;m.eco!.opaquePixels=v.opaque;m.eco!.partialError=v.partialError;m.eco!.near=v.near;m.eco!.nearExact=v.nearExact
   m.quality={status:'blocked',fingerprint:fingerprint(m),globalIoU:global.iou,blocked:m.rows.filter(r=>!m.eeco||r.error||!r.layer||!validRow(r)||r.ecoMetrics?.issues.length).map(r=>({id:r.id,reason:[r.error,r.alignment?.status==='uncertain'||r.alignment?.status==='regenerate'?r.alignment.reason:undefined,...(r.ecoMetrics?.issues??[]),m.eeco?undefined:'로컬 재조립 완료 · 독립 비전 검수 미실행'].filter(Boolean).join('; ').slice(0,400)})),summary:'완성 후보 기준 로컬 재조립 · 전체 실루엣 '+(100*global.iou).toFixed(2)+'% · AI 검수 미실행 (이미지/비전 호출 0회)',repairIds:[]}
   const seam=m.eeco&&sleeveSeam(parts)
   if(seam)for(const id of seam.ids){
    const row=m.quality.blocked.find(v=>v.id===id)
    if(row)row.reason=(seam.message+' · '+row.reason).slice(0,400)
    else m.quality.blocked.push({id,reason:seam.message})
   }
   m.validationStage='done';m.version++;saveMeta(p,m);logEvent('sheet-recovery',{outcome:'ok',stats:{parts:m.rows.length,outputCount:parts.length}});return view(p,m)
}
export async function parallelReassemble(p:Project,input:unknown){
 const q=stamp.extend({eeco:z.boolean().optional()}).parse(input),a=srcAsset(p,q)
 return locked(p,a,async()=>{
  const m=loadMeta(p,a.id,q.job);assertVersion(p,m,q.version)
  if(!m.eco||m.phase!=='review'||!m.fixed||!m.rows.some(r=>r.candidate))fail('기존 ECO 검수 후보가 필요합니다.')
  const before=structuredClone(m),src=await source(p,a,m)
  try{
   if(q.eeco&&!m.eeco)m.eeco={reordered:false}
   if(m.eeco)await prepareEvidence(p,a,m,src,new AbortController().signal)
   // Re-evaluate cheap CPU geometry from the unchanged raw bitmap; never
   // re-encode an already source-fused layer as a candidate.
   for(const [i,r] of m.rows.entries())if(r.candidate&&!r.localOriginal&&!validRow(r)){
    check(p);await cpuAlign(p,a,m,src,i,false)
    if(!r.aligned){r.aligned=r.candidate;r.alignedHash=r.candidateHash}
   }
   await sourceFirstAssembly(p,a,m,src,undefined,false)
   return await localReassemblyReview(p,a,m,src)
  }catch(e){saveMeta(p,before);throw e}
 })
}
export async function parallelRecoverSheet(p:Project,input:unknown){
 const q=stamp.extend({sheet:uid,partId:z.string(),legacySingle:z.literal(true).optional()}).parse(input),a=srcAsset(p,q)
 return locked(p,a,async()=>{
  const m=loadMeta(p,a.id,q.job);assertVersion(p,m,q.version)
  if(!m.eco||m.phase!=='review'||!m.fixed)fail('ECO 검수 작업이 필요합니다.')
  const i=m.rows.findIndex(r=>r.id===q.partId),r=m.rows[i]
  if(i<0||r.candidate)fail('누락된 파츠만 저장 시트에서 회수할 수 있습니다.')
  const record=m.sheets?.find(s=>s.id===q.sheet),recorded=record?.tiles.find(t=>t.id===r.id)
  if(record&&!recorded||!record&&!q.legacySingle)fail('시트와 파츠의 대응이 확인되지 않았습니다.')
  const file='sheet-'+q.sheet+'.png',bytes=read(32*1024**2,p.id,dirName(m.job),file)
  if(record&&digest(bytes)!==record.hash)fail('생성 시트 해시 불일치')
  const meta=await sharp(bytes,{limitInputPixels:DDAY_LIMIT}).metadata()
  if(meta.format!=='png'||!meta.hasAlpha||!meta.width||meta.width!==meta.height||meta.width<512||(meta.pages??1)!==1)fail('정사각형 RGBA 시트 필요')
  const normalized=await sharp(bytes,{limitInputPixels:DDAY_LIMIT}).ensureAlpha().resize(SHEET_SIZE,SHEET_SIZE,{fit:'fill',kernel:'linear'}).raw().toBuffer()
  const original=recorded??layoutTile(tileFor(m.plan.parts[i],i,a.width,a.height,0),'single',0),decoded=await decodeEcoComplete(normalized,original,a.width,a.height),t=decoded.tile,raw=decoded.raw
  const count=alphaMask(raw,16).reduce((n,v)=>n+Number(!!v),0)
  if(count<2||count>t.crop.width*t.crop.height*.96)fail('회수할 완성 파츠가 비어 있거나 여백 부족')
  const before=structuredClone(m),src=await source(p,a,m)
  try{
   const saved=await writeRaster(p,m,t,raw);Object.assign(r,{candidate:saved.file,candidateHash:saved.hash,placement:t,visible:count,aligned:saved.file,alignedHash:saved.hash,alignment:{status:'uncertain',reason:'저장 시트 회수 · 독립 정합/의미 검수 필요'},reviewedHash:saved.hash,warning:'저장 시트 회수 · AI 호출 없이 후보 유지'});delete r.error
   await cpuAlign(p,a,m,src,i);await sourceFirstAssembly(p,a,m,src,undefined,false)
   return await localReassemblyReview(p,a,m,src)
  }catch(e){saveMeta(p,before);throw e}
 })
}
export async function parallelRepair(p:Project,input:unknown,signal:AbortSignal){
 const q=stamp.extend({...provider,reason:z.string().trim().min(1).max(2000),ids:z.array(z.string()).max(63).optional()}).parse(input),a=srcAsset(p,q)
 return locked(p,a,async()=>{
  const m=loadMeta(p,a.id,q.job);assertVersion(p,m,q.version);if(m.phase!=='review')fail('최종 검수 단계에서만 수정할 수 있습니다.')
  let ids=q.ids??[]
  if(!ids.length){
   if(m.eco){m.eco.manualVision++;saveMeta(p,m)}
   const enumIds=m.rows.map(r=>r.id),schema={type:'object',properties:{ids:{type:'array',items:{type:'string',enum:enumIds},maxItems:enumIds.length}},required:['ids'],additionalProperties:false}
   const result=await analyzeVision(p,{...q,attachments:[]},'Select ONLY explicitly requested layer IDs; return empty if ambiguous. Never select neighbors automatically. '+JSON.stringify({parts:m.plan.parts.map(({id,name})=>({id,name})),request:q.reason}),signal,()=>{},undefined,schema)
   ids=z.strictObject({ids:z.array(z.string()).max(63)}).parse(parseModelJson(result.answer)).ids
  }
  const indices=[...new Set(ids)].map(id=>m.rows.findIndex(r=>r.id===id))
  if(!indices.length||indices.includes(-1))fail('수정할 파츠를 정확히 선택하세요.')
  const src=await source(p,a,m)
  if(m.eco&&m.ecoAssemblyVersion!==2&&m.rows.some(r=>r.candidate)){await sourceFirstAssembly(p,a,m,src);delete m.quality;saveMeta(p,m)}
  if(!!m.pipeline)return repairGenerated(p,a,m,src,indices,q,signal,q.reason)
  const owner=readOwner(p,a,m)
  m.version++;m.repairIds=indices.map(i=>m.rows[i].id);saveMeta(p,m)
  try{
   // A missing cut may reclaim only otherwise unassigned source pixels. No
   // existing owner or unrelated layer is changed by a targeted repair.
   const missing=indices.filter(i=>!m.rows[i].cut||!m.rows[i].visible&&!m.rows[i].hidden)
   if(missing.length){
    await processGroups(p,a,m,src,missing,'cut',q,signal,undefined,q.reason)
    const cuts=[]
    for(const i of missing){const t=tile(m,a,i),r=m.rows[i];if(r.cut)cuts.push({tile:t,rgba:await readRaster(p,m,t,r.cut,r.cutHash)})}
    const proposed=ownership(src,a.width,a.height,cuts)
    let changed=false
    for(let i=0;i<owner.length;i++)if(owner[i]===255&&proposed[i]>0&&proposed[i]<255){owner[i]=proposed[i];changed=true}
    if(changed){
     m.ownerFile=randomUUID()+'.bin';m.ownerHash=digest(owner);writeBinary(p,m,m.ownerFile,Buffer.from(owner));m.residual=owner.reduce((n,v)=>n+Number(v===255),0)
     // Reclaimed pixels need a valid preview even if the next request fails.
     for(const i of missing){const t=tile(m,a,i),r=m.rows[i],rendered=renderTile(src,a.width,t,owner);r.layer=undefined;r.layerHash=undefined;r.visible=rendered.visibleCount;r.hidden=rendered.hiddenCount;r.restored=0}
     saveMeta(p,m)
    }
   }
   await processGroups(p,a,m,src,indices,'restore',q,signal,owner,q.reason);guard(p,signal);await qa(p,a,m,src,owner)
  }
  finally{delete m.repairIds;m.version++;saveMeta(p,m)}
  return view(p,m)
 })
}
export async function parallelApprove(p:Project,input:unknown){
 const q=stamp.extend({confirmed:z.literal(true),allowUnverified:z.literal(true).optional()}).parse(input),a=srcAsset(p,q)
 return locked(p,a,async()=>{
  const m=loadMeta(p,a.id,q.job);assertVersion(p,m,q.version);if(m.phase!=='review')fail('검수 완료 전 승인 불가')
  if(m.rows.some(r=>!r.layer||r.error))fail('복원 실패 파츠를 먼저 수정하세요.')
  // The quality gate is still strict for normal approval. Only a separate
  // explicit user acknowledgment may export existing unverified artwork.
  const override=!!m.pipeline&&!qualityPass(m)
  if(override&&(!q.allowUnverified||!userOverrideAvailable(m)))fail('정합 또는 전체 합성 검증 미통과 · 사용자 경고 확인 승인 필요')
  const src=await source(p,a,m),parts=!!m.pipeline?await generatedQa(p,a,m,src):await qa(p,a,m,src,readOwner(p,a,m))
  if(m.pipeline&&parts.length!==m.rows.length)fail('완성 파츠 누락 또는 빈 레이어 · PSD 승인 불가')
  const actual=compositeParts(a.width,a.height,parts)
  const silhouetteFailed=!!m.pipeline&&silhouetteScore(src,actual,a.width,a.height).iou<GLOBAL_SILHOUETTE_MIN
  if(m.eeco&&!readEvidence(p,a,m))fail('EECO 원본 가시 지도 없음')
  if(m.eco){const owner=readOwner(p,a,m),quality=sourceQuality(src,actual);const sourceFailed=owner.some(v=>v===255)||quality.opaqueMatch!==null&&quality.opaqueMatch<1||quality.partialError>2
   if(sourceFailed&&(!q.allowUnverified||!userOverrideAvailable(m)))fail('ECO 원본 보존 재검증 실패 · 사용자 경고 확인 승인 필요')
   if(sourceFailed&&!override)fail('ECO 최종 검수 상태와 실제 원본 보존 불일치 · 다시 검증하세요.')
  }
  if(silhouetteFailed&&(!q.allowUnverified||!userOverrideAvailable(m)))fail('전체 실루엣 검증 실패 · 사용자 경고 확인 승인 필요')
  const state={width:a.width,height:a.height,layers:parts} as DdayState
  const initial=ddaySemanticPlan(state)
  const rigPlan=m.eeco&&m.fixed?bindJoints(initial,m.fixed,a.width,a.height,parts):initial
  const data=writeLayeredPsd(a.width,a.height,a.id,rigPlan,parts,true,undefined,m.foreground?.hash)
  if(m.foreground)atomic(JSON.stringify({job:m.job,file:m.foreground.file}),p.id,'foreground-'+a.id+'-'+m.foreground.hash+'.json')
 writeBinary(p,m,'approved.psd',data);m.psdHash=digest(data);m.approvalMode=override||silhouetteFailed?'user-override':'verified';m.phase='approved';m.version++;saveMeta(p,m)
  logEvent('draft-approved',{outcome:m.approvalMode==='user-override'?'warning':'ok',stats:{parts:parts.length,warnings:m.quality?.blocked.length??0}})
  return view(p,m)
 })
}
export function parallelExport(p:Project,input:unknown){
 const q=stamp.extend({confirmed:z.literal(true)}).parse(input),a=srcAsset(p,q),m=loadMeta(p,a.id,q.job);assertVersion(p,m,q.version)
 if(m.phase!=='approved')fail('최종 사용자 승인 후에만 PSD를 내보낼 수 있습니다.')
 const data=read(MAX_PSD_BYTES,p.id,dirName(m.job),'approved.psd');if(digest(data)!==m.psdHash)fail('승인 PSD 해시 불일치');return data
}
export async function parallelImage(p:Project,asset:string,job:string,kind:string){
 const a=srcAsset(p,{id:p.id,revision:p.revision,asset}),m=loadMeta(p,a.id,job)
 if(!!m.pipeline){
  if(kind==='dday_foreground')return foregroundBytes(p,m)
  if(kind==='composite')return png(compositeParts(a.width,a.height,await generatedParts(p,a,m)),a.width,a.height)
  if(m.eco&&kind.startsWith('eco-sheet-')){const id=uid.parse(kind.slice(10));const data=read(32*1024**2,p.id,dirName(m.job),'sheet-'+id+'.png');const rec=m.sheets?.find(s=>s.id===id);if(rec&&digest(data)!==rec.hash)fail('생성 시트 해시 불일치');return png(new Uint8Array(await sharp(data,{limitInputPixels:DDAY_LIMIT}).ensureAlpha().resize(720,720,{fit:'contain',background:'#00000000'}).raw().toBuffer()),720,720)}
   if(m.eco&&kind==='eco-candidate-composite')return png(compositeParts(a.width,a.height,await generatedParts(p,a,m,true)),a.width,a.height)
   if(m.eeco?.evidence&&kind==='eeco-locks')return png(ownerMap(readEvidence(p,a,m)!,await source(p,a,m)),a.width,a.height)
   if(m.eco&&kind==='eco-owner')return png(ownerMap(readOwner(p,a,m),await source(p,a,m)),a.width,a.height)
  if(m.eco&&kind.startsWith('eco-peek-'))return png(ecoShiftPreview(a,await generatedParts(p,a,m),kind.slice(9),Math.max(3,Math.round(Math.max(a.width,a.height)*.004))),a.width,a.height)
  if(m.eco&&kind.startsWith('eco-hide-'))return png(compositeParts(a.width,a.height,(await generatedParts(p,a,m)).filter(r=>r.id!==kind.slice(9))),a.width,a.height)
  const rawCandidate=m.eco&&kind.startsWith('eco-raw-'),alignedCandidate=m.eco&&kind.startsWith('eco-aligned-'),id=rawCandidate?kind.slice(8):alignedCandidate?kind.slice(12):kind
  const i=m.rows.findIndex(r=>r.id===id);if(i<0)fail('파츠 없음')
  const r=m.rows[i],t=tile(m,a,i),file=rawCandidate?r.candidate:alignedCandidate?r.aligned??r.candidate:m.eco&&m.ownerFile?r.layer:r.layer??r.candidate,h=rawCandidate?r.candidateHash:alignedCandidate?r.aligned?r.alignedHash:r.candidateHash:m.eco&&m.ownerFile?r.layerHash:r.layer?r.layerHash:r.candidateHash
  const raw=file?await readRaster(p,m,t,file,h):new Uint8Array(t.crop.width*t.crop.height*4)
  const b=extent(alphaMask(raw),t.crop.width,t.crop.height)
  return b?png(extractCrop(raw,t.crop.width,b),b.width,b.height):png(raw,t.crop.width,t.crop.height)
 }
 if(m.phase==='cut')fail('아직 마스크를 추출 중입니다.')
 const i=m.rows.findIndex(r=>r.id===kind)
 if(i>=0){
  const r=m.rows[i],t=tile(m,a,i)
  const raw=r.layer?await readRaster(p,m,t,r.layer,r.layerHash):renderTile(await source(p,a,m),a.width,t,readOwner(p,a,m)).rgba
  // Preview crop only; native layer crop/origin and saved bytes are unchanged.
  const b=extent(alphaMask(raw),t.crop.width,t.crop.height)
  return b?png(extractCrop(raw,t.crop.width,b),b.width,b.height):png(raw,t.crop.width,t.crop.height)
 }
 const owner=readOwner(p,a,m),src=await source(p,a,m)
 if(kind==='residual'){const raw=new Uint8Array(src.length);for(let i=0;i<owner.length;i++)if(owner[i]===255)raw.set(src.subarray(i*4,i*4+4),i*4);return png(raw,a.width,a.height)}
 if(kind==='map')return png(ownerMap(owner,src),a.width,a.height)
 if(kind==='composite')return png(compositeParts(a.width,a.height,await layerParts(p,a,m,src,owner)),a.width,a.height)
 return fail('파츠 없음')
}
