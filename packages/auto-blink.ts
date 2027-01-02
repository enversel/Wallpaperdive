// One independent, native state layer.  The main layer is evaluated after
// this one, so explicit authored React eyes take precedence over the blink.
import type {OpenBoneDocument} from '@openbone/core'
export const AUTO_BLINK_ID='wd_auto_blink'
export const AUTO_BLINK_LAYER='wd_auto_blink_layer'
export const AUTO_BLINK_STATE='wd_auto_blink_state'
export function autoBlinkClip(d:OpenBoneDocument){return d.animations.find(a=>a.id===AUTO_BLINK_ID)}
export function mainRigLayer(d:OpenBoneDocument){return d.stateMachines[0].layers.find(l=>l.id!==AUTO_BLINK_LAYER)!}
export function eyeTrackIds(d:OpenBoneDocument){
 const slots=new Set(d.skeleton.slots.filter(s=>/^eye(?: |$)/.test(s.name)||s.id.startsWith('wd_eye_mask_')).map(s=>s.id))
 const bones=new Set(d.skeleton.slots.filter(s=>slots.has(s.id)).map(s=>s.bone))
 return {slots,bones}
}
export function isBlinkTrack(t:OpenBoneDocument['animations'][number]['timelines'][number],ids:ReturnType<typeof eyeTrackIds>){
 return (t.target==='slot'||t.target==='deform')?ids.slots.has(t.id):t.target==='bone'&&ids.bones.has(t.id)&&(t.property==='scaleX'||t.property==='scaleY')
}
export function prepareAutoBlinkClip(input:OpenBoneDocument,duration:number,timelines:OpenBoneDocument['animations'][number]['timelines']=[]){
 if(!Number.isFinite(duration)||duration<.2||duration>12)throw Error('눈 깜빡임 주기 범위 오류')
 const d=structuredClone(input),sm=d.stateMachines[0]
 d.animations=d.animations.filter(a=>a.id!==AUTO_BLINK_ID)
 d.animations.push({id:AUTO_BLINK_ID,name:'AutoBlink',duration,events:[],timelines})
 sm.layers=sm.layers.filter(l=>l.id!==AUTO_BLINK_LAYER)
 sm.layers.unshift({id:AUTO_BLINK_LAYER,name:'AutoBlink',entry:AUTO_BLINK_STATE,states:[{id:AUTO_BLINK_STATE,name:'Idle',type:'animation',animation:AUTO_BLINK_ID,loop:true,speed:1,x:0,y:0}],transitions:[]})
 return d
}
// Preserve existing eye keys, in real seconds, when changing body-loop duration.
// Older documents may carry periodic eyes in the Idle clip, so migrate them
// rather than scaling eye closing speed or moving all blink events.
export function migrateIdleBlink(input:OpenBoneDocument){
 if(autoBlinkClip(input))return structuredClone(input)
 const idle=input.animations.find(a=>a.name==='Idle'),ids=eyeTrackIds(input)
 const keys=idle?.timelines.filter(t=>isBlinkTrack(t,ids))??[]
 if(!idle||!keys.length)return structuredClone(input)
 const d=prepareAutoBlinkClip(input,idle.duration,structuredClone(keys))
 d.animations.find(a=>a.id===idle.id)!.timelines=d.animations.find(a=>a.id===idle.id)!.timelines.filter(t=>!isBlinkTrack(t,ids))
 return d
}
