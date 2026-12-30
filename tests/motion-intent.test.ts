import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import type {OpenBoneDocument} from '@openbone/core'
import {createRig,type RigPartInput} from '../apps/server/openbone'
import {createRigClip} from '../packages/rig-clips'
import {bakeMotionIK,motionAnatomy,type MotionIK} from '../packages/motion-plan'
import {deriveMotionIntent,inspectMotionIntent,partialMotionReason,type MotionIntentPart} from '../packages/motion-intent'

async function fixture(){
 const make=async(id:string,role:RigPartInput['role'],parentId:string|null,side:RigPartInput['side'],box:RigPartInput['box'],pivot:[number,number],zOrder:number)=>{
  const png=await sharp({create:{width:box.width,height:box.height,channels:4,background:{r:50+zOrder*5,g:100,b:150,alpha:1}}}).png().toBuffer()
  return {id,name:id,role,parentId,side,box,pivot,zOrder,asset:{id:createHash('sha256').update(png).digest('hex')+'.png',width:box.width,height:box.height},png}
 }
 const parts=await Promise.all([
  make('hips','hips',null,'center',{x:42,y:42,width:16,height:19},[.5,.48],0),
  make('torso','torso','hips','center',{x:39,y:20,width:22,height:27},[.5,.48],1),
  make('thighL','thigh','hips','left',{x:35,y:52,width:12,height:24},[.4,.54],2),
  make('shinL','shin','thighL','left',{x:32,y:72,width:12,height:22},[.36,.74],3),
  make('footL','foot','shinL','left',{x:27,y:91,width:14,height:7},[.36,.92],4),
  make('thighR','thigh','hips','right',{x:53,y:52,width:12,height:24},[.6,.54],5),
  make('shinR','shin','thighR','right',{x:56,y:72,width:12,height:22},[.64,.74],6),
  make('footR','foot','shinR','right',{x:59,y:91,width:14,height:7},[.64,.92],7),
  make('upperL','upper_arm','torso','left',{x:25,y:28,width:16,height:13},[.40,.30],8),
  make('foreL','forearm','upperL','left',{x:9,y:37,width:20,height:10},[.27,.39],9),
  make('handL','hand','foreL','left',{x:3,y:40,width:9,height:10},[.11,.44],10),
  make('upperR','upper_arm','torso','right',{x:59,y:28,width:16,height:13},[.60,.30],11),
  make('foreR','forearm','upperR','right',{x:71,y:37,width:20,height:10},[.73,.39],12),
  make('handR','hand','foreR','right',{x:88,y:40,width:9,height:10},[.89,.44],13),
 ])
 const r=await createRig({width:100,height:100,parts,motion:{idleDuration:6,sway:0,blink:false,reaction:true}})
 const ids=parts.map(a=>a.asset.id),custom=createRigClip(r.document,ids,'test',2,'wd_action_intent')
 const anatomy:MotionIntentPart[]=parts.map(a=>({...a,bone:r.manifest.roles.find(x=>x.part===a.id)!.bone}))
 return {document:custom.document,clip:custom.id,anatomy,ids}
}
const f=await fixture()
const derive=(prompt:string,anatomy=f.anatomy)=>deriveMotionIntent(prompt,2,anatomy,f.document)
function rotation(d:OpenBoneDocument,clipId:string,bone:string,delta:readonly [number,number][]){
 const clip=d.animations.find(a=>a.id===clipId)!,base=d.skeleton.bones.find(b=>b.id===bone)!.rotation
 clip.timelines.push({target:'bone',id:bone,property:'rotation',keys:delta.map(([time,r])=>({time,value:base+r,curve:'linear'}))})
}
function worldShift(d:OpenBoneDocument,clipId:string,bone:string,delta:readonly [number,number][]){
 const clip=d.animations.find(a=>a.id===clipId)!,base=d.skeleton.bones.find(b=>b.id===bone)!.y
 clip.timelines.push({target:'bone',id:bone,property:'y',keys:delta.map(([time,r])=>({time,value:base+r,curve:'linear'}))})
}
test('intent handles Korean and English action phases, negation, combinations and side conventions',()=>{
 const walking=derive('제자리에서 두 걸음 걷고 원래 자세로 돌아와')
 assert.equal(walking.kind,'walk')
 assert.deepEqual(walking.repetitions,{unit:'steps',count:2})
 assert.equal(walking.chains.filter(c=>c.kind==='leg').length,2)
 assert(walking.phases.some(p=>p.label.includes('contact')))
 assert.equal(derive('3 step walk in place').kind,'walk')
 assert.deepEqual(derive('화면상 왼팔로 두 번 손을 흔들어').sideBasis,'screen')
 assert.equal(derive('화면상 왼팔로 두 번 손을 흔들어').side,'left')
 assert.equal(derive('화면 기준 오른쪽 팔을 흔들어').side,'right')
 assert.equal(derive('Wave the screen-left hand twice').side,'left')
 const physical=derive('왼손으로 좌우로 두 번 흔들어')
 assert.equal(physical.side,'left')
 assert.equal(physical.sideBasis,'physical')
 assert(physical.warnings.some(x=>x.includes('자동 인증')))
 assert.equal(derive('손을 좌우로 흔들어').side,'unspecified')
 assert.equal(derive('손을 화면 왼쪽으로 흔들어').side,'unspecified')
 assert.equal(derive('두 팔을 올려 만세').side,'both')
 const sitting=derive('앉고 1초 유지한 뒤 다시 일어서')
 assert.equal(sitting.kind,'sit')
 assert.equal(sitting.holdSeconds,1)
 assert.equal(derive('stand up from crouched pose').kind,'stand')
 assert.equal(derive('Stand up').kind,'stand')
 assert.equal(derive('Stand up from a seated pose').kind,'stand')
 assert.equal(derive('앉아 있던 상태에서 일어나기').kind,'stand')
 assert.equal(derive('앉고 자세를 1초간 유지').kind,'sit')
 assert.equal(derive('앉고 1초간 유지').holdSeconds,1)
 assert.equal(derive('앉은 자세를 1초간 유지').kind,'free') // already seated; do not invent a transition
 assert.equal(derive('stay seated').kind,'free')
 assert.equal(derive('walk without moving feet').kind,'free')
 assert.equal(derive('앉지 말고 걸어').kind,'free')
 assert.equal(derive('don’t wave, just walk').kind,'free')
 assert.equal(derive('walk and wave').kind,'free')
 assert.equal(derive('앞머리만 살랑이게').kind,'hair')
 assert.equal(derive('앞머리 색상 바꿔줘').kind,'free')
 assert.equal(derive('인사해').kind,'free') // greeting could be a bow
 assert.equal(derive('숨쉬는 Idle').kind,'idle')
})
test('actual chain evidence rejects contradictions, partial anatomy warns without claiming success',()=>{
 const mislabeled=f.anatomy.map(a=>a.id==='shinL'?{...a,side:'right'}:a)
 const i=derive('walk',mislabeled)
 assert.equal(i.chains.filter(c=>c.kind==='leg').length,1)
 assert(i.warnings.some(x=>x.includes('두 다리')))
 const q=inspectMotionIntent(i,f.document,f.document,f.clip)
 assert.equal(q.status,'warn');assert.deepEqual(q.blocking,[])
 const missing=derive('wave screen-left hand',[])
 assert.equal(inspectMotionIntent(missing,f.document,f.document,f.clip).status,'warn')
 const free=inspectMotionIntent(derive('살짝 미소'),f.document,f.document,f.clip)
 assert.equal(free.status,'unavailable');assert.deepEqual(free.blocking,[])
})
test('walking QA detects root-only and static motions; real baked alternating foot targets pass',()=>{
 const i=derive('제자리에서 두 걸음 걷기'),base=f.document
 const root=base.skeleton.bones.find(b=>!b.parent)!.id,onlyRoot=structuredClone(base)
 worldShift(onlyRoot,f.clip,root,[[0,0],[.5,4],[1,-2],[1.5,4],[2,0]])
 const fail=inspectMotionIntent(i,base,onlyRoot,f.clip)
 assert.equal(fail.status,'warn');assert(fail.blocking.length>0)
 const legs=i.chains.filter(c=>c.kind==='leg'),positions=new Map(motionAnatomy(base).map(v=>[v.id,v.artboard])),chains:MotionIK[]=legs.map(c=>{
  const [x,y]=positions.get(c.end)!,s=c.side==='left'?.5:1.5
  const t=[0,.25,.5,.75,1,1.25,1.5,1.75,2].map(time=>({time,x,y:y-(time===s?7:0),planted:time!==s}))
  return {upper:c.upper,middle:c.middle,end:c.end,bend:'rest',targets:t}
 })
 const baked=bakeMotionIK(base,f.clip,chains)
 const success=inspectMotionIntent(i,base,baked.document,f.clip,{ik:chains})
 assert.equal(success.status,'pass',JSON.stringify(success))
 assert.equal(success.metrics.estimatedSteps,2);assert(success.metrics.leftLiftPx>4&&success.metrics.rightLiftPx>4)
 assert.deepEqual(success.blocking,[])
})
test('sit QA requires pelvis height change and knee flexion with stable foot contact',()=>{
 const i=derive('앉았다가 다시 일어나기'),base=f.document,lowered=structuredClone(base)
 const root=base.skeleton.bones.find(b=>!b.parent)!.id
 worldShift(lowered,f.clip,root,[[0,0],[.5,-7],[1.5,-7],[2,0]])
 const positions=new Map(motionAnatomy(base).map(v=>[v.id,v.artboard]))
 const chains:MotionIK[]=i.chains.filter(c=>c.kind==='leg').map(c=>{
  const [x,y]=positions.get(c.end)!
  return {upper:c.upper,middle:c.middle,end:c.end,bend:'rest',targets:[{time:0,x,y,planted:true},{time:2,x,y,planted:true}]}
 })
 const baked=bakeMotionIK(lowered,f.clip,chains)
 const q=inspectMotionIntent(i,base,baked.document,f.clip,{ik:chains})
 assert.equal(q.status,'pass',JSON.stringify(q))
 assert(q.metrics.pelvisTravelRelativeFeetPx>5)
 assert(q.metrics.kneeFlexChangeDeg>12)
 assert.deepEqual(inspectMotionIntent(i,base,base,f.clip).blocking.length,1)
})
test('wave QA identifies opposite actual screen arm without rejecting unresolved physical side',()=>{
 const base=f.document,i=derive('화면 기준 왼쪽 손으로 두 번 흔들어'),right=i.chains.find(c=>c.kind==='arm'&&c.side==='right')!,left=i.chains.find(c=>c.kind==='arm'&&c.side==='left')!
 function waving(chain:typeof right){
  const d=structuredClone(base)
  // Raising the outward upper arm toward y-up; keep return and oscillate wrist.
  rotation(d,f.clip,chain.upper,[[0,0],[.3,chain.side==='right'?60:-60],[1.65,chain.side==='right'?60:-60],[2,0]])
  rotation(d,f.clip,chain.end,[[0,0],[.3,0],[.5,18],[.7,-18],[.9,18],[1.1,-18],[1.35,0],[2,0]])
  return d
 }
 const wrong=inspectMotionIntent(i,base,waving(right),f.clip)
 assert.equal(wrong.status,'warn',JSON.stringify(wrong))
 assert(wrong.blocking.some(w=>w.includes('반대 팔')),JSON.stringify(wrong))
 const okay=inspectMotionIntent(i,base,waving(left),f.clip)
 assert.equal(okay.status,'pass',JSON.stringify(okay));assert.deepEqual(okay.blocking,[])
 const unconfirmed=inspectMotionIntent(derive('왼손으로 두 번 흔들어'),base,waving(right),f.clip)
 assert.equal(unconfirmed.status,'warn');assert.deepEqual(unconfirmed.blocking,[])
})

test('known missing whole-body chains stop planning without opt-in',()=>{
 const missing=derive('제자리에서 두 걸음 걷기',[])
 assert(partialMotionReason(missing)?.includes('허벅지'))
 assert(partialMotionReason(derive('화면 왼쪽 손을 흔들어',[]))?.includes('상완'))
 assert.equal(partialMotionReason(derive('살짝 미소',[])),undefined)
 assert.equal(partialMotionReason(derive('제자리에서 두 걸음 걷기')),undefined)
})
