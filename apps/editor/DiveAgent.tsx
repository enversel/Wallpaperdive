import {JobElapsed} from './JobElapsed'
import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent as ReactPointerEvent,type KeyboardEvent as ReactKeyboardEvent} from 'react'
import {createPortal} from 'react-dom'
import {ChevronDown,ChevronUp,GripVertical,Send,Square,WandSparkles} from 'lucide-react'
import {parseAgentPlan,type AgentPlan,type AgentStep} from '../../packages/dive-agent'
import {project,type Project,type Layer} from '../../packages/schema'
import {createRigClip,playableClips} from '../../packages/rig-clips'
import {validateRigDocument} from '../../packages/openbone-runtime'
import {post,providerNames,type Studio} from './studio'
import './dive-agent.css'

type Message={role:'user'|'agent';text:string}
type Confirmation={text:string;images?:{before:string;after:string;time:number}}
type Status={kind:'idle'|'planning'|'running'|'waiting'|'done'|'error'|'cancelled';text:string;index:number;total:number}
const idle:Status={kind:'idle',text:'대기 중 · 무엇을 만들까요?',index:0,total:0}
type WindowPosition={left:number;top:number}
const positionKey='wd-dive-window-position-v1'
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
type ActionTarget='image-generate'|'image-approve'|'rig-analyze'|'rig-split'|'rig-build'|'rig-approve'|'sheet-start'|'sheet-generate'|'sheet-approve'|'sheet-analyze'|'sheet-prepare'|'export'|'agent-approve'|'agent-input'
const targetSelector=(id:ActionTarget)=>'[data-agent-target="'+id+'"]'
function visible(el:Element|null):el is HTMLElement {
 return el instanceof HTMLElement&&el.isConnected&&!!el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden'
}
function target(id:ActionTarget){return [...document.querySelectorAll(targetSelector(id))].find(visible)}
function state(selector:string){return [...document.querySelectorAll(selector)].some(visible)}
function workshop(){return state('.dive-workshop')}
function rigState(value:string){return state('.dive-workshop[data-agent-rig-state="'+value+'"]')}
function sheetState(value:string){return state('.dive-workshop [data-agent-state="'+value+'"]')}
function enabled(el:HTMLElement|undefined){return !!el&&!el.matches(':disabled')}
function wait(ms:number){return new Promise<void>(resolve=>setTimeout(resolve,ms))}
async function waitUntil<T>(signal:AbortSignal,fn:()=>T|undefined|false,ms=12_000,checkError?:()=>void):Promise<T> {
 const end=Date.now()+ms
 while(Date.now()<end){signal.throwIfAborted();checkError?.();const x=fn();if(x)return x;await wait(100)}
 throw Error('완료를 확인하지 못했습니다. 현재 화면과 작업 상태를 확인해 주세요.')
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
 const [open,setOpen]=useState(false),[input,setInput]=useState('')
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
 const [highlight,setHighlight]=useState<ActionTarget>(),[confirmation,setConfirmation]=useState<Confirmation>()
 const controller=useRef<AbortController|null>(null),decision=useRef<((yes:boolean)=>void)|null>(null)
 const question=useRef<string>(''),messageList=useRef<HTMLDivElement>(null)
 const gateOwned=useRef(false)
 const guard=useRef<(()=>void)|null>(null)
 const active=!!controller.current
 const canPlan=s.provider!=='manual'&&s.provider!=='mock'&&s.activeProvider?.ready&&s.activeProvider.capabilities.text==='ready'
 const append=(m:Message)=>setMessages(old=>[...old,m].slice(-36))
 useEffect(()=>{messageList.current?.scrollTo(0,messageList.current.scrollHeight)},[messages,open,confirmation])
 useEffect(()=>()=>{controller.current?.abort();decision.current?.(false)},[])
 function progress(kind:Status['kind'],text:string,index?:number,total?:number){setStatus(old=>{const nextIndex=index??old.index,nextTotal=total??old.total;return old.kind===kind&&old.text===text&&old.index===nextIndex&&old.total===nextTotal?old:{kind,text,index:nextIndex,total:nextTotal}})}
 function cancel(){
  controller.current?.abort()
  if(gateOwned.current){
   // Only stop an already user-approved operation from the active owned panel.
   const scope=workshop()?'.dive-workshop':'.assistant'
   const stop=[...document.querySelectorAll(scope+' [data-agent-cancel]')].find(visible)
   stop?.click()
  }
  decision.current?.(false)
  setHighlight(undefined);setConfirmation(undefined);question.current=''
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
 async function humanGate(signal:AbortSignal,id:ActionTarget,reply:Confirmation){
  signal.throwIfAborted()
  // Arm the decision before making the confirmation visible. A fast click
  // (including keyboard activation) can arrive before DOM polling observes it.
  const choice=await new Promise<boolean>((resolve,reject)=>{
   const finish=(yes:boolean)=>{clearTimeout(timer);decision.current=null;signal.removeEventListener('abort',abort);try{guard.current?.();resolve(yes)}catch(e){reject(e)}}
   const abort=()=>{clearTimeout(timer);decision.current=null;reject(Error('작업 취소됨'))}
   const timer=setTimeout(()=>finish(false),900_000)
   decision.current=finish;signal.addEventListener('abort',abort,{once:true})
   if(signal.aborted){abort();return}
   progress('waiting',reply.text);setConfirmation(reply);setOpen(true);setHighlight(id)
  })
  setConfirmation(undefined);setHighlight(undefined)
  if(!choice)throw Error('사용자가 작업 또는 승인을 거절했습니다.')
  progress('running','승인된 작업을 실행하는 중…')
 }
 async function uiGate(signal:AbortSignal,id:ActionTarget,description:string,done:()=>boolean,scope:'workshop'|'assistant'|'export'){
  const initialError=currentError()
  const el=await waitUntil(signal,()=>target(id))
  el.scrollIntoView({block:'center',inline:'nearest'})
  let rejected=false,reediting=false,clicked=false,started=false,approvalDeadline=Date.now()+900_000
  const observe=(e:MouseEvent)=>{
   const node=e.target instanceof Element?e.target:null
   if(!node)return
   if(node.closest(targetSelector(id))){try{guard.current?.()}catch{e.preventDefault();e.stopImmediatePropagation();rejected=true;return}clicked=true;gateOwned.current=true}
   else if(node.closest('[data-agent-reject]')&&((scope==='assistant'&&node.closest('.assistant'))||(scope==='workshop'&&node.closest('.dive-workshop')))){rejected=true;reediting=node.closest('[data-agent-reject]')?.getAttribute('data-agent-reject')==='reedit'}
  }
  document.addEventListener('click',observe,true)
  setOpen(false);setHighlight(id);progress('waiting',description)
  append({role:'agent',text:description+' 빨간 화살표의 버튼에서 검토하고 진행해 주세요.'})
  try{
   await waitUntil(signal,()=>{
    guard.current?.();if(rejected)throw Error(reediting?'사용자가 조립 결과를 보류하고 직접 수정합니다. 현재 작업실과 시트는 유지됩니다.':'사용자가 결과를 거절했습니다.')
    if(done()&&clicked)return true
    if(scope==='workshop'&&!workshop())throw Error('제작 작업실이 닫혔습니다.')
    if(scope==='assistant'&&!state('.assistant.open'))throw Error('이미지 도우미가 닫혔습니다.')
    const selector=scope==='workshop'?'.dive-workshop[data-agent-job="busy"]':'.assistant[data-agent-job="busy"]'
    if(clicked&&state(selector)){
     started=true;approvalDeadline=Date.now()+900_000;setHighlight(undefined);progress('running',description+' · 처리 중')
    }else{
     if(clicked&&started)throw Error(currentError()||'작업이 결과 없이 종료되었습니다. 현재 화면을 확인해 주세요.')
     if(Date.now()>=approvalDeadline)throw Error('사용자 승인 대기 시간이 만료되었습니다.')
     if(target(id)){setHighlight(id);progress('waiting',description)}
    }
    return false
   },Infinity,()=>{const err=currentError();if(clicked&&err&&err!==initialError)throw Error(err)})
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
 async function rig(step:Extract<AgentStep,{op:'rig_character'}>,signal:AbortSignal){
  const l=getLayer(step.layer),x=latest.current,a=x.data.current.assets.find(v=>v.id===l.assetId)
  if(!a||a.category!=='캐릭터'||l.rig||l.frames!==1||l.boneRig||x.data.current.layers.some(v=>v.rig?.parent===l.id))throw Error('리깅하지 않은 캐릭터 레이어를 선택해 주세요. 기존 리깅은 자동으로 교체하지 않습니다.')
  if(!x.activeProvider?.ready||x.activeProvider.capabilities.imageInput!=='ready')throw Error('이미지 분석을 지원하는 대화 제공자가 필요합니다.')
  if(step.method==='restored_sheet'&&(!restoredSheet||x.imageProvider==='manual'||!x.activeImageProvider?.ready||x.activeImageProvider.capabilities.referenceImageEdit!=='ready'))throw Error('복원 파트 시트 제작에는 참조 편집이 가능한 이미지 제공자가 필요합니다.')
  await navigate(2,signal,l.id)
  latest.current.setDiveIntent({layerId:l.id,brief:step.brief})
  await waitUntil(signal,workshop)
  if(step.method==='restored_sheet'){
   await autoClick(signal,'sheet-start',()=>sheetState('sheet-ready'),'복원 파트 시트 제작 시작')
   await uiGate(signal,'sheet-generate','복원 파트 시트 이미지 생성 승인',()=>sheetState('sheet-preview'),'workshop')
   await uiGate(signal,'sheet-approve','투명 파트 시트 검수 및 승인 (불투명하면 먼저 배경을 제거해 주세요)',()=>sheetState('sheet-approved'),'workshop')
   await uiGate(signal,'sheet-analyze','원본과 시트를 선택한 비전 모델에 전송 승인',()=>sheetState('sheet-plan'),'workshop')
   await uiGate(signal,'sheet-prepare','파트 위치·가림·관절 계획 합성 승인',()=>sheetState('sheet-composite')||!!target('rig-build'),'workshop')
  }else{
   await uiGate(signal,'rig-analyze','캐릭터 비전 분석 및 전송 승인',()=>rigState('analyzed'),'workshop')
   await uiGate(signal,'rig-split','분절 윤곽·가림 계획 검토 및 승인',()=>rigState('draft'),'workshop')
  }
  if(step.method==='restored_sheet')await uiGate(signal,'rig-build','합성 결과 검수 및 OpenBone 리깅 승인',()=>rigState('rig')||!!target('rig-approve'),'workshop')
  else await autoClick(signal,'rig-build',()=>rigState('rig')||!!target('rig-approve'),'OpenBone 뼈대 및 움직임 프리뷰 생성 중')
  const oldIds=new Set(latest.current.data.current.layers.map(v=>v.id))
  await uiGate(signal,'rig-approve','리깅 프리뷰 검토 및 프로젝트 등록 승인',()=>!workshop()&&latest.current.data.current.layers.some(v=>!oldIds.has(v.id)&&v.boneRig&&v.id===latest.current.selected),'workshop')
 }
 async function motion(step:Extract<AgentStep,{op:'create_motion'}>,signal:AbortSignal){
  let l=getLayer(step.layer),x=latest.current,r=l.boneRig
  if(!r)throw Error('승인된 OpenBone 캐릭터 레이어가 필요합니다.')
  if(!x.activeProvider?.ready||x.activeProvider.capabilities.text!=='ready')throw Error('대화 AI 연결이 필요합니다.')
  await navigate(2,signal,l.id)
  const existing=validateRigDocument(r.document,r.assetIds).animations.find(v=>v.name.toLowerCase()===step.name.toLowerCase())
  const reviewed=latest.current.data.current
  await humanGate(signal,'agent-approve',{text:providerNames[x.provider]+'에 선택한 뼈대와 '+(existing?'기존 '+existing.name+' 애니메이션 수정 요청':'새 애니메이션 제작 요청')+'을 보냅니다. 이미지 파일은 보내지 않으며 계정 사용량이 발생할 수 있습니다. 진행할까요?'})
  // Built-in Idle/Hover and named existing clips already exist. Reuse their
  // animation ID instead of attempting a duplicate; only target its keys.
  // New one-shot clips are staged and rolled back on refusal/error.
  x=latest.current;l=getLayer(l.id);r=l.boneRig;if(!r||x.data.current!==reviewed)throw Error('리깅이 변경되었습니다.')
  const base=x.data.current
  let targetId=existing?.id
  if(!targetId){
   const created=createRigClip(r.document,r.assetIds,step.name,step.duration)
   targetId=created.id;updateLayer(l,{boneRig:{...r,document:created.document as unknown as Record<string,unknown>}})
  }
  const staging=x.data.current
  try{
   const response=await json('dive/rig-edit',{...(await x.flush()),layer:l.id,provider:x.provider,model:x.model,effort:x.effort,animation:targetId,prompt:step.brief,confirmed:true},signal)
   validateRigDocument(response.document,r.assetIds)
   if(latest.current.data.current!==staging)throw Error('프로젝트가 바뀌어 제안이 적용되지 않았습니다.')
   await humanGate(signal,'agent-approve',{text:step.name+' 애니메이션 제안을 승인할까요? 같은 시각의 기존/변경 포즈를 검토해 주세요.',images:{before:response.original,after:response.preview,time:response.time}})
   if(latest.current.data.current!==staging)throw Error('검토 중 프로젝트가 변경되었습니다.')
   const now=getLayer(l.id)
   updateLayer(now,{boneRig:{...now.boneRig!,document:response.document}})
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
    const clips=playableClips(validateRigDocument(r.document,r.assetIds)),clip=clips.find(v=>v.id===step.animation||v.name===step.animation)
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
  const prompt=input.trim();if(!prompt||controller.current||!canPlan)return
  if(workshop()||document.querySelector('.assistant[data-agent-job="busy"],.assistant[data-agent-draft="ready"]')){append({role:'agent',text:'다른 작업 또는 승인 대기 결과를 먼저 마쳐 주세요.'});return}
  const c=new AbortController();controller.current=c
  const prev=question.current;question.current=''
  append({role:'user',text:prompt});setInput('');setPlan(undefined);setHighlight(undefined)
  progress('planning','목표 이해 및 실행 계획 작성 중…',0,0)
  try{
   const x=latest.current,base=x.data.current
   const selected=x.selected,provider=x.provider,model=x.model,effort=x.effort,imageProvider=x.imageProvider,imageModel=x.imageModel,imageEffort=x.imageEffort
   guard.current=()=>{const now=latest.current;if(now.data.current.id!==base.id||now.provider!==provider||now.model!==model||now.effort!==effort||now.imageProvider!==imageProvider||now.imageModel!==imageModel||now.imageEffort!==imageEffort)throw Error('프로젝트 또는 AI 제공자/모델이 바뀌었습니다. 다시 요청해 주세요.')}
   const response=await json('dive/agent-plan',{...(await x.flush()),provider,model,effort,selected,imageProvider,restoredSheet,prompt,previous:prev||undefined},c.signal)
   if(latest.current.data.current!==base||latest.current.selected!==selected)throw Error('계획 작성 중 장면이나 선택이 변경되었습니다. 다시 요청해 주세요.')
   const p=parseAgentPlan(response.plan);setPlan(p)
   append({role:'agent',text:p.goal+(p.answer?'\n'+p.answer:'')})
   let expectedSelection=selected
   for(const [i,step] of p.steps.entries()){
    c.signal.throwIfAborted()
    guard.current?.();if(latest.current.selected!==expectedSelection)throw Error('선택 레이어가 바뀌었습니다. 다시 요청해 주세요.')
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
   await latest.current.flush()
   progress('done',p.steps.length?'계획 실행 완료 · 장면 저장됨':'답변 완료',p.steps.length,p.steps.length)
   if(p.steps.length)append({role:'agent',text:'계획의 '+p.steps.length+'개 작업을 실제 편집기에 반영했습니다.'})
  }catch(e){
   const msg=c.signal.aborted?'Dive 작업을 중지했습니다. 이미 승인·적용한 편집은 유지되며 실행 취소할 수 있습니다.':String((e as Error).message||e)
   progress(c.signal.aborted?'cancelled':'error',msg);append({role:'agent',text:msg});setOpen(true)
  }finally{
   if(controller.current===c){controller.current=null;guard.current=null}
   setConfirmation(undefined);if(!question.current)setHighlight(undefined)
  }
 }
 const working=status.kind==='planning'||status.kind==='running'||(status.kind==='waiting'&&active)
 const percent=status.total?Math.round(status.index/status.total*100):0
 return createPortal(<>
  <aside ref={panel} className={'dive-agent '+(open?'expanded':'collapsed')+(dragging?' dragging':'')} style={position?{left:position.left,top:position.top,transform:'none'}:undefined} aria-label="Dive 플로팅 채팅">
   <div className="dive-agent-heading" tabIndex={0} role="group" aria-label="Dive 창 위치 이동" title="제목 표시줄 드래그 또는 방향키로 이동 · Home 키로 위치 초기화" onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd} onLostPointerCapture={dragEnd} onKeyDown={moveByKey}><GripVertical size={14} aria-hidden="true"/><WandSparkles size={16}/><strong>Dive</strong><span className={'dive-agent-badge '+(working&&status.kind!=='waiting'?'running':'')}>{status.kind==='waiting'?(active?'승인 대기':'입력 대기'):working?'활동 중':'대기'}</span><button type="button" aria-label={open?'Dive 채팅 접기':'Dive 채팅 펼치기'} onClick={()=>setOpen(!open)}>{open?<ChevronUp size={15}/>:<ChevronDown size={15}/>}</button></div>
   <div role="progressbar" aria-label="Dive 작업 진행도" aria-valuemin={0} aria-valuemax={100} aria-valuenow={status.kind==='planning'?undefined:percent} className={'dive-agent-progress '+(status.kind==='planning'?'indeterminate':'')}><span style={{width:(status.kind==='planning'?30:percent)+'%'}}/></div>
   <div className="dive-agent-status" role="status" aria-live="polite">{status.total>0&&status.index+'/'+status.total+' · '}{status.text}<JobElapsed active={status.kind==='planning'||status.kind==='running'}/>{(active||question.current)&&<button aria-label="Dive 작업 중지" onClick={()=>{cancel();if(!active)progress('cancelled','추가 입력 요청을 취소했습니다.')}}><Square size={12}/></button>}</div>
   {open&&<div className="dive-agent-body">
    <p className="dive-agent-account">{providerNames[s.provider]}{s.model?' · '+s.model:''} · 화면·이미지 파일은 계획 요청에 보내지 않습니다.</p>
    {!canPlan&&<p className="dive-agent-warn">CLI 연결에서 사용 가능한 대화 AI를 선택해 주세요.</p>}
    <div ref={messageList} className="dive-agent-messages">
     {!messages.length&&<p>목표를 말하면 계획하고 실제 편집기를 조작합니다. 원본은 유지하며 전송 및 생성 결과 승인 단계에서 멈춥니다.</p>}
     {messages.map((m,i)=><div className={'dive-agent-message '+m.role} key={i}>{m.text}</div>)}
     {plan&&<details open={working}><summary>실행 계획 ({plan.steps.length})</summary><ol>{plan.steps.map((step,i)=><li key={i} className={i===status.index?'current':''}>{i<status.index?'✓ ':''}{step.label}</li>)}</ol></details>}
    </div>
    {confirmation&&<div className="dive-agent-confirm"><p>{confirmation.text}</p>{confirmation.images&&<><small>{confirmation.images.time.toFixed(2)}초 · 기존/수정 포즈</small><div className="dive-agent-compare"><img alt="기존 포즈" src={'data:image/png;base64,'+confirmation.images.before}/><img alt="수정 포즈" src={'data:image/png;base64,'+confirmation.images.after}/></div></>}<div><button className="primary" data-agent-target="agent-approve" onClick={()=>decision.current?.(true)}>승인 · 진행</button><button onClick={()=>decision.current?.(false)}>거절</button></div></div>}
    <form onSubmit={e=>{e.preventDefault();void run()}}><textarea data-agent-target="agent-input" aria-label="Dive 요청" maxLength={4000} value={input} disabled={active} onChange={e=>setInput(e.target.value)} placeholder="예: 눈을 내리게 하고 머리를 클릭하면 인사하도록 만들어줘"/><button aria-label="Dive 요청 보내기" disabled={!canPlan||active||!input.trim()} type="submit"><Send size={18}/></button></form>
   </div>}
  </aside>
  {highlight&&<Arrow id={highlight}/>}
 </>,document.body)
}
