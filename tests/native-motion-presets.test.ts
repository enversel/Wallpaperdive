import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {OpenBoneInstance} from '@openbone/runtime'
import {facialBrowserFixture} from './facial-browser-fixture'
import {createNativePreset} from '../apps/server/rig-edit'
import {addMotionVariant} from '../apps/server/motion-variants'
import {validateRigDocument} from '../packages/openbone-contract'
import {rigHalfOcclusion} from '../packages/half-occlusion-renderer'
import {autoBlinkClip,mainRigLayer} from '../packages/auto-blink'
import {createRigClip,deleteRigClip,enableRigReact} from '../packages/rig-clips'
import {type BoneRig} from '../packages/schema'

test('one-click blink and Idle use existing closed lash at independent exact periods, preserve React and custom clips',async()=>{
 const f=await facialBrowserFixture(true,false,true,true,true)
 const rig=f.project.layers[0].boneRig!,d=validateRigDocument(rig.document,rig.assetIds),lash=rig.parts.findIndex(p=>p.name==='eyelash'),slot='slot_part_'+lash
 const {width:w,height:h}=rig.parts[lash].box
 const closed=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><path d="M1 11 Q14 20 27 11 M49 11 Q62 20 75 11" fill="none" stroke="#302030" stroke-width="3"/></svg>')).png().toBuffer()
 const id=createHash('sha256').update(closed).digest('hex')+'.png'
 const pngs=new Map(Object.entries(f.files).map(([k,v])=>[k,Buffer.from(v,'base64')]))
 pngs.set(id,closed)
 const assetIds=[...rig.assetIds,id],hair='slot_part_'+rig.parts.findIndex(p=>p.id==='hair')
 const base=addMotionVariant(d,slot,'closed_lash',{id,width:w,height:h}),doc=validateRigDocument({...base,wdHalfOcclusion:[{target:slot,sources:[hair]}]},assetIds)
 const updated={...rig,assetIds,document:doc as unknown as Record<string,unknown>}
 const b=await createNativePreset(updated,'blink',3.5,pngs)
 assert.equal(autoBlinkClip(b.document)?.duration,3.5)
 assert.equal(b.qa.eye!.metrics.groups,1)
 assert.deepEqual(b.qa.eye!.blocking,[])
 assert(!b.warnings.some(v=>v.includes('소재가 없어')))
 const oldReact=doc.animations.find(v=>v.name==='React')
 assert.deepEqual(b.document.animations.find(v=>v.name==='React'),oldReact)
 const nextRig:BoneRig={...updated,document:b.document as unknown as Record<string,unknown>}
 const i=await createNativePreset(nextRig,'idle',9,pngs)
 assert.equal(i.document.animations.find(v=>v.name==='Idle')?.duration,9)
 assert.deepEqual(autoBlinkClip(i.document),autoBlinkClip(b.document));assert.deepEqual(rigHalfOcclusion(i.document),[{target:slot,sources:[hair]}])
 assert.deepEqual(i.document.animations.find(v=>v.name==='React'),oldReact)
 assert(i.qa.puppet!.maxDisplacement>0)
 assert(i.qa.puppet!.parts.includes('torso'))
 assert(i.qa.puppet!.parts.includes('hair'))
 assert(i.qa.puppet!.parts.includes('backhair'))
 assert(i.qa.puppet!.parts.includes('sidehair'))
 const idle=i.document.animations.find(v=>v.name==='Idle')!
 assert(idle.timelines.some(t=>t.target==='bone'&&t.property==='rotation'))
 assert(idle.timelines.some(t=>t.target==='deform'))
 const instance=new OpenBoneInstance(i.document)
 try{
  instance.useStateMachine('Character')
  let time=0
  for(const t of [.5,1.75,2.15,5.25,5.65,8.75,9.15,12.25,12.65]){
   // advance exact seconds in small steps, as the Wallpaper Engine host
   while(t-time>1e-9){const dt=Math.min(1/120,t-time);instance.advance(dt);time+=dt}
   const expect=[1.75,5.25,8.75,12.25].includes(t)
   assert.equal(instance.skeleton.slotById_(slot)!.attachmentName==='closed_lash',expect,'blink at '+t)
   assert(Object.values(instance.stateMachine!.activeStates).every(s=>s==='Idle'||s==='Hover'))
  }
 }finally{instance.dispose()}
 const custom=createRigClip(i.document,assetIds,'Custom motion',3)
 assert(mainRigLayer(custom.document).states.some(s=>s.animation===custom.id))
 const withReact=enableRigReact(custom.document,assetIds)
 assert.deepEqual(autoBlinkClip(withReact),autoBlinkClip(i.document))
 assert.deepEqual(autoBlinkClip(deleteRigClip(withReact,assetIds,custom.id)),autoBlinkClip(i.document))
})

test('native preset invalid period or missing eye geometry fails before modifying the rig',async()=>{
 const f=await facialBrowserFixture(true,true),rig=f.project.layers[0].boneRig!,pngs=new Map(Object.entries(f.files).map(([k,v])=>[k,Buffer.from(v,'base64')]))
 const before=JSON.stringify(rig)
 await assert.rejects(createNativePreset(rig,'blink',1,pngs),/2~6/)
 await assert.rejects(createNativePreset(rig,'blink',3,pngs),/요건/)
 assert.equal(JSON.stringify(rig),before)
})

test('React timed expression anchors and partial malformed/unsupported rows retain valid independent body/face command',async()=>{
 const {parsePartialRigEditAnswer,reconcilePartialBonePlans,timedReactSteps}=await import('../apps/server/rig-edit')
 const f=await facialBrowserFixture(false,false,true),rig=f.project.layers[0].boneRig!,d=validateRigDocument(rig.document,rig.assetIds)
 const react=d.animations.find(a=>a.name==='React')!,brow=d.skeleton.slots.find(s=>s.name.startsWith('brow'))!,bone=d.skeleton.bones.find(b=>b.id===brow.bone)!
 const input='Reaction 모션 생성 (3초)\n0.4초 : 다리 간격 벌림, 놀란 표정\n1.4초 : 화난 표정\n2.4초 : 복귀'
 assert.deepEqual(timedReactSteps(input,3).map(v=>v.time),[.4,1.4,2.4])
 assert.throws(()=>timedReactSteps(input,2),/시간 순서/)
 const valid={op:'setKeys',animation:react.id,bone:bone.id,property:'y',keys:[{time:0,value:bone.y+2,curve:'linear'},{time:react.duration,value:bone.y,curve:'linear'}]}
 const unknown={...valid,bone:'invented_bone'},bad={...valid,property:'script'}
 const recovered=parsePartialRigEditAnswer(JSON.stringify({ops:[bad,unknown,valid],summary:'부분 동작'}))
 assert.equal(recovered.proposal.ops.length,2)
 assert(recovered.warnings.length)
 const result=reconcilePartialBonePlans(rig,recovered.proposal,react.id)
 assert.deepEqual(result.proposal.ops.map(o=>o.bone),[bone.id])
 assert(result.warnings.some(w=>w.includes('invented_bone')))
 assert.throws(()=>parsePartialRigEditAnswer(JSON.stringify({ops:[valid],executeScript:'evil'})))
})

test('changing Idle duration migrates pre-existing native eye key seconds unchanged',async()=>{
 const {deriveFacialIntent}=await import('../packages/facial-intent')
 const {deriveMotionConstraints}=await import('../packages/motion-anatomy')
 const {softContext,compileSoft}=await import('../apps/server/puppet-motion')
 const {localBlinkProposal}=await import('../apps/server/rig-edit')
 const {eyeTrackIds,isBlinkTrack}=await import('../packages/auto-blink')
 const f=await facialBrowserFixture(true,false,true,true),rig=f.project.layers[0].boneRig!,d=validateRigDocument(rig.document,rig.assetIds),clip=d.animations.find(a=>a.name==='Idle')!
 const c=deriveMotionConstraints(rig,d),anatomy=rig.parts.map((p,i)=>{const v=c.bones.find(v=>v.part===p.id),s=d.skeleton.slots.find(s=>s.id==='slot_part_'+i)!;return {...p,side:v?.side,verified:!!v,slot:s.id,bone:s.bone}})
 const pngs=new Map(Object.entries(f.files).map(([k,v])=>[k,Buffer.from(v,'base64')]))
 const prompt='3초마다 눈 깜빡이기',face=deriveFacialIntent(prompt,6,anatomy,d,false,'idle'),soft=await softContext(rig,d,anatomy,pngs,face,prompt,true,true)
 const proposal=localBlinkProposal(prompt,6,soft,false)!
 const saved=compileSoft(rig,d,clip.id,soft,proposal).document
 const old=saved.animations.find(a=>a.id===clip.id)!,oldEye=old.timelines.filter(t=>isBlinkTrack(t,eyeTrackIds(saved)))
 const changed=await createNativePreset({...rig,document:saved as unknown as Record<string,unknown>},'idle',11,pngs)
 assert.equal(autoBlinkClip(changed.document)?.duration,6)
 assert.deepEqual(autoBlinkClip(changed.document)?.timelines,oldEye)
 assert.equal(changed.document.animations.find(a=>a.id===clip.id)?.duration,11)
 assert.equal(changed.document.animations.find(a=>a.id===clip.id)?.timelines.filter(t=>isBlinkTrack(t,eyeTrackIds(saved))).length,0)
})

test('unusable timed React plan may approximate only verified requested eyebrow cues',async()=>{
 const {localTimedBrowFallback,timedReactSteps,applyRigProposal}=await import('../apps/server/rig-edit')
 const {deriveMotionConstraints}=await import('../packages/motion-anatomy')
 const {resizeRigClip}=await import('../packages/rig-clips')
 const f=await facialBrowserFixture(false,false,true),rig=f.project.layers[0].boneRig!,before=validateRigDocument(rig.document,rig.assetIds),id=before.animations.find(v=>v.name==='React')!.id
 const d=resizeRigClip(before,rig.assetIds,id,3),c=deriveMotionConstraints(rig,d),anatomy=rig.parts.map((p,i)=>{const s=d.skeleton.slots.find(s=>s.id==='slot_part_'+i)!,b=c.bones.find(v=>v.part===p.id);return {...p,slot:s.id,bone:s.bone,side:b?.side,verified:!!b}})
 const steps=timedReactSteps('0.4초 : 놀란 표정\n1.4초 : 화난 표정\n2.4초 : 복귀',3)
 const plan=localTimedBrowFallback(d,id,steps,anatomy)!
 assert(plan.ops.length>0)
 assert(plan.ops.every(o=>o.bone===anatomy.find(p=>p.role==='brow')!.bone))
 const result=applyRigProposal({...rig,document:d as unknown as Record<string,unknown>},plan,id)
 assert.deepEqual(result.animations.filter(a=>a.id!==id),d.animations.filter(a=>a.id!==id))
 assert(result.animations.find(a=>a.id===id)!.timelines.some(t=>t.id===anatomy.find(p=>p.role==='brow')!.bone&&t.keys.some(k=>k.time===.4)&&t.keys.some(k=>k.time===1.4)&&t.keys.some(k=>k.time===2.4)))
})
