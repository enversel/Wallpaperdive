import {useApprovalSound} from './approval-sound'
import {JobElapsed} from './JobElapsed'
import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type KeyboardEvent as ReactKeyboardEvent} from 'react'
import {createPortal} from 'react-dom'
import {ChevronDown,ChevronUp,GripVertical,Send,Square,WandSparkles,Volume2,VolumeX} from 'lucide-react'
import {parseAgentPlan,interventionResponse,validatedCorrection,type AgentPlan,type AgentStep} from '../../packages/dive-agent'
import {getSamIntervention} from './sam-intervention'
import {semanticPlan} from '../../packages/decomposition'
import {getAssemblyIntervention} from './assembly-intervention'
import {project,type Project,type Layer} from '../../packages/schema'
import {createRigClip,playableClips,motionDestination} from '../../packages/rig-clips'
import {validateRigDocument} from '../../packages/openbone-runtime'
import {post,providerNames,type Studio} from './studio'
import './dive-agent.css'

type Message={role:'user'|'agent';text:string}
type Confirmation={text:string;images?:{before:string;after:string;time:number;beforeSheet?:string;afterSheet?:string}}
type InterventionReview={answer:string;before:string;after:string;changed:string[]}
type InterventionStage={stage:string;description:string;error?:string}
const maxInterventions=4
type Status={kind:'idle'|'planning'|'running'|'waiting'|'done'|'error'|'cancelled';text:string;index:number;total:number}
const idle:Status={kind:'idle',text:'대기 중 · 무엇을 만들까요?',index:0,total:0}
type WindowPosition={left:number;top:number}
const positionKey='wd-dive-window-position-v1'
const visionShareKey='wd-dive-vision-sharing-v1'
function initialVisionShare(){try{return localStorage.getItem(visionShareKey)!=='off'}catch{return true}}
function rememberedPosition():WindowPosition|undefined{
 try{const p=JSON.parse(sessionStorage.getItem(positionKey)||'null');if(p&&typeof p.left==='number'&&typeof p.top==='number'&&Number.isFinite(p.left)&&Number.isFinite(p.top))return {left:p.left,top:p.top}}catch{/* Unavailable storage must not disable editing. */}
}
function rememberPosition(p:WindowPosition|undefined){try{if(p)sessionStorage.setItem(positionKey,JSON.stringify(p))}catch{/* Position is optional; keep it in the current session. */}}
function clampPosition(p:WindowPosition,rect:{width:number;height:number}):WindowPosition{
 const right=Math.max(0,window.innerWidth-rect.width-8),bottom=Math.max(0,window.innerHeight-rect.height-8)
 return {left:Math.max(Math.min(8,right),Math.min(right,p.left)),top:Math.max(Math.min(8,bottom),Math.min(bottom,p.top))}
}
type WindowDrag={pointer:number;x:number;y:number;start:WindowPosition;moving:boolean}
const phase={connection:0,assets:1,animation:2,interaction:3,effects:4,export:5}
type ActionTarget='image-generate'|'image-approve'|'rig-analyze'|'rig-split'|'rig-build'|'rig-approve'|'anchor-start'|'layerd-start'|'dday-plan'|'dday-start'|'dday-generate'|'dday-approve'|'dday-final'|'dday-attach'|'sam-start'|'anchor-order'|'anchor-apply'|'anchor-finish'|'anchor-repair-start'|'anchor-repair-manual'|'anchor-repair-approve'|'anchor-repair-reject'|'anchor-finish-partial'|'sheet-start'|'sheet-generate'|'sheet-import'|'sheet-approve'|'sheet-analyze'|'sheet-prepare'|'sheet-review'|'export'|'agent-approve'|'agent-input'|'intervention-approve'
const targetSelector=(id:ActionTarget)=>'[data-agent-target="'+id+'"]'
function visible(el:Element|null):el is HTMLElement {
 return el instanceof HTMLElement&&el.isConnected&&!!el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden'
}
function target(id:ActionTarget){return [...document.querySelectorAll(targetSelector(id))].find(visible)}
function state(selector:string){return [...document.querySelectorAll(selector)].some(visible)}
function workshop(){return state('.dive-workshop')}
function rigState(value:string){return state('.dive-workshop[data-agent-rig-state="'+value+'"]')}
function sheetState(value:string){return state('.dive-workshop [data-agent-state="'+value+'"]')}
// User imports, recovers or manually approves a sheet through the real
// workbench. Exact observed downstream state is an equivalent completion,
// only for those first three gates in the currently-open character workshop.
const sheetPhases=['sheet-ready','sheet-preview','sheet-approved','sheet-plan','sheet-composite','sheet-reviewed']
const anchorPhases=['anchor-cut','anchor-order-ready','anchor-occlusion','anchor-ready']
function anchorReached(value:string){const i=anchorPhases.indexOf(value);return i>=0&&anchorPhases.slice(i).some(sheetState)}
function sheetReached(value:string){const i=sheetPhases.indexOf(value);return i>=0&&sheetPhases.slice(i).some(sheetState)}
function editorBusy(){return !!document.querySelector('.dive-workshop[data-agent-job="busy"],.assistant[data-agent-job="busy"]')}
function enabled(el:HTMLElement|undefined){return !!el&&!el.matches(':disabled')}
function wait(ms:number){return new Promise<void>(resolve=>setTimeout(resolve,ms))}
async function waitUntil<T>(signal:AbortSignal,fn:()=>T|undefined|false,ms=12_000,checkError?:()=>void):Promise<T> {
 const end=Date.now()+ms
 while(Date.now()<end){signal.throwIfAborted();checkError?.();const x=fn();if(x)return x;await wait(100)}
 throw Error('완료를 확인하지 못했습니다. 현재 화면과 작업 상태를 확인해 주세요.')
}
function scenePreview(){
 const source=document.querySelector<HTMLCanvasElement>('canvas[data-agent-scene]')
 if(!source?.width||!source.height)return undefined
 try{
  const c=document.createElement('canvas'),ctx=c.getContext('2d');if(!ctx)return undefined
  for(const size of [768,512,384]){
   const scale=Math.min(1,size/Math.max(source.width,source.height));c.width=Math.max(1,Math.round(source.width*scale));c.height=Math.max(1,Math.round(source.height*scale))
   ctx.drawImage(source,0,0,c.width,c.height)
   const data=c.toDataURL('image/png');if(data.length<=1_400_000)return data
  }
 }catch{/* Select only approved source when the current scene cannot be captured. */}
 return undefined
}
async function json(path:string,input:unknown,signal:AbortSignal){
 const r=await post(path,input,signal),v=await r.json()
 if(!r.ok)throw Error(v.error||'Dive 요청 실패')
 return v
}
function Arrow({id}:{id:ActionTarget}){
 const [rect,setRect]=useState<{left:number;top:number;width:number;height:number}>()
 useEffect(()=>{
  let frame=0,prev=''
  const track=()=>{const el=target(id),r=el?.getBoundingClientRect();const value=r&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth?{left:r.left,top:r.top,width:r.width,height:r.height}:undefined
   const key=JSON.stringify(value);if(key!==prev){prev=key;setRect(value)}frame=requestAnimationFrame(track)}
  track();return()=>cancelAnimationFrame(frame)
 },[id])
 if(!rect)return null
 const left=rect.left>=54
 return createPortal(<div className="dive-agent-pointer" style={{left:rect.left,top:rect.top,width:rect.width,height:rect.height}} aria-hidden="true"><span style={left?{left:-49}:{right:-49,transform:'rotate(180deg)'}}>➜</span></div>,document.body)
}
export function DiveAgent({s,showRight,restoredSheet=false}:{s:Studio;showRight:()=>void;restoredSheet?:boolean}){
 const latest=useRef(s);latest.current=s
 const [open,setOpen]=useState(false),[input,setInput]=useState(''),[shareVision,setShareVision]=useState(initialVisionShare)
 const shareVisionRef=useRef(shareVision);shareVisionRef.current=shareVision
 const [motionVisual,setMotionVisual]=useState(false),[motionHybrid,setMotionHybrid]=useState(false)
 const motionOptions=useRef({motionVisual,motionHybrid});motionOptions.current={motionVisual,motionHybrid}
 const [position,setPosition]=useState<WindowPosition|undefined>(rememberedPosition),[dragging,setDragging]=useState(false)
 const panel=useRef<HTMLElement|null>(null),positionRef=useRef(position),drag=useRef<WindowDrag|null>(null)
 function place(p:WindowPosition,save=false){
  const rect=panel.current?.getBoundingClientRect();if(!rect)return
  const next=clampPosition(p,rect),old=positionRef.current
  if(!old||old.left!==next.left||old.top!==next.top){positionRef.current=next;setPosition(next)}
  if(save)rememberPosition(next)
 }
 // The chat remains in view after collapse/expansion, larger approval cards,
 // viewport resize and a restored position from another screen size.
 useLayoutEffect(()=>{
  const el=panel.current;if(!el)return
  const fit=()=>{
   const rect=el.getBoundingClientRect(),old=positionRef.current??{left:rect.left,top:rect.top},next=clampPosition(old,rect)
   if(next.left!==old.left||next.top!==old.top)place(next,true)
  }
  fit();window.addEventListener('resize',fit)
  const observer=new ResizeObserver(fit);observer.observe(el)
  return()=>{observer.disconnect();window.removeEventListener('resize',fit)}
 },[])
 function dragStart(e:ReactPointerEvent<HTMLDivElement>){
  if(!e.isPrimary||e.button!==0||drag.current||(e.target instanceof Element&&e.target.closest('button,input,textarea,select,a,[contenteditable=true]')))return
  const rect=panel.current?.getBoundingClientRect();if(!rect)return
  e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)
  drag.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,start:{left:rect.left,top:rect.top},moving:false}
 }
 function dragMove(e:ReactPointerEvent<HTMLDivElement>){
  const d=drag.current;if(!d||d.pointer!==e.pointerId)return
  const dx=e.clientX-d.x,dy=e.clientY-d.y
  if(!d.moving&&Math.hypot(dx,dy)<3)return
  if(!d.moving){d.moving=true;setDragging(true)}
  place({left:d.start.left+dx,top:d.start.top+dy})
 }
 function dragEnd(e:ReactPointerEvent<HTMLDivElement>){
  const d=drag.current;if(!d||d.pointer!==e.pointerId)return
  drag.current=null;if(d.moving){setDragging(false);rememberPosition(positionRef.current)}
  if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)
 }
 function moveByKey(e:ReactKeyboardEvent<HTMLDivElement>){
  if(e.target!==e.currentTarget||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return
  e.preventDefault()
  if(e.key==='Home'){positionRef.current=undefined;setPosition(undefined);try{sessionStorage.removeItem(positionKey)}catch{/* Optional storage. */}return}
  const rect=panel.current?.getBoundingClientRect();if(!rect)return
  const n=e.shiftKey?48:16
  place({left:rect.left+(e.key==='ArrowLeft'?-n:e.key==='ArrowRight'?n:0),top:rect.top+(e.key==='ArrowUp'?-n:e.key==='ArrowDown'?n:0)},true)
 }

 const [messages,setMessages]=useState<Message[]>([]),[plan,setPlan]=useState<AgentPlan>(),[status,setStatus]=useState<Status>(idle)
 const sound=useApprovalSound(status.kind==='waiting'?status.index+':'+status.text:undefined)
 const [highlight,setHighlight]=useState<ActionTarget>(),[confirmation,setConfirmation]=useState<Confirmation>()
 useEffect(()=>{if(!confirmation)return;const frame=requestAnimationFrame(()=>target('agent-approve')?.scrollIntoView({block:'nearest',inline:'nearest'}));return()=>cancelAnimationFrame(frame)},[confirmation])
 const controller=useRef<AbortController|null>(null),decision=useRef<((yes:boolean)=>void)|null>(null)
 const question=useRef<string>(''),messageList=useRef<HTMLDivElement>(null)
 const gateOwned=useRef(false)
 const guard=useRef<(()=>void)|null>(null)
 const queue=useRef<string[]>([]),intervening=useRef(false)
 const [queued,setQueued]=useState(0),[correcting,setCorrecting]=useState(false),[correctionReview,setCorrectionReview]=useState<InterventionReview>()
 const correctionDecision=useRef<((yes:boolean)=>void)|null>(null)
 const actionIds=useRef(new Map<string,string>())
 const runInfo=useRef<{goal:string;step?:AgentStep}>({goal:''})
 const paused=()=>queue.current.length>0||intervening.current
 function enqueue(prompt:string){
  if(queue.current.length>=maxInterventions){append({role:'agent',text:'보충 요청은 한 번에 최대 '+maxInterventions+'개까지 대기할 수 있습니다.'});return false}
  queue.current.push(prompt);document.dispatchEvent(new Event('wd-dive-pause-repair'));setQueued(queue.current.length);append({role:'user',text:prompt});setInput('');setOpen(true)
  return true
 }

 const active=!!controller.current
 const canVision=s.activeProvider?.capabilities.imageInput==='ready'
 const canPlan=s.provider!=='manual'&&s.provider!=='mock'&&s.activeProvider?.ready&&s.activeProvider.capabilities.text==='ready'
 const append=(m:Message)=>setMessages(old=>[...old,m].slice(-36))
 useEffect(()=>{messageList.current?.scrollTo(0,messageList.current.scrollHeight)},[messages,open,confirmation])
 useEffect(()=>()=>{controller.current?.abort();decision.current?.(false);correctionDecision.current?.(false)},[])
 // A queued correction takes priority over the original stage approval.
 // This protects even the workbench's direct approval buttons, but leaves
 // manual inspection / editing and the explicit Stop control available.
 useEffect(()=>{
  const gate=(e:MouseEvent)=>{
   if(!paused())return
   const el=e.target instanceof Element?e.target:null
   if(!el||!el.closest('.dive-workshop,.assistant'))return
   if(el.closest('[data-agent-target],[data-agent-reject]')&&!el.closest('[data-agent-cancel]')){e.preventDefault();e.stopImmediatePropagation()}
  }
  document.addEventListener('click',gate,true)
  return()=>document.removeEventListener('click',gate,true)
 },[])
 function progress(kind:Status['kind'],text:string,index?:number,total?:number){setStatus(old=>{const nextIndex=index??old.index,nextTotal=total??old.total;return old.kind===kind&&old.text===text&&old.index===nextIndex&&old.total===nextTotal?old:{kind,text,index:nextIndex,total:nextTotal}})}
 function cancel(){
  controller.current?.abort()
  if(gateOwned.current){
   // Only stop an already user-approved operation from the active owned panel.
   const scope=workshop()?'.dive-workshop':'.assistant'
   const stop=[...document.querySelectorAll(scope+' [data-agent-cancel]')].find(visible)
   stop?.click()
  }
  queue.current=[];setQueued(0);correctionDecision.current?.(false);decision.current?.(false)
  setHighlight(undefined);setConfirmation(undefined);setCorrectionReview(undefined);question.current=''
 }
 function getLayer(id:string,mutable=true):Layer{
  const x=latest.current,d=x.data.current.layers.find(l=>l.id===(id==='selected'?x.selected:id))
  if(!d||(mutable&&d.locked))throw Error('선택 대상 레이어가 없거나 잠겨 있습니다.')
  return d
 }
 function commit(next:Project){
  const x=latest.current,value=project.parse(next)
  x.commit(value)
  if(x.data.current!==value)throw Error('편집 제한 때문에 작업을 적용하지 못했습니다.')
 }
 function updateLayer(l:Layer,patch:Partial<Layer>){
  const x=latest.current
  if(x.data.current.layers.find(v=>v.id===l.id)!==l||l.locked)throw Error('레이어가 변경되었거나 잠겨 있습니다.')
  commit({...x.data.current,layers:x.data.current.layers.map(v=>v===l?{...v,...patch}:v)})
 }
 async function navigate(tab:number,signal:AbortSignal,id?:string){
  signal.throwIfAborted()
  if(workshop())throw Error('열려 있는 제작 작업실을 먼저 마치거나 닫아 주세요.')
  const x=latest.current;showRight();x.view(false);x.chat(false);x.setTab(tab);if(id)x.select(id)
  await waitUntil(signal,()=>latest.current.tab===tab&&(!id||latest.current.selected===id))
 }
 function currentError(){return workshop()?document.querySelector('.dive-workshop [role=alert]')?.textContent||'':latest.current.error}
 async function reviewCorrection(signal:AbortSignal,review:InterventionReview){
  let result:boolean|undefined
  correctionDecision.current=yes=>{result=yes}
  setCorrectionReview(review);setOpen(true);setHighlight('intervention-approve')
  progress('waiting','보충 수정 제안 검토 및 승인 대기')
  try{await waitUntil(signal,()=>result!==undefined?{result}:false,900_000);return result===true}
  finally{correctionDecision.current=null;setCorrectionReview(undefined);setHighlight(undefined)}
 }
 async function drainCorrections(signal:AbortSignal,stage:InterventionStage){
  // Only called at a safe break between server jobs; no second CLI turn while
  // a generation, analysis or previous corrective reasoning is in flight.
  while(queue.current.length){
   signal.throwIfAborted();guard.current?.()
   if(editorBusy())await waitUntil(signal,()=>!editorBusy(),Infinity,()=>guard.current?.())
   signal.throwIfAborted();guard.current?.()
   if(!queue.current.length)break
   const prompt=queue.current.shift()!;setQueued(queue.current.length)
   intervening.current=true;setCorrecting(true);setHighlight(undefined)
   progress('running','사용자 보충 설명 우선 추론 중');setOpen(true)
   try{
    const x=latest.current,base=x.data.current,selection=x.selected
    const samBridge=getSamIntervention(),samRaw=shareVisionRef.current&&x.activeProvider?.capabilities.imageInput==='ready'?samBridge?.snapshot():undefined
    const sam=samRaw?structuredClone(samRaw):undefined,samIdentity=sam?JSON.stringify(sam):''
    const bridge=getAssemblyIntervention(),raw=sam?undefined:bridge?.snapshot()
    const snapshot=raw?structuredClone(raw):undefined,identity=snapshot?JSON.stringify(snapshot):''
    const fresh=()=>latest.current.data.current===base&&latest.current.selected===selection&&(!snapshot||(getAssemblyIntervention()===bridge&&JSON.stringify(bridge?.snapshot())===identity))&&(!sam||(getSamIntervention()===samBridge&&JSON.stringify(samBridge?.snapshot())===samIdentity))
    const result=interventionResponse.parse((await json('dive/agent-intervene',{
     ...(await x.flush()),provider:x.provider,model:x.model,effort:x.effort,selected:selection,imageProvider:x.imageProvider,restoredSheet,
     prompt,goal:runInfo.current.goal.slice(0,400),stage:stage.stage.slice(0,80),description:stage.description.slice(0,600),
     error:(stage.error||'').slice(0,800),currentStep:JSON.stringify(runInfo.current.step??{}).slice(0,1500),assembly:snapshot,sam:sam?{source:sam.source,...(sam.job?{job:sam.job,refineScope:sam.refineScope}:{plan:sam.plan}),confirmed:true}:undefined,
    },signal)).result)
    guard.current?.();signal.throwIfAborted()
    if(!fresh()){append({role:'agent',text:'추론 중 작업실·조립 초안이 바뀌어 제안을 폐기했습니다. 현재 상태에서 다시 말씀해 주세요.'});continue}
    append({role:'agent',text:result.answer})
    if(!result.correction){append({role:'agent',text:'이 단계는 안내만 제공했습니다. 현재 작업 결과와 승인 대기 상태는 유지됩니다.'});continue}
    if(result.correction.kind==='sam_plan'){
     if(!sam||!samBridge)throw Error('현재 SAM 마스크 검수 초안이 없습니다.')
     const next=semanticPlan.parse(result.correction.plan),oldById=new Map(sam.plan.parts.map(p=>[p.id,p])),nextById=new Map(next.parts.map(p=>[p.id,p]))
     const changed=[...new Set([...oldById.keys(),...nextById.keys()])].flatMap(id=>JSON.stringify(oldById.get(id))===JSON.stringify(nextById.get(id))?[]:[nextById.get(id)?.name||oldById.get(id)?.name||id])
     if(!changed.length){append({role:'agent',text:'SAM 위치 힌트에 변경이 없습니다. 현재 결과를 유지합니다.'});continue}
     const accept=await reviewCorrection(signal,{answer:result.answer+(sam.refineScope?' · 승인하면 선택 범위만 로컬 SAM으로 추가 분절합니다. ':' · 승인하면 로컬 SAM을 다시 실행합니다. ')+(!sam.job&&base.assets.find(a=>a.id===sam.source)?.transparent!==true?'불투명 원본의 미배정 배경은 전경에서 제외됩니다.':''),before:JSON.stringify(sam.plan,null,2),after:JSON.stringify(next,null,2),changed})
     signal.throwIfAborted();guard.current?.()
     if(!accept){append({role:'agent',text:'수정안을 거절했습니다. '+(sam.job?'기존 마스크를 유지합니다.':'기존 위치 힌트를 유지합니다.')});continue}
     if(!fresh()){append({role:'agent',text:'검토 중 SAM 초안이 변경되어 수정안을 폐기했습니다.'});continue}
     progress('running','승인된 힌트로 로컬 SAM 재분절 중')
     if(!await samBridge.apply(next,signal)){append({role:'agent',text:'재분절 실패: 현재 오류를 확인하세요. '+(sam.job?'이전 마스크를 유지합니다.':'승인한 새 위치 힌트를 유지합니다. 다시 설명해 수정할 수 있습니다.')});continue}
     append({role:'agent',text:'수정 힌트로 SAM을 다시 실행했습니다. 실제 픽셀 배정 지도를 재검수해주세요. 아직 가림·관절 분석은 진행하지 않았습니다.'})
     continue
    }
    const source=snapshot&&base.assets.find(a=>a.id===snapshot.source)
    if(!snapshot||!bridge||!source)throw Error('현재 조립 초안에는 수정안을 적용할 수 없습니다.')
    const next=validatedCorrection(result.correction.plan,snapshot.components,source.width,source.height)
    const oldById=new Map(snapshot.plan.parts.map(p=>[p.id,p])),nextById=new Map(next.parts.map(p=>[p.id,p]))
    const changed=[...new Set([...oldById.keys(),...nextById.keys()])].flatMap(id=>JSON.stringify(oldById.get(id))===JSON.stringify(nextById.get(id))?[]:[nextById.get(id)?.name||oldById.get(id)?.name||id])
    if(JSON.stringify(snapshot.plan.ignored)!==JSON.stringify(next.ignored))changed.push('제외 조각')
    if(!changed.length){append({role:'agent',text:'검증된 계획에 실제 변경이 없습니다. 기존 상태를 유지합니다.'});continue}
    const accept=await reviewCorrection(signal,{answer:result.answer,before:JSON.stringify(snapshot.plan,null,2),after:JSON.stringify(next,null,2),changed})
    signal.throwIfAborted();guard.current?.()
    if(!accept){append({role:'agent',text:'수정 제안을 거절했습니다. 기존 조립 초안을 유지합니다.'});continue}
    if(!fresh()||!bridge.apply(next)){append({role:'agent',text:'검토하는 동안 작업실·조립 초안이 변경되었습니다. 수정안을 적용하지 않았습니다.'});continue}
    append({role:'agent',text:'승인된 수정안을 현재 조립 계획에 반영했습니다. 기존 생성 시트와 앞선 작업은 유지되며 원래 승인 단계에서 계속합니다.'})
   }catch(e){
    if(signal.aborted)throw e
    append({role:'agent',text:'보충 요청 처리 실패: '+String((e as Error).message||e)+' · 기존 작업은 유지됩니다. 자동으로 다시 요청하지 않습니다.'})
   }finally{intervening.current=false;setCorrecting(false);setCorrectionReview(undefined)}
   await wait(100)
  }
 }
 async function humanGate(signal:AbortSignal,id:ActionTarget,reply:Confirmation){
  signal.throwIfAborted()
  // Keep the original confirmation armed while a user correction is queued
  // or reviewed. It never consumes the correction's decision callback.
  let choice:boolean|undefined
  decision.current=yes=>{if(!paused())choice=yes}
  progress('waiting',reply.text);setConfirmation(reply);setOpen(true);setHighlight(id)
  let deadline=Date.now()+900_000
  try{
   while(choice===undefined){
    signal.throwIfAborted();guard.current?.()
    if(queue.current.length){
     await drainCorrections(signal,{stage:id,description:reply.text,error:currentError()})
     deadline=Date.now()+900_000;progress('waiting',reply.text);setHighlight(id)
    }
    if(Date.now()>=deadline)throw Error('사용자 승인 대기 시간이 만료되었습니다.')
    await wait(100)
   }
   if(!choice)throw Error('사용자가 작업 또는 승인을 거절했습니다.')
  }finally{decision.current=null;setConfirmation(undefined);setHighlight(undefined)}
  progress('running','승인된 작업을 실행하는 중…')
 }
 async function uiGate(signal:AbortSignal,id:ActionTarget,description:string,done:()=>boolean,scope:'workshop'|'assistant'|'export',equivalent=false){
  let initialError=currentError()
  const el=await waitUntil(signal,()=>target(id)||(equivalent&&done()?document.body:undefined))
  if(equivalent&&done())return
  el.scrollIntoView({block:'center',inline:'nearest'})
  let rejected=false,reediting=false,clicked=false,started=false,blocked='',approvalDeadline=Date.now()+900_000
  const observe=(e:MouseEvent)=>{
   const node=e.target instanceof Element?e.target:null
   if(!node)return
   if(node.closest(targetSelector(id))){
    if(paused()){e.preventDefault();e.stopImmediatePropagation();return}
    try{guard.current?.()}catch{e.preventDefault();e.stopImmediatePropagation();rejected=true;return}
    clicked=true;started=false;blocked='';initialError=currentError();gateOwned.current=true
   }
   else if(node.closest('[data-agent-reject]')&&((scope==='assistant'&&node.closest('.assistant'))||(scope==='workshop'&&node.closest('.dive-workshop')))){rejected=true;reediting=node.closest('[data-agent-reject]')?.getAttribute('data-agent-reject')==='reedit'}
  }
  document.addEventListener('click',observe,true)
  setOpen(false);setHighlight(id);progress('waiting',description)
  append({role:'agent',text:description+' 빨간 화살표의 버튼에서 검토하고 진행해 주세요.'})
  try{
   while(true){
    signal.throwIfAborted();guard.current?.()
    if(rejected)throw Error(reediting?'사용자가 조립 결과를 보류하고 직접 수정합니다. 현재 작업실과 시트는 유지됩니다.':'사용자가 결과를 거절했습니다.')
    if(done()&&(clicked||equivalent))break
    // React commits the replacement asynchronously after SAM reruns. Check
    // for a stale order on each idle poll, not only in the correction callback.
    if(id==='anchor-apply'&&!clicked&&!editorBusy()&&sheetState('anchor-cut')&&!anchorReached('anchor-order-ready'))break
    if(scope==='workshop'&&!workshop())throw Error('제작 작업실이 닫혔습니다.')
    if(scope==='assistant'&&!state('.assistant.open'))throw Error('이미지 도우미가 닫혔습니다.')
    if(editorBusy()){
     approvalDeadline=Date.now()+900_000
     if(clicked){started=true;setHighlight(undefined);progress('running',description+' · 처리 중')}
     await wait(100);continue
    }
    const error=currentError()
    if(clicked&&(started||(error&&error!==initialError))){
     blocked=error||'작업이 결과 없이 종료되었습니다. 현재 화면을 확인해 주세요.'
     clicked=false;started=false;gateOwned.current=false;initialError=error;approvalDeadline=Date.now()+900_000
     append({role:'agent',text:'이 단계에서 막혔습니다: '+blocked+'\n보충 설명을 채팅에 입력하거나 직접 수정할 수 있습니다. 기존 작업은 보존되며 자동 재시도하지 않습니다.'});setOpen(true)
    }
    if(queue.current.length){
     await drainCorrections(signal,{stage:id,description,error:blocked||error})
     initialError=currentError();if(blocked&&!initialError)blocked='';approvalDeadline=Date.now()+900_000
     // A successful SAM correction at the order-review gate invalidates the
     // proposed order. Return to the prior review instead of awaiting a hidden button.
     if(id==='anchor-apply'&&sheetState('anchor-cut')&&!anchorReached('anchor-order-ready'))break
    }
    if(Date.now()>=approvalDeadline)throw Error('사용자 승인 대기 시간이 만료되었습니다.')
    if(target(id))setHighlight(id)
    progress('waiting',blocked?'막힘 · '+blocked+' · 보충 설명 또는 다시 승인 대기':description)
    await wait(100)
   }
  }finally{gateOwned.current=false;document.removeEventListener('click',observe,true);setHighlight(undefined)}
  progress('running','승인 완료 · 다음 작업 준비')
 }
 async function autoClick(signal:AbortSignal,id:ActionTarget,done:()=>boolean,description:string){
  const old=currentError(),el=await waitUntil(signal,()=>{const x=target(id);return enabled(x)?x:undefined})
  guard.current?.();progress('running',description);gateOwned.current=true
  try{el.click();await waitUntil(signal,done,180_000,()=>{guard.current?.();const e=currentError();if(e&&e!==old)throw Error(e);if(!workshop())throw Error('제작 작업실이 닫혔습니다.')})}
  finally{gateOwned.current=false}
 }
 async function generate(step:Extract<AgentStep,{op:'generate_image'}>,signal:AbortSignal){
  const x=latest.current
  if(x.imageProvider==='manual'||!x.activeImageProvider?.ready||x.activeImageProvider.capabilities.generate!=='ready')throw Error('CLI 연결 탭에서 이미지 생성 제공자를 선택해 주세요.')
  if(step.reference&&(!x.data.current.assets.some(a=>a.id===step.reference)||x.activeImageProvider.capabilities.referenceImageEdit!=='ready'))throw Error('선택한 이미지 제공자 또는 참조 에셋을 확인하세요.')
  if(document.querySelector('.assistant[data-agent-job="busy"],.assistant[data-agent-draft="ready"]'))throw Error('기존 이미지 도우미 작업 또는 승인 대기 결과를 먼저 마쳐 주세요.')
  await navigate(1,signal)
  const before=new Set(latest.current.data.current.layers.map(l=>l.id))
  const w=latest.current;w.categorize(step.category);w.setImageIntent({id:step.reference,category:step.category,prompt:step.prompt,transparent:step.transparent,reset:true});w.chat(true)
  await waitUntil(signal,()=>state('.assistant[data-agent-image-mode="image"]')&&!latest.current.imageIntent&&target('image-generate'))
  await uiGate(signal,'image-generate','이미지 생성 요청 및 제공자·참조 전송 승인',()=>state('.assistant[data-agent-draft="ready"]'),'assistant')
  await uiGate(signal,'image-approve','생성 이미지 검토 및 등록 승인',()=>latest.current.data.current.layers.some(l=>!before.has(l.id)&&l.id===latest.current.selected),'assistant')
 }
 async function repairWorkflow(signal:AbortSignal){
  let deadline=Date.now()+900_000,lastTarget:ActionTarget|undefined,lastText='',rejected=false
  const observe=(e:MouseEvent)=>{
   const el=e.target instanceof Element?e.target:null
   if(!el?.closest('.dive-workshop'))return
   if(el.closest('[data-agent-reject]')){rejected=true;return}
   if(el.closest('[data-agent-target]'))try{guard.current?.()}catch{e.preventDefault();e.stopImmediatePropagation();rejected=true}
  }
  document.addEventListener('click',observe,true);gateOwned.current=true
  try{
   while(!anchorReached('anchor-ready')){
    signal.throwIfAborted();guard.current?.();if(rejected||!workshop())throw Error('복원 작업실이 닫혔거나 계획을 다시 편집합니다. 승인한 결과는 보존됩니다.')
    if(editorBusy()){
     deadline=Date.now()+900_000;setHighlight(undefined);lastTarget=undefined
     const progressText=document.querySelector('[data-agent-repair-progress]')?.textContent
     progress('running',progressText||'숨은 영역 이미지 생성 및 복원 합성 중')
     await wait(100);continue
    }
    if(queue.current.length){await drainCorrections(signal,{stage:'anchor-restore',description:'숨은 영역 이미지 복원 검수',error:currentError()});deadline=Date.now()+900_000}
    const w=document.querySelector('.dive-workshop')!
    const count=Number(w.getAttribute('data-agent-repair-count')||0),hasCandidate=w.getAttribute('data-agent-repair-pending')==='yes',batch=w.getAttribute('data-agent-repair-batch')==='active'
    let id:ActionTarget|undefined,text:string
    if(hasCandidate){id='anchor-repair-approve';text='복원 이미지 후보 검토 · 승인 또는 거절'}
    else if(batch){id=undefined;text=document.querySelector('[data-agent-repair-progress]')?.textContent||'승인한 복원 파트 순회 중'}
    else if(count>0){id=enabled(target('anchor-repair-start'))?'anchor-repair-start':'anchor-repair-manual';text='미복원·부분복원 '+count+'개 · 실제 이미지 복원 요청 또는 수동 PNG 합성 승인 대기'}
    else{id='anchor-finish';text='필요한 숨은 영역만 AI 또는 파일로 복원한 뒤 검수 완료 승인'}
    if(currentError()&&id!=='anchor-finish')text='막힘 · '+currentError()+' · 복원 수정 또는 다시 승인 대기'
    if(id!==lastTarget||text!==lastText){
     if(id){const el=target(id);el?.scrollIntoView({block:'center',inline:'nearest'});setHighlight(id);setOpen(false);append({role:'agent',text})}
     else setHighlight(undefined)
     lastTarget=id;lastText=text;deadline=Date.now()+900_000
    }
    progress(id?'waiting':'running',text)
    if(Date.now()>=deadline)throw Error('복원 승인 대기 시간이 만료되었습니다. 이미 승인한 복원은 보존됩니다.')
    await wait(100)
   }
  }finally{gateOwned.current=false;document.removeEventListener('click',observe,true);setHighlight(undefined)}
  progress('running','복원 검수 완료 · 다음 작업 준비')
 }
 async function ddayWorkflow(signal:AbortSignal){
  let deadline=Date.now()+900_000,last='',rejected=false
  const observe=(e:MouseEvent)=>{
   if(!(e.target instanceof Element)||!e.target.closest('.dive-workshop[data-agent-dday]'))return
   try{guard.current?.()}catch{e.preventDefault();e.stopImmediatePropagation();rejected=true}
  }
  document.addEventListener('click',observe,true);gateOwned.current=true
  try{
   while(state('.dive-workshop[data-agent-dday="on"]')){
    signal.throwIfAborted();guard.current?.();if(rejected)throw Error('DDAY 작업을 중단했습니다. 승인된 PSD는 유지됩니다.')
    if(editorBusy()){deadline=Date.now()+900_000;setHighlight(undefined);progress('running','DDAY · 현재 레이어 처리 중');await wait(100);continue}
    if(queue.current.length){await drainCorrections(signal,{stage:'dday-review',description:'DDAY 실제 레이어 검수',error:currentError()});deadline=Date.now()+900_000}
    const w=document.querySelector('.dive-workshop[data-agent-dday="on"]')!,phase=w.getAttribute('data-agent-dday-phase'),candidate=w.getAttribute('data-agent-dday-candidate')==='yes'
    const parallel=w.getAttribute('data-agent-dday-parallel')==='on',samday=w.getAttribute('data-agent-samday')==='on'
    const id:ActionTarget=parallel?(phase==='review'?'dday-approve':phase==='done'?'dday-attach':'dday-plan'):phase==='start'?'dday-plan':phase==='plan'?'dday-start':phase==='done'?'dday-attach':candidate?'dday-approve':target('dday-final')?'dday-final':'dday-generate'
    const description=parallel?(phase==='review'?'병렬 DDAY 최종 파츠 검수 · 승인 또는 지정 파츠 재복원':phase==='done'?'완성 PSD 위치 고정 검수 · 리깅 첨부':'병렬 DDAY 일괄 분절·복원 시작 승인'):phase==='start'?'DDAY 움직임·가림 기준 의미 파츠 순서 분석 승인':phase==='plan'?'레이어 순서 검토 · PSD 시작':phase==='done'?'완성 PSD 위치 고정 검수 · 리깅 첨부':candidate?'ImageGen 후보와 남은 픽셀을 직접 검수 · 승인 또는 거절':id==='dday-final'?'마지막 남은 레이어 검수 승인':samday?'다음 순차 단계 승인 · SAM 분절 또는 ImageGen 복원':'다음 한 레이어 ImageGen 요청 승인'
    if(id!==last){last=id;deadline=Date.now()+900_000;append({role:'agent',text:description});setOpen(false)}
    if(target(id))setHighlight(id)
    progress('waiting',currentError()?'막힘 · '+currentError()+' · 후보/계획 직접 수정 또는 다시 요청':description)
    if(Date.now()>=deadline)throw Error('DDAY 사용자 승인 대기 만료. PSD 작업은 보존됩니다.')
    await wait(100)
   }
   if(!workshop()||!target('rig-build'))throw Error('DDAY 작업실이 닫혔습니다. 기존 PSD 작업은 보존됩니다.')
  }finally{if(signal.aborted)window.dispatchEvent(new Event('dive-agent-cancel-dday'));gateOwned.current=false;document.removeEventListener('click',observe,true);setHighlight(undefined)}
 }
 async function rig(step:Extract<AgentStep,{op:'rig_character'}>,signal:AbortSignal){
  const l=getLayer(step.layer),x=latest.current,a=x.data.current.assets.find(v=>v.id===l.assetId)
  if(!a||a.category!=='캐릭터'||l.rig||l.frames!==1||l.boneRig||x.data.current.layers.some(v=>v.rig?.parent===l.id))throw Error('리깅하지 않은 캐릭터 레이어를 선택해 주세요. 기존 리깅은 자동으로 교체하지 않습니다.')
  if(!x.activeProvider?.ready||x.activeProvider.capabilities.imageInput!=='ready')throw Error('이미지 분석을 지원하는 대화 제공자가 필요합니다.')
  if(step.method==='restored_sheet'&&!restoredSheet)throw Error('이 작업실에는 독립 복원 시트 기능이 없습니다.')
  if(step.method==='layerd'||step.method==='dday'||step.method==='eco'||step.method==='samday'){
   const codex=x.providerInfo?.providers.find(p=>p.id==='codex'),image=x.providerInfo?.imageProviders.find(p=>p.id==='codex')
   if(x.provider!=='codex'||!codex?.ready||codex.capabilities.imageInput!=='ready'||!image?.ready||image.capabilities.referenceImageEdit!=='ready')throw Error('Codex CLI 로그인 및 이미지 편집 기능을 확인해 주세요. SAMDAY는 로컬 SAM도 필요합니다.')
  }
  const canGenerateSheet=x.imageProvider!=='manual'&&!!x.activeImageProvider?.ready&&x.activeImageProvider.capabilities.referenceImageEdit==='ready'
  await navigate(2,signal,l.id)
  latest.current.setDiveIntent({layerId:l.id,brief:step.brief,method:step.method})
  await waitUntil(signal,workshop)
  if(step.method==='dday'||step.method==='eco'||step.method==='samday'){
   await ddayWorkflow(signal)
  }else if(step.method==='restored_sheet'){
   await autoClick(signal,'sheet-start',()=>sheetState('sheet-ready'),'복원 파트 시트 제작 시작')
   if(!sheetReached('sheet-preview'))await uiGate(signal,canGenerateSheet?'sheet-generate':'sheet-import',canGenerateSheet?'복원 파트 시트 이미지 생성 승인 또는 기존 PNG 가져오기':'기존 투명 파트 PNG 가져오기 · 파일 선택',()=>sheetReached('sheet-preview'),'workshop',true)
   if(!sheetReached('sheet-approved'))await uiGate(signal,'sheet-approve','투명 파트 시트 검수 및 승인 (불투명하면 먼저 배경을 제거해 주세요)',()=>sheetReached('sheet-approved'),'workshop',true)
   if(!sheetReached('sheet-plan'))await uiGate(signal,'sheet-analyze','원본과 시트를 선택한 비전 모델에 전송 승인',()=>sheetReached('sheet-plan'),'workshop',true)
   await uiGate(signal,'sheet-prepare','파트 위치·가림·관절 계획 합성 승인',()=>sheetState('sheet-composite')||!!target('rig-build'),'workshop')
   await uiGate(signal,'sheet-review','원본과 실제 합성 결과 AI 비교 검수 승인',()=>sheetState('sheet-reviewed'),'workshop')
  }else if(step.method==='anchored'||step.method==='sam'||step.method==='layerd'){
   await autoClick(signal,step.method==='layerd'?'layerd-start':step.method==='sam'?'sam-start':'anchor-start',()=>state(step.method==='sam'?'.dive-workshop[data-agent-sam-mode="on"]':'.dive-workshop[data-agent-anchor-mode="on"]'),'원본 위치 고정 방식 선택')
   if(!anchorReached('anchor-cut')){
    await uiGate(signal,'rig-analyze','보이는 원본 파트 분절 분석 승인',()=>rigState('analyzed')||anchorReached('anchor-cut'),'workshop',true)
    if(!anchorReached('anchor-cut'))await uiGate(signal,'rig-split','원본 위치 고정 분절 검수 승인',()=>anchorReached('anchor-cut'),'workshop',true)
   }
   while(!anchorReached('anchor-occlusion')){
    if(!anchorReached('anchor-order-ready'))await uiGate(signal,'anchor-order',step.method==='sam'?(state('.dive-workshop[data-agent-engine-kind="see-through"]')?'See-through 마스크·깊이 검수 및 가림·관절 분석 승인':'실제 SAM 마스크 검수 및 가림·관절 분석 승인'):'고정 분절 기준 가림·관절 분석 승인',()=>anchorReached('anchor-order-ready'),'workshop',true)
    if(!anchorReached('anchor-occlusion'))await uiGate(signal,'anchor-apply','가림 순서와 숨은 영역 마스크 승인',()=>anchorReached('anchor-occlusion'),'workshop',true)
   }
   if(!anchorReached('anchor-ready'))await repairWorkflow(signal)
  }else{
   await uiGate(signal,'rig-analyze','캐릭터 비전 분석 및 전송 승인',()=>rigState('analyzed'),'workshop')
   await uiGate(signal,'rig-split','분절 윤곽·가림 계획 검토 및 승인',()=>rigState('draft'),'workshop')
  }
  if(step.method==='restored_sheet'||step.method==='anchored'||step.method==='sam'||step.method==='layerd'||step.method==='dday'||step.method==='eco'||step.method==='samday')await uiGate(signal,'rig-build','합성 결과 검수 및 OpenBone 리깅 승인',()=>rigState('rig')||!!target('rig-approve'),'workshop')
  else await autoClick(signal,'rig-build',()=>rigState('rig')||!!target('rig-approve'),'OpenBone 뼈대 및 움직임 프리뷰 생성 중')
  const oldIds=new Set(latest.current.data.current.layers.map(v=>v.id))
  await uiGate(signal,'rig-approve','리깅 프리뷰 검토 및 프로젝트 등록 승인',()=>!workshop()&&latest.current.data.current.layers.some(v=>!oldIds.has(v.id)&&v.boneRig&&v.id===latest.current.selected),'workshop')
 }
 async function motion(step:Extract<AgentStep,{op:'create_motion'}>,signal:AbortSignal){
  let l=getLayer(step.layer),x=latest.current,r=l.boneRig
  if(!r)throw Error('승인된 OpenBone 캐릭터 레이어가 필요합니다.')
  if(!x.activeProvider?.ready||x.activeProvider.capabilities.text!=='ready')throw Error('대화 AI 연결이 필요합니다.')
  await navigate(2,signal,l.id)
  const {existing,name}=motionDestination(validateRigDocument(r.document,r.assetIds),step.name,step.duration)
  const reviewed=latest.current.data.current
  const visual=motionOptions.current.motionVisual&&x.activeProvider?.capabilities.imageInput==='ready'
  const hybrid=motionOptions.current.motionHybrid&&(x.imageProvider==='codex'||x.imageProvider==='api')&&x.activeImageProvider?.ready&&x.activeImageProvider.capabilities.referenceImageEdit==='ready'?{provider:x.imageProvider,model:x.imageModel,effort:x.imageEffort}:undefined
  await humanGate(signal,'agent-approve',{text:providerNames[x.provider]+'에 선택한 뼈대와 '+(existing?'기존 '+existing.name+' 애니메이션 수정 요청':'새 애니메이션 제작 요청 ('+name+' · '+step.duration+'초)')+'을 보냅니다. '+(visual?'렌더 검수 시트 전송. ':'')+(hybrid?'필요한 경우 '+hybrid.provider+'로 파츠 이미지 생성·참조 전송. ':'')+(!visual&&!hybrid?'이미지 파일은 보내지 않습니다. ':'')+'계정 사용량 또는 API 비용이 발생할 수 있습니다. 진행할까요?'})
  // Reuse compatible clips. Keep the approved original when duration differs.
  // New one-shot clips are staged and rolled back on refusal/error.
  x=latest.current;l=getLayer(l.id);r=l.boneRig;if(!r||x.data.current!==reviewed)throw Error('리깅이 변경되었습니다.')
  const base=x.data.current
  let targetId=existing?.id
  if(!targetId){
   const created=createRigClip(r.document,r.assetIds,name,step.duration)
   targetId=created.id;updateLayer(l,{boneRig:{...r,document:created.document as unknown as Record<string,unknown>}})
  }
  const staging=x.data.current
  try{
   const response=await json('dive/rig-edit',{...(await x.flush()),layer:l.id,provider:x.provider,model:x.model,effort:x.effort,animation:targetId,prompt:step.brief,confirmed:true,visual,hybrid},signal)
   validateRigDocument(response.document,response.assetIds??r.assetIds)
   if(latest.current.data.current!==staging)throw Error('프로젝트가 바뀌어 제안이 적용되지 않았습니다.')
   await humanGate(signal,'agent-approve',{text:name+' 애니메이션 제안을 승인할까요? (길이 '+(existing?.duration??step.duration)+'초) 같은 시각의 기존/변경 포즈 및 전체 렌더 시트를 검토해 주세요. '+[...(response.qa?.warnings??[]),...(response.qa?.visual?.findings??[])].join(' · '),images:{before:response.original,after:response.preview,time:response.time,beforeSheet:response.beforeSheet,afterSheet:response.afterSheet}})
   if(latest.current.data.current!==staging)throw Error('검토 중 프로젝트가 변경되었습니다.')
   const now=getLayer(l.id)
   commit({...staging,assets:[...new Map([...staging.assets,...(response.assets??[])].map(a=>[a.id,a])).values()],layers:staging.layers.map(v=>v.id===now.id?{...v,boneRig:{...now.boneRig!,assetIds:response.assetIds??now.boneRig!.assetIds,document:response.document}}:v)})
   actionIds.current.set(l.id+'/'+step.name.toLowerCase(),targetId)
  }catch(e){
   if(!existing&&latest.current.data.current===staging){commit(base);await latest.current.flush().catch(()=>{})}
   throw e
  }
 }
 async function execute(step:AgentStep,signal:AbortSignal){
  const x=latest.current
  switch(step.op){
   case 'navigate':await navigate(phase[step.tab],signal);break
   case 'select_layer':{const l=getLayer(step.layer,false);await navigate(x.tab||1,signal,l.id);break}
   case 'add_asset':{
    const a=x.data.current.assets.find(a=>a.id===step.asset);if(!a||x.data.current.layers.length>=64)throw Error('에셋 또는 레이어 한도를 확인하세요.')
    await navigate(1,signal);const before=x.data.current;x.add(a);if(x.data.current===before)throw Error('에셋 추가 실패')
    const id=x.data.current.layers.at(-1)!.id
    await waitUntil(signal,()=>latest.current.selected===id);break
   }
   case 'set_layer':{
    const l=getLayer(step.layer);await navigate(step.patch.trigger||step.patch.action||step.patch.follow!==undefined?3:step.patch.motion?2:1,signal,l.id)
    if(!Object.keys(step.patch).length)throw Error('변경할 속성이 없습니다.')
    const {pose,...patch}=step.patch;updateLayer(l,{...patch,pose:{...l.pose,...pose}});break
   }
   case 'set_effects':await navigate(4,signal);commit({...x.data.current,effects:{...x.data.current.effects,...step.patch}});break
   case 'generate_image':await generate(step,signal);break
   case 'rig_character':await rig(step,signal);break
   case 'create_motion':await motion(step,signal);break
   case 'assign_click':{
    const l=getLayer(step.layer),r=l.boneRig;if(!r)throw Error('먼저 캐릭터를 리깅해 주세요.')
    await navigate(3,signal,l.id)
    const clips=playableClips(validateRigDocument(r.document,r.assetIds))
    const action=actionIds.current.get(l.id+'/'+step.animation.toLowerCase())
    const clip=action?clips.find(v=>v.id===action):clips.find(v=>v.id===step.animation||v.name===step.animation)
    const eligible=r.parts.filter(v=>v.role!=='base'),exact=eligible.find(v=>v.id===step.part),names=eligible.filter(v=>v.name===step.part)
    const candidates=exact?[exact]:names.length?names:eligible.filter(v=>v.role===step.part)
    const whole=step.part==='whole_character'||step.part==='CharacterRoot'
    if(!clip||(!whole&&candidates.length!==1)||(whole&&!eligible.length))throw Error('애니메이션 또는 파트가 없습니다. 파트가 여러 개라면 이름 또는 ID를 지정해 주세요.')
    const boxes=eligible.map(v=>v.box),left=Math.min(...boxes.map(b=>b.x)),top=Math.min(...boxes.map(b=>b.y))
    const b=whole?{x:left,y:top,width:Math.max(...boxes.map(b=>b.x+b.width))-left,height:Math.max(...boxes.map(b=>b.y+b.height))-top}:candidates[0].box
    const z=l.rigClickRegions??[];if(z.length>=16)throw Error('클릭 영역은 최대 16개입니다.')
    updateLayer(l,{rigClickRegions:[...z,{id:crypto.randomUUID(),name:step.name,animation:clip.id,area:whole?'rect':'circle',hx:(b.x+b.width/2)/r.width,hy:(b.y+b.height/2)/r.height,hw:Math.max(.01,b.width/r.width),hh:Math.max(.01,b.height/r.height),cooldown:step.cooldown}]});break
   }
   case 'preview':if(workshop())throw Error('제작 작업실을 먼저 닫아 주세요.');x.view(true);x.play(true);break
   case 'export_review':await navigate(5,signal);if(state('[data-agent-state="export-done"]')){await navigate(4,signal);await navigate(5,signal)}await uiGate(signal,'export','Wallpaper Engine 내보내기 확인',()=>state('[data-agent-state="export-done"]'),'export');break
   case 'ask':break
  }
 }
 async function run(){
  const prompt=input.trim();if(!prompt||!canPlan)return
  if(controller.current){enqueue(prompt);return}
  if(workshop()||document.querySelector('.assistant[data-agent-job="busy"],.assistant[data-agent-draft="ready"]')){
   if(!enqueue(prompt))return
   const c=new AbortController();controller.current=c
   const x=latest.current,base=x.data.current,provider=x.provider,model=x.model,effort=x.effort,imageProvider=x.imageProvider,imgModel=x.imageModel,imgEffort=x.imageEffort
   guard.current=()=>{const v=latest.current;if(v.data.current.id!==base.id||v.provider!==provider||v.model!==model||v.effort!==effort||v.imageProvider!==imageProvider||v.imageModel!==imgModel||v.imageEffort!==imgEffort)throw Error('프로젝트 또는 AI 제공자/모델이 바뀌었습니다. 다시 요청해 주세요.')}
   progress('waiting','기존 작업실 보충 요청 대기')
   try{
    await waitUntil(c.signal,()=>!editorBusy(),Infinity)
    const stage=document.querySelector('.dive-workshop [data-agent-state]')?.getAttribute('data-agent-state')||'existing_editor'
    await drainCorrections(c.signal,{stage,description:'기존 작업실의 중단 상태를 검토합니다.',error:currentError()})
    progress('done','보충 요청 검토 완료 · 기존 작업실 유지')
   }catch(e){const msg=c.signal.aborted?'보충 요청을 중지했습니다. 기존 작업은 유지됩니다.':String((e as Error).message||e);progress(c.signal.aborted?'cancelled':'error',msg);append({role:'agent',text:msg})}
   finally{if(controller.current===c){controller.current=null;guard.current=null};queue.current=[];setQueued(0);setCorrecting(false);setCorrectionReview(undefined);setHighlight(undefined)}
   return
  }
  const c=new AbortController();controller.current=c
  actionIds.current.clear()
  const prev=question.current;question.current='';runInfo.current={goal:prompt}
  append({role:'user',text:prompt});setInput('');setPlan(undefined);setHighlight(undefined)
  progress('planning','목표 이해 및 실행 계획 작성 중…',0,0)
  try{
   const x=latest.current,base=x.data.current
   const selected=x.selected,provider=x.provider,model=x.model,effort=x.effort,imageProvider=x.imageProvider,imageModel=x.imageModel,imageEffort=x.imageEffort
   guard.current=()=>{const now=latest.current;if(now.data.current.id!==base.id||now.provider!==provider||now.model!==model||now.effort!==effort||now.imageProvider!==imageProvider||now.imageModel!==imageModel||now.imageEffort!==imageEffort)throw Error('프로젝트 또는 AI 제공자/모델이 바뀌었습니다. 다시 요청해 주세요.')}
   const useVision=shareVisionRef.current&&x.activeProvider?.capabilities.imageInput==='ready',scene=useVision?scenePreview():undefined
   if(useVision&&!scene)append({role:'agent',text:'캔버스 미리보기를 캡처하지 못했습니다. 선택 원본이 있으면 원본만 전송합니다.'})
   const response=await json('dive/agent-plan',{...(await x.flush()),provider,model,effort,selected,imageProvider,restoredSheet,prompt,previous:prev||undefined,vision:useVision?{confirmed:true,scene}:undefined},c.signal)
   if(latest.current.data.current!==base||latest.current.selected!==selected)throw Error('계획 작성 중 장면이나 선택이 변경되었습니다. 다시 요청해 주세요.')
   const p=parseAgentPlan(response.plan);setPlan(p);runInfo.current={goal:p.goal}
   append({role:'agent',text:p.goal+(p.answer?'\n'+p.answer:'')})
   let expectedSelection=selected
   for(const [i,step] of p.steps.entries()){
    c.signal.throwIfAborted()
    guard.current?.();if(latest.current.selected!==expectedSelection)throw Error('선택 레이어가 바뀌었습니다. 다시 요청해 주세요.')
    runInfo.current.step=step
    if(queue.current.length)await drainCorrections(c.signal,{stage:step.op,description:step.label,error:currentError()})
    progress('running',step.label,i,p.steps.length)
    if(step.op==='ask'){
     const remaining=(prompt+'\n질문: '+step.question).slice(-1200)
     question.current=remaining;append({role:'agent',text:step.question})
     progress('waiting','추가 설명 대기 · '+step.question,i,p.steps.length)
     setOpen(true);setHighlight('agent-input')
     return
    }
    await execute(step,c.signal)
    guard.current?.();expectedSelection=latest.current.selected
    c.signal.throwIfAborted();progress('running',step.label+' · 완료',i+1,p.steps.length)
   }
   if(queue.current.length)await drainCorrections(c.signal,{stage:'completed_steps',description:'원래 계획의 단계가 완료되었습니다.',error:currentError()})
   await latest.current.flush()
   progress('done',p.steps.length?'계획 실행 완료 · 장면 저장됨':'답변 완료',p.steps.length,p.steps.length)
   if(p.steps.length)append({role:'agent',text:'계획의 '+p.steps.length+'개 작업을 실제 편집기에 반영했습니다.'})
  }catch(e){
   const msg=c.signal.aborted?'Dive 작업을 중지했습니다. 이미 승인·적용한 편집은 유지되며 실행 취소할 수 있습니다.':String((e as Error).message||e)
   progress(c.signal.aborted?'cancelled':'error',msg);append({role:'agent',text:msg});setOpen(true)
   if(!c.signal.aborted&&queue.current.length){
    try{
     await waitUntil(c.signal,()=>!editorBusy(),Infinity)
     await drainCorrections(c.signal,{stage:'stopped_plan',description:'원래 계획이 중단되어 현재 작업실을 검토합니다.',error:msg})
    }catch(err){if(!c.signal.aborted)append({role:'agent',text:'대기 중이던 보충 요청은 전송할 수 없었습니다: '+String((err as Error).message||err)})}
    progress(c.signal.aborted?'cancelled':'error',c.signal.aborted?'보충 요청을 중지했습니다. 기존 작업은 유지됩니다.':msg)
   }
   if(!c.signal.aborted&&queue.current.length)append({role:'agent',text:'보충 설명 '+queue.current.length+'개는 전송되지 않았습니다. 현재 상태에서 다시 말씀해 주세요.'})
  }finally{
   if(controller.current===c){controller.current=null;guard.current=null}
   queue.current=[];setQueued(0);setCorrecting(false);setCorrectionReview(undefined);setConfirmation(undefined);if(!question.current)setHighlight(undefined)
  }
 }
 const working=status.kind==='planning'||status.kind==='running'||(status.kind==='waiting'&&active)
 const percent=status.total?Math.round(status.index/status.total*100):0
 return createPortal(<>
  <aside ref={panel} className={'dive-agent '+(open?'expanded':'collapsed')+(dragging?' dragging':'')} style={position?{left:position.left,top:position.top,transform:'none'}:undefined} aria-label="Dive 플로팅 채팅">
   <div className="dive-agent-heading" tabIndex={0} role="group" aria-label="Dive 창 위치 이동" title="제목 표시줄 드래그 또는 방향키로 이동 · Home 키로 위치 초기화" onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd} onLostPointerCapture={dragEnd} onKeyDown={moveByKey}><GripVertical size={14} aria-hidden="true"/><WandSparkles size={16}/><strong>Dive</strong><span className={'dive-agent-badge '+(working&&status.kind!=='waiting'?'running':'')}>{status.kind==='waiting'?(active?'승인 대기':'입력 대기'):working?'활동 중':'대기'}</span><button type="button" className="dive-agent-sound" aria-label="Dive 승인 알림음" aria-pressed={sound.enabled} title={sound.enabled?'승인 알림음 끄기':'승인 알림음 켜기'} onClick={sound.toggle}>{sound.enabled?<Volume2 size={15}/>:<VolumeX size={15}/>}</button><button type="button" aria-label={open?'Dive 채팅 접기':'Dive 채팅 펼치기'} onClick={()=>setOpen(!open)}>{open?<ChevronUp size={15}/>:<ChevronDown size={15}/>}</button></div>
   <div role="progressbar" aria-label="Dive 작업 진행도" aria-valuemin={0} aria-valuemax={100} aria-valuenow={status.kind==='planning'?undefined:percent} className={'dive-agent-progress '+(status.kind==='planning'?'indeterminate':'')}><span style={{width:(status.kind==='planning'?30:percent)+'%'}}/></div>
   <div className="dive-agent-status" role="status" aria-live="polite">{status.total>0&&status.index+'/'+status.total+' · '}{status.text}{queued>0&&<small> · 보충 요청 {queued}개 대기</small>}<JobElapsed active={status.kind==='planning'||status.kind==='running'}/>{(active||question.current)&&<button aria-label="Dive 작업 중지" onClick={()=>{cancel();if(!active)progress('cancelled','추가 입력 요청을 취소했습니다.')}}><Square size={12}/></button>}</div>
   {open&&<div className="dive-agent-body">
    <p className="dive-agent-account">{providerNames[s.provider]}{s.model?' · '+s.model:''} · {shareVision&&canVision?'선택 원본·캔버스 전송':'텍스트 계획만 전송'}</p>
    <label className="dive-agent-account"><input type="checkbox" aria-label="모션 비전 검수" checked={motionVisual} disabled={!canVision||active} onChange={e=>setMotionVisual(e.target.checked)}/> 실제 모션 렌더 AI 검수</label><label className="dive-agent-account"><input type="checkbox" aria-label="모션 ImageGen 혼합" checked={motionHybrid} disabled={active||!(s.imageProvider==='codex'||s.imageProvider==='api')||!s.activeImageProvider?.ready} onChange={e=>setMotionHybrid(e.target.checked)}/> 모션 ImageGen 혼합 (표정/파츠 생성)</label><label className="dive-agent-account"><input type="checkbox" aria-label="Dive 비전 계획 및 SAM 수정 이미지 전송" checked={shareVision&&!!canVision} disabled={!canVision||correcting} onChange={e=>{const enabled=e.target.checked;setShareVision(enabled);try{localStorage.setItem(visionShareKey,enabled?'on':'off')}catch{}}}/> 요청 시 선택 원본·편집 캔버스, SAM 검수 시 마스크 전송 (선택 AI)</label>
    {!canPlan&&<p className="dive-agent-warn">CLI 연결에서 사용 가능한 대화 AI를 선택해 주세요.</p>}
    <div ref={messageList} className="dive-agent-messages">
     {!messages.length&&<p>목표를 말하면 계획하고 실제 편집기를 조작합니다. 원본은 유지하며 전송 및 생성 결과 승인 단계에서 멈춥니다.</p>}
     {messages.map((m,i)=><div className={'dive-agent-message '+m.role} key={i}>{m.text}</div>)}
     {plan&&<details open={working}><summary>실행 계획 ({plan.steps.length})</summary><ol>{plan.steps.map((step,i)=><li key={i} className={i===status.index?'current':''}>{i<status.index?'✓ ':''}{step.label}</li>)}</ol></details>}
    </div>
    {correctionReview&&<div className="dive-agent-confirm" aria-label="보충 수정 제안"><p>{correctionReview.answer}</p><p>변경 예정: {correctionReview.changed.join(', ')}</p><details><summary>기존·수정 계획 비교</summary><pre>{correctionReview.before}</pre><pre>{correctionReview.after}</pre></details><div><button className="primary" data-agent-target="intervention-approve" onClick={()=>correctionDecision.current?.(true)}>수정안 승인</button><button onClick={()=>correctionDecision.current?.(false)}>수정안 거절</button></div></div>}
    {confirmation&&<div className="dive-agent-confirm"><p>{confirmation.text}</p>{confirmation.images&&<><small>{confirmation.images.time.toFixed(2)}초 · 기존/수정 포즈</small><div className="dive-agent-compare"><img alt="기존 포즈" src={'data:image/png;base64,'+confirmation.images.before}/><img alt="수정 포즈" src={'data:image/png;base64,'+confirmation.images.after}/></div>{confirmation.images.afterSheet&&<details><summary>전체 모션 렌더</summary><img alt="기존 모션 시트" style={{width:'100%'}} src={'data:image/png;base64,'+confirmation.images.beforeSheet}/><img alt="새 모션 시트" style={{width:'100%'}} src={'data:image/png;base64,'+confirmation.images.afterSheet}/></details>}</>}<div><button className="primary" data-agent-target="agent-approve" disabled={correcting||queued>0} onClick={()=>decision.current?.(true)}>승인 · 진행</button><button disabled={correcting||queued>0} onClick={()=>decision.current?.(false)}>거절</button></div></div>}
    <form onSubmit={e=>{e.preventDefault();void run()}}><textarea data-agent-target="agent-input" aria-label="Dive 요청" maxLength={4000} value={input} onChange={e=>setInput(e.target.value)} placeholder={active?"진행 중 추가 설명이나 막힌 부분을 말해 주세요":"예: 눈을 내리게 하고 머리를 클릭하면 인사하도록 만들어줘"}/><button aria-label="Dive 요청 보내기" disabled={!canPlan||queued>=maxInterventions||!input.trim()} type="submit"><Send size={18}/></button></form>
    {active&&<p className="dive-agent-account">{correcting?'보충 설명을 우선 검토합니다.':queued?'현재 AI 요청을 마친 뒤 보충 설명부터 처리합니다.':'작업 중에도 채팅을 보낼 수 있습니다.'} SAM 마스크 수정 요청은 위 비전 체크가 켜져 있을 때만 원본·실제 마스크를 전송합니다.</p>}
   </div>}
  </aside>
  {highlight&&<Arrow id={highlight}/>}
 </>,document.body)
}
