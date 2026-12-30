import {z} from 'zod'
import type {OpenBoneDocument,Timeline} from '@openbone/core'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {RIG_MAX_NATIVE_SLOTS} from './rig-limits.ts'
import {validateIKAnatomy,type MotionConstraints,type LimbConstraint} from './motion-anatomy.ts'
const id=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
const t=z.number().finite().min(0).max(12)
const coord=z.number().finite().min(-32768).max(32768)
export const phaseSchema=z.strictObject({time:t,label:z.string().trim().min(1).max(160)})
export const ikSchema=z.strictObject({upper:id,middle:id,end:id,bend:z.enum(['rest','positive','negative']),targets:z.array(z.strictObject({time:t,x:coord,y:coord,planted:z.boolean(),angle:z.number().finite().min(-360).max(360).nullable().optional()})).min(2).max(24)})
export const variantSchema=z.strictObject({slot:id,name:id,description:z.string().trim().min(1).max(500)})
export const swapSchema=z.strictObject({slot:id,keys:z.array(z.strictObject({time:t,attachment:id.nullable()})).min(1).max(24)})
export const orderSchema=z.strictObject({time:t,order:z.array(id).min(1).max(RIG_MAX_NATIVE_SLOTS)})
export const motionExtras={summary:z.string().max(500).default(''),phases:z.array(phaseSchema).max(16).default([]),ik:z.array(ikSchema).max(4).default([]),variants:z.array(variantSchema).max(4).default([]),swaps:z.array(swapSchema).max(12).default([]),drawOrder:z.array(orderSchema).max(24).default([])}
export type MotionIK=z.infer<typeof ikSchema>
export type MotionExtras={summary:string;phases:z.infer<typeof phaseSchema>[];ik:MotionIK[];variants:z.infer<typeof variantSchema>[];swaps:z.infer<typeof swapSchema>[];drawOrder:z.infer<typeof orderSchema>[]}
export type IKReport={end:string;maxError:number;maxPlantError:number;maxPlantAngleError:number;clamped:number;samples:number;anatomicalClamped?:number;anatomyWarning?:string}
const deg=180/Math.PI
const radians=Math.PI/180
const angle=(x:number,y:number)=>Math.atan2(y,x)*deg
const nearby=(a:number,ref:number)=>ref+((a-ref+180)%360+360)%360-180
const timesOk=(v:readonly {time:number}[],duration:number)=>v.every((x,i)=>x.time<=duration&&(i===0||x.time>v[i-1].time))
const fail=(s:string):never=>{throw Error('MotionPlan · '+s)}
function clipOf(d:OpenBoneDocument,id:string){const a=d.animations.find(a=>a.id===id);if(!a)throw Error('MotionPlan · 선택한 모션 없음');return a}
function setTimeline(clip:OpenBoneDocument['animations'][number],tl:Timeline){
 const i=clip.timelines.findIndex(x=>x.target===tl.target&&x.id===tl.id&&x.property===tl.property)
 if(i<0)clip.timelines.push(tl);else clip.timelines[i]=tl
}
function targetAt(chain:MotionIK,time:number,restAngle=0){
 const a=chain.targets
 const i=a.findIndex(v=>v.time>=time)
 if(i<=0){const k=i===0?a[0]:a.at(-1)!;return {...k,angle:k.angle??restAngle}}
 const l=a[i-1],r=a[i],p=(time-l.time)/(r.time-l.time)
 return {time,x:l.x+(r.x-l.x)*p,y:l.y+(r.y-l.y)*p,planted:l.planted&&r.planted,angle:(l.angle??restAngle)+(nearby(r.angle??restAngle,l.angle??restAngle)-(l.angle??restAngle))*p}
}
const pos=(d:OpenBoneDocument,x:number,y:number):[number,number]=>[x-d.originX,d.originY-y]
export function motionAnatomy(d:OpenBoneDocument){
 const instance=new OpenBoneInstance(d);instance.skeleton.setToSetupPose();instance.skeleton.updateWorldTransform()
 try{return instance.skeleton.bones.map(b=>({id:b.data.id,parent:b.data.parent,artboard:[b.worldX+d.originX,d.originY-b.worldY],worldAngle:b.worldRotation}))}finally{instance.dispose()}
}
/** Stable two-bone target solving in the upper bone's parent coordinate system.
 * OpenBone local rotations are absolute (not deltas). No runtime IK / code injection.
 * A requested target is only accepted on a concrete direct chain. */
export function bakeMotionIK(input:OpenBoneDocument,clipId:string,chains:MotionIK[],constraints?:MotionConstraints):{document:OpenBoneDocument;reports:IKReport[]}{
 const d=structuredClone(input),clip=clipOf(d,clipId),used=new Set<string>(),reports:IKReport[]=[]
 const anatomical=new Map<string,{limb?:LimbConstraint;warning?:string}>()
 const by=new Map(d.skeleton.bones.map(b=>[b.id,b])),restAngles=new Map(motionAnatomy(d).map(b=>[b.id,b.worldAngle]))
 for(const c of chains){
  const u=by.get(c.upper),m=by.get(c.middle),e=by.get(c.end)
  if(!u||!m||!e||m.parent!==u.id||e.parent!==m.id||c.upper===c.end||[u,m].some(b=>b.inherit!=='normal'))fail('IK는 실제 직계 상·하 관절과 말단만 지원합니다.')
  if(constraints)anatomical.set(c.end,validateIKAnatomy(c,constraints))
  if([c.upper,c.middle,c.end].some(x=>used.has(x)))fail('중복 IK 체인')
  for(const x of [c.upper,c.middle,c.end])used.add(x)
  if(!timesOk(c.targets,clip.duration)||c.targets[0].time!==0||Math.abs(c.targets.at(-1)!.time-clip.duration)>1e-6)fail('IK 목표는 0초부터 클립 끝까지 지정하세요.')
  for(let i=1;i<c.targets.length;i++){const a=c.targets[i-1],b=c.targets[i];if(a.planted&&b.planted&&(Math.hypot(a.x-b.x,a.y-b.y)>.01||a.angle!=null&&b.angle!=null&&Math.abs(nearby(a.angle,b.angle)-b.angle)>.01))fail('접지 중인 발/손의 월드 좌표를 이동할 수 없습니다.')}
 }
 // Parents must be baked earlier if another chain owns any ancestor.
 const depth=(id:string)=>{let n=0,b=by.get(id);while(b?.parent){n++;b=by.get(b.parent)}return n}
 for(const c of [...chains].sort((a,b)=>depth(a.upper)-depth(b.upper))){
  const baseU=by.get(c.upper)!,baseM=by.get(c.middle)!
  clip.timelines=clip.timelines.filter(t=>!(t.target==='bone'&&t.property==='rotation'&&(t.id===c.upper||t.id===c.middle)))
  // Uniform samples plus exact target knots; keep within 128 native keys.
  const count=Math.min(97,Math.max(2,Math.ceil(clip.duration*30)+1))
  const ts=[...new Set([...Array.from({length:count},(_,i)=>Number((clip.duration*i/(count-1)).toFixed(8))),...c.targets.map(v=>v.time)])].sort((a,b)=>a-b)
  const ik1:{time:number;value:number;curve:'linear'}[]=[],ik2:typeof ik1=[]
  const instance=new OpenBoneInstance(d)
  const checked=anatomical.get(c.end),limb=checked?.limb,clamped=new Set<number>(),anatomicalClamped=new Set<number>()
  let prevU=baseU.rotation,prevM=baseM.rotation
  try{
   instance.advance(0)
   const bmap=new Map(instance.skeleton.bones.map(b=>[b.data.id,b])),u=bmap.get(c.upper)!,m=bmap.get(c.middle)!,e=bmap.get(c.end)!
   const restSign=Math.sign(Math.sin((m.rotation+angle(e.x,e.y)-angle(m.x,m.y))*radians))||1
   const bend=c.bend==='rest'?(limb&&limb.bend!=='ambiguous'?(limb.bend==='positive'?1:-1):restSign):c.bend==='positive'?1:-1
   for(const time of ts){
    seekAnimation(instance.skeleton,clip,time)
    if([u,m].some(b=>Math.abs(b.shearX)>1e-5||Math.abs(b.shearY)>1e-5||Math.abs(b.scaleX-b.scaleY)>1e-5||b.scaleX<=0))fail('IK 체인의 비균일 배율/전단은 지원하지 않습니다.')
    const goal=targetAt(c,time),world=pos(d,goal.x,goal.y),p=u.parent?u.parent.worldToLocal(...world):world
    const dx=p[0]-u.x,dy=p[1]-u.y,l1=Math.hypot(m.x,m.y)*u.scaleX,l2=Math.hypot(e.x,e.y)*u.scaleX*m.scaleX
    if(l1<.01||l2<.01)fail('IK 연결 길이가 너무 짧습니다.')
    const distance=Math.hypot(dx,dy),minimum=Math.abs(l1-l2)+1e-7
    const flexMin=limb?Math.sqrt(Math.max(0,l1*l1+l2*l2+2*l1*l2*Math.cos(limb.maxFlexion*radians))):minimum
    const geometricDist=Math.min(l1+l2-1e-7,Math.max(minimum,distance))
    const dist=Math.min(l1+l2-1e-7,Math.max(minimum,flexMin,distance))
    if(Math.abs(distance-dist)>.05)clamped.add(time)
    if(limb&&Math.abs(geometricDist-dist)>.05)anatomicalClamped.add(time)
    const q2=bend*Math.acos(Math.max(-1,Math.min(1,(dist*dist-l1*l1-l2*l2)/(2*l1*l2))))
    const q1=Math.atan2(dy,dx)-Math.atan2(l2*Math.sin(q2),l1+l2*Math.cos(q2))
    let r1=nearby(q1*deg-angle(m.x,m.y),prevU)
    const r2=nearby(q2*deg+angle(m.x,m.y)-angle(e.x,e.y),prevM)
    if(limb&&Math.abs(r1-baseU.rotation)>limb.maxUpperDelta){
     r1=baseU.rotation+Math.sign(r1-baseU.rotation)*limb.maxUpperDelta
     anatomicalClamped.add(time);clamped.add(time)
    }
    if(Math.abs(r1-baseU.rotation)>180.001||Math.abs(r2-baseM.rotation)>180.001)fail('IK 관절 회전 범위 초과')
    ik1.push({time,value:r1,curve:'linear'});ik2.push({time,value:r2,curve:'linear'});prevU=r1;prevM=r2
   }
  }finally{instance.dispose()}
  setTimeline(clip,{target:'bone',id:c.upper,property:'rotation',keys:ik1})
  setTimeline(clip,{target:'bone',id:c.middle,property:'rotation',keys:ik2})
  // Keep the end (shoe/hand) in a stable world orientation when contact is
  // declared, or when the plan specifies swing/roll angles. This avoids
  // spinning a shoe about its otherwise fixed ankle.
  if(c.targets.some(t=>t.planted||t.angle!=null)){
   const endBase=by.get(c.end)!
   if(endBase.inherit!=='normal'||Math.abs(endBase.shearX)>1e-5)fail('접지 말단은 일반 상속·전단 없는 뼈대여야 합니다.')
   const orient=new OpenBoneInstance(d),keys:{time:number;value:number;curve:'linear'}[]=[]
   let last=endBase.rotation
   try{
    const foot=orient.skeleton.bones.find(b=>b.data.id===c.end)!
    for(const time of ts){
     seekAnimation(orient.skeleton,clip,time)
     const a=targetAt(c,time,restAngles.get(c.end)!).angle*radians
     const p=foot.parent!.worldToLocal(foot.worldX,foot.worldY),q=foot.parent!.worldToLocal(foot.worldX+Math.cos(a),foot.worldY+Math.sin(a))
     let value=nearby(angle(q[0]-p[0],q[1]-p[1]),last)
     if(limb&&Math.abs(value-endBase.rotation)>limb.maxEndDelta){
      value=endBase.rotation+Math.sign(value-endBase.rotation)*limb.maxEndDelta
      anatomicalClamped.add(time);clamped.add(time)
     }
     if(Math.abs(value-endBase.rotation)>180.001)fail('IK 말단 각도 범위 초과')
     keys.push({time,value,curve:'linear'});last=value
    }
   }finally{orient.dispose()}
   setTimeline(clip,{target:'bone',id:c.end,property:'rotation',keys})
  }
  reports.push({end:c.end,maxError:0,maxPlantError:0,maxPlantAngleError:0,clamped:clamped.size,samples:0,...(limb?{anatomicalClamped:anatomicalClamped.size}:{}),...(checked?.warning?{anatomyWarning:checked.warning}:{})})
 }
 // Test rendered-pose skeleton at knots AND between them, after all chains are baked.
 const instance=new OpenBoneInstance(d)
 try{
  for(let i=0;i<chains.length;i++){
   const c=[...chains].sort((a,b)=>depth(a.upper)-depth(b.upper))[i],report=reports[i],end=instance.skeleton.bones.find(b=>b.data.id===c.end)!
   const set=new Set([...Array.from({length:Math.ceil(clip.duration*60)+1},(_,j)=>Math.min(clip.duration,j/60)),...c.targets.map(v=>v.time)])
   for(const time of set){seekAnimation(instance.skeleton,clip,time);const goal=targetAt(c,time,restAngles.get(c.end)!),[x,y]=pos(d,goal.x,goal.y),err=Math.hypot(end.worldX-x,end.worldY-y);report.samples++;report.maxError=Math.max(report.maxError,err);if(goal.planted){report.maxPlantError=Math.max(report.maxPlantError,err);report.maxPlantAngleError=Math.max(report.maxPlantAngleError,Math.abs(nearby(end.worldRotation,goal.angle)-goal.angle))}}
  }
 }finally{instance.dispose()}
 return {document:d,reports}
}
export function applyMotionSwitches(input:OpenBoneDocument,clipId:string,extras:MotionExtras){
 const d=structuredClone(input),clip=clipOf(d,clipId),slots=d.skeleton.slots.map(s=>s.id),seen=new Set<string>()
 if(!timesOk(extras.phases,clip.duration))fail('동작 단계 시각 오류')
 for(const swap of extras.swaps){
  const attachments=d.skeleton.skins[0].attachments[swap.slot]
  if(!slots.includes(swap.slot)||seen.has(swap.slot)||!timesOk(swap.keys,clip.duration)||swap.keys.some(k=>k.attachment!==null&&!attachments?.[k.attachment]))fail('표정/파츠 교체 슬롯 또는 시간 오류')
  seen.add(swap.slot)
  setTimeline(clip,{target:'slot',id:swap.slot,property:'attachment',keys:swap.keys.map(k=>({time:k.time,value:k.attachment,curve:'stepped'}))})
 }
 if(extras.drawOrder.length){
  if(!timesOk(extras.drawOrder,clip.duration)||extras.drawOrder.some(k=>k.order.length!==slots.length||new Set(k.order).size!==slots.length||k.order.some(s=>!slots.includes(s))))fail('가림 순서는 기존 슬롯의 완전한 순열이어야 합니다.')
  setTimeline(clip,{target:'drawOrder',id:'skeleton',property:'order',keys:extras.drawOrder.map(k=>({time:k.time,value:k.order,curve:'stepped'}))})
 }
 return d
}
