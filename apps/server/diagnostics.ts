import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { performance } from 'node:perf_hooks'
import { AssemblyInputError } from '../../packages/assembly.ts'
import { decompositionRoles } from '../../packages/decomposition.ts'
const partRoles=new Set<string>(decompositionRoles)
import { root, resolveStorageRoot, Problem } from './storage.ts'

/**
 * Local diagnostics deliberately accept a closed vocabulary, not log messages.
 * Never supply a prompt, request/response body, error message, stack, URL,
 * environment record, filesystem path or user/project/asset identifier.
 */
export type LogLevel = 'off'|'errors'|'normal'|'debug'
const phases = [
 'rig-source','rig-evidence','rig-evidence-part','rig-evidence-contact','rig-joint-proposal','rig-joint-proposal-part','rig-joint-accepted','rig-joint-accepted-part','rig-native-build','rig-recheck','rig-part-binding','rig-chain-audit','rig-chain','rig-chain-incomplete','rig-preview-ready','rig-decision','motion-intent','motion-preflight','motion-planner','motion-plan-track','motion-plan-ik-target','motion-compile','motion-anatomy','motion-ik-chain','motion-intent-qa','motion-face-preflight','motion-face-qa','motion-eye-qa','motion-puppet-qa','motion-soft-preflight','motion-seam-coverage','motion-seam-skipped','motion-joint-seam','motion-mesh-fold','motion-visual-qa','motion-decision','rig-upscale','rig-asset-pack','str-inference','str-review','str-eye-preflight','str-repair-excluded','ueco-mask','ueco-image','ueco-hidden-review','server-start','server-error','client-error','sheet-checkpoint','sheet-recovery','request-start','request-end','request-error','input-validated',
 'provider-selected','provider-start','provider-answer','provider-complete','provider-error','image-output',
 'sheet-stage','sheet-alpha','sheet-key','sheet-inventory','sheet-approval','sheet-plan',
 'decomposition-plan','sam-predict','see-through-predict','see-through-refine','sheet-prepare','sheet-part','sheet-composite','sheet-review','anchor-order','anchor-checkpoint','anchor-recover','assembly-plan-validated','assembly-components',
 'dday-checkpoint','dday-candidate','samday-plan','samday-sam-cut','samday-imagegen','samday-sam-mask','samday-budget','samday-review','parallel-dday-cut','parallel-dday-restore','parallel-dday-generate','parallel-dday-foreground','parallel-dday-align','parallel-dday-cpu-align','parallel-dday-plan','parallel-dday-source-anchors','parallel-dday-sheet-prepare','parallel-dday-bake','parallel-dday-original-reuse','parallel-dday-source-surface','eco-plan-coverage','eco-source-assembly','eco-ownership','eco-seed','parallel-dday-review','rig-prepare','motion-plan','motion-review','motion-variant','psd-brow-redraw','psd-brow-approve','psd-closed-lash','psd-closed-lash-approve','rig-validation','rig-approved','rig-composite','draft-approved','draft-rejected',
 'storage-save','export-complete','cancelled','unknown',
] as const
export type LogPhase = typeof phases[number]
const phaseSet = new Set<string>(phases)
const providers = new Set(['codex','api','gemini-api','claude','gemini','grok','cursor','antigravity','manual','mock'])
const routes = new Set([
 '/', '/list','/delete-project','/create','/import','/save','/detect','/upload','/inspect-image','/open','/restore','/duplicate','/export','/backup',
 '/chat','/generate','/suggest','/split','/decide','/parts/decide','/draft/key','/draft/reset',
 '/dive/rig-upscale','/str/start','/str/open','/str/review','/str/repair','/str/export','/dive/engines','/dive/see-through','/dive/see-refine','/dive/analyze','/dive/direct','/dive/prepare','/dive/repair','/dive/repair-file','/dive/repair-decide',
 '/dive/rig-diagnostic','/dive/motion-decision','/dive/manual-repair','/dive/rig','/dive/rig-edit','/dive/agent-plan','/dive/agent-intervene','/dive/decide','/dive/finish','/dive/standalone','/dive/asset-pack',
 '/dive/sheet-generate','/dive/sheet-import','/dive/sheet-reopen','/dive/sheet-key','/dive/sheet-approve',
 '/parallel-dday/start','/parallel-dday/resume','/parallel-dday/repair','/parallel-dday/reassemble','/parallel-dday/recover-sheet','/parallel-dday/open','/parallel-dday/approve','/parallel-dday/export',
 '/dday/plan','/dday/start','/dday/open','/dday/candidate','/dday/sam-review','/dday/sam-remask','/dday/sam-budget','/dday/sam-foreground','/dday/adjust','/dday/decide','/dday/replan','/dday/reuse','/dday/delete-candidate','/dday/undo-cut','/dday/export','/dive/psd-import','/ueco/prepare','/ueco/status','/ueco/restore','/ueco/export','/dive/psd-export','/dive/psd-brow','/dive/psd-brow-decision','/dive/psd-plan','/dive/psd-analyze',
 '/dive/sheet-analyze','/dive/sheet-review','/dive/anchor-order','/dive/anchor-apply','/dive/anchor-recover','/dive/sheet-prepare','/dive/sheet-recover','/diagnostic/client-error',
])
const previewRoutes = ['/str-image/','/ueco-image/','/parallel-dday-image/','/dday-image/','/assets/','/image/','/part/','/draft/','/dive-part/','/dive-composite/','/dive-foreground/','/dive-anchor-map/','/dive-see-depth/','/dive-sheet-preview/','/dive-repair-preview/','/dive-rig-preview/','/dive-rig-image/'] as const
const outcomes = new Set(['ok','error','cancelled','rejected','start','warning'])
const reasons = new Set([
 'invalid-input','invalid-image','no-alpha','opaque-output','alpha-halo','alpha-empty','alpha-fringe',
 'sheet-connected','component-count','components-empty','component-assignment','invalid-plan','invalid-hierarchy','empty-mask',
 'rig-missing-chain','rig-binding-mismatch','rig-mesh-no-trace','rig-mesh-alpha-loss','motion-missing-chain','motion-constraint','motion-hinge-limit','motion-bend-reversal','motion-chain-invalid','motion-limb-transform','motion-joint-turn-limit','motion-duplicate-chain','motion-target-time','motion-target-contact','motion-intent-mismatch','motion-face-unavailable','motion-face-mismatch','motion-contact-error','motion-target-error','motion-intent-unavailable','motion-gait-insufficient','motion-joint-seam','motion-mesh-fold','motion-visual-unavailable','motion-seam-no-motion','motion-seam-no-chain','motion-seam-parent-unknown','motion-seam-slot-missing','motion-seam-slot-multiple','motion-seam-rest-alpha-missing','motion-seam-rest-gap','invalid-rig','validation-failed','revision-mismatch','expired','provider-unavailable','provider-timeout','provider-refused',
 'provider-quota','provider-format','eco-missing-candidate','eco-empty-layer','eco-hidden-support-uncertain','eco-partial-overlap-uncertain','eco-hidden-outside-support','eco-outside-source-silhouette','eco-hidden-area-excess','eco-ownership-uncertain','eco-exposure-seam-gap','eco-seed-weak','eco-seed-unconfirmed','studio-render','dive-render','storage-unavailable','budget-exceeded','cancelled','unsupported','unknown',
])
const planFields=new Set(['parts','id','name','role','side','parentId','zOrder','points','holes','pivot','joint','occludedBy','repairPoints','repairHoles','confidence','ops','op','bone','animation','property','keys','time','value','curve','summary','phases','ik','variants','swaps','drawOrder','eyes','puppet','unknown'])
const knownErrorNames = new Set(['Error','Problem','AssemblyInputError','ZodError','TypeError','SyntaxError','ReferenceError','RangeError','AbortError','TimeoutError','AggregateError'])
const knownErrorCodes = new Set([
 'ENOENT','EACCES','EPERM','ENOSPC','EBUSY','EMFILE','ENFILE','EINVAL','EISDIR','ENOTDIR','EEXIST','ELOOP','EXDEV','EROFS','ENAMETOOLONG',
 'EPIPE','ETIMEDOUT','ECONNRESET','ECONNREFUSED','EHOSTUNREACH','ENETUNREACH','EADDRINUSE','EAI_AGAIN','ENOTFOUND',
 'ERR_ABORTED','ABORT_ERR','ERR_INVALID_ARG_TYPE','ERR_INVALID_ARG_VALUE','ERR_STREAM_PREMATURE_CLOSE','ERR_STREAM_DESTROYED',
 'PROVIDER_ANSWER_LIMIT','DECOMPOSITION_JSON_SYNTAX','DECOMPOSITION_SCHEMA','DECOMPOSITION_GEOMETRY','ANCHOR_ORDER_JSON','ANCHOR_ORDER_SCHEMA','ANCHOR_ORDER_GEOMETRY','ASSEMBLY_COMPONENT_LIMIT','ASSEMBLY_PIXEL_LIMIT','ASSEMBLY_ALPHA_EMPTY','ASSEMBLY_INVALID_PLAN',
 'ERR_HTTP_HEADERS_SENT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET',
])
const sides=new Set(['left','right','center','unknown','both','unspecified'])
const limbKinds=new Set(['arm','leg'])
const joints=new Set(['shoulder','elbow','wrist','hip','knee','ankle'])
const bends=new Set(['positive','negative','ambiguous','rest'])
const faceKinds=new Set(['blink','wink','smile','eye-smile','laugh','surprise','anger','sad','sleepy','sleep','close-eyes','yawn','frown','free','multiple'])
const motionKinds=new Set(['walk','sit','stand','squat','wave','raise-arms','hair','idle','free'])
const sideBases=new Set(['screen','physical','unspecified'])
const channels=new Set(['rotation','x','y','scaleX','scaleY'])
const meshes=new Set(['mesh','region','none'])
const meshModes=new Set(['traced','grid','region'])
const clipKinds=new Set(['Idle','Hover','React','Recover','custom','setup'])
const allowedStats = [
 'width','height','bytes','inputBytes','outputBytes','sourceWidth','sourceHeight','sheetWidth','sheetHeight',
 'pixels','visiblePixels','transparentPixels','opaquePixels','partialAlphaPixels','alphaPixels','fringePixels','trimmedPixels',
 'usedDirectML','overlapPixels','unassignedPixels','nearOpaquePixels','removedPixels','keyedPixels','connectedPixels','discardedPixels','repairPixels','repairFilledPixels','invalidHiddenPixels','wholeSeamPixels','sourceFallbackPixels','regeneratedVisiblePixels','ignoredPixels','sourcePixels','outputPixels','sourceEligible','sourceEdges','matches','inliers','assignedPixels',
 'components','parts','ignored','alphaThreshold','omittedPixels','omittedAlphaSum','attachments','bones','slots','meshes','triangles','warnings','findings','attempts','alpha','transparent','imageCallsUsed','imageCallsCap','maskClosed','samScore','coverage',
 'eyeIrisCount','eyeWhiteCount','eyeLashCount','eyeGroups','rigParts','partIndex','parentPartIndex','otherPartIndex','boneIndex','expectedParentBoneIndex','parentBoneIndex','slotIndex','upperBoneIndex','middleBoneIndex','endBoneIndex','targetIndex','keyCount','trackCount','phaseCount','clipCount','clipIndex','chainCount','armChains','legChains','ambiguousChains','boundParts','unboundParts','upperParts','middleParts','endParts','meshVertices','weightedMeshes','boxX','boxY','pivotX','pivotY','jointX','jointY','boneX','boneY','boneRotation','boneLength','textureScale','rootParts','depthPixels','meanDepth','missingHiddenPixels','boundaryContacts','relationCount','depthLayers','jointProvided','parentChanged','roleChanged','sideChanged','contactX','contactY','targetX','targetY','targetAngle','planted','startSec','endSec','timeSec','minValue','maxValue','restFlexion','maxFlexion','extensionTolerance','maxUpperDelta','maxEndDelta','clamped','anatomicalClamped','violation','maxErrorPx','maxPlantErrorPx','maxPlantAngleErrorDeg','samples','blocked','partialAllowed','requestedRepetitions','requiredTargets','completedTargets','sampleCount','holdSeconds','maxChange','seam','restGap','maxGap','foldTriangles','jointSeams','seamsTotal','seamsEligible','seamsChecked','seamsSkipped','seamSamplesMissing','meshFolds','estimatedSteps','leftLiftPx','rightLiftPx','leftWaveReversals','rightWaveReversals','pelvisTravelRelativeFeetPx','kneeFlexChangeDeg','estimatedHoldSeconds','leftContactFraction','rightContactFraction','leftAnkleStationarySeconds','rightAnkleStationarySeconds','leftKneeRangeDeg','rightKneeRangeDeg','leftHandLiftPx','rightHandLiftPx','maxObservedChange','maxDisplacement','offsetCount','maxPositionRangePx','maxRotationRangeDeg','maxScaleRange','frameCount','targetCount','motionPlanBytes','rigDurationMs','leftAnkleDriftPx','rightAnkleDriftPx','normalizedDigits','jsonOffset','pointIndex','revision','inputCount','outputCount','planParts','planComponents','elapsedMs','durationMs','status','silhouetteIoU','rgbaMatchRate','anchors','registrationBefore','registrationAfter','registrationDxAbs','registrationDyAbs','registrationDxNegative','registrationDyNegative',
] as const
type StatsKey=typeof allowedStats[number]
const signedStats=new Set<StatsKey>(['boneX','boneY','boneRotation','targetX','targetY','targetAngle','minValue','maxValue','restFlexion'])
export type LogDetails = {
 provider?: unknown
 error?: unknown
 reason?: unknown
 field?: unknown
 partRole?: unknown
 expectedParentRole?: unknown
 actualParentRole?: unknown
 rigTrace?: unknown
 motionTrace?: unknown
 side?: unknown
 limbKind?: unknown
 joint?: unknown
 bend?: unknown
 motionKind?: unknown
 faceKind?: unknown
 sideBasis?: unknown
 channel?: unknown
 meshKind?: unknown
 meshMode?: unknown
 clipKind?: unknown
 outcome?: unknown
 stats?: Partial<Record<StatsKey,number>>
}
interface Options {level?:LogLevel;maxBytes?:number;backups?:number;warn?:boolean}
type RequestTrace={readonly id:string}
type RequestState={id:string;method:string;route:string;started:number;ended:boolean;failed:boolean}

function safeChoice<T extends string>(value:unknown,allowed:Set<T>):T|undefined {
 return typeof value==='string'&&allowed.has(value as T)?value as T:undefined
}
function normalizeRoute(url:unknown):string {
 if(typeof url!=='string')return '/unknown'
 const pathname=url.split(/[?#]/,1)[0]
 if(routes.has(pathname))return pathname
 for(const prefix of previewRoutes)if(pathname.startsWith(prefix))return prefix+'*'
 return '/unknown'
}
function methodOf(method:unknown){return method==='POST'||method==='GET'||method==='HEAD'?method:'OTHER'}
function safeError(error:unknown){
 // Access only closed enum names/codes and numerical HTTP status. No message,
 // cause, details, filename, stderr, stack, Zod issues or arbitrary string.
 if(error===undefined)return undefined
 let name='Error',code:string|undefined,status:number|undefined
 try{
  if(error instanceof Problem)name='Problem'
  else if(error instanceof AssemblyInputError)name='AssemblyInputError'
  else if(error!==null&&typeof error==='object')name=safeChoice((error as {name?:unknown}).name,knownErrorNames)??'Error'
  if(error!==null&&typeof error==='object'){
   const er=error as {code?:unknown;status?:unknown;statusCode?:unknown}
   code=safeChoice(er.code,knownErrorCodes)
   const candidate=er.status??er.statusCode
   if(typeof candidate==='number'&&Number.isInteger(candidate)&&candidate>=100&&candidate<=599)status=candidate
  }
 }catch{/* throwing property getter cannot break the editor */}
 return {name,...(code?{code}:{}),...(status!==undefined?{status}:{})}
}
function safeStats(input:LogDetails['stats']){
 const result:Partial<Record<StatsKey,number>>={}
 if(!input||typeof input!=='object')return undefined
 for(const k of allowedStats){
  try{
   const n=input[k]
   if(typeof n==='number'&&Number.isFinite(n)&&n>=(signedStats.has(k)?-1_000_000_000:0)&&n<=1_000_000_000)result[k]=Math.round(n*10000)/10000
  }catch{/* hostile/unexpected getter */}
 }
 return Object.keys(result).length?result:undefined
}
function levelOf(value:unknown):LogLevel {
 return value==='off'||value==='errors'||value==='normal'||value==='debug'?value:'normal'
}
function validInteger(value:number|undefined,def:number,lo:number,hi:number){
 return typeof value==='number'&&Number.isInteger(value)&&value>=lo&&value<=hi?value:def
}

/** All path names are fixed. The root is the operator's storage setting, not an HTTP parameter. */
export function createDiagnostics(storageRoot:string,options:Options={}){
 const level=levelOf(options.level),maxBytes=validInteger(options.maxBytes,1024*1024,512,8*1024*1024),backups=validInteger(options.backups,3,0,5)
 const context=new AsyncLocalStorage<RequestState>(),states=new WeakMap<RequestTrace,RequestState>()
 // Only server-created, short-lived unrelated diagnostic traces can be logged.
 // Never accept a project/job/asset ID from the request as a trace.
 const traces=new Set<string>()
 function newDiagnosticTrace(){const t=randomUUID();traces.add(t);if(traces.size>512)traces.delete(traces.keys().next().value!);return t}
 const safeTrace=(t:unknown)=>typeof t==='string'&&traces.has(t)?t:undefined
 let warned=false
 let canonicalRoot:string|undefined
 const activeName='Wallpaperdive.log'
 const pathFor=(directory:string,i:number|'previous'=0)=>path.join(directory,activeName+(i?'.'+i:''))
 function validateDir(name:string){
  const stat=fs.lstatSync(name)
  if(stat.isSymbolicLink()||!stat.isDirectory()||path.relative(name,fs.realpathSync.native(name))!=='')throw Error('diagnostic directory unavailable')
 }
 function readyDirectory(){
  // Re-check every path component; storage's canonical-root helper also rejects
  // junctions and DOS alias redirection. Re-check after creation before use.
  const canonical=resolveStorageRoot(storageRoot)
  // A verified Windows 8.3 alias may differ from the caller's spelling.
  // Use only the canonical path returned by the link-rejecting resolver and
  // pin it on first use so an alias cannot switch to another directory later.
  if(canonicalRoot&&path.relative(canonicalRoot,canonical)!=='')throw Error('diagnostic root changed')
  canonicalRoot=canonical
  fs.mkdirSync(canonical,{recursive:true,mode:0o700})
  if(path.relative(canonical,resolveStorageRoot(storageRoot))!=='')throw Error('diagnostic root changed')
  validateDir(canonical)
  const directory=path.join(canonical,'logs')
  try{fs.mkdirSync(directory,{mode:0o700})}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e}
  validateDir(directory)
  return directory
 }
 function safeFile(directory:string,index:number|'previous'=0){
  validateDir(directory)
  const file=pathFor(directory,index),stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(stat&&(stat.isSymbolicLink()||!stat.isFile()||stat.nlink!==1||path.relative(file,fs.realpathSync.native(file))!==''))throw Error('diagnostic file unavailable')
  return {file,stat}
 }
 function rotate(directory:string){
  if(path.relative(directory,readyDirectory())!=='')throw Error('diagnostic directory changed')
  // Validate all destinations and sources *before* altering any file.
  const entries=Array.from({length:backups+1},(_,i)=>safeFile(directory,i))
  const oldest=entries[backups]
  if(oldest.stat)fs.unlinkSync(oldest.file)
  for(let i=backups-1;i>=0;i--)if(entries[i].stat)fs.renameSync(entries[i].file,entries[i+1].file)
 }
 // Called only after the server successfully binds and confirms storage.
 // Keep the newest previous-session chunk separately; reset in-session
 // rotation files so a fresh active log describes this run alone.
 let started=false
 function startDiagnosticSession(){
  if(started||level==='off')return
  started=true
  try{
   const directory=readyDirectory()
   const entries=Array.from({length:6},(_,i)=>safeFile(directory,i)),previous=safeFile(directory,'previous')
   const source=entries.find(e=>e.stat&&e.stat.size>0)
   if(source){if(previous.stat)fs.unlinkSync(previous.file);fs.renameSync(source.file,previous.file)}
   for(const e of entries)if(e!==source&&e.stat)fs.unlinkSync(e.file)
  }catch{if(!warned&&options.warn!==false){warned=true;try{console.warn('[Wallpaperdive] Diagnostic log reset unavailable; editor continues.')}catch{}}}
 }
 function append(record:object){
  try{
   const line=Buffer.from(JSON.stringify(record)+'\n','utf8')
   if(line.length>maxBytes)return
   const directory=readyDirectory()
   let target=safeFile(directory)
   if(target.stat&&target.stat.size+line.length>maxBytes){rotate(directory);target=safeFile(directory)}
   const fd=fs.openSync(target.file,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_APPEND|(fs.constants.O_NOFOLLOW??0),0o600)
   try{
    const actual=fs.fstatSync(fd)
    if(!actual.isFile()||actual.nlink!==1)throw Error('diagnostic file changed')
    const verified=safeFile(directory)
    if(!verified.stat||actual.dev!==verified.stat.dev||actual.ino!==verified.stat.ino)throw Error('diagnostic file changed')
    if(actual.size+line.length>maxBytes)return // another local process appended; do not exceed the cap
    fs.writeFileSync(fd,line)
   }finally{fs.closeSync(fd)}
   warned=false
  }catch{
   // Never forward a filesystem error/path or interrupt the main operation.
   if(!warned&&options.warn!==false){warned=true;try{console.warn('[Wallpaperdive] Diagnostic logfile unavailable; editor continues.')}catch{/* no-op */}}
  }
 }
 function record(phase:LogPhase,detail:LogDetails={},state?:RequestState){
  try{
   if(level==='off')return
   const safePhase=phaseSet.has(phase)?phase:'unknown',outcome=safeChoice(detail.outcome,outcomes)
   const error=safeError(detail.error)
   const failure=!!error||outcome==='error'||outcome==='cancelled'||safePhase==='server-error'||safePhase==='request-error'||safePhase==='provider-error'||safePhase==='cancelled'
   if(level==='errors'&&!failure)return
   if(state&&level==='normal'&&!failure&&(state.method!=='POST'||state.route==='/parallel-dday/open'&&['request-start','request-end'].includes(safePhase)))return
   const provider=safeChoice(detail.provider,providers),stats=safeStats(detail.stats),reason=safeChoice(detail.reason,reasons),field=safeChoice(detail.field,planFields),partRole=safeChoice(detail.partRole,partRoles),expectedParentRole=safeChoice(detail.expectedParentRole,partRoles),actualParentRole=safeChoice(detail.actualParentRole,partRoles)
   const rigTrace=safeTrace(detail.rigTrace),motionTrace=safeTrace(detail.motionTrace),side=safeChoice(detail.side,sides),limbKind=safeChoice(detail.limbKind,limbKinds),joint=safeChoice(detail.joint,joints),bend=safeChoice(detail.bend,bends),motionKind=safeChoice(detail.motionKind,motionKinds),faceKind=safeChoice(detail.faceKind,faceKinds),sideBasis=safeChoice(detail.sideBasis,sideBases),channel=safeChoice(detail.channel,channels),meshKind=safeChoice(detail.meshKind,meshes),meshMode=safeChoice(detail.meshMode,meshModes),clipKind=safeChoice(detail.clipKind,clipKinds)
   append({
    ts:new Date().toISOString(),
    ...(state?{request:state.id,method:state.method,route:state.route}:{route:'system'}),
    phase:safePhase,...(rigTrace?{rigTrace}:{}),...(motionTrace?{motionTrace}:{}),...(side?{side}:{}),...(limbKind?{limbKind}:{}),...(joint?{joint}:{}),...(bend?{bend}:{}),...(motionKind?{motionKind}:{}),...(faceKind?{faceKind}:{}),...(sideBasis?{sideBasis}:{}),...(channel?{channel}:{}),...(meshKind?{meshKind}:{}),...(meshMode?{meshMode}:{}),...(clipKind?{clipKind}:{}),...(outcome?{outcome}:{}),...(provider?{provider}:{}),...(reason?{reason}:{}),...(field?{field}:{}),...(partRole?{partRole}:{}),...(expectedParentRole?{expectedParentRole}:{}),...(actualParentRole?{actualParentRole}:{}),...(error?{error}:{}),...(stats?{stats}:{}),
   })
  }catch{/* diagnostics cannot affect an application operation */}
 }
 function beginDiagnosticRequest(method:unknown,url:unknown):RequestTrace {
  const id=randomUUID(),request=Object.freeze({id}),state={id,method:methodOf(method),route:normalizeRoute(url),started:performance.now(),ended:false,failed:false}
  states.set(request,state)
  record('request-start',{outcome:'start'},state)
  return request
 }
 function withDiagnosticRequest<T>(request:RequestTrace,fn:()=>T):T{
  const state=states.get(request)
  return state?context.run(state,fn):fn()
 }
 function logEvent(phase:LogPhase,detail:LogDetails={}){
  const state=context.getStore()
  try{if(state&&(phase==='request-error'||phase==='provider-error'||detail?.outcome==='error'))state.failed=true}catch{/* no-op */}
  record(phase,detail,state)
 }
 function endDiagnosticRequest(request:RequestTrace,status:number,cancelled=false){
  const state=states.get(request);if(!state||state.ended)return;state.ended=true
  const code=Number.isInteger(status)&&status>=100&&status<=599?status:undefined
  const outcome=cancelled?'cancelled':state.failed||code===undefined||code>=400?'error':'ok'
  record('request-end',{outcome,stats:{status:code,elapsedMs:Math.max(0,Math.round(performance.now()-state.started))}},state)
 }
 return {beginDiagnosticRequest,withDiagnosticRequest,logEvent,endDiagnosticRequest,startDiagnosticSession,newDiagnosticTrace}
}
const diagnostics=createDiagnostics(root,{level:levelOf(process.env.WALLPAPERDIVE_LOG)})
export const {beginDiagnosticRequest,withDiagnosticRequest,logEvent,endDiagnosticRequest,startDiagnosticSession,newDiagnosticTrace}=diagnostics
