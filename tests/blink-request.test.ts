import assert from 'node:assert/strict'
import {test} from 'node:test'
import {simpleBlinkRequest,blinkKeys} from '../packages/blink-request.ts'
import {directBlinkPlan,keepFacialMotionTogether} from '../apps/server/dive-agent.ts'
import {localBlinkProposal} from '../apps/server/rig-edit.ts'
import {validateSoftRequests} from '../apps/server/puppet-motion.ts'
import {facialBrowserFixture} from './facial-browser-fixture.ts'
import {validateRigDocument} from '../packages/openbone-contract.ts'
import {deriveFacialIntent} from '../packages/facial-intent.ts'
import {deriveMotionConstraints} from '../packages/motion-anatomy.ts'
import {deriveEyeControls,applyEyeControls,inspectEyeControls} from '../packages/eye-controls.ts'
import sharp from 'sharp'

const phrase='Idle을 유지하며 3초마다 눈 깜빡이기'
test('pure blinking commands are narrow, exact 3 second schedule and guard against mixed or standalone instructions',()=>{
 assert.deepEqual(simpleBlinkRequest(phrase),{clip:'Idle',interval:3})
 assert.deepEqual(simpleBlinkRequest('깜빡이는거 만들어줘'),{})
 assert.equal(simpleBlinkRequest('두 캐릭터를 동시에 깜빡이게 해줘'),undefined)
 assert.equal(simpleBlinkRequest('눈 깜빡이는 그림만 만들어줘'),undefined)
 assert.equal(simpleBlinkRequest('Idle에서 눈 깜빡이고 손 흔들어'),undefined)
 assert.equal(simpleBlinkRequest('눈 깜빡이지 마'),undefined)
 const k=blinkKeys(6,simpleBlinkRequest(phrase)!)
 assert.equal(k[0].time,0);assert.equal(k.at(-1)!.time,6)
 const starts=k.filter((x,i)=>x.openness===0&&k[i-1].openness>0)
 assert.equal(starts.length,2);assert(Math.abs(starts[1].time-starts[0].time-3)<1e-6)
 assert.throws(()=>blinkKeys(5,{interval:3}),/클립 길이/)
})
test('existing rig is targeted without standalone generation; complex model plans cannot waste closed-lash calls',async()=>{
 const f=await facialBrowserFixture(),l=f.project.layers[0],base=l.boneRig!,doc=validateRigDocument(base.document,base.assetIds),idle=doc.animations.find(a=>a.name==='Idle')!
 const p=directBlinkPlan(f.project,{prompt:phrase,selected:l.id})!
 assert.deepEqual(p.steps,[{op:'edit_motion',label:'눈꺼풀 모션 제안',layer:l.id,clip:idle.id,brief:phrase}])
 assert.equal(directBlinkPlan(f.project,{prompt:phrase}),undefined)
 const step=p.steps[0]
 const bad={goal:'눈깜빡임',answer:'연결 불가',steps:[{op:'generate_image' as const,label:'감은 눈 소재',category:'캐릭터' as const,prompt:'감은 속눈썹'},step,{op:'ask' as const,label:'연결',question:'감은 눈 소재 연결 확인'}]}
 assert.deepEqual(keepFacialMotionTogether(bad,phrase).steps.map(s=>s.op),['edit_motion'])
 assert.deepEqual(keepFacialMotionTogether(bad,'감은 눈 별도 이미지와 눈 깜빡임'),bad)
})
test('native blink compiler generates only a missing lash driver with hybrid and never regenerates a saved driver',async()=>{
 const f=await facialBrowserFixture(),rig=f.project.layers[0].boneRig!,d=validateRigDocument(rig.document,rig.assetIds),clip=d.animations.find(a=>a.name==='Idle')!
 const constraints=deriveMotionConstraints(rig,d),anatomy=rig.parts.map((p,i)=>{const slot=d.skeleton.slots.find(s=>s.id==='slot_part_'+i)!,v=constraints.bones.find(v=>v.part===p.id);return {...p,side:v?.side??'center',verified:!!v,slot:slot.id,bone:slot.bone}})
 const sources=await Promise.all(anatomy.filter(p=>p.role==='eye').map(async p=>({slot:p.slot,width:p.box.width,height:p.box.height,alpha:await sharp(Buffer.from(f.files[p.assetId],'base64')).ensureAlpha().extractChannel('alpha').raw().toBuffer()})))
 const eye=deriveEyeControls(d,anatomy,sources),group=eye.groups[0]
 const soft={eye,puppet:[],eyeExpected:{kind:'blink',groups:[group.id],anyOne:false}}
 const face=deriveFacialIntent(phrase,clip.duration,anatomy,d,false,'idle')
 const p=localBlinkProposal(phrase,6,soft,false)!
 assert.equal(p.variants.length,0);assert.equal(p.ops.length,0);validateSoftRequests(soft,p,6,face,false)
 const withImage=localBlinkProposal(phrase,6,soft,true)!
 assert.deepEqual(withImage.variants.map(v=>[v.slot,v.name]),[[group.driver,'closed_lash']])
 const reusable={...soft,eye:{...eye,groups:[{...group,closedVariant:'closed_lash'}]}}
 assert.equal(localBlinkProposal(phrase,6,reusable,true)!.variants.length,0)
 const result=applyEyeControls(d,clip.id,eye,p.eyes)
 assert.deepEqual(inspectEyeControls(result,clip.id,eye,p.eyes).blocking,[])
 assert.deepEqual(result.animations.filter(a=>a.id!==clip.id),d.animations.filter(a=>a.id!==clip.id))
})
