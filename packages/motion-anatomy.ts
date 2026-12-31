/**
 * Conservative projected (2-D) anatomical constraints for STR motion proposals.
 * No 3-D joint-axis inference from a single drawing: only verified semantic
 * slots with direct upper -> lower -> end hierarchy become anatomical chains.
 * Limits are animation safety envelopes, not medical or physical simulation.
 */
import type {OpenBoneDocument} from '@openbone/core'
import {OpenBoneInstance,seekAnimation,type Bone} from '@openbone/runtime'
import {guideGeometry,legKneeId,legAnkleId} from './leg-guide.ts'
import {isMergedLeg} from './decomposition.ts'
import type {BoneRig} from './schema.ts'

export type MotionSide = 'left'|'right'|'unknown'
export type MotionBoneProfile = {bone:string;part:string;role:string;side:MotionSide}
export type LimbConstraint = {
 upper:string;middle:string;end:string;kind:'arm'|'leg';side:MotionSide;
 /** Signed angle of upper->middle and middle->end segments, in the upper parent's y-up space. */
 restFlexion:number;
 bend:'positive'|'negative'|'ambiguous';
 maxFlexion:number;
 extensionTolerance:number;
 maxUpperDelta:number;
 maxEndDelta:number;
}
export type MotionConstraints = {bones:MotionBoneProfile[];chains:LimbConstraint[];warnings:string[]}
type ChainIDs = Pick<LimbConstraint,'upper'|'middle'|'end'>
type BendRequest = ChainIDs & {bend:'rest'|'positive'|'negative'}
const DEG=180/Math.PI
const EPS=.005
const ANGLE_EPS=.2
const STRAIGHT=7
const limbRoles=new Set(['upper_arm','forearm','hand','leg','thigh','shin','foot','boot'])
const expectLower=(role:string)=>role==='upper_arm'?'forearm':role==='thigh'?'shin':undefined
const expectEnd=(role:string)=>role==='upper_arm'?['hand']:role==='thigh'?['foot','boot']:[] as string[]
const fail=(message:string):never=>{throw Error('MotionAnatomy · '+message)}
const fmt=(n:number)=>n.toFixed(1)
const sameSide=(...x:MotionSide[])=>new Set(x.filter(s=>s!=='unknown')).size<=1
const sideOf=(s:unknown):MotionSide=>s==='left'||s==='right'?s:'unknown'
const delta=(value:number,base:number)=>((value-base+180)%360+360)%360-180
const angleOf=(a:[number,number],b:[number,number])=>Math.atan2(a[0]*b[1]-a[1]*b[0],a[0]*b[0]+a[1]*b[1])*DEG
const sub=(a:[number,number],b:[number,number]):[number,number]=>[a[0]-b[0],a[1]-b[1]]
const norm=(v:[number,number])=>Math.hypot(...v)
function geometry(u:Bone,m:Bone,e:Bone){
 const project=(b:Bone):[number,number]=>u.parent?u.parent.worldToLocal(b.worldX,b.worldY):[b.worldX,b.worldY]
 const a=project(u),b=project(m),c=project(e),p=sub(b,a),q=sub(c,b)
 const l1=norm(p),l2=norm(q)
 return {l1,l2,angle:angleOf(p,q)}
}
function chainLabel(c:Pick<LimbConstraint,'kind'|'side'>){return (c.side==='unknown'?'좌우 미확정':c.side)+' '+(c.kind==='arm'?'팔꿈치':'무릎')}

/** STR stores each chosen part at slot_part_i + part_i in actual production order.
 * Verify the recorded source hash/role before binding; an absent/mismatched
 * attachment is unknown, never guessed by name, x position, or nearest sprite.
 */
export function deriveMotionConstraints(rig:BoneRig,d:OpenBoneDocument):MotionConstraints{
 const bones:MotionBoneProfile[]=[],chains:LimbConstraint[]=[],warnings:string[]=[]
 const dBones=new Map(d.skeleton.bones.map(b=>[b.id,b])),images=new Map(d.images.map(i=>[i.id,i]))
 const parts=new Map(rig.plan?.parts.map(p=>[p.id,p])??[])
 const skin=d.skeleton.skins[0],manual=new Map<string,ReturnType<typeof guideGeometry>>()
 for(const [i,p] of rig.parts.entries()){
  const slot=d.skeleton.slots.find(s=>s.id==='slot_part_'+i)
  const att=slot?skin?.attachments[slot.id]?.['part_'+i]:undefined
  const expectedRole=p.role.replaceAll('_',' ')
  const slotSide=slot?.name===expectedRole+' left '+i?'left':slot?.name===expectedRole+' right '+i?'right':'unknown'
  // Strict slot names and original base attachment hash distinguish actual
  // generated bindings from a coincidental index. Upscale keeps base image ID
  // and swaps its hash in both the rig part and the attachment image entry.
  if(!slot||!dBones.has(slot.bone)||!att||(att.type!=='region'&&att.type!=='mesh')||images.get(att.image)?.src!==p.assetId||
    (slot.name!==expectedRole+' '+i&&slotSide==='unknown')){
   if(limbRoles.has(p.role))warnings.push(p.name+': 파츠/슬롯 결합을 확인할 수 없어 해부학 제약 미확정')
   continue
  }
  const plan=parts.get(p.id)
  const ps=plan?.role===p.role?sideOf(plan.side):'unknown'
  const side=ps!=='unknown'&&slotSide!=='unknown'&&ps!==slotSide?'unknown':ps==='unknown'?slotSide:ps
  if((plan&&plan.role!==p.role)||(ps!=='unknown'&&slotSide!=='unknown'&&ps!==slotSide)){
   if(limbRoles.has(p.role))warnings.push(p.name+': 계획과 슬롯 역할/좌우 불일치; 해부학 제약 미확정')
   continue
  }
  // User-approved merged leg guide creates two real native segments. Bind
  // only the exact source slot and actual skinned knee; never infer from names.
  if(plan?.legGuide&&isMergedLeg(p)&&side!=='unknown'){
   const guide=plan.legGuide,knee=legKneeId(i),footIndex=guide.footPart?rig.parts.findIndex(v=>v.id===guide.footPart):-1
   const end=guide.footPart?(footIndex>=0?d.skeleton.slots.find(v=>v.id==='slot_part_'+footIndex)?.bone:undefined):legAnkleId(i)
   const weights=att.type==='mesh'?new Set(att.weights?.flatMap(ws=>ws.map(w=>w.bone))??[]):new Set<string>()
   if(end&&dBones.get(knee)?.parent===slot.bone&&dBones.get(end)?.parent===knee&&weights.has(slot.bone)&&weights.has(knee)){
    bones.push({bone:slot.bone,part:p.id,role:'thigh',side},{bone:knee,part:p.id+'_knee',role:'shin',side})
    if(!guide.footPart)bones.push({bone:end,part:p.id+'_ankle',role:'foot',side})
    manual.set(slot.bone,guideGeometry(guide,rig.width,rig.height))
    continue
   }
   warnings.push(p.name+': 사용자 다리 가이드에 대응하는 실제 메쉬/뼈대를 검증하지 못했습니다.')
  }
  bones.push({bone:slot.bone,part:p.id,role:p.role,side})
 }
 // A single attachment bone must not be owned by multiple semantic parts.
 const count=new Map<string,number>()
 for(const b of bones)count.set(b.bone,(count.get(b.bone)??0)+1)
 const confirmed=bones.filter(b=>count.get(b.bone)===1)
 if(confirmed.length!==bones.length)warnings.push('여러 파츠가 같은 뼈대를 공유해 해당 해부학 역할 미확정')
 const confirmedByBone=new Map(confirmed.map(b=>[b.bone,b]))
 const inst=new OpenBoneInstance(d)
 try{
  inst.skeleton.setToSetupPose();inst.skeleton.updateWorldTransform()
  const world=new Map(inst.skeleton.bones.map(b=>[b.data.id,b]))
  for(const upper of confirmed.filter(b=>expectLower(b.role)!==undefined)){
   let parentId=dBones.get(upper.bone)?.parent,invalidAncestor=false
   const seen=new Set<string>([upper.bone])
   // A root or unknown parent is allowed (cannot infer missing torso art), but
   // a limb hanging from another confirmed limb is clear bad hierarchy.
   while(parentId&&!seen.has(parentId)){
    seen.add(parentId)
    const role=confirmedByBone.get(parentId)?.role
    if(role&&limbRoles.has(role)){invalidAncestor=true;break}
    parentId=dBones.get(parentId)?.parent
   }
   if(invalidAncestor){warnings.push(upper.part+': 상관절이 다른 사지에 연결되어 IK 미확정');continue}
   const low=confirmed.filter(b=>dBones.get(b.bone)?.parent===upper.bone&&b.role===expectLower(upper.role))
   if(low.length!==1){warnings.push(upper.part+': 직계 하관절 누락/중복 (IK 미확정)');continue}
   const middle=low[0],ends=confirmed.filter(b=>dBones.get(b.bone)?.parent===middle.bone&&expectEnd(upper.role).includes(b.role))
   if(ends.length!==1){warnings.push(upper.part+': 직계 말단 누락/중복 (IK 미확정)');continue}
   const end=ends[0]
   if(!sameSide(upper.side,middle.side,end.side)){warnings.push(upper.part+': 상·하관절/말단 좌우 충돌');continue}
   const u=world.get(upper.bone)!,m=world.get(middle.bone)!,e=world.get(end.bone)!
   if([u,m,e].some(b=>b.inherit!=='normal')||[u,m].some(b=>Math.abs(b.scaleX-b.scaleY)>1e-5||Math.abs(b.shearX)>1e-5||Math.abs(b.shearY)>1e-5)){
    warnings.push(upper.part+': 일반 상속·균일 배율 직계 체인이 아니므로 IK 미확정');continue
   }
   const guide=manual.get(upper.bone)
   if(guide&&[[u,guide.hip],[m,guide.knee],[e,guide.ankle]].some(([b,xy])=>{const v=b as Bone,p=xy as [number,number];return Math.hypot(v.worldX-p[0],v.worldY-p[1])>.5})){warnings.push(upper.part+': 실제 기본 관절 위치와 사용자 가이드가 일치하지 않아 IK 미확정');continue}
   const g=geometry(u,m,e)
   if(!Number.isFinite(g.angle)||Math.min(g.l1,g.l2)<Math.max(.25,Math.min(d.width,d.height)*.001)){warnings.push(upper.part+': 관절 간격이 너무 짧아 IK 미확정');continue}
   const kind=upper.role==='upper_arm'?'arm':'leg'
   const side=([upper.side,middle.side,end.side].find(s=>s!=='unknown')??'unknown')
   const bend=Math.abs(g.angle)<STRAIGHT||Math.abs(g.angle)>173?'ambiguous':g.angle>0?'positive':'negative'
   // Do not invalidate an authored rest pose that already exceeds the typical
   // envelope. Allow it, but not arbitrary further bend; pathological rest
   // poses remain diagnosable, not silently repaired.
   const nominal=kind==='arm'?150:145,maxFlexion=Math.min(179.9,Math.max(nominal,Math.abs(g.angle)+2))
   const chain:LimbConstraint={upper:upper.bone,middle:middle.bone,end:end.bone,kind,side,restFlexion:g.angle,bend,maxFlexion,extensionTolerance:7,maxUpperDelta:kind==='arm'?180:150,maxEndDelta:kind==='arm'?90:80}
   chains.push(chain)
   if(bend==='ambiguous')warnings.push(chainLabel(chain)+': 정면/직선·접힌 원본이라 굽힘 방향 미확정; IK 명시 방향 필요, 3D 해부 추정 아님')
   if([upper.side,middle.side,end.side].some(x=>x==='unknown'))warnings.push(chainLabel(chain)+': 일부 또는 전체 좌우 라벨 미확정')
   if(Math.abs(g.angle)>nominal)warnings.push(chainLabel(chain)+': 원본 굽힘 '+fmt(g.angle)+'°는 일반 범위를 넘음; 원본은 유지')
  }
  for(const p of confirmed.filter(b=>b.role==='leg'||b.role==='forearm'||b.role==='shin'||b.role==='hand'||b.role==='foot'||b.role==='boot'))if(!chains.some(c=>c.middle===p.bone||c.end===p.bone)){
   warnings.push(p.part+': 완전한 팔/다리 IK 체인 미확정; 자동 굽힘 제약은 제한됨')
  }
 }finally{inst.dispose()}
 return {bones:confirmed,chains,warnings:[...new Set(warnings)]}
}

/** Reject an invented/reversed hinge instead of silently executing it. Generic
 * nonlimb chains are allowed under the geometric solver with an explicit
 * warning (not represented as anatomically valid).
 */
export function validateIKAnatomy(chain:BendRequest,constraints:MotionConstraints):{limb?:LimbConstraint;warning?:string}{
 const c=constraints.chains.find(x=>x.upper===chain.upper&&x.middle===chain.middle&&x.end===chain.end)
 if(!c){
  if(constraints.bones.some(b=>limbRoles.has(b.role)&&[chain.upper,chain.middle,chain.end].includes(b.bone))||
     constraints.chains.some(x=>[x.upper,x.middle,x.end].some(id=>[chain.upper,chain.middle,chain.end].includes(id))))fail('검증된 같은쪽 팔/다리 직계 체인이 아닙니다.')
  return {warning:'해부학 역할 미확정: 기하학적 IK만 적용 (관절 안전 보증 없음)'}
 }
 if(c.bend==='ambiguous'&&chain.bend==='rest')fail(chainLabel(c)+': 굽힘 방향이 미확정입니다. positive/negative를 명시하세요.')
 if(c.bend!=='ambiguous'&&chain.bend!=='rest'&&chain.bend!==c.bend)fail(chainLabel(c)+': 원본 굽힘 방향을 뒤집을 수 없습니다.')
 return {limb:c,warning:c.bend==='ambiguous'?chainLabel(c)+': 방향은 모델 선택이며 원본에서 확정되지 않았습니다. 렌더 검수 필요':undefined}
}

function channelKey(t:{target:string;id:string;property:string}){return t.target+':'+t.id+':'+t.property}
function changedChannels(before:OpenBoneDocument,after:OpenBoneDocument,clipId:string){
 const a=before.animations.find(x=>x.id===clipId),b=after.animations.find(x=>x.id===clipId)
 if(!b||!a)throw Error('MotionAnatomy · 선택한 애니메이션 없음')
 const old=new Map(a.timelines.map(t=>[channelKey(t),JSON.stringify(t)])),next=new Map(b.timelines.map(t=>[channelKey(t),JSON.stringify(t)]))
 const changed=new Set<string>()
 for(const [k,v] of next)if(old.get(k)!==v)changed.add(k)
 for(const k of old.keys())if(!next.has(k))changed.add(k)
 return {a,b,changed}
}
function hingeViolation(angle:number,c:LimbConstraint){
 const over=Math.max(0,Math.abs(angle)-c.maxFlexion)
 if(c.bend==='ambiguous')return over
 const directed=c.bend==='positive'?angle:-angle
 return Math.max(over,-directed-c.extensionTolerance,0)
}

/** Sample actual OpenBone runtime poses after FK and/or baked IK. Reject new
 * or worsened violations; an unrelated bad track from a legacy save does not
 * stop a local hair-only edit. Samples include every bone's keyed times and
 * at least 60 Hz between them. No automatic correction of artist pixels.
 */
export function validateMotionAnatomy(before:OpenBoneDocument,after:OpenBoneDocument,clipId:string,constraints:MotionConstraints):{warnings:string[];samples:number}{
 const {a,b,changed}=changedChannels(before,after,clipId)
 if(!changed.size)return {warnings:[],samples:0}
 const guarded=new Set(constraints.bones.filter(x=>limbRoles.has(x.role)).map(x=>x.bone))
 const active=constraints.chains.filter(c=>[c.upper,c.middle,c.end].some(id=>['rotation','x','y','scaleX','scaleY'].some(prop=>changed.has('bone:'+id+':'+prop))))
 const changedRigid=[...changed].flatMap(k=>{
  const [target,id,prop]=k.split(':')
  return target==='bone'&&guarded.has(id)&&(prop==='x'||prop==='y'||prop==='scaleX'||prop==='scaleY')?[{id,prop} as {id:string;prop:'x'|'y'|'scaleX'|'scaleY'}]:[]
 })
 if(!active.length&&!changedRigid.length)return {warnings:[],samples:0}
 const base=new Map(before.skeleton.bones.map(x=>[x.id,x])),oldWorld=new OpenBoneInstance(before),newWorld=new OpenBoneInstance(after)
 const warnings:string[]=[]
 const relevant=new Set([...active.flatMap(c=>[c.upper,c.middle,c.end]),...changedRigid.map(c=>c.id)])
 // The geometry is evaluated in the upper's parent frame, so unrelated
 // texture, other-limb and root timelines do not add redundant samples.
 const knots:number[]=[]
 for(const clip of [a,b])for(const tl of clip.timelines){
  if(tl.target!=='bone'||!relevant.has(tl.id))continue
  for(let i=0;i<tl.keys.length;i++){
   const key=tl.keys[i],next=tl.keys[i+1]
   knots.push(key.time)
   // Dense, authored bezier spans may be shorter than a 60 Hz sample.
   if(next&&Array.isArray(key.curve))for(const f of [.25,.5,.75])knots.push(key.time+(next.time-key.time)*f)
  }
 }
 const times=[...new Set([...Array.from({length:Math.ceil(b.duration*60)+1},(_,i)=>Math.min(b.duration,i/60)),...knots.filter(t=>t>=0&&t<=b.duration)])].sort((x,y)=>x-y)
 try{
  const n=new Map(newWorld.skeleton.bones.map(x=>[x.data.id,x])),o=new Map(oldWorld.skeleton.bones.map(x=>[x.data.id,x]))
  const existing=new Set<string>(),newSigns=new Map<string,Set<number>>(),oldSigns=new Map<string,Set<number>>()
  const severe=(violation:number,previous:number,t:number,label:string,tol=ANGLE_EPS)=>{
   if(violation>tol&&violation>previous+tol)fail(label+' ('+t.toFixed(3)+'s, 위반 '+fmt(violation)+'; 원본 자세 유지)')
   if(violation>tol)existing.add(label+' · 기존 모션의 위반 유지 (이번 수정에서 악화 없음)')
  }
  for(const time of times){
   seekAnimation(newWorld.skeleton,b,time);seekAnimation(oldWorld.skeleton,a,Math.min(a.duration,time))
   for(const {id,prop} of changedRigid){
    const rest=base.get(id)![prop],value=n.get(id)![prop]
    // Changed rigid-channel keys are never a way to relocate a limb. Old
    // invalid keys survive only when untouched, not as a new movement budget.
    severe(Math.abs(value-rest),0,time,id+': 사지 '+prop+' 이동/스케일 변경 금지; 회전·IK 또는 몸통 이동 사용',EPS)
   }
   for(const c of active){
    const nn=n.get(c.upper)!,nm=n.get(c.middle)!,ne=n.get(c.end)!,on=o.get(c.upper)!,om=o.get(c.middle)!,oe=o.get(c.end)!
    const g=geometry(nn,nm,ne),p=geometry(on,om,oe)
    if(!Number.isFinite(g.angle)||!Number.isFinite(g.l1)||!Number.isFinite(g.l2)||Math.min(g.l1,g.l2)<.05)fail(chainLabel(c)+': 관절 길이가 붕괴했습니다.')
    severe(hingeViolation(g.angle,c),changed.has('bone:'+c.middle+':rotation')?0:hingeViolation(p.angle,c),time,chainLabel(c)+': 굽힘/과신전 범위 초과')
    severe(Math.abs(delta(nn.rotation,base.get(c.upper)!.rotation))-c.maxUpperDelta,Math.abs(delta(on.rotation,base.get(c.upper)!.rotation))-c.maxUpperDelta,time,chainLabel(c)+': 상관절 회전 범위 초과')
    severe(Math.abs(delta(ne.rotation,base.get(c.end)!.rotation))-c.maxEndDelta,Math.abs(delta(oe.rotation,base.get(c.end)!.rotation))-c.maxEndDelta,time,chainLabel(c)+': 손목/발목 상대 회전 범위 초과')
    if(c.bend==='ambiguous'){
     if(!newSigns.has(c.middle))newSigns.set(c.middle,new Set())
     if(!oldSigns.has(c.middle))oldSigns.set(c.middle,new Set())
     if(Math.abs(g.angle)>c.extensionTolerance&&Math.abs(g.angle)<173)newSigns.get(c.middle)!.add(Math.sign(g.angle))
     if(Math.abs(p.angle)>c.extensionTolerance&&Math.abs(p.angle)<173)oldSigns.get(c.middle)!.add(Math.sign(p.angle))
    }
   }
  }
  for(const c of active.filter(x=>x.bend==='ambiguous')){
   if(newSigns.get(c.middle)!.size>1&&oldSigns.get(c.middle)!.size<=1)fail(chainLabel(c)+': 한 클립에서 굽힘 방향이 반전됩니다. 방향을 명시하고 동일하게 유지하세요.')
   warnings.push(chainLabel(c)+': 투영 자세에서 굽힘 방향 미확정; 실제 방향은 렌더 검수 필요')
  }
  warnings.push(...existing)
 }finally{oldWorld.dispose();newWorld.dispose()}
 return {warnings:[...new Set(warnings)],samples:times.length}
}
