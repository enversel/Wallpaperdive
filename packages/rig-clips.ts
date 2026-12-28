// Named one-shot clips are ordinary OpenBone animations and state-machine
// transitions. No generated code, new textures, or unrestricted AI operations.
import {DocumentStore,type OpenBoneDocument} from '@openbone/core'
import {validateRigDocument} from './openbone-contract'
export const MAX_CUSTOM_CLIPS=8
export const BUILTIN_CLIPS=['Idle','Hover','React','Recover'] as const
export const clipTrigger=(id:string)=>'wd_clip_'+id
export function isCustomClip(a:{id:string;name:string}){return a.id.startsWith('wd_action_')&&!BUILTIN_CLIPS.some(n=>n===a.name)}
export function playableClips(d:OpenBoneDocument){
 const m=d.stateMachines[0]
 return d.animations.filter(a=>{
  if(a.name==='React')return m.layers[0].transitions.some(t=>t.to===m.layers[0].states.find(s=>s.name==='React')?.id)
  return isCustomClip(a)&&m.inputs.some(i=>i.name===clipTrigger(a.id)&&i.type==='trigger')
 })
}
// A long action named React used to be silently truncated to the built-in
// click duration. Keep loop/state edits in place, fork conflicting one-shots.
export function motionDestination(doc:OpenBoneDocument,name:string,duration:number){
 const title=name.trim(),find=(s:string)=>doc.animations.find(a=>a.name.toLowerCase()===s.toLowerCase())
 const existing=find(title)
 if(!existing||Math.abs(existing.duration-duration)<.0001||['Idle','Hover','Recover'].includes(existing.name)){
  return {name:existing?.name??title,existing}
 }
 for(let n=1;n<=doc.animations.length+1;n++){
  const suffix=' · '+duration+'s'+(n>1?' '+n:'')
  const next=title.slice(0,80-suffix.length)+suffix
  if(!find(next))return {name:next,existing:undefined}
 }
 throw Error('새 애니메이션 이름을 만들 수 없습니다.')
}
export function createRigClip(document:unknown,assets:readonly string[],name:string,duration:number,id='wd_action_'+crypto.randomUUID()){
 const d=validateRigDocument(document,assets),title=name.trim()
 if(!title||title.length>80||d.animations.some(a=>a.name.toLowerCase()===title.toLowerCase())||!Number.isFinite(duration)||duration<.2||duration>12||
   d.animations.filter(isCustomClip).length>=MAX_CUSTOM_CLIPS||!/^wd_action_[A-Za-z0-9_-]{1,40}$/.test(id))throw Error('애니메이션 이름, 길이(0.2~12초), 개수(최대 8개)를 확인하세요.')
 const store=new DocumentStore(d)
 store.apply('createAnimation',{id,name:title,duration})
 const machine='Character',layer=d.stateMachines[0].layers[0].id
 store.apply('addInput',{stateMachine:machine,name:clipTrigger(id),type:'trigger',default:false})
 const stateName=clipTrigger(id)
 store.apply('addState',{stateMachine:machine,layer,name:stateName,animation:id,loop:false,onComplete:'Recover'})
 for(const from of ['Idle','Hover'])store.apply('addTransition',{stateMachine:machine,layer,from,to:stateName,conditions:[{input:clipTrigger(id),op:'==',value:true}],duration:.08,exitTime:null})
 // A click coupled with an enter/exit event must pick its clip first.
 const sm=store.doc.stateMachines[0],trans=sm.layers[0].transitions
 const to=sm.layers[0].states.find(s=>s.name===stateName)!.id
 sm.layers[0].transitions=[...trans.filter(t=>t.to===to),...trans.filter(t=>t.to!==to)]
 return {document:validateRigDocument(store.doc,assets),id}
}
export function deleteRigClip(document:unknown,assets:readonly string[],id:string){
 const d=validateRigDocument(document,assets),a=d.animations.find(a=>a.id===id)
 if(!a||!isCustomClip(a))throw Error('기본 애니메이션은 삭제할 수 없습니다.')
 const result=structuredClone(d),m=result.stateMachines[0],l=m.layers[0]
 const input=m.inputs.find(i=>i.name===clipTrigger(id)),state=l.states.find(s=>s.animation===id)
 if(!input||!state)throw Error('사용자 애니메이션 연결 오류')
 m.inputs=m.inputs.filter(i=>i.id!==input.id)
 l.states=l.states.filter(s=>s.id!==state.id)
 l.transitions=l.transitions.filter(t=>t.from!==state.id&&t.to!==state.id&&!t.conditions.some(c=>c.input===input.id))
 result.animations=result.animations.filter(a=>a.id!==id)
 return validateRigDocument(result,assets)
}

export type ClipProperty='x'|'y'|'rotation'|'scaleX'|'scaleY'
export function setRigClipKey(document:unknown,assets:readonly string[],animation:string,boneId:string,property:ClipProperty,time:number,value:number){
 const d=validateRigDocument(document,assets),a=d.animations.find(a=>a.id===animation),bone=d.skeleton.bones.find(b=>b.id===boneId)
 if(!bone||!a||!['x','y','rotation','scaleX','scaleY'].includes(property)||!Number.isFinite(time)||time<0||time>a.duration||!Number.isFinite(value)||
   ((property==='scaleX'||property==='scaleY')?(value<.1||value>3):Math.abs(value-bone[property])>(property==='rotation'?180:Math.max(d.width,d.height))))throw Error('키프레임 시간, 뼈대, 값 범위를 확인하세요.')
 const store=new DocumentStore(d),existing=a.timelines.find(t=>t.id===boneId&&t.property===property)?.keys??[]
 const keys=[...existing.filter(k=>Math.abs(k.time-time)>1e-7),{time,value,curve:'linear'}].sort((x,y)=>x.time-y.time)
 if(keys.length>128)throw Error('타임라인 최대 키 개수 초과')
 store.apply('setKeys',{animation,target:'bone',id:boneId,property,keys,replace:true})
 return validateRigDocument(store.doc,assets)
}
