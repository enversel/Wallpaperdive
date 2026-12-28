import {ParallelDdayWorkshop} from './ParallelDdayWorkshop'
import {DdayWorkshop} from './DdayWorkshop'
import {SEE_THROUGH_ID} from '../../packages/see-through'
import {SeparatedPartsPreview} from './SeparatedPartsPreview'
import {normalizeJsonDigits} from '../../packages/json-digits'
import {registerSamIntervention} from './sam-intervention'
import {MAX_SEMANTIC_PARTS} from '../../packages/rig-limits'
import {parseAnchoredVisible,parseAnchoredOcclusion,mergeAnchoredOcclusion,anchorPartColor,type AnchoredOcclusion} from '../../packages/anchored'
import type {MotionQA} from '../server/motion-review'
import type {AssemblyReview} from '../../packages/assembly-review'
import type {AssemblyPlan} from '../../packages/assembly'
import {JobElapsed} from './JobElapsed'
import {EditorErrorBoundary} from './EditorErrorBoundary'
import { useEffect,useRef,useState } from 'react'
import { createPortal } from 'react-dom'
import { WandSparkles, X } from 'lucide-react'
import { semanticPlan, decompositionRoles, type SemanticPlan,type SemanticPart,type SemanticPoint } from '../../packages/decomposition'
import { guides } from '../../packages/parts'
import { project, type Asset,type BoneRig,type Layer,type Project,type Effects,type RigClickRegion } from '../../packages/schema'
import { render } from '../../packages/renderer'
import { validateRigDocument } from '../../packages/openbone-runtime'
import type {SegmentationEngines} from '../server/sam'
import type { DecompositionView } from '../server/decomposition'
import { api, post, locationOf, type Studio } from './studio'
import { Check, Icon,Field } from './controls'
import { AssemblySheet } from './AssemblySheet'
import {createRigClip,deleteRigClip,MAX_CUSTOM_CLIPS,isCustomClip,playableClips,setRigClipKey,type ClipProperty} from '../../packages/rig-clips'

type Motion={idleDuration:number;sway:number;blink:boolean;reaction:boolean}
type RigDraft={job:string;bone:BoneRig;stats:Record<string,number>;warnings:string[]}
type Direction={plan:SemanticPlan;motion?:Motion;effects?:Partial<Effects>}
const defaultMotion:Motion={idleDuration:6,sway:.45,blink:true,reaction:true}
const palette=['#56e6c4','#ffb979','#ae98ff','#72c9ff','#ff88a6','#e9ec85','#e39fea','#85ea81']
const reviewAreaNames:Record<string,string>={silhouette:'실루엣',face:'얼굴',eyes:'눈',joints:'관절',overlap:'가림·겹침',hierarchy:'부모 관계',props:'독립 소품',proportions:'비율',z_order:'앞뒤 순서',other:'기타'}
const roles:Record<string,string>={hair:'머리카락',front_hair:'앞머리',back_hair:'뒤머리',face:'얼굴',eye:'눈',brow:'눈썹',mouth:'입',neck:'목',chest:'가슴·호흡',torso:'몸통',sleeve:'소매',upper_arm:'위팔',forearm:'아래팔',hand:'손',hips:'골반',skirt:'치마',leg:'다리',thigh:'허벅지',shin:'종아리',foot:'발',boot:'신발',tail:'꼬리',accessory:'장식',cloth:'옷',foreground:'전경',other:'기타'}
function newPart(i:number):SemanticPart{return {id:'part_'+crypto.randomUUID().replaceAll('-','').slice(0,12),name:'파트 '+(i+1),role:'other',side:'center',parentId:null,zOrder:i+1,points:[[.3,.3],[.7,.3],[.7,.7],[.3,.7]],pivot:[.5,.5]}}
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
 useEffect(()=>{if(s.diveIntent?.layerId===l.id&&!l.locked){if(!hasCustomRig(l)||confirm('재리깅하면 사용자 애니메이션과 클릭 영역이 초기화됩니다. 계속할까요?')){setBrief(s.diveIntent.brief);setAgentMethod(s.diveIntent.method??'legacy');setShow(true)}s.setDiveIntent(undefined)}},[s.diveIntent,l.id,l.locked])
 if(l.rig||l.locked||l.frames!==1||s.p.layers.some(x=>x.rig?.parent===l.id))return null
 if(a.category!=='캐릭터'&&!l.boneRig)return null
 return <><button className="outline wide" onClick={()=>{if(hasCustomRig(l)&&!confirm('재리깅하면 사용자 애니메이션과 클릭 영역이 초기화됩니다. 계속할까요?'))return;setBrief('');setAgentMethod(undefined);setShow(true)}}><WandSparkles/>{l.boneRig?'Dive 리깅 다시 편집':'Dive 자동 리깅'}</button>{show&&createPortal(<EditorErrorBoundary scope="dive-workshop" onClose={()=>setShow(false)}><DiveWorkshop s={s} a={a} l={l} initialBrief={brief} agentMethod={agentMethod} close={()=>setShow(false)}/></EditorErrorBoundary>,document.body)}</>
}
function DiveWorkshop({s,a,l,initialBrief,agentMethod,close}:{s:Studio,a:Asset,l:Layer,initialBrief:string,agentMethod?:string,close:()=>void}){
 const [gateway,setGateway]=useState<'choose'|'create'|'imported'|'legacy'|'dday'|'dday-old'|'samday'>(agentMethod==='samday'?'samday':agentMethod==='dday'||agentMethod==='eco'?'dday':agentMethod?'legacy':'choose')
 const [peelMode,setPeelMode]=useState(false),[psdProposal,setPsdProposal]=useState<SemanticPlan>()
 const psdInput=useRef<HTMLInputElement>(null)

 const [sheetMode,setSheetMode]=useState(!!agentMethod&&!!l.boneRig?.assembly)
 const [samMode,setSamMode]=useState(false),[engines,setEngines]=useState<SegmentationEngines>(),[engineError,setEngineError]=useState(''),[engineId,setEngineId]=useState('')
 const [orderEdit,setOrderEdit]=useState<{job:string;text:string}>(),[orderEditOpen,setOrderEditOpen]=useState(false)
 const [seeResolution,setSeeResolution]=useState<1024|1280>(1280),[refineScopeChoice,setRefineScopeChoice]=useState(''),[refineEngineChoice,setRefineEngineChoice]=useState(''),[refineBrief,setRefineBrief]=useState(''),[refineProposal,setRefineProposal]=useState<{job:string;scope:string;engine:string;answer:string;plan:SemanticPlan}>()
 const [anchorMode,setAnchorMode]=useState(false),[anchorOrder,setAnchorOrder]=useState<AnchoredOcclusion>(),[anchorReady,setAnchorReady]=useState(false),[allowPartial,setAllowPartial]=useState(false)
 const [base]=useState(s.data.current),[brief,setBrief]=useState(initialBrief),[parts,setParts]=useState<SemanticPart[]>(()=>l.boneRig?.plan?.parts??[])
 const [label,setLabel]=useState(l.boneRig?.plan?'저장된 의미 분할 계획':'분할 계획 준비'),[selected,pick]=useState(0),[draft,setDraft]=useState<DecompositionView>(),[rig,setRig]=useState<RigDraft>()
 const [motion,setMotion]=useState<Motion>(defaultMotion),[sceneEffect,setSceneEffect]=useState<Partial<Effects>>(),[useEffectPlan,chooseEffect]=useState(false),[rigScene,setRigScene]=useState<Project>()
 const [busy,work]=useState(''),[error,fail]=useState(''),[view,setView]=useState('composite'),[drawing,setDrawing]=useState<'none'|'visible'|'repair'|'pivot'>('none'),[points,setPoints]=useState<SemanticPoint[]>([])
 const [review,setReview]=useState<{job:string;report:AssemblyReview}>(),[suggestion,setSuggestion]=useState<AssemblyPlan>()
 type RepairBatch={job:string;ids:string[];cursor:number;autoApply:boolean;provider:string;model:string;effort:string;resolution:string;brief:string}
 const [batch,setBatch]=useState<RepairBatch>(),batchRef=useRef<RepairBatch|undefined>(undefined),batchInFlight=useRef(false)
 const [batchSelection,setBatchSelection]=useState<string[]|undefined>(undefined),[batchAuto,setBatchAuto]=useState(false)
 function changeBatch(next:RepairBatch|undefined){batchRef.current=next;setBatch(next)}
 const [pendingRepair,setPendingRepair]=useState<{job:string;width:number;height:number;partId:string;generation:{provider:string;model:string};alignment?:'source'|'manual'}>()
 const [repairAsset,chooseRepair]=useState(''),[align,setAlign]=useState<'exact'|'full'|'part'>('exact'),[repairBrief,setRepairBrief]=useState(''),[repairResolution,setRepairResolution]=useState('1536×1024'),[jsonEdit,setJsonEdit]=useState(''),[jsonOpen,setJsonOpen]=useState(false),[planBlocked,setPlanBlocked]=useState(false)
 const controller=useRef<AbortController|null>(null),drag=useRef<{index:number;kind:'visible'|'pivot'}|undefined>(undefined),grid=useRef<SVGSVGElement>(null)
 const p=s.p,part=parts[selected],out=draft?.parts.find(v=>v.id===view.split(':')[0])
 const activeOrderEdit=orderEdit?.job===draft?.job?orderEdit?.text??'':''
 const pendingAnchors=draft?.anchored?.phase==='occlusion'?draft.parts.filter(p=>p.repairPixels>p.repairFilledPixels).sort((a,b)=>draft.anchored?.peel?b.zOrder-a.zOrder:0):[]
 const chosenBatch=draft?.anchored?.peel?pendingAnchors.slice().sort((a,b)=>b.zOrder-a.zOrder):pendingAnchors.filter(p=>batchSelection===undefined||batchSelection.includes(p.id)).sort((a,b)=>(b.repairPixels-b.repairFilledPixels)-(a.repairPixels-a.repairFilledPixels))
 const report=review?.job===draft?.job?review?.report:undefined
 const repairProvider=peelMode?'codex':s.imageProvider
 const repairModel=peelMode&&s.imageProvider!=='codex'?s.model:s.imageModel
 const repairEffort=peelMode&&s.imageProvider!=='codex'?s.effort:s.imageEffort
 const activeImage=peelMode?s.providerInfo?.imageProviders.find(v=>v.id==='codex'):s.activeImageProvider,activeVision=s.activeProvider
 const canVision=!!activeVision?.ready&&activeVision.capabilities.imageInput==='ready'&&s.provider!=='mock'&&s.provider!=='manual'
 const refreshEngines=()=>{setEngineError('');void api('dive/engines').then((v:SegmentationEngines)=>{setEngines(v);setEngineId(previous=>v.engines.some(e=>e.id===previous&&e.installed)?previous:v.selected??'')}).catch(e=>{setEngineError(e.message);setEngines(undefined);setEngineId('')})}
 useEffect(refreshEngines,[])
 const engineAvailable=!!engines?.engines.some(e=>e.id===engineId&&e.installed)
 const seeSelected=samMode&&engineId===SEE_THROUGH_ID,seeDraft=draft?.anchored?.sam?.kind==='see-through'
 const samChoices=engines?.engines.filter(e=>e.installed&&e.id!==SEE_THROUGH_ID)??[]
 const refineEngine=samChoices.some(e=>e.id===refineEngineChoice)?refineEngineChoice:samChoices.find(e=>e.id==='sam2-1-large')?.id??samChoices[0]?.id??''
 const refineScope=refineScopeChoice==='base'||draft?.parts.some(p=>p.id===refineScopeChoice)?refineScopeChoice:draft?.parts.find(p=>p.role==='leg')?.id??draft?.parts.find(p=>p.id!=='base')?.id??'base'
 const currentRefineProposal=refineProposal?.job===draft?.job&&refineProposal?.scope===refineScope&&refineProposal?.engine===refineEngine?refineProposal:undefined
 const canText=!!activeVision?.ready&&activeVision.capabilities.text==='ready'&&s.provider!=='mock'&&s.provider!=='manual'
 const canRepair=!!activeImage?.ready&&activeImage.capabilities.referenceImageEdit==='ready'&&repairProvider!=='manual'
 const codexReady=!!s.providerInfo?.providers.some(p=>p.id==='codex'&&p.ready&&p.capabilities.imageInput==='ready')&&!!s.providerInfo?.imageProviders.some(p=>p.id==='codex'&&p.ready&&p.capabilities.referenceImageEdit==='ready')
 const samInstalled=engines?.engines.find(e=>e.installed&&e.kind!=='see-through')
 const seeInstalled=engines?.engines.find(e=>e.installed&&e.kind==='see-through')
 function choosePsdMethod(method:'sam'|'see-through'|'codex'){
  if(method==='codex'){if(!codexReady)return;if(!agentMethod&&s.provider!=='codex')s.chooseProvider('codex');setPeelMode(true);setSamMode(false);setPlanBlocked(true);setLabel('Codex · 앞에서 뒤로 PSD 레이어 만들기')}
  else {const engine=method==='sam'?(engines?.engines.find(e=>e.id===engineId&&e.installed&&e.kind!=='see-through')??samInstalled):seeInstalled;if(!engine)return;setEngineId(engine.id);setSamMode(true);setPeelMode(false);setPlanBlocked(true);setLabel(engine.name+' · PSD 레이어 만들기')}
  setAnchorMode(true);setSheetMode(false);setMotion({...defaultMotion,sway:0,blink:false,reaction:false});fail('')
 }

 useEffect(()=>{
  if(parts.length)return
  const img=new Image();let active=true;img.src=locationOf(p,a.id)
  void img.decode().then(()=>{
   if(!active)return
   const c=document.createElement('canvas'),ratio=Math.min(1,512/Math.max(a.width,a.height));c.width=Math.max(1,Math.round(a.width*ratio));c.height=Math.max(1,Math.round(a.height*ratio))
   const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0,c.width,c.height);const pixels=ctx.getImageData(0,0,c.width,c.height).data
   let left=c.width,right=0,top=c.height,bottom=0
   for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(pixels[(y*c.width+x)*4+3]>8){left=Math.min(left,x);right=Math.max(right,x+1);top=Math.min(top,y);bottom=Math.max(bottom,y+1)}
   if(right<=left||bottom<=top)throw Error('보이는 픽셀이 없습니다')
   const local=guides(true,[left/c.width,top/c.height,(right-left)/c.width,(bottom-top)/c.height]).map((v,i):SemanticPart=>({...newPart(i),name:v.name,role:v.kind==='character'?'torso':v.kind,points:v.points,pivot:v.pivot}))
   setParts(local);setLabel('수동 가이드 · 실제 윤곽을 검토해 주세요')
  }).catch(e=>fail(String(e.message)))
  return()=>{active=false;controller.current?.abort()}
 },[])
 function patch(q:Partial<SemanticPart>){setParts(v=>v.map((x,i)=>i===selected?{...x,...q}:x))}
 function reorder(by:number){const next=parts.slice();next.splice(selected+by,0,...next.splice(selected,1));setParts(next.map((x,i)=>({...x,zOrder:i+1})));pick(selected+by)}
 async function run(label:string,fn:(ref:{id:string;revision:number},signal:AbortSignal)=>Promise<void>):Promise<boolean>{if(busy||controller.current)return false;const c=new AbortController();controller.current=c;work(label);fail('');try{if(s.data.current!==base)throw Error('장면이 변경되었습니다. 닫고 다시 시작하세요.');const ref=await s.flush();await fn(ref,c.signal);return true}catch(e){fail(c.signal.aborted?'작업 취소됨':(e as Error).message);return false}finally{controller.current=null;work('')}}
 async function json(path:string,input:unknown,signal:AbortSignal){const r=await post(path,input,signal),v=await r.json();if(!r.ok)throw Error(v.error||'작업 실패');return v}
 function analyze(){if(seeSelected){startSeeThrough();return}if(!canVision)return;if(!confirm(a.name+'을 '+s.provider+'에 보내 의미 파트·동작 계획을 분석할까요? 계정 한도가 사용될 수 있습니다.'))return;void run('AI 분절 분석',async(ref,signal)=>{
  const response=await post('dive/analyze',{...ref,asset:a.id,provider:s.provider,model:s.model,effort:s.effort,confirmed:true,brief:((peelMode?'LayerD PSD workflow: infer precise visible part contours and front-to-back occlusion order; each approved part is saved in its original coordinates before restoring the next. ':'')+brief).slice(0,4000),anchored:anchorMode||undefined,sam:samMode||undefined},signal)
  const payload=await response.json()
  if(!response.ok){
   setPlanBlocked(true);setLabel('AI 분절 실패 · 화면의 기존 다각형은 승인된 AI 결과가 아닙니다')
   if(typeof payload.candidate==='string'&&payload.candidate.length<=180000){setJsonEdit(payload.candidate);setJsonOpen(true)}
   throw Error((payload.error||'작업 실패')+(payload.requestId?' · 진단 ID '+payload.requestId.slice(0,8):''))
  }
  const v:Direction=payload
  setPlanBlocked(false);setJsonEdit('');setJsonOpen(false)
  setParts(semanticPlan.parse(v.plan).parts);pick(0);setLabel(s.provider+' 비전 제안 · '+(samMode?'SAM 위치 힌트 (실제 마스크는 다음 단계)':'윤곽·가림 검토 필요'));if(v.motion)setMotion(v.motion);setSceneEffect(v.effects);chooseEffect(!!v.effects&&Object.keys(v.effects).length>0)
 })}
 function startSeeThrough(){
  if(!seeSelected||!engineAvailable)return
  if(!confirm('See-through를 PC 로컬에서 실행해 의미별 레이어와 상대 깊이를 추론합니다. 생성된 색상은 사용하지 않으며 원본 픽셀만 배정합니다. CUDA 연산 시간이 길어질 수 있습니다. 계속할까요?'))return
  void run('로컬 See-through · 의미 레이어·깊이 추출',async(ref,signal)=>{
   const next:DecompositionView=await json('dive/see-through',{...ref,asset:a.id,engineId:SEE_THROUGH_ID,resolution:seeResolution,confirmed:true},signal)
   setParts(next.plan.parts);pick(0);setDraft(next);setAnchorOrder(undefined);setAnchorReady(false);setView('ownership');setRig(undefined);setPlanBlocked(false);setRefineProposal(undefined)
  })
 }
 function direct(){if(!canText)return;const result=semanticPlan.safeParse({parts});if(!result.success){fail(result.error.issues[0].message);return}if(!confirm('선택한 AI에 확인한 파트 이름과 제작 설명만 전송할까요? 이미지 파일은 전송하지 않습니다.'))return;void run('텍스트 AI 모션·효과 제안',async(ref,signal)=>{const v:Direction=await json('dive/direct',{...ref,asset:a.id,provider:s.provider,model:s.model,effort:s.effort,confirmed:true,brief,plan:result.data},signal);if(v.motion)setMotion(v.motion);setSceneEffect(v.effects);chooseEffect(!!v.effects&&Object.keys(v.effects).length>0);setLabel(s.provider+' 텍스트 모션·효과 제안 · 분절은 사용자 계획')})}
 function split(){if(seeSelected){startSeeThrough();return}if(samMode&&!engineAvailable){fail('선택한 SAM 엔진이 준비되지 않았습니다. 실행기에서 설치하고 새로 확인하세요.');return}if(planBlocked){fail('실제 AI 분절 또는 직접 검수한 수동 계획을 먼저 적용하세요.');return}const result=semanticPlan.safeParse({parts});if(!result.success){fail(result.error.issues[0].message);return}if(!a.transparent&&!confirm(anchorMode?'불투명한 포스터 원본입니다. 미지정 배경 픽셀은 원본에 보존하지만 리깅에서는 제외합니다. 보이는 파트 윤곽을 검수해 주세요.':'원본에 배경이 남아 있습니다. 가려지거나 배경이 남은 부분은 자동으로 지워지지 않습니다. 계속할까요?'))return;void run(samMode?'로컬 SAM 원본 크기 마스크 추출':anchorMode?'보이는 파트 원본 좌표 고정 분절':'원본 픽셀 분절',async(ref,signal)=>{setDraft(await json('dive/prepare',{...ref,asset:a.id,plan:result.data,anchored:anchorMode||undefined,peel:peelMode?true:undefined,samEngine:samMode?engineId:undefined},signal));setAnchorOrder(undefined);setAnchorReady(false);setView(samMode?'ownership':anchorMode?'foreground':'composite');setRig(undefined)})}

 // Only the actual SAM mask review phase can be revised. Keep the old cut and
 // recovery checkpoint until a newly approved candidate has really succeeded.
 const samBridge=useRef({snapshot:()=>undefined as import('./sam-intervention').SamCorrectionSnapshot|undefined,apply:async(_plan:SemanticPlan,_signal:AbortSignal)=>false})
 samBridge.current={
  snapshot:()=>{
   if(busy)return undefined
   if(draft?.anchored?.phase==='cut'&&draft.anchored.sam){
    if(seeDraft&&!refineEngine)return undefined
    return {source:a.id,job:draft.job,plan:draft.anchored.visiblePlan,...(seeDraft?{refineScope,refineEngine}:{})}
   }
   // An initial mask failure has no saved raster yet. The validated *current*
   // hint plan is still useful and must not be replaced by placeholder guides.
   if(!draft&&samMode&&!seeSelected&&engineAvailable&&!planBlocked){
    const result=semanticPlan.safeParse({parts})
    if(result.success)return {source:a.id,plan:result.data}
   }
   return undefined
  },
  apply:async(plan,signal)=>{
   const old=draft
   if(busy||signal.aborted||(!old&&(!samMode||!engineAvailable||planBlocked))||(old&&(!old.anchored?.sam||old.anchored.phase!=='cut')))return false
   const revised=semanticPlan.parse(plan)
   // With no prior raster, preserve the approved new hints even if *that*
   // inference fails; the next feedback must see the exact latest attempt.
   if(!old){setParts(revised.parts);pick(0);setPlanBlocked(false);setJsonEdit(JSON.stringify(revised,null,2));setLabel('수정된 수동 분절 계획 · SAM 재검수')}
   const ok=await run('보충 계획으로 로컬 SAM 재분절',async(ref,localSignal)=>{
    const next=old?.anchored?.sam?.kind==='see-through'?await json('dive/see-refine',{...ref,job:old.job,scope:refineScope,engine:refineEngine,plan:revised,confirmed:true},AbortSignal.any([localSignal,signal])):await json('dive/prepare',{...ref,asset:a.id,plan:revised,anchored:true,samEngine:old?.anchored?.sam?.engine??engineId,previousSamJob:old?.job},AbortSignal.any([localSignal,signal]))
    setParts(next.plan.parts);pick(0);setDraft(next);setAnchorOrder(undefined);setAnchorReady(false);setView('ownership');setRig(undefined);setPlanBlocked(false);setRefineProposal(undefined)
   })
   return ok
  }
 }
 useEffect(()=>registerSamIntervention(()=>samBridge.current.snapshot(),(plan,signal)=>samBridge.current.apply(plan,signal)),[])
 function proposeSeeRefinement(){
  if(!draft||!seeDraft||draft.anchored?.phase!=='cut'||!refineEngine||!refineBrief.trim()||!canVision)return
  if(!confirm('원본, 실제 픽셀 지도와 선택 영역을 '+s.provider+'에 전송해 새 파트 힌트만 제안합니다. 계정 한도가 사용될 수 있습니다.'))return
  void run('See-through 선택 영역 · SAM 세분화 제안',async(ref,signal)=>{
   const v=await json('dive/agent-intervene',{...ref,provider:s.provider,model:s.model,effort:s.effort,selected:l.id,imageProvider:repairProvider,restoredSheet:false,prompt:refineBrief,goal:'선택한 See-through 파트만 세분화',stage:'see-refine',description:'기존 원본 픽셀 보존',error:'',currentStep:'',sam:{source:a.id,job:draft.job,refineScope,confirmed:true}},signal)
   setRefineProposal(undefined)
   if(v.result.correction?.kind!=='sam_plan'){fail(v.result.answer||'추가 분절 제안 없음');return}
   setRefineProposal({job:draft.job,scope:refineScope,engine:refineEngine,answer:v.result.answer,plan:semanticPlan.parse(v.result.correction.plan)})
  })
 }
 function approveSeeRefinement(){
  if(!currentRefineProposal||!refineEngine)return
  void samBridge.current.apply(currentRefineProposal.plan,new AbortController().signal)
 }
 function recoverAnchor(){void run('최근 원본 좌표 분절·복원 초안 복구',async(ref,signal)=>{
  const d=await json('dive/anchor-recover',{...ref,asset:a.id},signal);setDraft(d);setAnchorMode(true);setPeelMode(!!d.anchored?.peel);setSamMode(!!d.anchored?.sam);if(d.anchored?.sam)setEngineId(d.anchored.sam.engine);setAnchorReady(false);setAnchorOrder(undefined);setView('foreground');setRig(undefined)
 })}
 function inferOrder(){
  if(draft?.anchored?.phase!=='cut'||!canVision)return
  if(draft.anchored.sam&&!confirm('실제 SAM 픽셀 지도와 원본을 검수했나요? 겹침은 임시 순서로 배정되며 미배정 전경은 별도 파트가 아닙니다. 오류가 있으면 Dive 채팅에 누락·잘못 배정된 부위를 설명해 SAM 재분절을 요청하거나, 뒤로 돌아가 힌트를 수정해 주세요.'))return
  if(!confirm('원본과 실제 위치 고정 분절 마스크'+(seeDraft?' 및 상대 깊이 지도':'')+(activeOrderEdit?' 및 이전 가림 JSON':'')+'를 '+s.provider+'에 전송해 가림 순서·관절·숨은 복원 범위만 추론합니다. 보이는 픽셀과 위치는 변경하지 않습니다. 사용량이 발생할 수 있습니다.'))return
  void run('고정 분절의 가림·관절 추론',async(ref,signal)=>{
   const response=await post('dive/anchor-order',{...ref,job:draft.job,provider:s.provider,model:s.model,effort:s.effort,confirmed:true,brief,samReviewed:draft.anchored?.sam?true:undefined,previousCandidate:activeOrderEdit.trim()||undefined},signal),v=await response.json()
   if(!response.ok){
    setAnchorOrder(undefined)
    if(typeof v.candidate==='string'&&v.candidate.length<=180000){setOrderEdit({job:draft.job,text:v.candidate});setOrderEditOpen(true)}
    throw Error((v.error||'가림·관절 추론 실패')+(v.requestId?' · 진단 ID '+v.requestId.slice(0,8):''))
   }
   const order=parseAnchoredOcclusion(v.order);mergeAnchoredOcclusion(draft.anchored!.visiblePlan,order)
   setAnchorOrder(order);setOrderEdit(undefined);setOrderEditOpen(false);setView('foreground')
  })
 }
 function validateOrderEdit(){
  if(draft?.anchored?.phase!=='cut'||!activeOrderEdit)return
  try{
   const candidate=parseAnchoredOcclusion(JSON.parse(normalizeJsonDigits(activeOrderEdit).text))
   mergeAnchoredOcclusion(draft.anchored.visiblePlan,candidate)
   setAnchorOrder(candidate);setOrderEdit({job:draft.job,text:JSON.stringify(candidate,null,2)});setOrderEditOpen(false);fail('')
  }catch(e){
   setAnchorOrder(undefined)
   const issue=(e as {issues?:{path:(string|number)[];message:string}[]})?.issues?.[0]
   fail('가림·관절 계획 검증 실패 · '+(issue?issue.path.join('.')+' · '+issue.message:(e as Error).message)+' · 기존 분절 유지')
  }
 }

 function applyOrder(){if(draft?.anchored?.phase!=='cut'||!anchorOrder)return;void run('고정 좌표 가림 계획 적용',async(ref,signal)=>{setDraft(await json('dive/anchor-apply',{...ref,job:draft.job,order:anchorOrder,confirmed:true,samReviewed:draft.anchored?.sam?true:undefined},signal));setAnchorOrder(undefined);setAnchorReady(false);setView('foreground')})}
 function nextAnchorRepair(){const next=pendingAnchors[0];if(!next)return;setView(next.id+':image');setRepairResolution(a.height>a.width?'1024×1536':'1536×1024');setAlign('exact');setRepairBrief('');chooseRepair('')}
 function finishAnchored(partial=false){
  if(!draft?.anchored||draft.anchored.phase!=='occlusion'||pendingRepair||batchRef.current||busy)return
  if(pendingAnchors.length&&draft.anchored.peel){fail('앞쪽부터 모든 파트를 복원해야 최종 PSD를 만들 수 있습니다.');return}
  if(pendingAnchors.length&&!partial){fail('실제 숨은 영역 복원을 완료해 주세요. 미복원 대상 '+pendingAnchors.length+'개가 남았습니다.');return}
  if(partial&&pendingAnchors.length&&!confirm('주의: 미복원·부분복원 '+pendingAnchors.length+'개 ('+pendingAnchors.reduce((n,p)=>n+p.repairPixels-p.repairFilledPixels,0).toLocaleString()+' 픽셀)가 남아 있습니다. 움직일 때 빈틈·옷 누락이 생길 수 있습니다. 미복원 상태 그대로 리깅을 진행할까요?'))return
  setAllowPartial(partial&&pendingAnchors.length>0);setAnchorReady(true);setView('foreground');fail('')
 }
 function stopBatch(abort=false){changeBatch(undefined);if(abort)controller.current?.abort()}
 // Incoming chat halts any future batch requests, without dropping an
 // already-generated or in-flight candidate. No further charges until approval.
 useEffect(()=>{
  const pause=()=>{if(batchRef.current)changeBatch(undefined)}
  document.addEventListener('wd-dive-pause-repair',pause)
  return()=>document.removeEventListener('wd-dive-pause-repair',pause)
 },[])
 function startBatch(){
  if(!draft?.anchored||draft.anchored.phase!=='occlusion'||!canRepair||pendingRepair||busy||batchRef.current||!chosenBatch.length)return
  const resolutions=activeImage?.resolutions??[],preferred=a.height>a.width?'1024×1536':'1536×1024',resolution=resolutions.includes(preferred)?preferred:resolutions[0]
  if(!resolution){fail('복원 이미지 제공자의 지원 해상도를 확인하세요.');return}
  if(!confirm(repairProvider+'에 '+chosenBatch.length+'회 복원 이미지 생성을 순차 요청합니다. 각 요청에 원본·실제 파트·허용 마스크'+(draft.anchored.peel?'·앞 파츠 제거 후 남은 캔버스':'')+'를 전송하며 계정 사용량 또는 API 요금이 발생할 수 있습니다. '+(batchAuto?'원본 좌표 정렬 확인된 후보는 허용 마스크에 자동 합성하고 최종 외형을 직접 확인합니다.':'각 생성 후보를 검수·승인한 뒤 다음 파트로 진행합니다.')+' 시작할까요?'))return
  setAnchorReady(false);setAllowPartial(false);fail('')
  changeBatch({job:draft.job,ids:chosenBatch.map(p=>p.id),cursor:0,autoApply:batchAuto,provider:repairProvider,model:repairModel,effort:repairEffort,resolution,brief:brief.slice(0,2000)})
 }
 useEffect(()=>{
  const b=batchRef.current
  if(!b||busy||controller.current||pendingRepair||batchInFlight.current)return
  if(!draft?.anchored||draft.job!==b.job||draft.anchored.phase!=='occlusion'||repairProvider!==b.provider||repairModel!==b.model||repairEffort!==b.effort||!canRepair){changeBatch(undefined);fail('가림 초안 또는 이미지 제공자가 변경되었습니다. 복원 목록을 다시 승인하세요.');return}
  if(b.cursor>=b.ids.length){changeBatch(undefined);setView('foreground');return}
  const part=draft.parts.find(p=>p.id===b.ids[b.cursor])
  const next={...b,cursor:b.cursor+1}
  if(!part||part.repairPixels<=part.repairFilledPixels){changeBatch(next);return}
  batchInFlight.current=true;changeBatch(next);setAlign('exact');setRepairResolution(b.resolution);setRepairBrief('');setView(part.id+':repairMask')
  void run('가림 복원 '+next.cursor+'/'+b.ids.length+' · '+part.name,async(ref,signal)=>{
   const v=await json('dive/repair',{...ref,job:draft.job,partId:part.id,provider:b.provider,model:b.model,effort:b.effort,confirmed:true,brief:b.brief,resolution:b.resolution,align:'exact'},signal)
   setPendingRepair({...v,partId:part.id});setAlign('exact');setView('repair-output')
   // Only an explicit batch approval may authorize an auto-merge, and only
   // after the existing server proves original coordinate alignment.
   if(b.autoApply&&v.alignment==='source'&&batchRef.current?.job===b.job){
    const merged=await json('dive/repair-decide',{...ref,job:v.job,accept:true,automatic:true},signal)
    setDraft(merged);setPendingRepair(undefined);setView(part.id+':image');setAnchorReady(false);setRig(undefined);setRigScene(undefined);if(draft.anchored?.peel&&merged.parts.some((p:DecompositionView['parts'][number])=>p.id===part.id&&p.repairFilledPixels<p.repairPixels)){changeBatch(undefined);fail('현재 파트가 아직 완전히 복원되지 않았습니다. 추가 복원 후 다음 레이어로 진행하세요.')}
   }
  }).then(ok=>{
   batchInFlight.current=false
   if(!ok){changeBatch(undefined);return}
   const current=batchRef.current
   if(current?.job===b.job)changeBatch({...current})
  })
 },[batch,busy,pendingRepair,draft,repairProvider,repairModel,repairEffort,canRepair])

 function resetDraft(){stopBatch();setBatchSelection(undefined);setAllowPartial(false);setReview(undefined);setAnchorOrder(undefined);setAnchorReady(false);if(pendingRepair){void api('dive/repair-decide',{id:p.id,revision:s.data.rev,job:pendingRepair.job,accept:false}).catch(()=>{});setPendingRepair(undefined)}if(draft)void api('dive/finish',{id:p.id,revision:s.data.rev,job:draft.job,accept:false}).catch(()=>{});if(rig)void api('dive/decide',{id:p.id,revision:s.data.rev,job:rig.job,accept:false}).catch(()=>{});setDraft(undefined);setRig(undefined);setRigScene(undefined);setView('composite');fail('')}
 function placement(pch:DecompositionView['parts'][number]){return align==='full'?{x:0,y:0,width:a.width,height:a.height}:align==='part'?pch.box:undefined}
 function manualRepair(file?:File){if(batchRef.current||pendingRepair||!draft||!out?.repairPixels)return;if(!file&&!repairAsset){fail('복원 PNG를 선택하세요');return}if(!confirm('선택한 숨은 영역에만 복원 PNG를 합성합니다. 원본 픽셀은 변경하지 않습니다.'))return;void run('복원 마스크 합성',async(ref,signal)=>{
  const pl=placement(out);let v:DecompositionView
  if(file){if(file.size>32*1024**2)throw Error('최대 32 MiB');const qs=new URLSearchParams({id:p.id,revision:String(ref.revision),job:draft.job,partId:out.id,confirmed:'true',...(pl?{placement:JSON.stringify(pl)}:{})});const res=await post('dive/repair-file?'+qs,file,signal);v=await res.json();if(!res.ok)throw Error((v as unknown as {error:string}).error)}
  else v=await json('dive/manual-repair',{...ref,job:draft.job,partId:out.id,repairAsset,confirmed:true,...(pl?{placement:pl}:{})},signal)
  setDraft(v);setAnchorReady(false);setRig(undefined);setRigScene(undefined);setView(out.id+':image')
 })}
 function aiRepair(){if(batchRef.current||pendingRepair||!draft||!out?.repairPixels||!canRepair)return;if(!confirm(repairProvider+' 제공자에 '+a.name+'을 전송해 '+out.name+' 복원 이미지 한 장을 요청합니다.'+(draft.anchored?' 원본 위치에서 잘라낸 실제 파트와 복원 마스크 안내 이미지도 전송합니다.':'')+(draft.anchored?.peel?' 앞 파츠 제거 후 남은 실제 캔버스도 전송합니다.':'')+' 사용량 또는 별도 API 요금이 발생할 수 있습니다.'))return;void run('선택 파트 AI 복원',async(ref,signal)=>{const v=await json('dive/repair',{...ref,job:draft.job,partId:out.id,provider:repairProvider,model:repairModel,effort:repairEffort,confirmed:true,brief:repairBrief||brief,resolution:repairResolution,align},signal);setPendingRepair({...v,partId:out.id});if(v.alignment==='source')setAlign('exact');setView('repair-output')})}
 function decideRepair(accept:boolean){if(!pendingRepair||!draft)return;const part=draft.parts.find(x=>x.id===pendingRepair.partId);if(!part)return;void run(accept?'복원 출력 합성':'복원 출력 거절',async(ref,signal)=>{const pl=placement(part);const v=await json('dive/repair-decide',{...ref,job:pendingRepair.job,accept,...(accept&&pl?{placement:pl}:{})},signal);if(accept){setDraft(v);setAnchorReady(false);setRig(undefined);setRigScene(undefined);if(draft.anchored?.peel&&v.parts.some((p:DecompositionView['parts'][number])=>p.id===part.id&&p.repairPixels>p.repairFilledPixels)){changeBatch(undefined);fail('현재 레이어 복원이 아직 완료되지 않았습니다.')}}else if(draft.anchored?.peel){changeBatch(undefined)}setPendingRepair(undefined);setView(part.id+':image')})}
 function compareAssembly(){
  if(!draft?.assembly||!canVision)return
  if(!confirm(s.provider+'에 원본·승인 시트·실제 합성 결과를 보내 얼굴, 관절, 가림 순서 및 소품을 검수합니다. AI 응답 사용량이 추가로 발생하며 조립 계획은 승인 전 바뀌지 않습니다. 진행할까요?'))return
  const job=draft.job
  void run('AI 원본·합성 비교 검수',async(ref,signal)=>{
   const v=await json('dive/sheet-review',{...ref,job,provider:s.provider,model:s.model,effort:s.effort,confirmed:true},signal)
   setReview({job,report:v.review});setView('compare')
  })
 }
 function applyReviewSuggestion(){
  if(!report?.suggestedPlan||!draft?.assembly)return
  if(!confirm('검수 AI가 제안한 수정 계획을 불러옵니다. 기존 원본과 승인 시트는 유지되며 다시 조립·검수할 수 있습니다.'))return
  setSuggestion(report.suggestedPlan);resetDraft()
 }
 async function finalPsd(ref:{id:string;revision:number},signal:AbortSignal,d:DecompositionView){
  const r=await post('dive/psd-export',{...ref,job:d.job,confirmed:true},signal)
  if(!r.ok)throw Error((await r.json()).error||'PSD 생성 실패')
  return r.blob()
 }
 async function attachPsdBlob(file:Blob,ref:{id:string;revision:number},signal:AbortSignal):Promise<DecompositionView>{
  const qs=new URLSearchParams({id:ref.id,revision:String(ref.revision),asset:a.id,confirmed:'true'})
  const response=await post('dive/psd-import?'+qs,file,signal),v=await response.json()
  if(!response.ok)throw Error(v.error||'PSD 첨부 실패')
  return v
 }
 function importPsd(file:File){
  if(file.size>64*1024**2){fail('PSD는 최대 64 MiB입니다.');return}
  if(!confirm('PSD의 레이어를 원본 좌표 그대로 가져옵니다. 원본은 변경하지 않습니다.'))return
  void run('PSD 레이어 읽기',async(ref,signal)=>{
   const d=await attachPsdBlob(file,ref,signal)
   setDraft(d);setParts(d.plan.parts);setGateway('imported');setAnchorMode(false);setPeelMode(false);setSamMode(false);setAnchorReady(true);setView('compare');setMotion({...defaultMotion,sway:0,blink:false,reaction:false});setRig(undefined)
  })
 }
 function downloadPsd(){
  if(!draft||busy||pendingRepair||batchRef.current)return
  void run('복원된 레이어 PSD 파일 생성',async(ref,signal)=>{
   const blob=await finalPsd(ref,signal,draft)
   const href=URL.createObjectURL(blob),link=document.createElement('a');link.href=href;link.download=a.name.replace(/\.[^.]+$/,'')+'-rigging.psd';link.click();setTimeout(()=>URL.revokeObjectURL(href),10000)
   if(gateway==='create'){await api('dive/finish',{...ref,job:draft.job,accept:false});close()}
  })
 }
 function analyzePsd(){
  if(!draft?.psd||!canVision)return
  if(!confirm('원본과 PSD 합성, 레이어 이름·좌표를 AI에 보내 관절·부모 관계를 추론할까요? 픽셀은 수정하지 않습니다. 사용량이 발생할 수 있습니다.'))return
  void run('PSD 레이어 관절·부모 추론',async(ref,signal)=>{const v=await json('dive/psd-analyze',{...ref,job:draft.job,provider:s.provider,model:s.model,effort:s.effort,brief,confirmed:true},signal);setPsdProposal(semanticPlan.parse(v.plan))})
 }
 function applyPsdPlan(plan:SemanticPlan){
  if(!draft?.psd)return
  void run('PSD 관절 계획 반영',async(ref,signal)=>{const v=await json('dive/psd-plan',{...ref,job:draft.job,plan,confirmed:true},signal);setDraft(v);setParts(v.plan.parts);setPsdProposal(undefined)})
 }
 function build(){if(!draft||pendingRepair||batchRef.current)return;if(draft.anchored&&!anchorReady){fail('먼저 가림 복원 검수 완료를 승인하세요.');return;}if(draft.assembly&&(!report||report.verdict!=='pass')&&!confirm(report?'AI 검수에서 수정 또는 확인이 필요한 부분을 찾았습니다. 현재 합성 후보로 리깅을 계속할까요?':'AI 합성 비교 검수를 아직 완료하지 않았습니다. 직접 검수한 후보로 계속할까요?'))return;if(draft.parts.some(x=>!x.visiblePixels&&!x.repairFilledPixels)){fail('완전히 가려진 파트는 복원하거나 계획에서 제거하세요.');return}void run('OpenBone 뼈대 · 메쉬 · 상태머신',async(ref,signal)=>{
  let working=draft
  if((agentMethod==='layerd'||agentMethod==='sam')&&!allowPartial){
   const blob=await finalPsd(ref,signal,draft)
   working=await attachPsdBlob(blob,ref,signal)
   setDraft(working);setGateway('imported');setAnchorMode(false)
  }
  const v:RigDraft=await json('dive/rig',{...ref,job:working.job,motion,pixel:l.pixel,confirmed:true,allowIncompleteRestoration:allowPartial||undefined},signal)
  const staged=replaceRig(p,l,v.bone,[...working.parts.map(x=>x.asset),...(working.assembly?[working.assembly.sheet]:[])],useEffectPlan?sceneEffect:undefined)
  // Isolate the character for review; same renderer/runtime as the stage/export.
  const layer=staged.next.layers.find(x=>x.id===staged.id)!
  setRigScene({...staged.next,layers:[{...layer,pose:{...layer.pose,x:.5,y:.5,scale:.8,rotation:0,opacity:1},keys:[],follow:0}],effects:{...staged.next.effects,weather:'off',clock:false,caption:'',parallax:0,pulse:0,audio:false},fit:'contain'})
  setRig(v);setView('rig-live')
 })}
 function apply(){if(!rig||!draft)return;void run('리깅 승인 및 프로젝트 반영',async(ref,signal)=>{
  const expected=replaceRig(p,l,rig.bone,[...draft.parts.map(x=>x.asset),...(draft.assembly?[draft.assembly.sheet]:[])],useEffectPlan?sceneEffect:undefined)
  const result=await json('dive/decide',{...ref,job:rig.job,accept:true},signal)
  if(s.data.current!==base)throw Error('프로젝트가 변경되었습니다. 원본은 유지됩니다.')
  const ids=new Set((result.assets as Asset[]).map(x=>x.id));if(rig.bone.assetIds.some(id=>!ids.has(id)))throw Error('승인 파트가 일치하지 않습니다')
  s.commit(expected.next);s.select(expected.id);s.setTab(2);s.play(true);close()
 })}
 function norm(e:React.PointerEvent<SVGSVGElement>):SemanticPoint{const r=e.currentTarget.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]}
 function finishDraw(){if(points.length<3){fail('점 3개 이상 필요');return}if(drawing==='visible')patch({points});else patch({repairPoints:points});setDrawing('none');setPoints([])}
 const dimension={width:'min(100%, '+a.width/a.height*61+'vh)',aspectRatio:String(a.width/a.height)}
 const url=(id:string,kind:string)=>'/dive-part/'+p.id+'/'+draft!.job+'/'+id+'/'+kind+'?v='+draft!.parts.find(x=>x.id===id)?.asset.id
 if(gateway==='dday')return <ParallelDdayWorkshop engines={samChoices} s={s} a={a} initialBrief={brief} agent={agentMethod==='dday'||agentMethod==='eco'} back={()=>setGateway('create')} close={close} attach={async(blob,ref,signal)=>{const d=await attachPsdBlob(blob,ref,signal);setDraft(d);setParts(d.plan.parts);setGateway('imported');setAnchorMode(false);setPeelMode(false);setSamMode(false);setAnchorReady(true);setView('compare');setMotion({...defaultMotion,sway:0,blink:false,reaction:false});setRig(undefined)}}/>
 if(gateway==='dday-old'||gateway==='samday')return <DdayWorkshop samdayMode={gateway==='samday'} s={s} a={a} initialBrief={brief} agent={agentMethod==='samday'} back={()=>setGateway('create')} close={close} attach={async(blob,ref,signal)=>{const d=await attachPsdBlob(blob,ref,signal);setDraft(d);setParts(d.plan.parts);setGateway('imported');setAnchorMode(false);setPeelMode(false);setSamMode(false);setAnchorReady(true);setView('compare');setMotion({...defaultMotion,sway:0,blink:false,reaction:false});setRig(undefined)}}/>
 return <div className="shade" role="dialog" aria-label="Dive 제작 작업실"><div className="workshop dive-workshop" data-agent-job={busy?'busy':'idle'} data-agent-repair-batch={batch?'active':'idle'} data-agent-repair-pending={pendingRepair?'yes':'no'} data-agent-repair-count={pendingAnchors.length} data-agent-anchor-mode={anchorMode?'on':'off'} data-agent-sam-mode={samMode?'on':'off'} data-agent-engine-kind={seeDraft||seeSelected?'see-through':'sam'} data-agent-rig-state={rig?'rig':draft?'draft':(label.includes('비전 제안')||label.includes('수동 분절 계획'))?'analyzed':'outline'}><h3><WandSparkles/>Dive · AI 분절·복원·OpenBone<b/><small>{a.width} × {a.height}</small><Icon title="Dive 닫기" i={X} disabled={!!busy} click={()=>{resetDraft();close()}}/></h3>
 <div className="parts-grid">{sheetMode&&<div style={{display:draft?'none':'contents'}}><AssemblySheet previous={l.boneRig?.assembly} s={s} a={a} brief={brief} setBrief={setBrief} pixel={l.pixel} busy={busy} error={error} run={run} fail={fail} onBack={()=>{setSheetMode(false);setAnchorMode(false);fail('')}} active={!draft} suggestion={suggestion} onSuggestionApplied={()=>setSuggestion(undefined)} onPrepared={d=>{setReview(undefined);setDraft(d);setView('composite');setRig(undefined);setRigScene(undefined)}} stop={()=>controller.current?.abort()}/></div>}{(!sheetMode||draft)&&<><section className="part-canvas">
 {rig&&view==='rig-frame'?<img alt="OpenBone 정지 포즈" style={dimension} src={'/dive-rig-preview/'+p.id+'/'+rig.job}/>:pendingRepair&&view==='repair-output'?<img style={{maxWidth:'100%',maxHeight:'62vh',objectFit:'contain'}} alt="AI 복원 후보 이미지" src={'/dive-repair-preview/'+p.id+'/'+pendingRepair.job}/>:rig&&rigScene&&view==='rig-live'?<RigPreview scene={rigScene} src={id=>id===a.id?locationOf(p,id):'/dive-rig-image/'+p.id+'/'+rig.job+'/'+id}/> :draft?.anchored?.sam?.depthAsset&&view==='see-depth'?<img style={dimension} alt="See-through 상대 깊이 지도 (어두울수록 가까움)" src={'/dive-see-depth/'+p.id+'/'+draft.job}/>:draft?.anchored&&view==='ownership'?<div className="dive-ownership-review"><div style={{display:'flex',gap:8,width:'100%',justifyContent:'center',alignItems:'center'}}><figure style={{margin:0,width:'48%'}}><figcaption>원본 좌표 전경</figcaption><img alt="고정 전경 비교" style={{width:'100%',maxHeight:'60vh',objectFit:'contain'}} src={'/dive-foreground/'+p.id+'/'+draft.job}/></figure><figure style={{margin:0,width:'48%'}}><figcaption>실제 픽셀 배정 지도</figcaption><img alt="픽셀 배정 지도" style={{width:'100%',maxHeight:'60vh',objectFit:'contain'}} src={'/dive-anchor-map/'+p.id+'/'+draft.job}/></figure></div><SeparatedPartsPreview parts={draft.parts} src={id=>url(id,'image')} color={id=>id==='base'?undefined:anchorPartColor(draft.anchored!.visiblePlan.parts.findIndex(p=>p.id===id)+1)} inspect={id=>setView(id+':image')}/></div>:draft?.anchored&&view==='foreground'?<img style={dimension} alt="원본 좌표 고정 전경 미리보기" src={'/dive-foreground/'+p.id+'/'+draft.job+'?v='+draft.parts.map(v=>v.asset.id).join('').slice(-64)}/>:draft&&view==='compare'?<div style={{display:'flex',gap:10,width:'100%',justifyContent:'center',alignItems:'center'}}><figure style={{margin:0,width:'48%'}}><figcaption>원본</figcaption><img alt="원본 비교" style={{width:'100%',maxHeight:'60vh',objectFit:'contain'}} src={locationOf(p,a.id)}/></figure><figure style={{margin:0,width:'48%'}}><figcaption>합성 후보</figcaption><img alt="합성 비교" style={{width:'100%',maxHeight:'60vh',objectFit:'contain'}} src={'/dive-composite/'+p.id+'/'+draft.job}/></figure></div>:draft?<img style={out?{maxWidth:'100%',maxHeight:'62vh',objectFit:'contain'}:dimension} alt="분절 미리보기" src={view==='original'?locationOf(p,a.id):(view==='composite'||!out)?'/dive-composite/'+p.id+'/'+draft.job+'?v='+draft.parts.map(v=>v.asset.id).join('').slice(-64):url(out.id,view.split(':')[1]||'image')}/>:seeSelected||gateway==='choose'||gateway==='create'&&!anchorMode?<img style={dimension} alt="분절 전 원본" src={locationOf(p,a.id)}/>:<svg ref={grid} style={dimension} viewBox="0 0 1 1" preserveAspectRatio="none" onPointerDown={e=>{if(busy||!part||drawing==='none')return;const pt=norm(e);if(drawing==='pivot'){patch({pivot:pt});setDrawing('none')}else if(points.length<96)setPoints(v=>[...v,pt])}} onPointerMove={e=>{if(!drag.current||busy||!part)return;const pt=norm(e);if(drag.current.kind==='pivot')patch({pivot:pt});else patch({points:part.points.map((v,i)=>i===drag.current!.index?pt:v)})}} onPointerUp={()=>{drag.current=undefined}} onLostPointerCapture={()=>{drag.current=undefined}}><image href={locationOf(p,a.id)} width="1" height="1" preserveAspectRatio="none"/>{parts.map((x,i)=><polygon key={x.id} points={x.points.map(v=>v.join(',')).join(' ')} fill={palette[i%palette.length]} stroke={palette[i%palette.length]} strokeWidth=".004" fillOpacity={i===selected?'.2':'.12'} onPointerDown={e=>{if(drawing==='none'){e.stopPropagation();pick(i)}}}/>) }{part?.repairPoints&&<polygon points={part.repairPoints.map(v=>v.join(',')).join(' ')} fill="#ffb0d1" fillOpacity=".27" stroke="#ffb0d1" strokeWidth=".005" strokeDasharray=".014 .008"/>}{points.length>0&&<polyline points={points.map(v=>v.join(',')).join(' ')} fill="none" stroke="#fff" strokeWidth=".005"/>}{part&&drawing==='none'&&[part.pivot,...part.points].map((pt,i)=><circle key={i} cx={pt[0]} cy={pt[1]} r={i ? .009 : .014} fill={i?palette[selected%palette.length]:'#fff'} stroke="#182029" strokeWidth=".004" onPointerDown={e=>{e.stopPropagation();drag.current={index:i-1,kind:i?'visible':'pivot'};e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId)}}/> )}</svg>}
 </section><section className="part-tools"><fieldset disabled={!!busy}>
 {!draft&&gateway==='choose'?<><h4>01　리깅용 PSD 준비</h4><p>에셋 가져오기 → PSD 레이어 분리·복원 → 캐릭터 뼈대 생성 → 애니메이션 제작</p><input ref={psdInput} hidden type="file" accept=".psd,application/vnd.adobe.photoshop" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)importPsd(f)}}/><button className="primary wide" data-agent-target="psd-import" onClick={()=>psdInput.current?.click()}>PSD 첨부</button><button className="outline wide" data-agent-target="psd-create" onClick={()=>setGateway('create')}>PSD 만들기</button><p>PSD 파일이 이미 있으면 GPU 모델이나 CLI 없이 가져올 수 있습니다.</p><button className="outline wide" data-agent-target="legacy-rig" onClick={()=>{setGateway('legacy');setSheetMode(!!l.boneRig?.assembly)}}>고급 · 기존 직접 리깅 방식</button></>:!draft&&gateway==='create'&&!anchorMode?<><h4>PSD 제작 방식 선택</h4><button className="primary wide" data-agent-target="dday-entry" onClick={()=>{if(s.provider!=='codex')s.chooseProvider('codex');setGateway('dday')}}>EECO · 원본 가시부 + 병렬 가림 복원</button><p>EECO / ECO 선택 가능: 완성 파츠 시트, 원본 픽셀 보존 및 정합 후 일괄 검수. 로컬 GPU 모델 불필요.</p><button className="primary wide" data-agent-target="samday-entry" onClick={()=>{if(s.provider!=='codex')s.chooseProvider('codex');setGateway('samday')}}>DDAY · SAM 순차 분절 + ImageGen 복원</button><p>원본 좌표 PSD에서 앞 레이어부터 하나씩 분리·숨김·복원. SAM은 로컬 분절, ImageGen은 실제 가림 복원에만 사용. 설치된 SAM 엔진 필요.</p><button className="outline wide" data-agent-target="dday-old-entry" onClick={()=>setGateway('dday-old')}>고급 · 이전 순차 DDAY 작업 복구</button><button className="primary wide" disabled={!samInstalled} onClick={()=>choosePsdMethod('sam')}>SAM · {samInstalled?'설치됨':'미설치'}</button><button className="primary wide" disabled={!seeInstalled} onClick={()=>choosePsdMethod('see-through')}>See-through · {seeInstalled?'설치됨':'미설치'}</button><button className="primary wide" data-agent-target="layerd-start" disabled={!codexReady} onClick={()=>choosePsdMethod('codex')}>이전 Codex 다각형 · {codexReady?'로그인·이미지 생성 준비':'CLI 로그인/이미지 생성 확인 필요'}</button><p>Codex는 앞에서 뒤로 한 레이어씩 복원하여 PSD에 저장합니다. 로컬 GPU 모델은 선택 사항입니다.</p><div className="chips"><button onClick={refreshEngines}>로컬 엔진 새로 확인</button><button onClick={s.refreshProviders}>CLI 상태 새로 확인</button></div><button onClick={()=>setGateway('choose')}>뒤로</button></>:!draft?<><h4>01　장면과 의미 단위 분절 계획</h4>{!anchorMode?<><button className="primary wide" data-agent-target="sam-start" onClick={()=>{setSamMode(true);setAnchorMode(true);setPlanBlocked(true);setLabel('로컬 분절 엔진 · 의미 파트부터 시작');fail('')}}>로컬 SAM / See-through · 가림 복원 (권장)</button><button className="outline wide" data-agent-target="layerd-start" disabled={!codexReady} onClick={()=>choosePsdMethod('codex')}>Codex 앞에서 뒤로 PSD 제작</button><button className="outline wide" data-agent-target="anchor-start" onClick={()=>{setSamMode(false);setAnchorMode(true);setPlanBlocked(true);setLabel('원본 좌표 고정 · 보이는 파트 분절부터 시작');fail('')}}>다각형 원본 위치 고정 분절 (수동/이전 방식)</button><button className="outline wide" data-agent-target="sheet-start" onClick={()=>setSheetMode(true)}>가려진 파트까지 복원 · 독립 시트 조립</button></>:<>{samMode&&<><p>선택한 로컬 엔진: {engines?.engines.find(e=>e.id===engineId)?.name??'없음'} · {engineAvailable?'설치 확인':'미설치/미확인'}</p>{engines&&<select aria-label="로컬 SAM 엔진" value={engineId} onChange={e=>setEngineId(e.target.value)}><option value=''>엔진 없음</option>{engines.engines.map(e=><option key={e.id} value={e.id} disabled={!e.installed}>{e.name} · {e.installed?'설치됨':'미설치'}</option>)}</select>}<button onClick={refreshEngines}>엔진 새로 확인</button>{!engineAvailable&&<p className="warn">실행기에서 엔진 설치·선택 후 새로 확인하세요. 자동 다각형 전환 없음. {engineError}</p>}{seeSelected?<><p>See-through V3 NF4: 원본을 PC에서 직접 분석합니다. 생성 레이어의 RGB는 사용하지 않고 마스크·깊이만 원본에 대응합니다.</p><label>분석 해상도 <select aria-label="See-through 해상도" value={seeResolution} onChange={e=>setSeeResolution(Number(e.target.value)===1024?1024:1280)}><option value={1280}>1280 (정밀)</option><option value={1024}>1024 (저메모리)</option></select></label></>:<p>위치 힌트만 비전 AI가 추론합니다. 실제 마스크 계산은 PC 로컬에서 실행하며 SAM에 이미지를 외부 전송하지 않습니다.</p>}</>}<p>보이는 원본 픽셀만 자르고 이동하지 않습니다. 가림·관절은 분절 승인 이후 별도로 추론합니다.</p><button className="outline wide" onClick={recoverAnchor}>최근 원본 좌표 분절·복원 초안 복구</button><button className="outline" onClick={()=>{setSamMode(false);setAnchorMode(false);setPeelMode(false);setPlanBlocked(false);setLabel('분할 계획 준비')}}>기존 분절 방식으로 돌아가기</button></>}<p>큰 자세 변경에는 독립 시트 조립을 권장합니다. 기존 방식은 보이는 원본 픽셀을 다각형으로 자릅니다.</p><p>{label}</p><textarea aria-label="Dive 제작 요청" maxLength={4000} value={brief} placeholder="머리카락, 꼬리, 눈과 표정, 장면 효과를 설명하세요" onChange={e=>setBrief(e.target.value)}/><p>분석 AI: {s.provider} · {canVision?'비전 준비':'비전 미확인/수동 계획 가능'}</p><button className="outline wide" disabled={samMode&&!engines||seeSelected&&!engineAvailable||!seeSelected&&!canVision} data-agent-target="rig-analyze" onClick={analyze}>{seeSelected?'로컬 See-through 의미 레이어·깊이 추출':samMode?'선택한 AI로 SAM 의미·위치 힌트 분석':anchorMode?'선택한 AI로 보이는 파트 분절 분석':'선택한 AI로 분절·모션 분석'}</button>{!seeSelected&&<><button className="outline wide" disabled={!canText||!parts.length} onClick={direct}>텍스트 AI로 모션·효과 제안 (이미지 미전송)</button>
 <p>{samMode&&!planBlocked?'SAM 추출 실패 또는 위치 오류는 Dive 채팅에 설명하면 현재 힌트를 수정할 수 있습니다. ':''}윤곽 점을 드래그하거나 직접 다각형을 새로 그리세요. 흰 점은 관절. 분리하지 않은 픽셀은 기본 레이어에 남습니다.</p><div className="chips">{parts.map((v,i)=><button key={v.id} className={selected===i?'on':''} style={{color:palette[i%palette.length]}} onClick={()=>{pick(i);setDrawing('none');setPoints([])}}>{v.name}</button>)}</div>
 {part&&<><label className="row">이름<input aria-label="Dive 파트 이름" value={part.name} maxLength={80} onChange={e=>patch({name:e.target.value})}/></label><label className="row">부위<select aria-label="Dive 부위" value={part.role} onChange={e=>patch({role:e.target.value as SemanticPart['role']})}>{decompositionRoles.map(r=><option key={r} value={r}>{roles[r]||r}</option>)}</select></label><label className="row">방향<select value={part.side} onChange={e=>patch({side:e.target.value as SemanticPart['side']})}><option value="center">중앙</option><option value="left">왼쪽</option><option value="right">오른쪽</option></select></label><label className="row">부모<select value={part.parentId||''} onChange={e=>patch({parentId:e.target.value||null})}><option value="">자동</option><option value="base">기본</option>{parts.filter(x=>x.id!==part.id).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><div className="chips"><button disabled={!selected} onClick={()=>reorder(-1)}>뒤로</button><button disabled={selected===parts.length-1} onClick={()=>reorder(1)}>앞으로</button><button disabled={parts.length===1} onClick={()=>{setParts(v=>v.filter(x=>x.id!==part.id).map(x=>({...x,parentId:x.parentId===part.id?null:x.parentId,occludedBy:x.occludedBy?.filter(id=>id!==part.id)})));pick(0)}}>삭제</button></div>
 <div className="chips"><button onClick={()=>{setDrawing('visible');setPoints([])}}>윤곽 새로 그리기</button><button onClick={()=>{setDrawing('pivot');setPoints([])}}>관절 지정</button><button onClick={()=>{setDrawing('repair');setPoints([])}}>가려진 복원 영역 그리기</button></div>{drawing!=='none'&&<div className="chips"><span>캔버스를 클릭하세요 · {points.length}점</span>{drawing!=='pivot'&&<button onClick={finishDraw}>다각형 닫기</button>}<button onClick={()=>{setPoints([]);setDrawing('none')}}>취소</button></div>}
 {part.repairPoints&&<><p>가림 부위를 지정해야 해당 숨은 픽셀만 복원할 수 있습니다.</p>{parts.filter(x=>x.zOrder>part.zOrder).map(x=><Check key={x.id} text={x.name} value={!!part.occludedBy?.includes(x.id)} set={yes=>patch({occludedBy:yes?[...(part.occludedBy||[]),x.id]:(part.occludedBy||[]).filter(id=>id!==x.id)})}/>)}<button onClick={()=>patch({repairPoints:undefined,repairHoles:undefined,occludedBy:undefined})}>복원 영역 제거</button></>}
 </>}<button disabled={parts.length>=MAX_SEMANTIC_PARTS} onClick={()=>{setParts(v=>[...v,{...newPart(v.length),zOrder:Math.max(0,...v.map(x=>x.zOrder))+1}]);pick(parts.length)}}>+ 의미 파트</button>
 <details open={jsonOpen} onToggle={e=>setJsonOpen(e.currentTarget.open)}><summary>고급 계획 JSON 편집</summary>{planBlocked&&<p className="warn">AI 분석 실패 시 실제 반환 계획을 수정해 적용하세요. 기본 예시 다각형은 AI 분석 결과가 아닙니다.</p>}<button onClick={()=>setJsonEdit(JSON.stringify({parts},null,2))}>현재 계획 가져오기</button><textarea aria-label="의미 계획 JSON" value={jsonEdit} onChange={e=>setJsonEdit(e.target.value)} maxLength={180000}/><button onClick={()=>{try{setParts((anchorMode?parseAnchoredVisible(JSON.parse(normalizeJsonDigits(jsonEdit).text)):semanticPlan.parse(JSON.parse(normalizeJsonDigits(jsonEdit).text))).parts);pick(0);setPlanBlocked(false);setLabel('수동 분절 계획 적용 · 실제 윤곽 검수 필요');fail('')}catch(e){fail((e as Error).message)}}}>JSON 계획 적용</button></details>{planBlocked&&part&&<button className="outline wide" onClick={()=>{if(confirm('현재 화면의 수동 윤곽이 실제 대상과 정확히 일치하는지 확인했나요? 기본 가이드는 자동 분절 결과가 아닙니다.')){setPlanBlocked(false);setLabel('수동 분절 계획 · 직접 검수한 윤곽');fail('')}}}>직접 편집한 수동 윤곽 사용</button>}<button className="primary wide" disabled={seeSelected||!part||planBlocked||drawing!=='none'||samMode&&!engineAvailable} data-agent-target="rig-split" onClick={split}>{samMode?'위치 힌트 승인 · 로컬 SAM 마스크 추출':anchorMode?'보이는 파트 승인 · 위치 고정 분절':'계획 승인 · 의미 PNG 분리'}</button></>}</>:!rig?<><h4 data-agent-state={draft.assembly?'sheet-composite':draft.anchored?.phase==='cut'?'anchor-cut':draft.anchored?(anchorReady?'anchor-ready':'anchor-occlusion'):undefined}>02　복원 및 합성 검토</h4>{draft.psd?.reference==='unavailable'?<p>승인 전경 비교 불가 · N/A</p>:draft.assembly?<p>복원 시트 조립 후보 · 원본 실루엣 IoU {(draft.qa.silhouetteIoU*100).toFixed(2)}% · 원본 픽셀 일치 {(draft.qa.rgbaMatchRate*100).toFixed(2)}% (참고값, 동일 픽셀 보존 방식 아님) · 제외 {draft.assembly.ignoredPixels}px</p>:<p>{draft.psd?.reference==='foreground'?'승인 전경':'원본'} RGBA 일치 {(draft.qa.rgbaMatchRate*100).toFixed(2)}% · 실루엣 {(draft.qa.silhouetteIoU*100).toFixed(2)}% · 복원 {draft.qa.repairFilledPixels}/{draft.qa.repairEligiblePixels} px</p>}{draft.anchored?.sam&&<section><p>{seeDraft?'실제 로컬 See-through:':'실제 로컬 SAM:'} {draft.anchored.sam.engineName} · {draft.anchored.sam.provider==='cuda'?'NVIDIA CUDA':draft.anchored.sam.provider==='dml'?'DirectML (CPU 혼용 가능)':'CPU'} · 원본 해상도 래스터 마스크</p><p className="warn">겹침 {draft.anchored.sam.overlapPixels.toLocaleString()}px · 미배정 {draft.anchored.sam.unassignedPixels.toLocaleString()}px. {seeDraft?'깊이·알파·색상 일치도를 바탕으로 원본에 배정했습니다.':'겹침은 임시 앞뒤 순서로 우선 배정됩니다.'} 미배정 픽셀에는 배경도 포함되며 {draft.anchored.includeBase?'고정 잔여 레이어로 남습니다':'전경 리깅에서 제외됩니다'}. 숫자 일치는 의미 분절 정확도를 보장하지 않습니다.</p>{draft.anchored.sam.nearOpaquePixels>0&&<p className="warn">알파 250~254인 전경 {draft.anchored.sam.nearOpaquePixels.toLocaleString()}px: 거의 불투명해 보여도 그 뒤에 새 픽셀을 합성하면 정지 원본 RGBA가 바뀝니다. 현재는 정확한 원본 보존을 우선하여 완전 불투명한 가림 영역(알파 255)만 복원합니다. 이런 부분은 모션 시 빈틈이 남을 수 있습니다. 작업실을 닫고 레이어 속성에서 ‘가림 복원용 불투명 내부 보정 사본’을 만든 뒤 다시 시도할 수 있습니다.</p>}<details><summary>파트별 분절 결과 및 배정 픽셀</summary>{draft.anchored.sam.parts.map(v=><p key={v.id}>{draft.parts.find(p=>p.id===v.id)?.name??v.id} · {seeDraft&&!v.refined?(v.depth!==undefined?'상대 깊이 '+v.depth.toFixed(3):'깊이 미정'):((v.score*100).toFixed(1)+'% SAM 추정')} · {v.pixels.toLocaleString()}px</p>)}</details></section>}{draft.qa.warnings.map((v,i)=><p className="warn" key={i}>{v}</p>)}<div className="chips"><button onClick={()=>setView('composite')}>합성</button><button onClick={()=>setView('original')}>원본</button>{draft.anchored&&<><button onClick={()=>setView('foreground')}>고정 전경</button><button onClick={()=>setView('ownership')}>픽셀 배정 지도</button>{draft.anchored.sam?.depthAsset&&<button onClick={()=>setView('see-depth')}>상대 깊이 지도</button>}</>}{draft.assembly&&<button onClick={()=>setView('compare')}>원본과 나란히 비교</button>}</div>
 {draft.psd&&<div className="result"><h4>PSD 레이어 첨부 완료</h4><p>레이어 {draft.parts.length}개 · 원본 위치 유지 · 독립 픽셀 레이어. 외형과 관절을 확인한 뒤 캐릭터를 생성하세요.</p><textarea value={brief} maxLength={4000} placeholder="관절, 부모 관계, 원하는 리깅 설명" onChange={e=>setBrief(e.target.value)}/><button disabled={!canVision} onClick={analyzePsd}>AI 관절·부모 추론</button>{psdProposal&&<div className="result"><p>AI 제안</p>{psdProposal.parts.map(v=><p key={v.id}>{v.name} · {roles[v.role]} · {v.parentId??'자동 연결'}</p>)}<button className="primary" onClick={()=>applyPsdPlan(psdProposal)}>관절 계획 승인</button><button onClick={()=>setPsdProposal(undefined)}>거절</button></div>}<details><summary>직접 관절·레이어 분류 편집</summary>{parts.map(v=><div className="row" key={v.id}><span>{v.name}</span><select value={v.role} onChange={e=>setParts(old=>old.map(q=>q.id===v.id?{...q,role:e.target.value as SemanticPart['role']}:q))}>{decompositionRoles.map(r=><option key={r} value={r}>{roles[r]||r}</option>)}</select><select value={v.parentId??''} onChange={e=>setParts(old=>old.map(q=>q.id===v.id?{...q,parentId:e.target.value||null}:q))}><option value="">자동</option>{parts.filter(q=>q.id!==v.id).map(q=><option key={q.id} value={q.id}>{q.name}</option>)}</select></div>)}<button onClick={()=>applyPsdPlan({parts})}>수동 관계 적용</button></details><SeparatedPartsPreview parts={draft.parts} src={id=>url(id,'image')} inspect={id=>setView(id+':image')}/></div>}{draft.anchored&&<div className="result"><h4>원본 좌표 유지 · 가림 복원</h4>{draft.anchored.peel&&<p>Codex PSD · 앞에서 뒤로 저장 {draft.anchored.peelSaved??0}/{draft.parts.filter(p=>p.id!=='base').length}개. 앞 파츠 확정 전에는 다음 파츠 복원을 허용하지 않습니다.</p>}<p>정지 원본 픽셀 일치 {(draft.qa.rgbaMatchRate*100).toFixed(2)}% · 위치·크기·회전 변경 없음.</p>{draft.anchored.recoverySaved===false&&<p className="warn">좌표 고정 초안 복구본 저장에 실패했습니다. 원본 프로젝트의 저장 상태를 확인하세요.</p>}{draft.anchored.recoverySaved===true&&<p>승인된 분절·가림 계획과 승인 복원 입력을 로컬 복구본에 저장했습니다.</p>}{!draft.anchored.includeBase&&<p>원본 배경 및 미지정 픽셀은 보존하지만 리깅 전경에서 제외합니다. 고정 전경을 검수하세요.</p>}
 {draft.anchored.phase==='cut'?<>{seeDraft&&<section>
 <h4>선택 영역 SAM 추가 분절 (선택 사항)</h4>
 <p>기존 See-through 픽셀 배정은 잠겨 있습니다. 지정한 하나의 부위 안에서 새 파트만 추출합니다. 미배정 영역만 별도로 선택할 수도 있습니다.</p>
 <label>세분화 범위 <select aria-label="See-through 세분화 범위" value={refineScope} onChange={e=>{setRefineScopeChoice(e.target.value);setRefineProposal(undefined)}}>{draft.parts.filter(p=>p.id!=='base').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}<option value="base">미배정 원본 픽셀</option></select></label>
 <label>추가 분절 SAM <select aria-label="추가 분절 SAM 엔진" value={refineEngine} onChange={e=>{setRefineEngineChoice(e.target.value);setRefineProposal(undefined)}}><option value="">설치된 SAM 없음</option>{samChoices.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
 {!refineEngine&&<p className="warn">실행기에서 설치한 SAM 모델이 있어야 추가 분절할 수 있습니다. 바로 가림·관절 분석으로 진행해도 됩니다.</p>}
 <textarea aria-label="See-through 추가 분절 요청" maxLength={4000} value={refineBrief} onChange={e=>{setRefineBrief(e.target.value);setRefineProposal(undefined)}} placeholder="예: 허벅지와 종아리를 좌우 각각 분리해줘"/>
 <button className="outline wide" disabled={!refineEngine||!canVision||!refineBrief.trim()} onClick={proposeSeeRefinement}>선택 영역 AI 분절 힌트 제안</button>
 {currentRefineProposal&&<><p>{currentRefineProposal.answer}</p><p>새 파트: {currentRefineProposal.plan.parts.filter(p=>!draft.plan.parts.some(v=>v.id===p.id)).map(p=>p.name).join(', ')}</p><button className="primary wide" onClick={approveSeeRefinement}>승인 · 선택 영역 SAM 분절</button><button onClick={()=>setRefineProposal(undefined)}>제안 거절</button></>}
 </section>}{draft.anchored.sam&&!seeDraft&&<p>누락·오배정이 있으면 Dive 채팅에 구체적으로 설명하세요. 원본과 실제 마스크를 비교하여 수정 계획을 제안하고 승인 후 SAM을 다시 실행합니다.</p>}<button className="primary wide" data-agent-target="anchor-order" disabled={!canVision} onClick={inferOrder}>{activeOrderEdit.trim()?'AI 가림·관절 계획 수정':'AI 가림 순서·관절 추론'}</button><details open={orderEditOpen} onToggle={e=>setOrderEditOpen(e.currentTarget.open)}>
 <summary>고급 가림·관절 계획 JSON 편집</summary><button onClick={()=>setOrderEdit({job:draft.job,text:JSON.stringify({parts:draft.anchored!.visiblePlan.parts.map(({id,zOrder,pivot,joint})=>({id,zOrder,pivot,joint,parentId:null}))},null,2)})}>현재 순서를 수동 계획으로 불러오기</button>
 <p>AI 응답을 수정해 검증할 수 있습니다. 원본 픽셀과 마스크는 변경하지 않으며, 검증 후 별도로 승인해야 합니다.</p>
 {anchorOrder&&<button className="outline wide" onClick={()=>{setOrderEdit({job:draft.job,text:JSON.stringify(anchorOrder,null,2)});setOrderEditOpen(true)}}>현재 가림 계획 가져오기</button>}
 <textarea aria-label="가림·관절 계획 JSON" value={activeOrderEdit} maxLength={180000} onChange={e=>{setOrderEdit({job:draft.job,text:e.target.value});setAnchorOrder(undefined)}} rows={8}/>
 <button className="outline wide" disabled={!activeOrderEdit.trim()} onClick={validateOrderEdit}>가림·관절 JSON 검증</button>
 </details>{anchorOrder&&<div data-agent-state="anchor-order-ready"><p>앞뒤 순서 · 가림 복원 후보</p>{anchorOrder.parts.slice().sort((a,b)=>draft.anchored?.peel?b.zOrder-a.zOrder:a.zOrder-b.zOrder).map(v=><p key={v.id}>{v.zOrder} · {draft.parts.find(p=>p.id===v.id)?.name||v.id} {v.occludedBy?.length?' · '+v.occludedBy.map(id=>draft.parts.find(p=>p.id===id)?.name||id).join(', ')+' 뒤 복원':''}</p>)}<button className="primary wide" data-agent-target="anchor-apply" onClick={applyOrder}>가림 순서 승인 · 숨은 영역 마스크 계산</button></div>}</>:<><p>가림 마스크에만 복원합니다. 미복원 대상 {pendingAnchors.length}개 · 실제 합성 {draft.qa.repairFilledPixels.toLocaleString()}/{draft.qa.repairEligiblePixels.toLocaleString()} 픽셀.</p>
 {draft.qa.repairRequestedPixels>draft.qa.repairEligiblePixels&&<p className="warn">원본 보존 규칙으로 제외된 요청 {((draft.qa.repairRequestedPixels-draft.qa.repairEligiblePixels)).toLocaleString()}픽셀은 복원할 수 없습니다.</p>}
 {pendingAnchors.length>0&&<><p className="warn">복원 마스크 계산은 그림 생성이 아닙니다. 실제 생성 및 합성 후 리깅하세요.</p>
 <button className="outline wide" data-agent-target="anchor-repair-manual" disabled={!!batch||!!pendingRepair} onClick={nextAnchorRepair}>다음 미복원 부위 선택: {pendingAnchors[0].name}</button>
 <div className="result">
 <h4>승인형 AI 일괄 복원</h4>
 {batch?<><p data-agent-repair-progress>선택 {batch.ids.length}개 중 {batch.cursor}번째 처리 · 남은 미복원 {pendingAnchors.length}개</p><button data-agent-cancel onClick={()=>stopBatch()}>일괄 복원 중단 (현재 후보 보존)</button></>:<>
 <p>파트마다 이미지 요청 1회. 선택 {chosenBatch.length}개 / 미복원 {pendingAnchors.length}개. {draft.anchored.peel?'앞쪽 레이어부터 차례로 저장합니다.':'큰 마스크부터 실행합니다.'}</p>
 {!draft.anchored.peel&&<><div className="chips"><button onClick={()=>setBatchSelection(undefined)}>모두 선택</button><button onClick={()=>setBatchSelection([...pendingAnchors].sort((a,b)=>(b.repairPixels-b.repairFilledPixels)-(a.repairPixels-a.repairFilledPixels)).slice(0,6).map(p=>p.id))}>큰 영역 6개</button><button onClick={()=>setBatchSelection([])}>선택 해제</button></div>
 <details><summary>복원할 파트 선택</summary>{pendingAnchors.map(v=><Check key={v.id} text={v.name+' · '+(v.repairPixels-v.repairFilledPixels).toLocaleString()+' px'} value={batchSelection===undefined||batchSelection.includes(v.id)} set={yes=>setBatchSelection(old=>yes?[...new Set([...(old??pendingAnchors.map(x=>x.id)),v.id])]:(old??pendingAnchors.map(x=>x.id)).filter(id=>id!==v.id))}/>)}</details></>}
 <Check text="원본 좌표 정렬 확인된 후보 자동 합성 (최종 외형 직접 검수)" value={batchAuto} set={setBatchAuto}/>
 <button className="primary wide" disabled={!canRepair||!chosenBatch.length||!!pendingRepair} data-agent-target="anchor-repair-start" onClick={startBatch}>선택 {chosenBatch.length}개 AI 복원 시작</button>
 {!canRepair&&<p className="warn">이미지 복원 제공자를 연결하거나 직접 PNG 복원하세요.</p>}</>}
 </div>
 <button className="outline wide" disabled={gateway==='create'||!!draft.anchored.peel||!!batch||!!pendingRepair} data-agent-target="anchor-finish-partial" onClick={()=>finishAnchored(true)}>미복원·부분복원 상태로 진행 (빈틈 가능)</button></>}
 <button className="primary wide" disabled={!!pendingAnchors.length||!!batch||!!pendingRepair} data-agent-target="anchor-finish" onClick={()=>finishAnchored()}>{anchorReady?'복원 검수 완료':'숨은 영역 복원 검수 완료 · 리깅 준비'}</button></>}
 </div>}
 {draft.assembly&&<div className="result" data-agent-state={report?'sheet-reviewed':undefined}><h4>합성 품질 검수</h4><p>원본·시트·실제 합성 결과를 비전 AI가 비교합니다. 얼굴·관절·가림 순서·소품 독립성 검수는 기본 절차이며 결과가 완벽함을 보장하지 않습니다.</p><button className="primary wide" data-agent-target="sheet-review" disabled={!canVision} onClick={compareAssembly}>{report?'AI 비교 재검수':'AI 원본·합성 비교 검수'}</button>
 {report&&<><p className={report.verdict==='pass'?'':'warn'}>{report.verdict==='pass'?'AI 비교 검수: 큰 이상 미발견':report.verdict==='needs_revision'?'AI 비교 검수: 수정 권장':'AI 비교 검수: 추가 확인 필요'}</p>{!report.evidence.original.transparent&&<p>원본 배경이 불투명하므로 실루엣 IoU는 외형 일치 판단에 사용하지 않습니다.</p>}{report.findings.map((f,i)=><p key={i} className={f.severity==='major'?'warn':''}>{reviewAreaNames[f.area]||f.area} · {f.detail}</p>)}{report.suggestionRejected&&<p className="warn">수정안은 조각·관절 검증을 통과하지 못해 적용할 수 없습니다.</p>}{report.suggestedPlan&&<button className="outline wide" data-agent-reject="reedit" onClick={applyReviewSuggestion}>검수 수정안으로 계획 다시 열기</button>}</>}
 </div>}{draft.parts.map(v=><div key={v.id} className="row">{draft.anchored&&v.id!=='base'&&<span aria-label="배정 색상" style={{display:'inline-block',width:14,height:14,background:'rgb('+anchorPartColor(draft.anchored.visiblePlan.parts.findIndex(p=>p.id===v.id)+1).join(',')+')',flexShrink:0}}/>}<button className={out?.id===v.id?'on':''} onClick={()=>{setView(v.id+':image');chooseRepair('')}}>{v.name} · {v.asset.width}×{v.asset.height} {!draft.assembly&&' · '+v.repairFilledPixels+'/'+v.repairPixels}</button></div>)}
 {out&&<><div className="chips"><button onClick={()=>setView(out.id+':image')}>파트</button>{!draft.assembly&&<><button onClick={()=>setView(out.id+':mask')}>원본 픽셀 마스크</button><button onClick={()=>setView(out.id+':repairMask')}>복원 허용 마스크</button></>}</div>{out.repairPixels>0&&<><p>정렬을 명시한 경우에만 다른 크기를 합성합니다. 분홍 마스크 내부에만 추정 복원을 반영합니다.</p><label className="row">정렬<select value={align} onChange={e=>setAlign(e.target.value as typeof align)}><option value="exact">원본/파트와 동일 크기</option><option value="full">전체 원본 위치</option><option value="part">선택 파트 위치</option></select></label><label className="row">등록 PNG<select value={repairAsset} onChange={e=>chooseRepair(e.target.value)}><option value="">선택</option>{p.assets.filter(x=>x.id.endsWith('.png')).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><button disabled={!repairAsset||!!batch||!!pendingRepair} onClick={()=>manualRepair()}>등록 PNG 복원</button><label className="outline">복원 PNG 파일<input hidden type="file" accept="image/png" disabled={!!batch||!!pendingRepair} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)manualRepair(f)}}/></label><p>복원 이미지 AI: {repairProvider} · {canRepair?'참조 편집 준비':'미지원/수동 가능'}</p><label className="row">요청 크기<select value={repairResolution} onChange={e=>setRepairResolution(e.target.value)}>{(activeImage?.resolutions?.length?activeImage.resolutions:['1536×1024']).map(v=><option key={v}>{v}</option>)}</select></label><textarea value={repairBrief} maxLength={2000} placeholder="숨겨진 부분 복원 설명" onChange={e=>setRepairBrief(e.target.value)}/><button disabled={!canRepair||!!pendingRepair||!!batch||!!draft.anchored?.peel&&pendingAnchors[0]?.id!==out.id} onClick={aiRepair}>AI 이미지 한 장 복원 요청</button></>}</>}
 {pendingRepair&&<div className="result"><h4>AI 복원 출력 검수</h4><p>{pendingRepair.generation.provider} · {pendingRepair.generation.model} · {pendingRepair.width}×{pendingRepair.height}</p>{pendingRepair.alignment==='source'&&<p>원본 좌표로 정렬했습니다. 원본 가림 마스크 안에만 합성됩니다.</p>}{pendingRepair.alignment==='manual'&&<p className="warn">생성 이미지의 캔버스 비율이 달라 자동 좌표 정렬이 불가능합니다. 직접 맞추거나 후보를 거절하세요.</p>}<button className="wide" onClick={()=>setView('repair-output')}>생성 PNG 보기</button><label className="row">합성 정렬<select aria-label="복원 정렬" disabled={pendingRepair.alignment==='source'} value={align} onChange={e=>setAlign(e.target.value as typeof align)}><option value="exact">정확한 크기 그대로</option><option value="full">전체 원본 크기로 맞춤</option><option value="part">해당 파트 크기로 맞춤</option></select></label><p>정렬을 다시 선택해도 이미지 생성 요청은 반복하지 않습니다. 승인하면 숨은 영역만 복원됩니다.</p><div className="chips"><button className="primary" data-agent-target="anchor-repair-approve" onClick={()=>decideRepair(true)}>후보 승인 및 합성</button><button data-agent-target="anchor-repair-reject" onClick={()=>decideRepair(false)}>거절</button></div></div>}
 {gateway==='create'?<><h4>03　완성 PSD 내보내기</h4><p>복원을 승인한 독립 레이어를 실제 PSD 파일에 저장합니다. 다운로드 후 리깅 버튼에서 PSD를 첨부하세요.</p><button className="primary wide" data-agent-target="psd-export" disabled={!anchorReady||!!pendingAnchors.length||!!pendingRepair||!!batch} onClick={downloadPsd}>완성 PSD 다운로드</button></>:<><h4>{draft.psd?'03　복원된 캐릭터 뼈대 생성':'03　자동 뼈대 및 Idle'}</h4>{!draft.psd&&<><label className="row">Idle 길이<input type="number" min={4} max={8} step={.5} value={motion.idleDuration} onChange={e=>setMotion(v=>({...v,idleDuration:+e.target.value}))}/></label><label className="row">흔들림<input type="range" min={0} max={1} step={.01} value={motion.sway} onChange={e=>setMotion(v=>({...v,sway:+e.target.value}))}/>{Math.round(motion.sway*100)}%</label><Check text="눈 깜빡임 (눈 파트 필요)" value={motion.blink} set={blink=>setMotion(v=>({...v,blink}))}/><Check text="호버/클릭 후 Idle 복귀" value={motion.reaction} set={reaction=>setMotion(v=>({...v,reaction}))}/>{sceneEffect&&<><Check text="AI가 제안한 장면 효과도 승인" value={useEffectPlan} set={chooseEffect}/><code>{JSON.stringify(sceneEffect)}</code></>}</>}<p>정밀한 얼굴 표정이나 가려진 픽셀은 분리/복원 품질에 따릅니다. 원본은 별도로 보존합니다.</p>{(draft.anchored?.peel||draft.psd)&&<button disabled={!!draft.anchored&&!anchorReady||!!pendingAnchors.length} onClick={downloadPsd}>승인된 PSD 다운로드</button>}<button className="outline" data-agent-reject="reedit" onClick={resetDraft}>계획 수정</button><button className="primary wide" disabled={!!pendingRepair||!!batch||!!draft.anchored&&!anchorReady} data-agent-target="rig-build" onClick={build}>{draft.psd?'캐릭터 생성 · OpenBone 프리뷰':draft.anchored?.peel?'PSD 내부 첨부 · OpenBone 캐릭터 생성':'OpenBone 자동 리깅 및 프리뷰'}</button></>}</>:<><h4>04　움직임과 반응 검수</h4><div className="chips"><button onClick={()=>setView('rig-live')}>반응형 미리보기</button><button onClick={()=>setView('rig-frame')}>정지 포즈 검수</button>{draft.anchored&&<button onClick={()=>setView('ownership')}>마스크·분리 파트 검수</button>}</div><p>미리보기 인물 위에 마우스를 올리고 클릭하세요. Idle 및 반응 상태 전이를 확인합니다.</p><p>OpenBone 0.6.0 · {Object.entries(rig.stats).map(([k,v])=>k+' '+v).join(' · ')}</p>{rig.warnings.map((v,i)=><p className="warn" key={i}>{v}</p>)}<button className="outline" data-agent-reject="reedit" onClick={()=>{void api('dive/decide',{id:p.id,revision:s.data.rev,job:rig.job,accept:false}).catch(()=>{});setView('composite');setRig(undefined);setRigScene(undefined);fail('')}}>모션/복원 다시 편집</button><button className="primary wide" data-agent-target="rig-approve" onClick={apply}>리깅 승인 및 등록</button></>}
 </fieldset>{busy&&<p>{busy}<JobElapsed active={!!busy}/> <button data-agent-cancel onClick={()=>stopBatch(true)}>중지</button></p>}{error&&<p className="warn" role="alert">{error}</p>}</section></>}</div></div></div>
}

export function BoneControls({s,l}:{s:Studio,l:Layer}){
 const rig=l.boneRig,[selected,setSelected]=useState(''),[exporting,setExporting]=useState(false)
 if(!rig)return null
 let doc:ReturnType<typeof validateRigDocument>;try{doc=validateRigDocument(rig.document,rig.assetIds)}catch{return <p className="warn">리깅 형식을 다시 확인하세요.</p>}
 const bone=doc.skeleton.bones.find(x=>x.id===selected)||doc.skeleton.bones[0]
 function editBone(field:'x'|'y'|'rotation',value:number){if(!bone||!Number.isFinite(value)||Math.abs(value)>10000)return;try{const d=structuredClone(doc),b=d.skeleton.bones.find(x=>x.id===bone.id)!;b[field]=value;validateRigDocument(d,rig!.assetIds);s.edit({boneRig:{...rig!,document:d as unknown as Record<string,unknown>}},l.id,'bone-'+bone.id+'-'+field)}catch(e){s.report(e)}}
 async function exportHtml(){setExporting(true);try{const res=await post('dive/standalone',{...(await s.flush()),layer:l.id});if(!res.ok)throw Error((await res.json()).error);const u=URL.createObjectURL(await res.blob()),link=document.createElement('a');link.href=u;link.download='OpenBone-character.html';link.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}catch(e){s.report(e)}finally{setExporting(false)}}
 return <>
  <h4>OpenBone 2D 리깅</h4><button className="outline wide" disabled={exporting} onClick={exportHtml}>캐릭터 단독 HTML 다운로드</button>
  <p>단독 검수용 HTML입니다. 사용자 클릭 영역은 전체 월페이퍼 내보내기에서 작동합니다.</p>
  <Check text="메쉬 애니메이션 켜기" value={rig.enabled} set={enabled=>s.edit({boneRig:{...rig,enabled}})}/>
  <p>{doc.skeleton.bones.length}개 뼈대 · {doc.animations.length}개 애니메이션 · {rig.stateMachine}</p>
  <label className="row">뼈대<select aria-label="OpenBone 뼈대" value={bone?.id||''} onChange={e=>setSelected(e.target.value)}>{doc.skeleton.bones.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
  {bone&&(['x','y','rotation'] as const).map(field=><label key={field} className="row">{field}<input type="number" min={-10000} max={10000} step={.5} value={bone[field]} onChange={e=>editBone(field,+e.target.value)}/></label>)}
  <p>뼈대의 기본 pose를 편집합니다. 재리깅 시 자동으로 다시 계산되며 사용자 애니메이션과 클릭 연결은 초기화됩니다. 실행 취소/백업으로 복원할 수 있습니다.</p>
  <RigMotions s={s} l={l}/>
 </>
}
export function RigMotions({s,l}:{s:Studio,l:Layer}){
 const rig=l.boneRig,[choice,choose]=useState(''),[newName,setNewName]=useState(''),[duration,setDuration]=useState(2)
 const [requestText,setRequestText]=useState(''),[working,setWorking]=useState(false),[visualReview,setVisualReview]=useState(false),[hybrid,setHybrid]=useState(false)
 const [manualBone,chooseManualBone]=useState(''),[manualProperty,chooseManualProperty]=useState<ClipProperty>('rotation'),[keyTime,setKeyTime]=useState(0),[keyValue,setKeyValue]=useState<number|undefined>()
 const [proposal,setProposal]=useState<{base:BoneRig;baseProject:Project;document:Record<string,unknown>;original:string;preview:string;proposal:unknown;time:number;beforeSheet?:string;afterSheet?:string;qa?:MotionQA;assetIds:string[];assets:Asset[]}>()
 if(!rig)return null
 let doc:ReturnType<typeof validateRigDocument>;try{doc=validateRigDocument(rig.document,rig.assetIds)}catch{return <p className="warn">리깅 형식을 다시 확인하세요.</p>}
 const clip=doc.animations.find(a=>a.id===choice)??doc.animations.find(a=>a.name==='Idle')??doc.animations[0]
 const manual=doc.skeleton.bones.find(b=>b.id===manualBone)??doc.skeleton.bones[0]
 const textReady=!!s.activeProvider?.ready&&s.activeProvider.capabilities.text==='ready'&&s.provider!=='mock'&&s.provider!=='manual'
 const limit=doc.animations.filter(isCustomClip).length>=MAX_CUSTOM_CLIPS
 const canVisual=s.activeProvider?.capabilities.imageInput==='ready',canHybrid=(s.imageProvider==='codex'||s.imageProvider==='api')&&s.activeImageProvider?.ready&&s.activeImageProvider.capabilities.referenceImageEdit==='ready'
 function add(){try{const result=createRigClip(rig!.document,rig!.assetIds,newName,duration);s.edit({boneRig:{...rig!,document:result.document as unknown as Record<string,unknown>}},l.id);choose(result.id);setNewName('');setProposal(undefined)}catch(e){s.report(e)}}
 function remove(){if(!isCustomClip(clip)||!confirm('이 애니메이션과 연결된 클릭 영역을 삭제할까요? 실행 취소로 복구할 수 있습니다.'))return;try{const document=deleteRigClip(rig!.document,rig!.assetIds,clip.id);s.edit({boneRig:{...rig!,document:document as unknown as Record<string,unknown>},rigClickRegions:l.rigClickRegions?.filter(r=>r.animation!==clip.id)},l.id);choose('');setProposal(undefined)}catch(e){s.report(e)}}
 async function propose(){
  if(!textReady||!requestText.trim()||!rig||working||l.locked)return
  const visual=!!(visualReview&&canVisual),image=hybrid&&canHybrid?{provider:s.imageProvider,model:s.imageModel,effort:s.imageEffort}:undefined
  if(!confirm(s.provider+'에 뼈대·타임라인·요청 문구를 전송합니다.'+(visual?' 실제 렌더 검수 시트도 전송합니다.':'')+(image?' '+image.provider+'에 필요한 파츠와 전체 자세 참조를 전송해 이미지 생성할 수 있습니다. 계정 사용량/별도 API 비용이 발생할 수 있습니다.':'')+(!visual&&!image?' 그림 파일은 전송하지 않습니다.':'')))return
  setWorking(true);setProposal(undefined);const baseProject=s.data.current
  try{const result=await api('dive/rig-edit',{...(await s.flush()),layer:l.id,provider:s.provider,model:s.model,effort:s.effort,animation:clip.id,prompt:requestText,confirmed:true,visual,hybrid:image});validateRigDocument(result.document,result.assetIds??rig.assetIds);setProposal({base:rig,baseProject,...result})}catch(e){s.report(e)}finally{setWorking(false)}
 }
 function previewClip(){if(!s.renderer.current?.testRigClip(l.id,clip.id))s.report(Error('캐릭터 레이어를 활성화하고 재생 상태에서 현재 반응이 끝난 후 다시 시도하세요.'))}
 return <>
  <h4>애니메이션 라이브러리</h4>
  <label className="row">이름<input aria-label="새 애니메이션 이름" maxLength={80} value={newName} placeholder="예: 만세" onChange={e=>setNewName(e.target.value)}/></label>
  <label className="row">길이 (초)<input aria-label="새 애니메이션 길이" type="number" min={.2} max={12} step={.1} value={duration} onChange={e=>setDuration(+e.target.value)}/></label>
  <button className="outline wide" disabled={!newName.trim()||limit||l.locked||working} onClick={add}>+ 애니메이션 추가</button>
  <label className="row">대상 애니메이션<select aria-label="대상 애니메이션" disabled={working} value={clip.id} onChange={e=>{choose(e.target.value);setProposal(undefined)}}>{doc.animations.map(a=><option key={a.id} value={a.id}>{a.name} · {a.duration}초</option>)}</select></label>
  <p>{doc.animations.filter(isCustomClip).length}/{MAX_CUSTOM_CLIPS}개 사용자 모션 · {clip.timelines.length}개 타임라인</p>
  {playableClips(doc).some(a=>a.id===clip.id)&&<button className="outline wide" onClick={previewClip}>선택한 애니메이션 재생</button>}
  {isCustomClip(clip)&&<button className="outline wide" disabled={l.locked||working} onClick={remove}>선택한 애니메이션 삭제</button>}
  <details><summary>수동 키프레임 편집 (AI 없이)</summary>
   <label className="row">뼈대<select aria-label="수동 키프레임 뼈대" value={manual.id} onChange={e=>{chooseManualBone(e.target.value);setKeyValue(undefined)}}>{doc.skeleton.bones.map(b=><option key={b.id} value={b.id}>{b.name} · {doc.skeleton.slots.filter(s=>s.bone===b.id).map(s=>s.name).join(', ')}</option>)}</select></label>
   <label className="row">속성<select aria-label="수동 키프레임 속성" value={manualProperty} onChange={e=>{chooseManualProperty(e.target.value as ClipProperty);setKeyValue(undefined)}}>{(['rotation','x','y','scaleX','scaleY'] as const).map(k=><option key={k} value={k}>{k}</option>)}</select></label>
   <label className="row">시간(초)<input aria-label="수동 키프레임 시간" type="number" min={0} max={clip.duration} step={.05} value={keyTime} onChange={e=>setKeyTime(+e.target.value)}/></label>
   <label className="row">절대값<input aria-label="수동 키프레임 값" type="number" step={.1} value={keyValue??manual[manualProperty]} onChange={e=>setKeyValue(+e.target.value)}/></label>
   <button className="outline wide" disabled={l.locked||working} onClick={()=>{try{const document=setRigClipKey(rig.document,rig.assetIds,clip.id,manual.id,manualProperty,keyTime,keyValue??manual[manualProperty]);s.edit({boneRig:{...rig,document:document as unknown as Record<string,unknown>}},l.id);setProposal(undefined)}catch(e){s.report(e)}}}>키프레임 추가·갱신</button>
   <p>동일 시간 키는 교체됩니다. 다른 애니메이션이나 기본 자세를 바꾸지 않습니다.</p>
  </details>
  <h4>AI OpenBone 모션 수정</h4><p>{s.provider} · MotionPlan, IK, 표정/가림 및 실제 렌더 검수. 선택한 애니메이션만 편집합니다.</p>
  <Check text="실제 렌더 시트 AI 비전 검수 (이미지 전송)" value={visualReview&&!!canVisual} set={v=>setVisualReview(!!canVisual&&v)}/>
  <Check text="ImageGen 혼합 제작 (새 표정/파츠 그림, 이미지 전송)" value={hybrid&&!!canHybrid} set={v=>setHybrid(!!canHybrid&&v)}/>
  {!canHybrid&&<p>혼합 제작에는 투명 PNG를 지원하는 Codex 또는 OpenAI 이미지 연결이 필요합니다.</p>}
  <textarea aria-label="OpenBone 모션 요청" maxLength={4000} value={requestText} onChange={e=>setRequestText(e.target.value)} placeholder="예: 양팔을 올려 만세하고 기본 자세로 돌아오기"/>
  <button className="outline wide" disabled={!textReady||working||!requestText.trim()||l.locked} onClick={propose}>{working?'AI 모션 계산 중':'AI 뼈대·키프레임 제안'}</button>
  {proposal&&<div className="result"><p>{clip.name} · {proposal.time.toFixed(2)}초 동일 프레임 비교</p><div className="pair"><img alt="기존 포즈" style={{maxWidth:'100%'}} src={'data:image/png;base64,'+proposal.original}/><img alt="수정 포즈" style={{maxWidth:'100%'}} src={'data:image/png;base64,'+proposal.preview}/></div>{proposal.afterSheet&&<details open><summary>실제 모션 렌더 시트</summary><p>기존 / 새 모션 (같은 시간 기준)</p><div className="pair"><img alt="기존 렌더 시트" style={{maxWidth:'100%'}} src={'data:image/png;base64,'+proposal.beforeSheet}/><img alt="새 모션 렌더 시트" style={{maxWidth:'100%'}} src={'data:image/png;base64,'+proposal.afterSheet}/></div></details>}{proposal.qa&&<><p>{proposal.qa.times.length}개 검수 프레임 · 시작/끝 차이 {(proposal.qa.seam*100).toFixed(2)}% · 변경량 {(proposal.qa.maxChange*100).toFixed(2)}%</p>{proposal.qa.ik.map(r=><p key={r.end}>IK {r.end} · 목표 오차 {r.maxError.toFixed(2)}px · 접지 오차 {r.maxPlantError.toFixed(2)}px</p>)}{[...proposal.qa.warnings,...(proposal.qa.visual?.findings??[])].map((w,i)=><p className="warn" key={i}>{w}</p>)}{proposal.qa.visual&&<p>비전 검수: {proposal.qa.visual.status}</p>}</>}<details><summary>MotionPlan / OpenBone 명령</summary><code>{JSON.stringify(proposal.proposal,null,2)}</code></details><button className="primary" disabled={proposal.base!==rig||proposal.baseProject!==s.data.current||l.locked} onClick={()=>{try{if((proposal.qa?.warnings.length||proposal.qa?.visual?.status==='warn')&&!confirm('검수 경고가 있습니다. 결과를 확인했고 그대로 진행할까요?'))return;const base=s.data.current,assets=[...new Map([...base.assets,...(proposal.assets??[])].map(a=>[a.id,a])).values()];s.commit(project.parse({...base,assets,layers:base.layers.map(v=>v.id===l.id?{...v,boneRig:{...rig,assetIds:proposal.assetIds??rig.assetIds,document:proposal.document}}:v)}));setProposal(undefined)}catch(e){s.report(e)}}}>모션 수정 승인</button><button onClick={()=>setProposal(undefined)}>거절</button></div>}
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
