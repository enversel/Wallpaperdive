import {w as workshopText} from "./workshop-messages"
import {isPsdLash} from '../../packages/psd-eye-material'
import {isPsdBrow} from '../../packages/brow-material'
import {UecoWorkshop} from './UecoWorkshop'
import {SEE_THROUGH_BF16_ID} from '../../packages/see-through'
import {wpdlSchema,type Wpdl,type ULayer} from '../../packages/ueco'
import type {StrReview} from '../server/str'
import './str.css'
import {LegGuideEditor} from './LegGuideEditor.tsx'
import {SeparatedPartsPreview} from './SeparatedPartsPreview'
import type {MotionQA} from '../server/motion-review'
import {deriveMotionConstraints,validateMotionAnatomy} from '../../packages/motion-anatomy'
import {JobElapsed} from './JobElapsed'
import {EditorErrorBoundary} from './EditorErrorBoundary'
import { useEffect,useRef,useState } from 'react'
import { createPortal } from 'react-dom'
import { WandSparkles, X } from 'lucide-react'
import { semanticPlan, type SemanticPlan } from '../../packages/decomposition'
import { project, type Asset,type BoneRig,type Layer,type Project,type Effects,type RigClickRegion } from '../../packages/schema'
import { render } from '../../packages/renderer'
import { validateRigDocument } from '../../packages/openbone-runtime'
import type {SegmentationEngines} from '../server/sam'
import type { DecompositionView } from '../server/decomposition'
import { api, post, locationOf, type Studio } from './studio'
import { Check, Icon,Field } from './controls'
import {autoBlinkClip,AUTO_BLINK_ID} from '../../packages/auto-blink'
import {createRigClip,deleteRigClip,MAX_CUSTOM_CLIPS,isCustomClip,playableClips,enableRigReact,resizeRigClip,setRigClipKey,type ClipProperty} from '../../packages/rig-clips'

type Motion={idleDuration:number;sway:number;blink:boolean;reaction:boolean}
type PsdMaterialProposal={token:string;previews:{id:string;name:string;original:string;preview:string}[]}
type RigDraft={job:string;bone:BoneRig;stats:Record<string,number>;warnings:string[];assets?:Asset[]}
type UpscaleProposal={token:string;assets:Asset[];before:string;after:string;parts:number;bytes:number;width:number;height:number;scale:2|4}
const defaultMotion:Motion={idleDuration:6,sway:.45,blink:true,reaction:true}
function replaceRig(p:Project,l:Layer,bone:BoneRig,assets:Asset[],effect?:Partial<Effects>){
 const all=new Map(p.assets.map(a=>[a.id,a]));for(const a of assets)all.set(a.id,a)
 // Keep the original image and create one independently movable character group.
 // Re-editing an approved rig replaces only that group, not the original layer.
 const id=l.boneRig?l.id:crypto.randomUUID()
 const rigLayer:Layer={...l,id,name:l.boneRig?l.name:'OpenBone · '+l.name.slice(0,65),boneRig:bone,rigClickRegions:undefined,rig:undefined,visible:true,frames:1,columns:1,gap:0,motion:'none',trigger:'off',keys:l.keys.map(k=>({...k,frame:0})),pose:{...l.pose,frame:0}}
 const layers=p.layers.flatMap(v=>v.id===l.id ? l.boneRig?[rigLayer]:[{...l,visible:false},rigLayer] : [v])
 return {next:project.parse({...p,schemaVersion:2,assets:[...all.values()],layers,effects:{...p.effects,...effect}}),id}
}
function RigPreview({scene,src}:{scene:Project,src:(id:string)=>string}){
 const canvas=useRef<HTMLCanvasElement>(null),player=useRef<ReturnType<typeof render>|null>(null)
 useEffect(()=>{ if(!canvas.current)return;const r=render(canvas.current,scene,src);r.limit(30);player.current=r;return()=>{r.destroy();player.current=null} },[scene])
 function pointer(e:React.MouseEvent<HTMLCanvasElement>,click=false){const c=e.currentTarget,r=c.getBoundingClientRect();player.current?.pointer((e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height,click)}
 return <canvas ref={canvas} width={768} height={432} aria-label="OpenBone 반응형 미리보기" onMouseMove={e=>pointer(e)} onClick={e=>pointer(e,true)} onMouseLeave={()=>player.current?.pointer(-100,-100)}/>
}
function hasCustomRig(l:Layer){const a=l.boneRig?.document.animations;return !!l.rigClickRegions?.length||Array.isArray(a)&&a.some(v=>v&&typeof v==='object'&&'id'in v&&typeof v.id==='string'&&v.id.startsWith('wd_action_'))}
export function DiveButton({s,a,l}:{s:Studio,a:Asset,l:Layer}){
 const [show,setShow]=useState(false),[brief,setBrief]=useState(''),[agentMethod,setAgentMethod]=useState<string>()
 useEffect(()=>{if(s.diveIntent?.layerId===l.id&&!l.locked){if(!hasCustomRig(l)||confirm(workshopText("rerigConfirm"))){setBrief(s.diveIntent.brief);setAgentMethod('str');setShow(true)}s.setDiveIntent(undefined)}},[s.diveIntent,l.id,l.locked])
 if(l.rig||l.locked||l.frames!==1||s.p.layers.some(x=>x.rig?.parent===l.id))return null
 if(a.category!=='캐릭터'&&!l.boneRig)return null
 return <><button className="outline wide" onClick={()=>{if(hasCustomRig(l)&&!confirm(workshopText("rerigConfirm")))return;setBrief('');setAgentMethod(undefined);setShow(true)}}><WandSparkles/>{l.boneRig?workshopText("editRig"):workshopText("autoRig")}</button>{show&&createPortal(<EditorErrorBoundary scope="dive-workshop" onClose={()=>setShow(false)}><DiveWorkshop s={s} a={a} l={l} initialBrief={brief} agentMethod={agentMethod} close={()=>setShow(false)}/></EditorErrorBoundary>,document.body)}</>
}
function DiveWorkshop({s,a,l,initialBrief,agentMethod,close}:{s:Studio,a:Asset,l:Layer,initialBrief:string,agentMethod?:string,close:()=>void}){
 const [stage,setStage]=useState<'choose'|'setup'|'edit'|'review'|'upscale'|'rig'>(agentMethod?'setup':'choose')
 const [brief,setBrief]=useState(initialBrief),[engines,setEngines]=useState<SegmentationEngines>(),[engine,setEngine]=useState(''),[groupOffload,setGroupOffload]=useState(true),[resolution,setResolution]=useState<1024|1280>(1280)
 const [doc,setDoc]=useState<Wpdl>(),[legacy,setLegacy]=useState<Wpdl>(),[candidates,setCandidates]=useState<Pick<ULayer,'id'|'name'|'role'|'side'>[]>([]),[status,setStatus]=useState<StrReview>(),[reviewDoc,setReviewDoc]=useState<Wpdl>(),[editorKey,setEditorKey]=useState(0),[inspect,setInspect]=useState(''),[draft,setDraft]=useState<DecompositionView>(),[proposal,setProposal]=useState<SemanticPlan>(),[jointApproved,setJointApproved]=useState(false)
 const [legGuideOpen,setLegGuideOpen]=useState(false)
 const [browChoice,setBrowChoice]=useState('all'),[browProposal,setBrowProposal]=useState<PsdMaterialProposal>()
 const [lashChoice,setLashChoice]=useState('all'),[lashProposal,setLashProposal]=useState<PsdMaterialProposal>()
 const [materialNotice,setMaterialNotice]=useState<string[]>([])
 const materialPending=!!browProposal||!!lashProposal
 const lashParts=draft?.parts.filter(isPsdLash)??[]
 const lashSelection=lashChoice==='all'?lashParts:lashParts.filter(p=>p.id===lashChoice)
 const browParts=draft?.parts.filter(isPsdBrow)??[]
 const browSelection=browChoice==='all'?browParts:browParts.filter(p=>p.id===browChoice)
 const browProvider=(s.imageProvider==='codex'||s.imageProvider==='api')&&s.activeImageProvider?.ready&&s.activeImageProvider.capabilities.referenceImageEdit==='ready'

 const [reviewDisplay,setReviewDisplay]=useState<'candidate'|'actual'>('candidate')
 const [upscaleModel,setUpscaleModel]=useState(''),[upscaleScale,setUpscaleScale]=useState<2|4>(2),[upscale,setUpscale]=useState<UpscaleProposal>(),[acceptedUpscale,setAcceptedUpscale]=useState<string>()
 const [rigReview,setRigReview]=useState<{job:string;review:string}>()
 const [rig,setRig]=useState<RigDraft>(),[rigScene,setRigScene]=useState<Project>(),[frame,setFrame]=useState(false)
 const [busy,work]=useState(''),[error,fail]=useState(''),[base]=useState(s.data.current),controller=useRef<AbortController|null>(null),file=useRef<HTMLInputElement>(null)
 const p=s.p,choices=engines?.engines.filter(e=>e.kind==='see-through')??[],available=choices.some(e=>e.id===engine&&e.installed),bf16=engine===SEE_THROUGH_BF16_ID
 const imageRepairProvider=s.providerInfo?.imageProviders.find(v=>v.id==='codex'),imageRepair=!!imageRepairProvider?.ready&&imageRepairProvider.capabilities.referenceImageEdit==='ready'&&(s.provider==='codex'||s.imageProvider==='codex')
 const upscaleChoices=engines?.engines.filter(e=>e.kind==='upscale')??[]
 const vision=!!s.activeProvider?.ready&&s.activeProvider.capabilities.imageInput==='ready'&&s.provider!=='mock'&&s.provider!=='manual'
 useEffect(()=>{const stop=()=>controller.current?.abort();window.addEventListener('dive-agent-cancel-dday',stop);return()=>{stop();window.removeEventListener('dive-agent-cancel-dday',stop)}},[])
 function refreshEngines(){fail('');void api('dive/engines').then((v:SegmentationEngines)=>{setEngines(v);setUpscaleModel(old=>v.engines.some(e=>e.id===old&&e.installed&&e.kind==='upscale')?old:v.engines.find(e=>e.kind==='upscale'&&e.installed)?.id??'');setEngine(old=>v.engines.some(e=>e.id===old&&e.installed&&e.kind==='see-through')?old:v.engines.find(e=>e.id===v.selected&&e.installed&&e.kind==='see-through')?.id??v.engines.find(e=>e.kind==='see-through'&&e.installed)?.id??'')}).catch(e=>fail(e.message))}
 useEffect(()=>{if(stage==='setup'||stage==='upscale')refreshEngines()},[stage])
 async function run(label:string,task:(ref:{id:string;revision:number;asset:string},signal:AbortSignal)=>Promise<void>){
  if(controller.current)return;const c=new AbortController();controller.current=c;work(label);fail('')
  try{if(s.data.current!==base)throw Error('장면이 변경되었습니다. 작업실을 다시 열어주세요.');const ref={...await s.flush(),asset:a.id};await task(ref,c.signal)}catch(e){fail(c.signal.aborted?'작업 중지됨. 완료된 STR 후보는 유지됩니다.':(e as Error).message)}finally{controller.current=null;work('')}
 }
 async function json(path:string,input:unknown,signal:AbortSignal){const r=await post(path,input,signal),v=await r.json();if(!r.ok)throw Error(v.error||'작업 실패');return v}
 function download(blob:Blob,name:string){const href=URL.createObjectURL(blob),link=document.createElement('a');link.href=href;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(href),10000)}
 function edit(d:Wpdl){setDoc(d);setEditorKey(k=>k+1);setStage('edit');setInspect('')}
 function start(){if(!available)return;void run(workshopText("localSegment"),async(ref,signal)=>{
  const v=await json('str/start',{...ref,engineId:engine,resolution,groupOffload:bf16&&groupOffload,brief,confirmed:true},signal),initial=wpdlSchema.parse(v.document);setCandidates(v.candidates)
  if(legacy){const layers=legacy.layers.map(l=>{const match=initial.layers.filter(c=>c.role===l.role&&c.side===l.side);return {...l,strCandidate:match.length===1?match[0].id:null}});edit(wpdlSchema.parse({...legacy,layers,strJob:initial.strJob,strBrief:brief,excludeUnassigned:true,boundaryPx:legacy.boundaryPx??3}));setLegacy(undefined)}else edit(initial)
 })}
 function onEdited(d:Wpdl){setDoc(d);void run(workshopText("layerComposition"),async(ref,signal)=>{const v:StrReview=await json('str/review',{...ref,document:d},signal);setStatus(v);setReviewDoc(d);setReviewDisplay('candidate');setStage('review');setInspect('')})}
 function restoreChanged(ids:string[],mode:'partial'|'full'='partial'){
  if(!status||!imageRepair||!ids.length)return
  const approved=status.rows.filter(r=>ids.includes(r.id)&&r.changed&&(mode==='full'?r.visible+r.hidden>0:r.missing>0))
  if(approved.length!==ids.length)return
  if(!confirm(mode==='full'?workshopText('fullRestoreConsent',{parts:approved.map(r=>r.name).join(', '),count:ids.length}):workshopText('partialRestoreConsent',{count:ids.length})+'\n'+approved.map(r=>r.name+' · '+r.missing+'px'+(r.excluded?workshopText('partialExcluded',{count:r.excluded}):'')).join('\n')+ '\n'+workshopText('partialRestoreTransfer',{count:ids.length})))return
  void run(mode==='full'?workshopText("fullRestore"):workshopText("partialRestore"),async(ref,signal)=>{
   let current=status
   for(const layer of ids){
    signal.throwIfAborted()
    const v=await json('str/repair',{...ref,job:current.job,review:current.review,layer,mode,provider:'codex',model:s.imageProvider==='codex'?s.imageModel:s.model,effort:s.imageProvider==='codex'?s.imageEffort:s.effort,confirmed:true},signal)
    const d=wpdlSchema.parse(v.document);current=v.status as StrReview
    setStatus(current);setDoc(d);setReviewDoc(d);setReviewDisplay('actual');setInspect(layer)
   }
  })
 }
 function cancelWhole(id:string){
  if(!reviewDoc||!status?.rows.some(r=>r.id===id&&r.whole))return
  const next=wpdlSchema.parse({...reviewDoc,layers:reviewDoc.layers.map(v=>v.id===id?{...v,strFullRepair:undefined}:v)})
  void run(workshopText("revertPart"),async(ref,signal)=>{const v:StrReview=await json('str/review',{...ref,document:next},signal);setStatus(v);setDoc(next);setReviewDoc(next);setReviewDisplay('actual');setInspect(id)})
 }
 async function attach(blob:Blob,ref:{id:string;revision:number},signal:AbortSignal,strReview?:{job:string;review:string}){
  const qs=new URLSearchParams({id:ref.id,revision:String(ref.revision),asset:a.id,confirmed:'true'}),r=await post('dive/psd-import?'+qs,blob,signal),v=await r.json()
  if(!r.ok)throw Error(v.error||'PSD 첨부 실패')
  setRigReview(strReview);setLegGuideOpen(false);setBrowChoice('all');setBrowProposal(undefined);setLashChoice('all');setLashProposal(undefined);setMaterialNotice([]);setDraft(v);setProposal(undefined);setJointApproved(false);setRig(undefined);setUpscale(undefined);setAcceptedUpscale(undefined);setStage('upscale');setInspect('')
  // STR restoration confirmation is the automatic entry point. Ask once for
  // bounded, user-selected ImageGen use (not for a new animation or rig).
  if(strReview)await prepareAutomaticMaterials(v,ref,signal)
 }
 function open(f:File){
  if(f.name.toLowerCase().endsWith('.wpdl')){
   void run(workshopText("loadWPDL"),async(ref,signal)=>{if(f.size>16*1024**2)throw Error('WPDL 크기 제한');const d=wpdlSchema.parse(JSON.parse(await f.text()));if(d.asset!==a.id||d.width!==a.width||d.height!==a.height)throw Error('다른 원본의 WPDL입니다.');if(!d.strJob){setLegacy(d);setBrief(d.strBrief??'');setStage('setup');return}const v=await json('str/open',{...ref,document:d},signal);setCandidates(v.candidates);setBrief(d.strBrief??'');edit(wpdlSchema.parse(v.document))})
  }else if(f.name.toLowerCase().endsWith('.psd')){
   if(f.size>64*1024**2){fail('PSD는 최대 64 MiB입니다.');return}
   if(confirm(workshopText("loadPSDConfirm")))void run(workshopText("loadPSD"),async(ref,signal)=>attach(f,ref,signal))
  }else fail('WPDL 또는 PSD 파일을 선택하세요.')
 }
 function saveWpdl(){if(doc)download(new Blob([JSON.stringify(doc)],{type:'application/json'}),a.name.replace(/\.[^.]+$/,'')+'-STR.wpdl')}
 function finish(attachNow:boolean){
  if(!status?.ready)return
  const missing=status.missing,excluded=status.excluded,incomplete=[...new Set([...status.empty,...status.unfinished])],whole=status.rows.filter(r=>r.whole)
  if(!confirm((attachNow&&status.eyeReadiness.status!=='compatible'?workshopText("blinkConsentWarn"):'')+(missing?workshopText('missingConsentWarn',{count:missing}):'')+(excluded?workshopText('excludedConsentWarn',{count:excluded}):'')+(incomplete.length?workshopText('emptyConsentWarn',{names:incomplete.join(', ')}):'')+(whole.length?workshopText('wholeConsentWarn',{names:whole.map(r=>r.name).join(', ')}):'')+(attachNow?workshopText('rigCompositeConsent'):workshopText('saveCompositeConsent'))))return
  void run(attachNow?workshopText("attachPSD"):workshopText("savePSD"),async(ref,signal)=>{
   const r=await post('str/export',{...ref,job:status.job,review:status.review,confirmed:true,allowMissing:missing>0,allowExcluded:excluded>0,allowIncomplete:incomplete.length>0,allowWhole:whole.length>0},signal)
   if(!r.ok)throw Error((await r.json()).error||'PSD 내보내기 실패')
   const blob=await r.blob();if(attachNow)await attach(blob,ref,signal,{job:status.job,review:status.review});else download(blob,a.name.replace(/\.[^.]+$/,'')+'-STR.psd')
  })
 }
 function exportGuidedPsd(){if(!draft)return;void run(workshopText("saveGuidedPSD"),async(ref,signal)=>{const r=await post('dive/psd-export',{id:ref.id,revision:ref.revision,job:draft.job,confirmed:true},signal);if(!r.ok)throw Error((await r.json()).error||'PSD 저장 실패');download(await r.blob(),a.name.replace(/\.[^.]+$/,'')+'-joints.psd')})}
 function saveLegGuides(plan:SemanticPlan){if(!draft)return;void run(workshopText("saveUserGuides"),async(ref,signal)=>{const v=await json('dive/psd-plan',{id:ref.id,revision:ref.revision,job:draft.job,plan,confirmed:true},signal);setDraft(v);setLegGuideOpen(false);setJointApproved(false);setProposal(undefined)})}
 async function requestMaterial(d:DecompositionView,ref:{id:string;revision:number},signal:AbortSignal,kind:'brow'|'closed-lash',ids:string[]){
  const result=await json('dive/psd-brow',{id:ref.id,revision:ref.revision,job:d.job,kind,parts:ids,provider:s.imageProvider,model:s.imageModel,effort:s.imageEffort,confirmed:true},signal)
  ;(kind==='brow'?setBrowProposal:setLashProposal)(result)
 }
 async function prepareAutomaticMaterials(d:DecompositionView,ref:{id:string;revision:number},signal:AbortSignal){
  const brows=d.parts.filter(isPsdBrow).filter(v=>!d.redrawnBrows?.includes(v.id))
  const lashes=d.parts.filter(isPsdLash).filter(v=>!d.closedLashes?.some(m=>m.partId===v.id))
  const notes:string[]=[]
  const eligible=(v:DecompositionView['parts'][number])=>v.box.width>=3&&v.box.height>=2&&v.box.width*v.box.height<=250_000
  if(!d.parts.some(isPsdBrow))notes.push('독립 눈썹 파츠가 없습니다. 원본을 유지하고 진행할 수 있습니다.')
  if(!d.parts.some(isPsdLash))notes.push('독립 속눈썹 파츠가 없어 감은 눈 생성이 생략됩니다. 이후 눈 깜빡임을 위해 눈 파츠 분리 및 검수가 필요합니다.')
  const tasks=[{kind:'brow' as const,name:'눈썹',parts:brows},{kind:'closed-lash' as const,name:'감은 눈',parts:lashes}].map(t=>({...t,ids:t.parts.filter(eligible).map(v=>v.id)}))
  for(const t of tasks){
   if(t.ids.length!==t.parts.length)notes.push(t.name+' · 크기 요건 미충족 파츠 제외 · 원본 유지')
   if(t.ids.length>4){notes.push(t.name+' · 4개 초과 · 수동으로 대상 선택');t.ids=[]}
  }
  const count=tasks.reduce((n,t)=>n+t.ids.length,0)
  if(!count){setMaterialNotice(notes);return}
  if(!browProvider){setMaterialNotice([...notes,'CLI 이미지 제공자 연결이 없어 자동 생성 생략 · 연결 후 수동 생성하거나 그대로 진행하세요.']);return}
  if(!confirm(workshopText('autoExpressionConfirm',{provider:s.imageProvider,count}))){
   setMaterialNotice([...notes,'자동 표정 소재 생성 건너뜀 · 필요하면 아래에서 재시도하세요.']);return
  }
  for(const task of tasks){
   if(!task.ids.length)continue
   try{signal.throwIfAborted();work(task.name+' 소재 자동 생성');await requestMaterial(d,ref,signal,task.kind,task.ids)}
   catch(e){if(signal.aborted)throw e;notes.push(task.name+' 생성 실패 · '+(e as Error).message+' · 기존 소재 유지, 수동 재시도 가능')}
  }
  setMaterialNotice(notes)
 }
 function prepareBrows(){
  if(!draft||!browProvider||!browSelection.length||browSelection.length>4||browProposal||upscale||legGuideOpen)return
  if(!confirm(workshopText('browConsent',{provider:s.imageProvider,count:browSelection.length})))return
  void run(workshopText("browMaterial"),async(ref,signal)=>{
   await requestMaterial(draft,ref,signal,'brow',browSelection.map(v=>v.id))
  })
 }
 function decideBrows(accept:boolean){
  if(!draft||!browProposal)return
  void run(accept?workshopText("browApprove"):workshopText("browReject"),async(ref,signal)=>{
   try{const v=await json('dive/psd-brow-decision',{id:ref.id,revision:ref.revision,job:draft.job,token:browProposal.token,accept,confirmed:true},signal);setDraft(v);setBrowProposal(undefined);setInspect('');setUpscale(undefined);setAcceptedUpscale(undefined)}
   finally{if(!accept)setBrowProposal(undefined)}

  })
 }
 function prepareLashes(){
  if(!draft||!browProvider||!lashSelection.length||lashSelection.length>4||lashProposal||upscale||legGuideOpen)return
  if(!confirm(workshopText('lashConsent',{provider:s.imageProvider,count:lashSelection.length})))return
  void run(workshopText("closedEye"),async(ref,signal)=>requestMaterial(draft,ref,signal,'closed-lash',lashSelection.map(v=>v.id)))
 }
 function decideLashes(accept:boolean){
  if(!draft||!lashProposal)return
  void run(accept?workshopText("eyeApprove"):workshopText("eyeReject"),async(ref,signal)=>{
   try{const v=await json('dive/psd-brow-decision',{id:ref.id,revision:ref.revision,job:draft.job,token:lashProposal.token,accept,confirmed:true},signal);setDraft(v);setLashProposal(undefined);setUpscale(undefined);setAcceptedUpscale(undefined)}
   finally{if(!accept)setLashProposal(undefined)}

  })
 }
 function startUpscale(scale:2|4=upscaleScale){
  if(!draft||materialPending||!upscaleChoices.some(e=>e.id===upscaleModel&&e.installed))return
  void run(workshopText("upscaleProgress",{count:scale}),async(ref,signal)=>{
   const v:UpscaleProposal=await json('dive/rig-upscale',{id:ref.id,revision:ref.revision,job:draft.job,engine:upscaleModel,scale,confirmed:true},signal)
   setUpscale(v);setUpscaleScale(v.scale)
  })
 }
 function continueRig(useUpscale:boolean){
  if(materialPending)return
  setAcceptedUpscale(useUpscale?upscale?.token:undefined);if(!useUpscale)setUpscale(undefined);setStage('rig')
 }
 function analyze(){if(!draft||!vision)return;if(!confirm('원본·합성본·파츠 시트·소유권/가림 마스크'+(rigReview?'·Marigold 깊이 지도':'')+'와 좌표/겹침 정보로 관절·부모 관계를 분석할까요? 연결된 CLI에 전송하며 픽셀은 바꾸지 않습니다.'))return;void run(workshopText("jointInference"),async(ref,signal)=>{const v=await json('dive/psd-analyze',{id:ref.id,revision:ref.revision,job:draft.job,provider:s.provider,model:s.model,effort:s.effort,brief,confirmed:true,lockRoles:!!rigReview,strReview:rigReview},signal);setProposal(semanticPlan.parse(v.plan))})}
 function applyPlan(){if(!draft||!proposal)return;void run(workshopText("applyJoint"),async(ref,signal)=>{const v=await json('dive/psd-plan',{id:ref.id,revision:ref.revision,job:draft.job,plan:proposal,confirmed:true},signal);setDraft(v);setProposal(undefined);setJointApproved(true)})}
 function build(){if(!draft||!jointApproved)return;void run(workshopText("buildProgress"),async(ref,signal)=>{
  const v:RigDraft=await json('dive/rig',{id:ref.id,revision:ref.revision,job:draft.job,motion:{...defaultMotion,sway:0,blink:false,reaction:false},pixel:l.pixel,confirmed:true,upscaleToken:acceptedUpscale},signal)
  const staged=replaceRig(p,l,v.bone,[...draft.parts.map(x=>x.asset),...v.assets??[]]),layer=staged.next.layers.find(x=>x.id===staged.id)!
  setRigScene({...staged.next,layers:[{...layer,pose:{...layer.pose,x:.5,y:.5,scale:.8,rotation:0,opacity:1},keys:[],follow:0}],effects:{...staged.next.effects,weather:'off',clock:false,caption:'',parallax:0,pulse:0,audio:false},fit:'contain'});setRig(v);setFrame(false)
 })}
 function approve(){if(!rig||!draft)return;void run(workshopText("approveRig"),async(ref,signal)=>{
  const expected=replaceRig(p,l,rig.bone,[...draft.parts.map(x=>x.asset),...rig.assets??[]]),result=await json('dive/decide',{id:ref.id,revision:ref.revision,job:rig.job,accept:true},signal)
  if(s.data.current!==base)throw Error('장면이 변경되었습니다.')
  const ids=new Set((result.assets as Asset[]).map(x=>x.id));if(rig.bone.assetIds.some(id=>!ids.has(id)))throw Error('승인 파트 불일치')
  s.commit(expected.next);s.select(expected.id);s.setTab(2);s.play(true);close()
 })}
 function leave(){if(busy){controller.current?.abort();return}if(doc&&!confirm(workshopText("closeWorkshopConfirm")))return;if(draft)void api('dive/finish',{id:p.id,revision:s.data.rev,job:draft.job,accept:false}).catch(()=>{});if(rig)void api('dive/decide',{id:p.id,revision:s.data.rev,job:rig.job,accept:false}).catch(()=>{});close()}
 const image=locationOf(p,a.id),strUrl=(kind:string)=>'/str-image/'+p.id+'/'+a.id+'/'+status!.job+'/'+status!.review+'/'+kind
 const partUrl=(id:string)=>'/dive-part/'+p.id+'/'+draft!.job+'/'+id+'/image?v='+encodeURIComponent(draft!.parts.find(v=>v.id===id)?.asset.id??'')
 const compositeUrl=draft?'/dive-composite/'+p.id+'/'+draft.job+'?v='+encodeURIComponent(browParts.map(v=>v.asset.id).join(',')):''
 const pair=(right:string,label?:string)=><div className="ueco-compare"><figure><figcaption>{workshopText("sourceFixed")}</figcaption><img alt={workshopText("sourceCompare")} src={image}/></figure><figure><figcaption>{label??(inspect?workshopText("selectedPart"):workshopText("compositeFixed"))}</figcaption><img alt={workshopText("composite")} src={right}/></figure></div>
 if(stage==='edit'&&doc)return <><UecoWorkshop key={editorKey} s={s} a={a} initialDocument={doc} candidates={candidates} onDocumentChange={setDoc} onEdited={onEdited} close={leave} back={()=>{if(status&&reviewDoc){if(confirm(workshopText("lastCompositeConfirm"))){setDoc(reviewDoc);setStage('review')}}else if(confirm(workshopText("modelBackConfirm")))setStage('setup')}} busy={!!busy}/>{(busy||error)&&<div className="str-overlay" role={error?'alert':undefined}>{busy&&<>{busy} <JobElapsed active/> <button onClick={()=>controller.current?.abort()}>{workshopText("stop")}</button></>}{error&&<>{error} <button onClick={()=>fail('')}>{workshopText("close")}</button></>}</div>}</>
 return <div className="shade" role="dialog" aria-label={workshopText("workshop")}><div className="workshop dive-workshop" data-agent-str={stage} data-agent-job={busy?'busy':'idle'} data-agent-rig-state={rig?'rig':draft?'draft':'outline'}>
 <h3><WandSparkles/> {workshopText("strTitle")} <b/><small>{a.width} × {a.height}</small><Icon title={workshopText("closeDive")} i={X} disabled={!!busy} click={leave}/></h3>
 <div className="parts-grid"><section className="part-canvas str-canvas" tabIndex={0} aria-label={workshopText("partScroll")}>
 {(stage==='upscale'||stage==='rig')&&legGuideOpen&&draft?<LegGuideEditor key={draft.job} draft={draft} src={compositeUrl} busy={!!busy} onSave={saveLegGuides} onCancel={()=>setLegGuideOpen(false)}/>:stage==='upscale'&&upscale?<TextureComparison key={upscale.token} value={upscale}/>:rig&&rigScene?(frame?<img alt={workshopText("stillPose")} src={'/dive-rig-preview/'+p.id+'/'+rig.job}/>:<RigPreview scene={rigScene} src={id=>id===a.id?image:'/dive-rig-image/'+p.id+'/'+rig.job+'/'+id}/>):stage==='review'&&status?<>{pair(strUrl(inspect||(reviewDisplay==='candidate'?'_candidate-composite':'composite')),inspect.startsWith('_previous-')?workshopText("previousRestored"):inspect?workshopText("selectedPart"):reviewDisplay==='candidate'?workshopText("candidateSource"):workshopText("actualSource"))}<section className="str-sheet"><h4>{workshopText('partsSheet',{count:status.rows.length})}</h4><div>{status.rows.map(row=><figure key={row.id}><img alt={row.name} src={strUrl(row.id)} onClick={()=>setInspect(row.id)}/><figcaption>{row.name} · {row.width}×{row.height}<br/>{row.visible}px 원본 · {row.hidden}px 가림{row.missing>0&&<span className="warn"> · 미복원 {row.missing}px</span>}{row.excluded>0&&<span className="warn"> · 범위 밖 {row.excluded}px 제외</span>}{row.changed&&' · 변경됨'}{row.repaired&&' · 추가 복원'}{row.whole&&' · 전체 파츠 복원'}{row.seamPixels>0&&' · 접합 틈 보정 '+row.seamPixels+'px'}{row.sourceFallback>0&&<span className="warn"> · 가시부 생성 누락 {row.sourceFallback}px 원본 유지</span>}</figcaption>{!row.candidate&&<small>{row.whole?'전체 ImageGen · See-through 후보 미연결':row.repaired?'추가 복원 패치 · See-through 후보 미연결':'원본만 · 후보 미연결'}</small>}{row.candidate&&<><button onClick={()=>setInspect('raw-'+row.candidateId)}>{workshopText("candidateRaw")}</button><button onClick={()=>setInspect('depth-'+row.candidateId)}>{workshopText("depth")}</button></>}{row.changed&&row.visible+row.hidden>0&&<button disabled={!imageRepair} onClick={()=>restoreChanged([row.id],'full')}>{row.name} 전체 파츠 복원 (1회)</button>}{row.whole&&<><button onClick={()=>setInspect('_previous-'+row.id)}>{workshopText("comparePrevious")}</button><button onClick={()=>setInspect(row.id)}>{workshopText("viewFull")}</button><button onClick={()=>cancelWhole(row.id)}>{workshopText("cancelFull")}</button></>}</figure>)}</div></section></>:draft?<>{pair(inspect?partUrl(inspect):compositeUrl)}<SeparatedPartsPreview parts={draft.parts} src={partUrl} inspect={setInspect}/></>:<img alt={workshopText("beforeSegmentation")} src={image} style={{maxWidth:'100%',maxHeight:'65vh',objectFit:'contain'}}/>}
 </section><section className="part-tools"><fieldset disabled={!!busy}>
 {stage==='choose'?<><h4>{workshopText("readyHeading")}</h4><p>{workshopText("strPipeline")}</p><input ref={file} hidden type="file" accept=".wpdl,.psd,application/vnd.adobe.photoshop,application/json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)open(f)}}/><button className="primary wide" onClick={()=>file.current?.click()}>{workshopText("open")}</button><button className="outline wide" onClick={()=>setStage('setup')}>{workshopText("create")}</button><p>{workshopText("openHint")}</p></>:stage==='setup'?<><h4>{workshopText("setupHeading")}</h4>{legacy&&<p>이전 WPDL의 올가미·순서를 유지하고 새 복원 후보를 연결합니다. 연결되지 않은 레이어는 편집 화면에서 직접 후보를 선택할 수 있습니다.</p>}<label>{workshopText("version")} <select aria-label={workshopText("version")} value={engine} onChange={e=>setEngine(e.target.value)}><option value="">{workshopText("selectModel")}</option>{choices.map(x=><option key={x.id} value={x.id} disabled={!x.installed}>{x.name} · {x.installed?workshopText("installed"):workshopText("notInstalled")}</option>)}</select></label><button onClick={refreshEngines}>{workshopText("refreshModels")}</button>{!available&&<p className="warn">{workshopText("modelDownload")}</p>}
 <label>{workshopText("cmdOptions")} <select aria-label={workshopText("strOptions")} value={bf16&&groupOffload?'group_offload':''} onChange={e=>setGroupOffload(e.target.value==='group_offload')}><option value="">{workshopText("none")}</option>{bf16&&<option value="group_offload">{workshopText("lowVRAM")}</option>}</select></label><label>{workshopText("resolution")} <select aria-label={workshopText("strResolution")} value={resolution} onChange={e=>setResolution(+e.target.value===1024?1024:1280)}><option value={1280}>1280</option><option value={1024}>1024</option></select></label>
 <label>{workshopText("requirements")}<textarea aria-label={workshopText("strRequirements")} value={brief} maxLength={4000} onChange={e=>setBrief(e.target.value)} placeholder={workshopText("strRequirementsPlaceholder")}/></label><p>{workshopText("modelHint")}</p><p>표정용 감은 눈이나 새 입 모양은 See-through 기본 복원에 포함되지 않습니다. 윙크를 만들려면 편집기의 칼로 좌우 눈 파츠(흰자·눈동자·속눈썹)를 나누고 화면 좌우를 확인하세요.</p><button className="primary wide" data-agent-target="rig-analyze" disabled={!available} onClick={start}>{workshopText("startSTR")}</button><button onClick={()=>{setLegacy(undefined);setStage('choose')}}>{workshopText("back")}</button></>:stage==='review'&&status?<><h4>{workshopText("reviewHeading")}</h4><p>원본 좌표 고정 · 미지정 배경 {status.unassigned.toLocaleString()}px 제외</p><p>가림 미복원 {status.missing.toLocaleString()}px {status.partial>0&&' · 반투명 경계 '+status.partial+'px'}</p><section className="str-review-missing" aria-label={workshopText("blinkReq")}><h4>눈 깜빡임 요건 · {status.eyeReadiness.status==='compatible'?workshopText("checkedSegmentation"):workshopText("checkRequired")}</h4><p className={status.eyeReadiness.status==='compatible'?'':'warn'}>{status.eyeReadiness.status==='compatible'?'실제 PSD 파츠의 기본 눈꺼풀 기하 요건 충족 · '+(status.eyeReadiness.mode==='split'?workshopText("splitEyes"):workshopText("pairedEyes")):workshopText("blinkNotGuaranteed")}</p>{status.eyeReadiness.components.map(c=><p key={c.kind} className={c.count?'':'warn'}>{c.count?'✓':'⚠'} {c.label} · {c.count?c.names.join(', '):workshopText("none")}</p>)}{status.eyeReadiness.issues.map((v,i)=><p key={'eye-issue-'+i} className="warn">{v}</p>)}{status.eyeReadiness.actions.map((v,i)=><p key={'eye-action-'+i}>{v}</p>)}{status.eyeReadiness.related.map(r=><button key={'eye-part-'+r.id} onClick={()=>{setReviewDisplay('actual');setInspect(r.id)}}>{r.name} 실제 파츠 확인</button>)}<p>이 검사는 실제 PSD 픽셀·역할·이름 기준입니다. 리깅 시작 시 업스케일링 전에 감은 눈 및 눈썹 소재를 자동으로 준비하며, 실제 눈꺼풀 기능은 관절 검증 이후 확인합니다. 깜빡임이 필요 없으면 그대로 리깅할 수 있습니다.</p>{status.eyeReadiness.status!=='compatible'&&<button onClick={()=>doc&&edit(doc)}>{workshopText("editEye")}</button>}</section>{status.excluded>0&&<div className="str-review-missing" aria-label="가림 범위 제외 목록"><p className="warn">가림 범위 밖 {status.excluded.toLocaleString()}px 제외. 상위 레이어가 가리지 않는 브러시 영역은 복원하지 않습니다. 유효 영역은 계속 복원·리깅할 수 있습니다.</p>{status.rows.filter(r=>r.excluded>0).map(r=><button key={'excluded-'+r.id} onClick={()=>setInspect(r.id)}>{r.name} · 범위 밖 {r.excluded.toLocaleString()}px 제외</button>)}</div>}{status.empty.length>0&&<p className="warn">빈 레이어 (이번 결과에서 제외): {status.empty.join(', ')}</p>}{status.unfinished.length>0&&<p className="warn">미완성 레이어 (이번 결과에서 제외): {status.unfinished.join(', ')}</p>}{!status.ready&&<p className="warn">내보낼 유효 레이어가 없습니다.</p>}{status.missing>0&&<><p className="warn">실제 PSD의 미복원 영역 합계입니다. 아래 파츠를 선택해 확인하고, 편집기에서 후보 연결 또는 가림 마스크를 수정하거나, 변경된 레이어의 부족한 영역만 추가 복원할 수 있습니다. 기존 후보가 채운 부분에는 추가 생성하지 않습니다.</p><div className="str-review-missing" aria-label="미복원 파츠 목록">{status.rows.filter(r=>r.missing>0).map(r=><button key={r.id} onClick={()=>setInspect(r.id)}>{r.name} · {r.missing.toLocaleString()}px · {r.candidate?'후보 범위 부족':'후보 미연결'}{r.changed?' · 변경됨':''}</button>)}</div>{status.rows.some(r=>r.changed&&r.missing>0)&&<><p>변경된 레이어의 가림만 선택 복원 (Codex ImageGen). See-through 전체 재실행 없음.</p>{!imageRepair&&<p className="warn">Codex 이미지 편집이 가능한 CLI 연결이 필요합니다.</p>}{status.rows.filter(r=>r.changed&&r.missing>0).map(r=><button key={'repair-'+r.id} disabled={!imageRepair} onClick={()=>restoreChanged([r.id])}>{r.name}만 추가 복원 (1회)</button>)}<button className="outline wide" disabled={!imageRepair} onClick={()=>restoreChanged(status.rows.filter(r=>r.changed&&r.missing>0).map(r=>r.id))}>변경된 미복원 레이어 모두 추가 복원 ({status.rows.filter(r=>r.changed&&r.missing>0).length}회)</button></>}</>}<p>파츠 시트의 전체 파츠 복원 버튼은 변경된 레이어의 가시부와 가림을 통째로 새로 그립니다. 이전 파츠와 비교 또는 취소할 수 있습니다. 기본 부분 복원은 가시 픽셀을 보존합니다.</p>{status.rows.some(r=>r.whole)&&<p className="warn">전체 복원을 적용한 파츠는 가시부 색·선도 교체됩니다. 가시부 생성 누락은 원본으로 보완합니다.</p>}<p>{workshopText("candidateComparisonHint")}</p><button aria-pressed={!inspect&&reviewDisplay==='candidate'} onClick={()=>{setInspect('');setReviewDisplay('candidate')}}>{workshopText("candidateComposite")}</button><button aria-pressed={!inspect&&reviewDisplay==='actual'} onClick={()=>{setInspect('');setReviewDisplay('actual')}}>{workshopText("actualComposite")}</button><button onClick={()=>doc&&edit(doc)}>{workshopText("editOcclusion")}</button><button onClick={saveWpdl}>{workshopText("saveWPDL")}</button><button className="outline wide" disabled={!status.ready} onClick={()=>finish(false)}>{workshopText("savePSD")}</button><button className="primary wide" data-agent-target="rig-split" disabled={!status.ready} onClick={()=>finish(true)}>{workshopText("startRig")}</button></>:stage==='upscale'&&draft?<><h4>{workshopText("upscaleHeading")}</h4>{!upscale&&<><section aria-label="독립 눈썹 소재 교체"><h4>{workshopText("browRedraw")}</h4>{materialNotice.map((v,i)=><p className="warn" key={i}>{v}</p>)}<p>{workshopText("browHint")}</p>{browParts.length?<><label>{workshopText("browTarget")}<select aria-label={workshopText("browSelect")} value={browChoice} disabled={!!browProposal||legGuideOpen} onChange={e=>setBrowChoice(e.target.value)}><option value="all">전체 ({browParts.length}개)</option>{browParts.map(v=><option key={v.id} value={v.id}>{v.name}{draft.redrawnBrows?.includes(v.id)?' · 교체 완료':''}</option>)}</select></label>{!browProvider&&<p className="warn">{workshopText("connectImageCLI")}</p>}<button className="outline wide" disabled={!browProvider||!browSelection.length||browSelection.length>4||!!browProposal||legGuideOpen} onClick={prepareBrows}>눈썹 다시 그리기 ({browSelection.length}회)</button>{draft.redrawnBrows?.length? <><p>{draft.redrawnBrows.length}개 눈썹 교체 승인 완료</p><button disabled={!!browProposal||legGuideOpen} onClick={exportGuidedPsd}>눈썹 교체본 PSD 저장</button></>:null}{browProposal&&<div className="result">{browProposal.previews.map(v=><div key={v.id}><p>{v.name} · 기존 / 새 눈썹</p><div className="pair"><img alt="기존 눈썹" src={'data:image/png;base64,'+v.original} style={{width:'100%',imageRendering:'pixelated'}}/><img alt="새 눈썹" src={'data:image/png;base64,'+v.preview} style={{width:'100%',imageRendering:'pixelated'}}/></div></div>)}<button className="primary wide" onClick={()=>decideBrows(true)}>{workshopText("browApprove")}</button><button onClick={()=>decideBrows(false)}>{workshopText("browReject")}</button></div>}</>:<p>독립 눈썹 파츠가 없습니다. 분절에서 눈썹을 별도로 지정하세요.</p>}</section><section aria-label={workshopText("closedEye")}><h4>{workshopText("prepareEye")}</h4><p>{workshopText("closedEyeHint")}</p>{lashParts.length?<><label>대상 속눈썹<select aria-label="감은 눈 소재 대상" value={lashChoice} disabled={!!lashProposal||legGuideOpen} onChange={e=>setLashChoice(e.target.value)}><option value="all">전체 ({lashParts.length}개)</option>{lashParts.map(v=><option key={v.id} value={v.id}>{v.name}{draft.closedLashes?.some(m=>m.partId===v.id)?' · 생성 완료':''}</option>)}</select></label>{!browProvider&&<p className="warn">{workshopText("connectImageCLI")}</p>}<button className="outline wide" disabled={!browProvider||!lashSelection.length||lashSelection.length>4||!!lashProposal||legGuideOpen} onClick={prepareLashes}>감은 눈 소재 생성 ({lashSelection.length}회)</button>{!!draft.closedLashes?.length&&<><p>{draft.closedLashes.length}개 감은 눈 소재 승인 완료</p><button disabled={materialPending||legGuideOpen} onClick={exportGuidedPsd}>표정 소재 포함 PSD 저장</button></>}{lashProposal&&<div className="result">{lashProposal.previews.map(v=><div key={v.id}><p>{v.name} · 열린 눈 / 감은 눈</p><div className="pair"><img alt="기존 열린 눈" src={'data:image/png;base64,'+v.original}/><img alt="새 감은 눈 소재" src={'data:image/png;base64,'+v.preview}/></div></div>)}<button className="primary wide" onClick={()=>decideLashes(true)}>{workshopText("eyeApprove")}</button><button onClick={()=>decideLashes(false)}>{workshopText("eyeReject")}</button></div>}</>:<p className="warn">독립 속눈썹 파츠가 없습니다. 이후 필요하면 레이어를 수정하세요. 그대로 진행할 수 있습니다.</p>}</section><button className="outline wide" disabled={legGuideOpen||materialPending} onClick={()=>setLegGuideOpen(true)}>{workshopText("guideOptional")}</button><p>골반·무릎·발목을 직접 지정해 합쳐진 다리 파츠에도 실제 관절 체인을 만듭니다. 지정 {draft.plan.parts.filter(v=>v.legGuide).length}개. 필요하지 않으면 건너뛰세요.</p>{draft.plan.parts.some(v=>v.legGuide)&&<button disabled={legGuideOpen} onClick={exportGuidedPsd}>{workshopText("saveGuidedPSD")}</button>}</>}<p>{workshopText("upscaleDesc")}</p>{upscale?<><p>{upscale.scale}배 · {upscale.parts}개 파츠 · {(upscale.bytes/1024**2).toFixed(1)} MiB · 휠 확대/축소, 드래그 이동</p><button className="primary wide" onClick={()=>continueRig(true)}>{workshopText("continue")}</button>{upscale.scale===2&&<button className="outline wide" onClick={()=>startUpscale(4)}>4배로 다시 비교</button>}<button className="outline wide" onClick={()=>{setUpscale(undefined);setAcceptedUpscale(undefined)}}>{workshopText("cancelUpscale")}</button></>:<><label>{workshopText("upscaleModel")}<select aria-label={workshopText("upscaleModel")} value={upscaleModel} onChange={e=>setUpscaleModel(e.target.value)}><option value="">{workshopText("selectModel")}</option>{upscaleChoices.map(e=><option key={e.id} value={e.id} disabled={!e.installed}>{e.name} · {e.installed?workshopText("installed"):workshopText("notInstalled")}</option>)}</select></label><label>{workshopText("upscaleFactor")}<select aria-label={workshopText("upscaleFactor")} value={upscaleScale} onChange={e=>setUpscaleScale(+e.target.value===4?4:2)}><option value={2}>2× (기본)</option><option value={4}>4× (고해상도)</option></select></label>{upscaleScale===4&&<p className="warn">4배는 2배보다 텍스처 픽셀이 4배 많습니다. Real-CUGAN은 2회, Anime6B는 네이티브 4배 1회 처리합니다. 예산 초과 시 2배로 재시도할 수 있습니다.</p>}<button onClick={refreshEngines}>{workshopText("refreshModels")}</button><button className="primary wide" disabled={legGuideOpen||materialPending||!upscaleChoices.some(e=>e.id===upscaleModel&&e.installed)} onClick={()=>startUpscale()}>{workshopText("runUpscale")}</button><button className="outline wide" disabled={legGuideOpen||materialPending} onClick={()=>continueRig(false)}>{workshopText("skipUpscale")}</button></>}</>:draft&&!rig?<><h4>{workshopText("attachHeading")}</h4><p>원본 좌표 레이어 {draft.parts.length}개. 부모·관절만 AI로 분석합니다. 원본·조립본·파츠·가림 마스크{rigReview?"·깊이 지도":""} 및 CPU 연결 후보를 활용합니다.</p><textarea value={brief} maxLength={4000} aria-label="리깅 요구사항" onChange={e=>setBrief(e.target.value)}/><button onClick={()=>setInspect('')}>{workshopText("reviewComposite")}</button><button className="outline wide" disabled={legGuideOpen} onClick={()=>setLegGuideOpen(true)}>다리 관절 가이드 다시 편집</button>{draft.plan.parts.some(v=>v.legGuide)&&<button disabled={legGuideOpen} onClick={()=>setProposal(draft.plan)}>현재 수동 관절 계획 검수 (AI 없이)</button>}<button className="outline wide" disabled={legGuideOpen||!vision} data-agent-target="str-joint-analyze" onClick={analyze}>{workshopText("jointInference")}</button>{!vision&&<p className="warn">이미지 분석을 지원하는 CLI를 연결하세요.</p>}{proposal&&<div className="result">{proposal.parts.map(v=><p key={v.id}>{v.name} · {v.parentId??'자동 연결'}</p>)}<button className="primary" data-agent-target="str-joint-approve" onClick={applyPlan}>{workshopText("approveJoint")}</button><button onClick={()=>setProposal(undefined)}>{workshopText("reject")}</button></div>}<button className="primary wide" disabled={legGuideOpen||!jointApproved} data-agent-target="rig-build" onClick={build}>{workshopText("buildRig")}</button></>:rig?<><h4>{workshopText("rigReviewHeading")}</h4><p>{workshopText("firstRigHint")}</p><button onClick={()=>setFrame(v=>!v)}>{frame?'반응 미리보기':'정지 포즈 검수'}</button>{rig.warnings.map((w,i)=><p className="warn" key={i}>{w}</p>)}<p>{Object.entries(rig.stats).map(([k,v])=>k+' '+v).join(' · ')}</p><button onClick={()=>{void api('dive/decide',{id:p.id,revision:s.data.rev,job:rig.job,accept:false}).catch(()=>{});setRig(undefined)}}>관절 재검수</button><button className="primary wide" data-agent-target="rig-approve" onClick={approve}>{workshopText("approveRig")}</button></>:null}
 </fieldset>{busy&&<p>{busy} <JobElapsed active/> <button data-agent-cancel onClick={()=>controller.current?.abort()}>{workshopText("stop")}</button></p>}{error&&<p role="alert" className="warn">{error}</p>}</section></div></div></div>
}

import {restoreRigTextures} from '../../packages/rig-textures.ts'

function TextureComparison({value}:{value:UpscaleProposal}){
 const [zoom,setZoom]=useState(1),[pan,setPan]=useState({x:0,y:0}),[fit,setFit]=useState(1)
 const wrap=useRef<HTMLDivElement>(null),drag=useRef<{x:number;y:number;px:number;py:number}|null>(null)
 useEffect(()=>{const e=wrap.current;if(!e)return;const resize=()=>setFit(Math.min(e.clientWidth/value.width,e.clientHeight/value.height));const o=new ResizeObserver(resize);o.observe(e);resize();const wheel=(event:WheelEvent)=>{event.preventDefault();setZoom(z=>Math.max(.4,Math.min(12,z*(event.deltaY<0?1.15:1/1.15))))};e.addEventListener('wheel',wheel,{passive:false});return()=>{o.disconnect();e.removeEventListener('wheel',wheel)}},[value])
 const style={width:value.width*fit*zoom,height:value.height*fit*zoom,transform:'translate(-50%, -50%) translate('+pan.x+'px,'+pan.y+'px)'}
 return <div className="str-split-compare" ref={wrap} aria-label="업스케일 좌우 비교" onPointerDown={e=>{if(e.button!==0)return;drag.current={x:e.clientX,y:e.clientY,px:pan.x,py:pan.y};e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{const d=drag.current;if(d)setPan({x:d.px+e.clientX-d.x,y:d.py+e.clientY-d.y})}} onPointerUp={()=>{drag.current=null}} onPointerCancel={()=>{drag.current=null}}>
 <img draggable={false} alt="일반 복원본" src={'data:image/png;base64,'+value.before} style={style}/>
 <div className="str-split-right"><img draggable={false} alt="업스케일 복원본" src={'data:image/png;base64,'+value.after} style={style}/></div>
 <div className="str-split-divider"/><span className="str-split-label left">일반 복원본</span><span className="str-split-label right">업스케일 {value.scale}×</span>
 <button className="str-split-reset" onPointerDown={e=>e.stopPropagation()} onClick={()=>{setZoom(1);setPan({x:0,y:0})}}>화면 맞춤 · {Math.round(zoom*100)}%</button></div>
}
function RigUpscale({s,l}:{s:Studio,l:Layer}){
 const rig=l.boneRig!
 if(!rig.textureScale)return null
 return <><p>{rig.textureScale}배 텍스처 적용됨</p><button className="outline wide" disabled={l.locked} onClick={()=>{if(!confirm(workshopText("restoreTextureConfirm")))return;try{s.edit({boneRig:restoreRigTextures(rig,s.data.current.assets)},l.id)}catch(e){s.report(e)}}}>원본 텍스처로 되돌리기</button></>
}

export function BoneControls({s,l,motions=true}:{s:Studio,l:Layer,motions?:boolean}){
 const rig=l.boneRig,[selected,setSelected]=useState(''),[exporting,setExporting]=useState(false),[audit,setAudit]=useState<{parts:number;armChains:number;legChains:number;ambiguousChains:number;boundParts:number;unboundParts:number;warnings:string[]}>(),[auditing,setAuditing]=useState(false),auditRequest=useRef(0)
 useEffect(()=>{auditRequest.current++;setAudit(undefined);setAuditing(false)},[l.id,rig])
 if(!rig)return null
 let doc:ReturnType<typeof validateRigDocument>;try{doc=validateRigDocument(rig.document,rig.assetIds)}catch{return <p className="warn">리깅 형식을 다시 확인하세요.</p>}
 const bone=doc.skeleton.bones.find(x=>x.id===selected&&!x.id.startsWith('wd_eye_mask_bone_'))||doc.skeleton.bones[0]
 function editBone(field:'x'|'y'|'rotation',value:number){if(!bone||!Number.isFinite(value)||Math.abs(value)>10000)return;try{const d=structuredClone(doc),b=d.skeleton.bones.find(x=>x.id===bone.id)!;b[field]=value;validateRigDocument(d,rig!.assetIds);s.edit({boneRig:{...rig!,document:d as unknown as Record<string,unknown>}},l.id,'bone-'+bone.id+'-'+field)}catch(e){s.report(e)}}
 async function inspectRig(){const n=++auditRequest.current;setAuditing(true);setAudit(undefined);try{const r=await api('dive/rig-diagnostic',{...(await s.flush()),layer:l.id});if(auditRequest.current===n)setAudit(r)}catch(e){if(auditRequest.current===n)s.report(e)}finally{if(auditRequest.current===n)setAuditing(false)}}
 async function exportHtml(pack=false){setExporting(true);try{const res=await post(pack?'dive/asset-pack':'dive/standalone',{...(await s.flush()),layer:l.id});if(!res.ok)throw Error((await res.json()).error);const u=URL.createObjectURL(await res.blob()),link=document.createElement('a');link.href=u;link.download=pack?'OpenBone-character.zip':'OpenBone-character.html';link.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}catch(e){s.report(e)}finally{setExporting(false)}}
 return <>
  <h4>OpenBone 2D 리깅</h4><button className="outline wide" disabled={exporting} onClick={()=>void exportHtml()}>캐릭터 단독 HTML 다운로드</button><button className="outline wide" disabled={exporting} onClick={()=>void exportHtml(true)}>OpenBone 에셋 팩 ZIP 다운로드</button><p>원본 PNG·네이티브 .obone·아틀라스·런타임 JSON/JS·독립 HTML을 ZIP으로 저장합니다. Spine .skel 형식이 아닙니다.</p>
  <p>단독 검수용 HTML입니다. 사용자 클릭 영역은 전체 월페이퍼 내보내기에서 작동합니다.</p>
  <Check text="메쉬 애니메이션 켜기" value={rig.enabled} set={enabled=>s.edit({boneRig:{...rig,enabled}})}/>
  <p>{doc.skeleton.bones.length}개 뼈대 · {doc.animations.length}개 애니메이션 · {rig.stateMachine}</p>
  <button className="outline wide" disabled={auditing} onClick={()=>void inspectRig()}>{auditing?'리그 진단 중':'현재 리그 진단 · 로그 기록'}</button>{audit&&<div className="result"><p>확인된 IK 체인: 팔 {audit.armChains} / 다리 {audit.legChains} · 방향 미확정 {audit.ambiguousChains}</p><p>파츠 연결 {audit.boundParts}/{audit.parts} · 기존 리그 유지 · CLI 호출 없음</p>{audit.warnings.map((w,i)=><p className="warn" key={i}>{w}</p>)}</div>}
  <label className="row">{workshopText("bone")}<select aria-label="OpenBone 뼈대" value={bone?.id||''} onChange={e=>setSelected(e.target.value)}>{doc.skeleton.bones.filter(b=>!b.id.startsWith('wd_eye_mask_bone_')).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
  {bone&&(['x','y','rotation'] as const).map(field=><label key={field} className="row">{field}<input type="number" min={-10000} max={10000} step={.5} value={bone[field]} onChange={e=>editBone(field,+e.target.value)}/></label>)}
  <p>뼈대의 기본 pose를 편집합니다. 재리깅 시 자동으로 다시 계산되며 사용자 애니메이션과 클릭 연결은 초기화됩니다. 실행 취소/백업으로 복원할 수 있습니다.</p>
  <RigUpscale s={s} l={l}/>
  {motions&&<RigMotions s={s} l={l}/>}
 </>
}
export function RigMotions({s,l}:{s:Studio,l:Layer}){
 const rig=l.boneRig,[choice,choose]=useState(''),[newName,setNewName]=useState(''),[duration,setDuration]=useState(2)
 const [requestText,setRequestText]=useState(''),[working,setWorking]=useState(false),[visualReview,setVisualReview]=useState(false),[hybrid,setHybrid]=useState(false),[allowPartial,setAllowPartial]=useState(false),[continuousEyes,setContinuousEyes]=useState(true),[puppetControls,setPuppetControls]=useState(true)
 const [blinkPeriod,setBlinkPeriod]=useState<number|undefined>(),[idlePeriod,setIdlePeriod]=useState<number|undefined>(),[reactPeriod,setReactPeriod]=useState(3),[reactMode,setReactMode]=useState(false),[presetResult,setPresetResult]=useState<{summary:string;warnings:string[]}>()
 const motionText=useRef<HTMLTextAreaElement>(null)
 const [editDuration,setEditDuration]=useState<number|undefined>(),[manualBone,chooseManualBone]=useState(''),[manualProperty,chooseManualProperty]=useState<ClipProperty>('rotation'),[keyTime,setKeyTime]=useState(0),[keyValue,setKeyValue]=useState<number|undefined>()
 const [proposal,setProposal]=useState<{base:BoneRig;baseProject:Project;document:Record<string,unknown>;original:string;preview:string;proposal:unknown;time:number;beforeSheet?:string;afterSheet?:string;eyeSheet?:string;qa?:MotionQA;diagnosticToken?:string;assetIds:string[];assets:Asset[];plannerMode?:'local-explicit'|'local-blink'|'local-compound'|'local-game-idle'|'provider';bindClick?:boolean;materialOnly?:'closed-lash';materialPreviews?:{slot:string;original:string;preview:string;reused:boolean}[]}>()
 if(!rig)return null
 let doc:ReturnType<typeof validateRigDocument>;try{doc=validateRigDocument(rig.document,rig.assetIds)}catch{return <p className="warn">리깅 형식을 다시 확인하세요.</p>}
 const blink=autoBlinkClip(doc),idle=doc.animations.find(a=>a.name==='Idle'),react=doc.animations.find(a=>a.name==='React')
 const blinkSeconds=blinkPeriod??(blink&&blink.duration>=2&&blink.duration<=6?blink.duration:3),idleSeconds=idlePeriod??Math.max(6,Math.min(12,idle?.duration??6))
 const clip=doc.animations.find(a=>a.id===choice&&a.id!==AUTO_BLINK_ID)??doc.animations.find(a=>a.name==='Idle')??doc.animations[0]
 const manual=doc.skeleton.bones.find(b=>b.id===manualBone&&!b.id.startsWith('wd_eye_mask_bone_'))??doc.skeleton.bones[0]
 const textReady=!!s.activeProvider?.ready&&s.activeProvider.capabilities.text==='ready'&&s.provider!=='mock'&&s.provider!=='manual'
 const limit=doc.animations.filter(isCustomClip).length>=MAX_CUSTOM_CLIPS
 const canVisual=s.activeProvider?.capabilities.imageInput==='ready',canHybrid=(s.imageProvider==='codex'||s.imageProvider==='api')&&s.activeImageProvider?.ready&&s.activeImageProvider.capabilities.referenceImageEdit==='ready'
 function recordDecision(accept:boolean){if(proposal?.diagnosticToken)void api('dive/motion-decision',{id:s.p.id,token:proposal.diagnosticToken,accept}).catch(()=>{})}
 function add(){try{const result=createRigClip(rig!.document,rig!.assetIds,newName,duration);s.edit({boneRig:{...rig!,document:result.document as unknown as Record<string,unknown>}},l.id);choose(result.id);setNewName('');setProposal(undefined)}catch(e){s.report(e)}}
 function remove(){if(!isCustomClip(clip)||!confirm(workshopText("deleteAnimationConfirm")))return;try{const document=deleteRigClip(rig!.document,rig!.assetIds,clip.id);s.edit({boneRig:{...rig!,document:document as unknown as Record<string,unknown>},rigClickRegions:l.rigClickRegions?.filter(r=>r.animation!==clip.id)},l.id);choose('');setProposal(undefined)}catch(e){s.report(e)}}
 async function runPreset(kind:'blink'|'idle'){
  if(!rig||working||l.locked)return
  recordDecision(false);setProposal(undefined);setPresetResult(undefined);setWorking(true)
  const baseProject=s.data.current
  try{
   const result=await api('dive/rig-edit',{...(await s.flush()),layer:l.id,provider:'codex',model:'',effort:'',prompt:kind==='blink'?'눈 깜빡임 프리셋':'게임 Idle 프리셋',confirmed:true,preset:kind,presetSeconds:kind==='blink'?blinkSeconds:idleSeconds})
   const document=validateRigDocument(result.document,rig.assetIds)
   if(s.data.current!==baseProject||s.data.current.layers.find(v=>v.id===l.id)?.boneRig!==rig)throw Error('작업 중 프로젝트가 변경되었습니다. 기존 모션 유지.')
   s.edit({boneRig:{...rig,document:document as unknown as Record<string,unknown>}},l.id)
   setPresetResult({summary:result.summary,warnings:result.warnings??[]})
   if(kind==='idle'){choose(idle?.id??'');setReactMode(false)}
  }catch(e){s.report(e)}finally{setWorking(false)}
 }
 function selectReact(){
  if(!react)return
  recordDecision(false);setProposal(undefined);choose(react.id);setEditDuration(undefined);setReactMode(true);setAllowPartial(true);motionText.current?.focus();motionText.current?.scrollIntoView({block:'nearest'})
 }
 function durationFromRequest(){
  const line=requestText.normalize('NFKC').split(/\r?\n/).find(v=>/^\s*(?:목표\s*시간|(?:reaction|react|리액션)\b)/i.test(v))
  const match=line&&(/목표\s*시간\s*[:：]?\s*(\d+(?:\.\d+)?)\s*초/i.exec(line)??/\(\s*(\d+(?:\.\d+)?)\s*초\s*\)/.exec(line))
  return match?Number(match[1]):reactPeriod
 }
 async function propose(retry=false){
  if(!textReady||!requestText.trim()||!rig||working||l.locked)return
  const reactDuration=reactMode&&clip.name==='React'?durationFromRequest():undefined
  if(reactDuration!==undefined&&(reactDuration<.2||reactDuration>12)){s.report(Error('React 길이는 0.2~12초 사이로 지정하세요.'));return}
  const bindClick=reactDuration!==undefined&&/좌클릭|클릭|click/i.test(requestText)
  if(reactDuration!==undefined)setReactPeriod(reactDuration)
  const visual=!!(visualReview&&canVisual),image=hybrid&&canHybrid?{provider:s.imageProvider,model:s.imageModel,effort:s.imageEffort}:undefined
  const feedback=retry&&proposal?.qa?[...proposal.qa.intent?.blocking??[],...proposal.qa.warnings,...proposal.qa.visual?.findings??[]].join(' · ').slice(0,1200):undefined
  if(!confirm(workshopText('motionConsent',{provider:s.provider})+(allowPartial?workshopText('partialConsent'):'')+(retry?workshopText('retryConsent'):'')+(visual?workshopText('visualConsent'):'')+(image?workshopText('imageConsent',{provider:image.provider}):'')+(!visual&&!image?workshopText('noImageConsent'):'')))return
  recordDecision(false);setWorking(true);setProposal(undefined);const baseProject=s.data.current
  try{const result=await api('dive/rig-edit',{...(await s.flush()),layer:l.id,provider:s.provider,model:s.model,effort:s.effort,animation:clip.id,...(reactDuration!==undefined?{duration:reactDuration}:{}),prompt:requestText,feedback,allowPartial,continuousEyes,puppetControls,confirmed:true,visual,hybrid:image});validateRigDocument(result.document,result.assetIds??rig.assetIds);setProposal({base:rig,baseProject,bindClick,...result})}catch(e){s.report(e)}finally{setWorking(false)}
 }
 async function prepareLash(){
  if(!rig||working||l.locked)return
  const image=canHybrid?{provider:s.imageProvider,model:s.imageModel,effort:s.imageEffort}:undefined
  if(image&&!confirm(workshopText('lashRigConsent',{provider:image.provider})))return
  recordDecision(false);setWorking(true);setProposal(undefined);const baseProject=s.data.current
  try{const result=await api('dive/rig-edit',{...(await s.flush()),layer:l.id,provider:s.provider==='mock'||s.provider==='manual'?'codex':s.provider,model:s.model,effort:s.effort,prompt:'감은 눈 소재만 준비',materialOnly:'closed-lash',confirmed:true,hybrid:image});validateRigDocument(result.document,result.assetIds);setProposal({base:rig,baseProject,...result})}catch(e){s.report(e)}finally{setWorking(false)}
 }
 function previewClip(){if(!s.renderer.current?.testRigClip(l.id,clip.id))s.report(Error('캐릭터 레이어를 활성화하고 재생 상태에서 현재 반응이 끝난 후 다시 시도하세요.'))}
 return <>
  <section className="native-motion-presets" aria-label={workshopText("oneClickAnimation")}>
   <h4>{workshopText("oneClickMotion")}</h4><p>{workshopText("presetDescription")}</p>
   <div className="native-motion-card"><button type="button" className="primary wide native-motion-big" disabled={working||l.locked} onClick={()=>void runPreset('blink')}><strong>{workshopText("blink")}</strong><span>{blink?workshopText("blinkEdit"):workshopText("blinkAuto")}</span></button>
    <label className="row">{workshopText("period")}<input aria-label={workshopText("blinkPeriod")} type="number" min={2} max={6} step={.5} value={blinkSeconds} disabled={working||l.locked} onChange={e=>setBlinkPeriod(Math.max(2,Math.min(6,+e.target.value||2)))}/></label>
   </div>
   <div className="native-motion-card"><button type="button" className="primary wide native-motion-big" disabled={working||l.locked} onClick={()=>void runPreset('idle')}><strong>Idle</strong><span>{workshopText("idleDesc")}</span></button>
    <label className="row">{workshopText("period")}<input aria-label={workshopText("idlePeriod")} type="number" min={6} max={12} step={.5} value={idleSeconds} disabled={working||l.locked} onChange={e=>setIdlePeriod(Math.max(6,Math.min(12,+e.target.value||6)))}/></label>
   </div>
   <div className="native-motion-card"><button type="button" className="outline wide native-motion-big" disabled={working||l.locked||!react} onClick={selectReact}><strong>React</strong><span>{workshopText("reactDesc")}</span></button>
    <label className="row">{workshopText("reactLength")}<input aria-label={workshopText("reactDuration")} type="number" min={.2} max={12} step={.1} value={reactPeriod} disabled={working||l.locked} onChange={e=>setReactPeriod(Math.max(.2,Math.min(12,+e.target.value||.2)))}/></label>
    {reactMode&&!textReady&&<p className="warn">{workshopText("reactCLINeed")}</p>}
   </div>
   {working&&<p role="status">{workshopText("computingMotion")}</p>}
   {presetResult&&<div className="result" role="status"><p>{presetResult.summary} · 적용 완료</p>{presetResult.warnings.map((w,i)=><p key={i} className="warn">{w}</p>)}<p>{workshopText("undoMotion")}</p></div>}
  </section>
  <h4>{workshopText("animationLibrary")}</h4>
  <label className="row">{workshopText("name")}<input aria-label={workshopText("animationName")} maxLength={80} value={newName} placeholder="예: 만세" onChange={e=>setNewName(e.target.value)}/></label>
  <label className="row">{workshopText("duration")}<input aria-label={workshopText("animationDuration")} type="number" min={.2} max={12} step={.1} value={duration} onChange={e=>setDuration(+e.target.value)}/></label>
  <button className="outline wide" disabled={!newName.trim()||limit||l.locked||working} onClick={add}>{workshopText("addAnimation")}</button>
  <label className="row">{workshopText("targetAnimation")}<select aria-label={workshopText("targetAnimation")} disabled={working} value={clip.id} onChange={e=>{recordDecision(false);choose(e.target.value);setReactMode(false);setEditDuration(undefined);setProposal(undefined)}}>{doc.animations.filter(a=>a.id!==AUTO_BLINK_ID).map(a=><option key={a.id} value={a.id}>{a.name} · {a.duration}초</option>)}</select></label>
  <p>{doc.animations.filter(isCustomClip).length}/{MAX_CUSTOM_CLIPS}개 사용자 모션 · {clip.timelines.length}개 타임라인</p>
  <label className="row">선택 클립 길이 (초)<input aria-label="선택 클립 길이" type="number" min={.2} max={12} step={.1} value={editDuration??clip.duration} disabled={working||l.locked} onChange={e=>setEditDuration(+e.target.value)}/></label>
  <button className="outline wide" disabled={working||l.locked||editDuration===undefined||editDuration===clip.duration} onClick={()=>{try{const document=resizeRigClip(rig.document,rig.assetIds,clip.id,editDuration!);s.edit({boneRig:{...rig,document:document as unknown as Record<string,unknown>}},l.id);setEditDuration(undefined);setProposal(undefined)}catch(e){s.report(e)}}}>{workshopText("applyDuration")}</button>
  {playableClips(doc).some(a=>a.id===clip.id)&&<button className="outline wide" onClick={previewClip}>{workshopText("playAnimation")}</button>}
  {isCustomClip(clip)&&<button className="outline wide" disabled={l.locked||working} onClick={remove}>{workshopText("deleteAnimation")}</button>}
  <details><summary>{workshopText("manualKeys")}</summary>
   <label className="row">{workshopText("bone")}<select aria-label="수동 키프레임 뼈대" value={manual.id} onChange={e=>{chooseManualBone(e.target.value);setKeyValue(undefined)}}>{doc.skeleton.bones.filter(b=>!b.id.startsWith('wd_eye_mask_bone_')).map(b=><option key={b.id} value={b.id}>{b.name} · {doc.skeleton.slots.filter(s=>s.bone===b.id).map(s=>s.name).join(', ')}</option>)}</select></label>
   <label className="row">{workshopText("property")}<select aria-label="수동 키프레임 속성" value={manualProperty} onChange={e=>{chooseManualProperty(e.target.value as ClipProperty);setKeyValue(undefined)}}>{(['rotation','x','y','scaleX','scaleY'] as const).map(k=><option key={k} value={k}>{k}</option>)}</select></label>
   <label className="row">{workshopText("keyTime")}<input aria-label="수동 키프레임 시간" type="number" min={0} max={clip.duration} step={.05} value={keyTime} onChange={e=>setKeyTime(+e.target.value)}/></label>
   <label className="row">{workshopText("absoluteValue")}<input aria-label="수동 키프레임 값" type="number" step={.1} value={keyValue??manual[manualProperty]} onChange={e=>setKeyValue(+e.target.value)}/></label>
   <button className="outline wide" disabled={l.locked||working} onClick={()=>{try{const document=setRigClipKey(rig.document,rig.assetIds,clip.id,manual.id,manualProperty,keyTime,keyValue??manual[manualProperty]);validateMotionAnatomy(doc,document,clip.id,deriveMotionConstraints(rig,doc));s.edit({boneRig:{...rig,document:document as unknown as Record<string,unknown>}},l.id);setProposal(undefined)}catch(e){s.report(e)}}}>{workshopText("setKey")}</button>
   <p>동일 시간 키는 교체됩니다. 다른 애니메이션이나 기본 자세를 바꾸지 않습니다. 확인된 관절의 해부학적 제한을 검사합니다.</p>
  </details>
  <h4>AI OpenBone 모션 수정</h4><p>{s.provider} · 동작·표정 의도 → 실제 관절/얼굴 파츠 → IK/FK 및 표정 검증 → 렌더 검수. 선택한 애니메이션만 편집합니다. 좌우는 STR 화면 기준이며 신체 좌우와 구분하세요.</p>
  <Check text="현재 자세 관절 지도 + 실제 렌더 시트 AI 비전 검수 (이미지 전송, 계획 1회·검수 1회)" value={visualReview&&!!canVisual} set={v=>setVisualReview(!!canVisual&&v)}/>
  <Check text="지원되지 않는 관절·메쉬 제어는 제외하고 부분 동작 제안" value={allowPartial} set={setAllowPartial}/>
  <Check text="연속 눈꺼풀 · EyeOpen + 클리핑" value={continuousEyes} set={setContinuousEyes}/>
  <Check text={workshopText("puppetControl")} value={puppetControls} set={setPuppetControls}/>
  <p>EyeOpen(0=감음, 0.5=반쯤, 1=뜸)과 퍼펫 제어는 네이티브 OpenBone에서 움직입니다. 감은 속눈썹 소재가 있으면 완전히 닫힐 때 자동 재사용합니다. 없으면 기하 변형으로 닫고, 혼합 제작이 켜져 있을 때만 속눈썹 그림을 추가 생성할 수 있습니다.</p>
  <Check text="ImageGen 혼합 제작 (새 표정/파츠 그림, 이미지 전송)" value={hybrid&&!!canHybrid} set={v=>setHybrid(!!canHybrid&&v)}/>
  {!canHybrid&&<p>혼합 제작에는 투명 PNG를 지원하는 Codex 또는 OpenAI 이미지 연결이 필요합니다.</p>}
  <p>시간·파트·이동 방향/각도·복귀를 줄별로 명시하면 로컬 키프레임으로 처리할 수 있습니다. 예: 0초 : eyebrow-2x를 위로 올림 / 1.5초 : eyebrow-2x를 아래로 내림 / 2.3초 : 복귀 (각 줄에 입력). 눈꺼풀 메쉬와 클리핑으로 눈동자 크기를 유지하며 부드럽게 가립니다. 표정에 필요한 다른 새 소재는 혼합 제작을 선택한 경우에만 생성합니다.</p>
  <button className="outline wide" disabled={working||l.locked} onClick={()=>void prepareLash()}>감은 눈 소재 만들기 / 재사용</button>
  <p>감은 눈 그림만 준비합니다. 완전한 눈 그룹이 없어도 독립 속눈썹은 생성할 수 있으며, 저장 후 깜빡임 연결은 별도로 요청하세요.</p>
  {reactMode&&<p>React · {reactPeriod}초 · 화면 좌우를 정확히 지정하거나, 원하는 표정/동작과 복귀 시점을 작성하세요.</p>}
  <textarea ref={motionText} aria-label={workshopText("motionRequest")} disabled={working||l.locked} maxLength={4000} value={requestText} onChange={e=>setRequestText(e.target.value)} placeholder={workshopText("motionExample")}/>
  <button className="outline wide" disabled={!textReady||working||!requestText.trim()||l.locked} onClick={()=>void propose()}>{working?workshopText("aiMotionComputing"):workshopText("aiKeyProposal")}</button>
  {proposal&&<div className="result">{proposal.plannerMode==='local-game-idle'&&<p>로컬 게임 Idle · 국소 머리카락/호흡</p>}{proposal.plannerMode==='local-compound'&&<p>로컬 복합 Idle · 눈 동작/퍼펫 메쉬</p>}{proposal.plannerMode==='local-explicit'&&<p>로컬 명시 키프레임 · AI 계획 호출 없음</p>}{proposal.materialOnly?<><p>감은 눈 소재 검수 · 기존 모션 유지</p>{proposal.materialPreviews?.map(v=><div key={v.slot}><p>{v.reused?'등록된 교체 소재 재사용':'새 속눈썹 교체 후보'}</p><div className="pair"><img alt="기존 속눈썹" src={'data:image/png;base64,'+v.original}/><img alt="감은 눈 소재" src={'data:image/png;base64,'+v.preview}/></div></div>)}</>:<><p>{clip.name} · {proposal.time.toFixed(2)}초 동일 프레임 비교</p><div className="pair"><img alt={workshopText("oldPose")} style={{maxWidth:'100%'}} src={'data:image/png;base64,'+proposal.original}/><img alt={workshopText("newPose")} style={{maxWidth:'100%'}} src={'data:image/png;base64,'+proposal.preview}/></div></>}{proposal.afterSheet&&<details open><summary>실제 모션 렌더 시트</summary><p>기존 / 새 모션 (같은 시간 기준)</p><div className="pair"><img alt="기존 렌더 시트" style={{maxWidth:'100%'}} src={'data:image/png;base64,'+proposal.beforeSheet}/><img alt="새 모션 렌더 시트" style={{maxWidth:'100%'}} src={'data:image/png;base64,'+proposal.afterSheet}/></div></details>}{proposal.eyeSheet&&<details open><summary>{workshopText("eyeZoom")}</summary><img alt="눈꺼풀 확대 검수 시트" style={{maxWidth:'100%'}} src={'data:image/png;base64,'+proposal.eyeSheet}/></details>}{proposal.qa&&<><p>{proposal.qa.times.length}개 검수 프레임 · 시작/끝 차이 {(proposal.qa.seam*100).toFixed(2)}% · 변경량 {(proposal.qa.maxChange*100).toFixed(2)}%</p>{proposal.qa.anatomy&&<p>해부학 판정 · {proposal.qa.anatomy.samples}개 샘플</p>}{proposal.qa.intent&&<><p>동작 의도 검수: {proposal.qa.intent.status}</p>{proposal.qa.intent.blocking.map((w,i)=><p className="warn" role="alert" key={'intent-block-'+i}>승인 제한 · {w}</p>)}{!!Object.keys(proposal.qa.intent.metrics).length&&<details><summary>실제 동작 수치</summary><code>{JSON.stringify(proposal.qa.intent.metrics,null,2)}</code></details>}</>}{proposal.qa.face&&<><p>표정 의도 검수: {proposal.qa.face.status}</p><p>{proposal.qa.face.appearanceNote}</p>{!!Object.keys(proposal.qa.face.metrics).length&&<details><summary>표정 실제 동작 수치</summary><code>{JSON.stringify(proposal.qa.face.metrics,null,2)}</code></details>}</>}{proposal.qa.soft?.eye&&<p>연속 눈꺼풀 검증 · {proposal.qa.soft.eye.metrics.sampleCount??0}개 샘플 · {proposal.qa.soft.eye.metrics.groups??0}그룹</p>}{proposal.qa.soft?.puppet&&<p>퍼펫 메쉬 · {proposal.qa.soft.puppet.parts.length}개 파츠 · 최대 변위 {proposal.qa.soft.puppet.maxDisplacement.toFixed(2)}px · {proposal.qa.soft.puppet.samples}개 검수 샘플</p>}{proposal.qa.jointCoverage&&<p>그림 연결부 검수 {proposal.qa.jointCoverage.checked}/{proposal.qa.jointCoverage.total}곳{proposal.qa.jointCoverage.reason?' · 미측정':''} · 부분 메쉬 뒤집힘 {proposal.qa.meshFolds?.length??0}개 슬롯</p>}{proposal.qa.ik.map(r=><p key={r.end}>IK {r.end} · 목표 오차 {r.maxError.toFixed(2)}px · 접지 오차 {r.maxPlantError.toFixed(2)}px{r.anatomicalClamped? ' · 관절 한계 '+r.anatomicalClamped+'회 보정':''}</p>)}{[...proposal.qa.warnings,...(proposal.qa.visual?.findings??[])].map((w,i)=><p className="warn" key={i}>{w}</p>)}{proposal.qa.visual&&<p>비전 검수: {proposal.qa.visual.status}</p>}</>}<details><summary>MotionPlan / OpenBone 명령</summary><code>{JSON.stringify(proposal.proposal,null,2)}</code></details><button className="primary" disabled={proposal.base!==rig||proposal.baseProject!==s.data.current||l.locked||working||!!proposal.qa?.intent?.blocking.length} onClick={()=>{try{if(proposal.qa?.intent?.blocking.length)throw Error('동작 의도 불일치 · 수정 후 다시 제안하세요.');if((proposal.qa?.warnings.length||proposal.qa?.visual?.status==='warn')&&!confirm(workshopText("reviewConfirm")))return;const base=s.data.current,assets=[...new Map([...base.assets,...(proposal.assets??[])].map(a=>[a.id,a])).values()],assetIds=proposal.assetIds??rig.assetIds;let document=proposal.document,zones=l.rigClickRegions
if(!proposal.materialOnly&&proposal.bindClick&&clip.name==='React'){document=enableRigReact(document,assetIds) as unknown as Record<string,unknown>;if(!zones?.some(v=>v.animation===clip.id)&&(!zones||zones.length<16))zones=[{id:crypto.randomUUID(),name:'캐릭터 전체 React',animation:clip.id,area:'rect',hx:.5,hy:.5,hw:1,hh:1,cooldown:.4},...zones??[]]}
s.commit(project.parse({...base,assets,layers:base.layers.map(v=>v.id===l.id?{...v,rigClickRegions:zones,boneRig:{...rig,assetIds,document}}:v)}));recordDecision(true);setProposal(undefined)}catch(e){s.report(e)}}}>{proposal.materialOnly?'감은 눈 소재 저장':'모션 수정 승인'}</button>{proposal.qa&&(proposal.qa.warnings.length>0||!!proposal.qa.intent?.blocking.length||proposal.qa.visual?.status==='warn')&&<button className="outline" disabled={working||!textReady||l.locked} onClick={()=>void propose(true)}>진단 반영 재제안 (추가 CLI 요청)</button>}<button onClick={()=>{recordDecision(false);setProposal(undefined)}}>{workshopText("reject")}</button></div>}
 </>
}
export function RigClickRegions({s,l}:{s:Studio,l:Layer}){
 const rig=l.boneRig,[selected,pick]=useState('')
 if(!rig)return null
 let doc:ReturnType<typeof validateRigDocument>;try{doc=validateRigDocument(rig.document,rig.assetIds)}catch{return null}
 const clips=playableClips(doc),zones=l.rigClickRegions??[],zone=zones.find(r=>r.id===selected)??zones[0]
 const a=s.p.assets.find(a=>a.id===l.assetId)
 function patch(q:Partial<RigClickRegion>,group=''){if(!zone||l.locked)return;s.edit({rigClickRegions:zones.map(r=>r.id===zone.id?{...r,...q}:r)},l.id,group)}
 function add(){
  const clip=clips.findLast(isCustomClip)??clips[0];if(!clip||zones.length>=16||l.locked)return
  const id=crypto.randomUUID();s.edit({rigClickRegions:[...zones,{id,name:'반응 영역 '+(zones.length+1),animation:clip.id,area:'circle',hx:.5,hy:.5,hw:.2,hh:.2,cooldown:.4}]},l.id);pick(id)
 }
 function fromPart(id:string){const part=rig!.parts.find(p=>p.id===id);if(!part)return;const b=part.box;patch({hx:(b.x+b.width/2)/rig!.width,hy:(b.y+b.height/2)/rig!.height,hw:Math.max(.01,b.width/rig!.width),hh:Math.max(.01,b.height/rig!.height)})}
 return <>
  <h4>OpenBone 좌클릭 애니메이션</h4>
  <p>영역마다 다른 애니메이션을 재생하고 끝나면 Idle/Hover로 복귀합니다. 겹치면 마지막에 추가한 영역이 우선합니다. 영역을 등록하면 기본 자동 클릭 대신 지정 영역만 작동합니다.</p>
  {!clips.some(a=>a.name==='React')&&<button className="outline wide" disabled={l.locked} onClick={()=>{try{s.edit({boneRig:{...rig,document:enableRigReact(rig.document,rig.assetIds) as unknown as Record<string,unknown>}},l.id)}catch(e){s.report(e)}}}>기본 React 클릭 모션 활성화</button>}
  <button className="outline wide" disabled={!clips.length||zones.length>=16||l.locked} onClick={add}>+ 클릭 영역 추가</button>
  {!clips.length&&<p>애니메이션을 먼저 추가해 주세요.</p>}
  <div className="chips">{zones.map(r=><button key={r.id} className={r.id===zone?.id?'on':''} onClick={()=>pick(r.id)}>{r.name}</button>)}</div>
  {zone&&<>
   <label className="row">영역 이름<input aria-label="클릭 영역 이름" maxLength={80} value={zone.name} onChange={e=>patch({name:e.target.value||'반응 영역'})}/></label>
   <label className="row">실행 애니메이션<select aria-label="클릭 애니메이션" value={zone.animation} onChange={e=>patch({animation:e.target.value})}>{clips.map(a=><option key={a.id} value={a.id}>{a.name} · {a.duration}초</option>)}</select></label>
   <label className="row">파트 위치<select aria-label="클릭 영역 파트" value="" onChange={e=>fromPart(e.target.value)}><option value="">선택하면 영역 위치 자동 설정</option>{rig.parts.filter(p=>p.role!=='base').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
   <label className="row">모양<select value={zone.area} onChange={e=>patch({area:e.target.value as RigClickRegion['area']})}><option value="rect">사각형</option><option value="circle">타원</option></select></label>
   {a&&<div className="rig-region-preview" style={{aspectRatio:rig.width+'/'+rig.height}} aria-label="클릭 영역 미리보기" onClick={e=>{const b=e.currentTarget.getBoundingClientRect();patch({hx:Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),hy:Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))})}}><img src={locationOf(s.p,a.id)} alt="원본 캐릭터"/>{zones.map(r=><span key={r.id} style={{left:r.hx*100+'%',top:r.hy*100+'%',width:r.hw*100+'%',height:r.hh*100+'%',borderRadius:r.area==='circle'?'50%':'0',borderColor:r.id===zone.id?'#56e6c4':'#d39967'}}/>)}</div>}
   {(['hx','hy','hw','hh'] as const).map((k,i)=><Field key={k} label={['영역 중심 X','영역 중심 Y','영역 너비','영역 높이'][i]} min={i<2?0:1} n={zone[k]*100} set={n=>patch({[k]:n/100},'rig-region-'+zone.id+'-'+k)} slider/>)}
   <Field label="영역 재실행 대기" n={zone.cooldown} max={30} step={.1} suffix="초" set={v=>patch({cooldown:v})}/>
   <button className="outline wide" disabled={l.locked} onClick={()=>{s.edit({rigClickRegions:zones.filter(r=>r.id!==zone.id)},l.id);pick('')}}>클릭 영역 삭제</button>
  </>}
 </>
}
