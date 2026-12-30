import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import type {OpenBoneDocument} from '@openbone/core'
import {createRig,type RigPartInput} from '../apps/server/openbone.ts'
import {createRigClip} from '../packages/rig-clips.ts'
import {deriveMotionConstraints,validateIKAnatomy,validateMotionAnatomy,type LimbConstraint} from '../packages/motion-anatomy.ts'
import {bakeMotionIK,motionAnatomy,type MotionIK} from '../packages/motion-plan.ts'
import type {BoneRig} from '../packages/schema.ts'
import {validateRigDocument} from '../packages/openbone-contract.ts'

type XY=[number,number]
const width=200,height=200
const makeFixture=async(straight=false)=>{
 const parts:RigPartInput[]=[]
 async function part(name:string,role:RigPartInput['role'],parentId:string|null,pivot:XY,to:XY,side:RigPartInput['side']){
  const left=Math.max(0,Math.floor(Math.min(pivot[0],to[0])-4)),top=Math.max(0,Math.floor(Math.min(pivot[1],to[1])-4)),right=Math.min(width,Math.ceil(Math.max(pivot[0],to[0])+4)),bottom=Math.min(height,Math.ceil(Math.max(pivot[1],to[1])+4))
  const box={x:left,y:top,width:right-left,height:bottom-top}
  const zOrder=parts.length
  const png=await sharp({create:{width:box.width,height:box.height,channels:4,background:{r:(zOrder*23+63)%256,g:(zOrder*35+49)%256,b:140,alpha:1}}}).png().toBuffer()
  parts.push({id:name,name,role,parentId,side,box,zOrder,pivot:[pivot[0]/width,pivot[1]/height],asset:{id:createHash('sha256').update(png).digest('hex')+'.png',width:box.width,height:box.height},png})
 }
 await part('torso','torso',null,[100,65],[100,104],'center')
 await part('hips','hips','torso',[100,103],[100,113],'center')
 await part('hair','front_hair','torso',[100,30],[100,42],'center')
 for(const side of ['left','right'] as const){
  const reflect=(p:XY):XY=>side==='left'?p:[width-p[0],p[1]]
  const n=(x:string)=>side+'_'+x
  const sh=reflect([70,55]),el=reflect([40,80]),ha=reflect([20,120])
  await part(n('arm'),'upper_arm','torso',sh,el,side)
  await part(n('elbow'),'forearm',n('arm'),el,ha,side)
  await part(n('hand'),'hand',n('elbow'),ha,reflect([17,130]),side)
  const hip=reflect([88,107]),knee=reflect([straight?88:77,139]),foot=reflect([88,178])
  await part(n('thigh'),'thigh','hips',hip,knee,side)
  await part(n('knee'),'shin',n('thigh'),knee,foot,side)
  await part(n('foot'),'foot',n('knee'),foot,reflect([74,183]),side)
 }
 const r=await createRig({width,height,parts,motion:{idleDuration:6,sway:0,blink:false,reaction:false}})
 const assetIds=parts.map(x=>x.asset.id)
 const custom=createRigClip(r.document,assetIds,'test',2,'wd_action_anatomy')
 const rig:BoneRig={engine:'openbone',engineVersion:'0.6.0',width,height,assetIds,document:custom.document as unknown as Record<string,unknown>,enabled:true,stateMachine:r.manifest.stateMachine,parts:parts.map(p=>({id:p.id,name:p.name,role:p.role,assetId:p.asset.id,box:p.box,restored:0}))}
 const constraints=deriveMotionConstraints(rig,custom.document)
 return {d:custom.document,clip:custom.id,rig,constraints}
}
const ready=makeFixture()
function clip(d:OpenBoneDocument,id:string){return d.animations.find(a=>a.id===id)!}
function addKey(d:OpenBoneDocument,id:string,bone:string,property:'rotation'|'x'|'y'|'scaleX'|'scaleY',value:number,mid=1){
 const b=d.skeleton.bones.find(b=>b.id===bone)!,base=b[property]
 clip(d,id).timelines.push({target:'bone',id:bone,property,keys:[{time:0,value:base,curve:'linear'},{time:mid,value,curve:'linear'},{time:2,value:base,curve:'linear'}]})
}
function bendSign(c:LimbConstraint){assert.notEqual(c.bend,'ambiguous');return c.bend==='positive'?1:-1}
test('actual STR slot/asset binding finds mirrored limb chains and never synthesizes missing joints',async()=>{
 const f=await ready,c=f.constraints
 assert.equal(c.chains.length,4,JSON.stringify(c))
 for(const kind of ['arm','leg']){
  const l=c.chains.find(x=>x.kind===kind&&x.side==='left')!,r=c.chains.find(x=>x.kind===kind&&x.side==='right')!
  assert(l&&r);assert.notEqual(l.bend,r.bend);assert(Math.abs(l.restFlexion+r.restFlexion)<.001)
  assert.throws(()=>validateIKAnatomy({...l,bend:l.bend==='positive'?'negative':'positive'},c),/굽힘 방향/)
  assert.throws(()=>validateIKAnatomy({...l,end:r.end,bend:'rest'},c),/직계 체인/)
 }
 const wrong=structuredClone(f.rig);wrong.parts.find(x=>x.id==='left_arm')!.assetId=wrong.parts.find(x=>x.id==='right_arm')!.assetId
 const bad=deriveMotionConstraints(wrong,f.d)
 assert(!bad.chains.some(x=>x.side==='left'&&x.kind==='arm'));assert(bad.warnings.some(w=>w.includes('결합')))
 assert.throws(()=>validateIKAnatomy({...c.chains.find(x=>x.side==='left'&&x.kind==='arm')!,bend:'rest'},bad),/직계 체인/)
})
test('anatomical IK clamps close target and reports true residual; clipped knee/arm cannot fold through 180°',async()=>{
 const f=await ready,c=f.constraints.chains.find(x=>x.kind==='arm'&&x.side==='left')!
 const anatomy=motionAnatomy(f.d),u=anatomy.find(x=>x.id===c.upper)!.artboard,e=anatomy.find(x=>x.id===c.end)!.artboard
 const chain:MotionIK={upper:c.upper,middle:c.middle,end:c.end,bend:'rest',targets:[{time:0,x:e[0],y:e[1],planted:false},{time:1,x:u[0]-1,y:u[1]+1,planted:false},{time:2,x:e[0],y:e[1],planted:false}]}
 const r=bakeMotionIK(f.d,f.clip,[chain],f.constraints)
 assert(r.reports[0].anatomicalClamped!>0,JSON.stringify(r.reports))
 assert(r.reports[0].clamped>=r.reports[0].anatomicalClamped!)
 assert(r.reports[0].maxError>1)
 assert(validateMotionAnatomy(f.d,r.document,f.clip,f.constraints).samples>=121)
 validateRigDocument(r.document,f.rig.assetIds)
})
test('foot stays planted under modest root translation with actual constrained native IK',async()=>{
 const f=await ready,c=f.constraints.chains.find(x=>x.kind==='leg'&&x.side==='right')!
 const d=structuredClone(f.d),root=d.skeleton.bones.find(b=>!b.parent)!,a=motionAnatomy(d).find(x=>x.id===c.end)!.artboard
 addKey(d,f.clip,root.id,'x',root.x+2)
 const request:MotionIK={upper:c.upper,middle:c.middle,end:c.end,bend:'rest',targets:[{time:0,x:a[0],y:a[1],planted:true},{time:2,x:a[0],y:a[1],planted:true}]}
 const r=bakeMotionIK(d,f.clip,[request],f.constraints)
 assert.equal(r.reports[0].anatomicalClamped,0)
 assert(r.reports[0].maxPlantError<.3,JSON.stringify(r.reports));assert(r.reports[0].maxPlantAngleError<.3)
 validateMotionAnatomy(f.d,r.document,f.clip,f.constraints)
})
test('FK sampling rejects wrong hinge direction, excessive flex and independent limb translations/scale, but permits root movement',async()=>{
 const f=await ready
 for(const c of f.constraints.chains){
  const base=f.d.skeleton.bones.find(b=>b.id===c.middle)!.rotation,s=bendSign(c)
  const hyper=structuredClone(f.d);addKey(hyper,f.clip,c.middle,'rotation',base-c.restFlexion-s*30)
  assert.throws(()=>validateMotionAnatomy(f.d,hyper,f.clip,f.constraints),/굽힘\/과신전/)
  const flex=structuredClone(f.d);addKey(flex,f.clip,c.middle,'rotation',base-c.restFlexion+s*(c.maxFlexion+12))
  assert.throws(()=>validateMotionAnatomy(f.d,flex,f.clip,f.constraints),/굽힘\/과신전/)
  const moved=structuredClone(f.d);addKey(moved,f.clip,c.middle,'x',moved.skeleton.bones.find(b=>b.id===c.middle)!.x+3)
  assert.throws(()=>validateMotionAnatomy(f.d,moved,f.clip,f.constraints),/사지 x/)
  const stretched=structuredClone(f.d);addKey(stretched,f.clip,c.upper,'scaleX',1.15)
  assert.throws(()=>validateMotionAnatomy(f.d,stretched,f.clip,f.constraints),/사지 scaleX/)
 }
 const d=structuredClone(f.d),root=d.skeleton.bones.find(b=>!b.parent)!
 addKey(d,f.clip,root.id,'y',root.y+3)
 assert.equal(validateMotionAnatomy(f.d,d,f.clip,f.constraints).samples,0)
})
test('legacy invalid same clip remains editable for unrelated hair without rewriting limb tracks',async()=>{
 const f=await ready,c=f.constraints.chains[0],old=structuredClone(f.d),base=f.d.skeleton.bones.find(b=>b.id===c.middle)!.rotation
 addKey(old,f.clip,c.middle,'rotation',base-c.restFlexion-bendSign(c)*40)
 const next=structuredClone(old),hair=f.constraints.bones.find(b=>b.role==='front_hair')!.bone
 addKey(next,f.clip,hair,'rotation',next.skeleton.bones.find(b=>b.id===hair)!.rotation+8)
 assert.equal(validateMotionAnatomy(old,next,f.clip,f.constraints).samples,0)
 const worsened=structuredClone(old),tl=clip(worsened,f.clip).timelines.find(t=>t.target==='bone'&&t.id===c.middle&&t.property==='rotation')!
 if(tl.target==='bone'&&typeof tl.keys[1].value==='number')tl.keys[1].value-=bendSign(c)*10
 assert.throws(()=>validateMotionAnatomy(old,worsened,f.clip,f.constraints),/굽힘\/과신전/)
})
test('straight-on projected legs require explicit bend direction; direction flips rejected',async()=>{
 const f=await makeFixture(true),c=f.constraints.chains.find(x=>x.kind==='leg'&&x.side==='left')!
 assert.equal(c.bend,'ambiguous')
 assert.throws(()=>validateIKAnatomy({...c,bend:'rest'},f.constraints),/방향이 미확정/)
 assert(validateIKAnatomy({...c,bend:'negative'},f.constraints).warning)
 const d=structuredClone(f.d),base=d.skeleton.bones.find(b=>b.id===c.middle)!.rotation
 clip(d,f.clip).timelines.push({target:'bone',id:c.middle,property:'rotation',keys:[{time:0,value:base,curve:'linear'},{time:.5,value:base+30,curve:'linear'},{time:1.5,value:base-30,curve:'linear'},{time:2,value:base,curve:'linear'}]})
 assert.throws(()=>validateMotionAnatomy(f.d,d,f.clip,f.constraints),/방향이 반전/)
})
test('runtime interpolation between safe keyed values is checked rather than inspecting keys only',async()=>{
 const f=await ready,d=structuredClone(f.d),c=f.constraints.chains.find(x=>x.kind==='arm'&&x.side==='left')!,base=d.skeleton.bones.find(b=>b.id===c.middle)!.rotation,s=bendSign(c)
 // Key values themselves are safe; a custom easing sends the actual pose
 // beyond the envelope in between. The validator samples runtime geometry.
 const bend=Math.min(45,(c.maxFlexion-Math.abs(c.restFlexion))*.4)
 clip(d,f.clip).timelines.push({target:'bone',id:c.middle,property:'rotation',keys:[{time:0,value:base,curve:[.2,7,.8,7]},{time:1,value:base+s*bend,curve:'linear'},{time:2,value:base,curve:'linear'}]})
 assert.throws(()=>validateMotionAnatomy(f.d,d,f.clip,f.constraints),/굽힘\/과신전/)
})
