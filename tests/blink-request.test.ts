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

const multiIdle = `6초짜리 Idle 루프를 만들어줘.
 - 몸 전체가 같이 딸려 움직이지 않고, 자연스럽게 수행
 - 퍼펫 메쉬 제어로 뒷머리 부분은 흔들리면서도 중력방향 유지
 - 3초마다 눈을 깜빡여줘.
  Idle:
    - 앞머리와 옆머리, 뒷 머리카락 끝이 부드럽게 바람에 살랑임
    - 흉곽이 눈에 띄게 팽창·수축하며 호흡(심호흡하며 가슴이 오르내리는 것 표현, 메쉬와 리깅 둘 다 사용해도 좋음)
    - 발 끝점만 고정되고, 나머지 몸은 살아있는 것 처럼 다른 간격과 방향으로 생생하게 움직인다`
test('structured compound Idle is a single plan with exact duration, deterministic blink and local mesh controls',async()=>{
 const {compoundIdleRequest}=await import('../packages/blink-request.ts')
 const {localCompoundIdleProposal}=await import('../apps/server/rig-edit.ts')
 const {softContext,compileSoft,missingSoft}=await import('../apps/server/puppet-motion.ts')
 assert.equal(compoundIdleRequest(multiIdle)?.duration,6)
 assert.equal(compoundIdleRequest(multiIdle)?.blink?.interval,3)
 assert.equal(compoundIdleRequest('6초 Idle 모션 생성해줘\n- 3초마다 눈 깜빡이기\n- 머리카락 끝을 부드럽게 메쉬로 흔들기\n- 가슴을 메쉬로 팽창·수축하기')?.duration,6)
 assert.equal(compoundIdleRequest(multiIdle+'\n- 왼팔을 흔들기'),undefined)
 assert.equal(compoundIdleRequest(multiIdle.replace('눈을 깜빡여줘','눈을 깜빡이지 마')),undefined)
 const f=await facialBrowserFixture(true,false,false,true),l=f.project.layers[0],rig=l.boneRig!,d=validateRigDocument(rig.document,rig.assetIds),clip=d.animations.find(a=>a.name==='Idle')!
 const agent=directBlinkPlan(f.project,{prompt:multiIdle,selected:l.id})
 assert.deepEqual(agent?.steps,[{op:'edit_motion',label:'Idle 복합 모션 제안',layer:l.id,clip:clip.id,duration:6,brief:multiIdle}])
 const constraints=deriveMotionConstraints(rig,d),anatomy=rig.parts.map((p,i)=>{const slot=d.skeleton.slots.find(s=>s.id==='slot_part_'+i)!,v=constraints.bones.find(v=>v.part===p.id);return {...p,side:v?.side??'center',verified:!!v,slot:slot.id,bone:slot.bone}})
 const face=deriveFacialIntent(multiIdle,6,anatomy,d,false,'idle')
 assert.equal(face.kind,'blink')
 const pngs=new Map(Object.entries(f.files).map(([id,b64])=>[id,Buffer.from(b64,'base64')]))
 const soft=await softContext(rig,d,anatomy,pngs,face,multiIdle,true,true)
 assert.deepEqual(missingSoft(soft,face,true),[])
 const local=localCompoundIdleProposal(multiIdle,6,soft,false)!
 assert(local)
 assert.equal(local.proposal.ops.length,0)
 assert.equal(local.proposal.variants.length,0)
 assert.deepEqual(local.proposal.puppet.map(p=>p.motion).sort(),['breath','sway','sway','sway'])
 assert(local.warnings.some(w=>w.includes('접지')))
 validateSoftRequests(soft,local.proposal,6,face,false)
 const {document,qa}=compileSoft(rig,d,clip.id,soft,local.proposal)
 assert(qa.puppet!.maxDisplacement>0)
 assert.deepEqual(qa.eye!.blocking,[])
 assert.deepEqual(document.animations.filter(a=>a.id!==clip.id),d.animations.filter(a=>a.id!==clip.id))
 assert.deepEqual(document.animations.find(a=>a.id===clip.id)!.timelines.filter(t=>t.target==='bone'&&!t.id.startsWith('wd_eye_mask')),clip.timelines.filter(t=>t.target==='bone'))
 const starts=local.proposal.eyes[0].keys.filter((x,i)=>x.openness===0&&local.proposal.eyes[0].keys[i-1].openness>0)
 assert.equal(starts.length,2);assert(Math.abs(starts[1].time-starts[0].time-3)<1e-6)
})

test('mixed brief preserves affirmative periodic clause across scene planning; conflicts stay with general planner',async()=>{
 const {periodicBlinkClause}=await import('../packages/blink-request.ts')
 const prompt='Idle 호흡을 부드럽게 해줘.\n3초마다 눈을 깜빡여줘.'
 assert.equal(periodicBlinkClause(prompt)?.interval,3)
 assert.equal(periodicBlinkClause(prompt+'\n3초마다 눈 깜빡이기')?.interval,3)
 assert.equal(periodicBlinkClause(prompt+'\n2초마다 눈 깜빡이기'),undefined)
 assert.equal(periodicBlinkClause(prompt+'\n눈을 깜빡이지 마'),undefined)
 const f=await facialBrowserFixture(),l=f.project.layers[0],d=validateRigDocument(l.boneRig!.document,l.boneRig!.assetIds),clip=d.animations.find(a=>a.name==='Idle')!
 const p={goal:'Idle',answer:'',steps:[{op:'edit_motion' as const,label:'호흡 수정',layer:l.id,clip:clip.id,brief:'호흡만 부드럽게'}]}
 const plan=keepFacialMotionTogether(p,prompt)
 assert.equal(plan.steps.length,1)
 assert(plan.steps[0].op==='edit_motion'&&plan.steps[0].brief.includes(prompt))
})

test('affirmative keep-existing blink is not new eye intent, and native compound template keeps saved eye keys',async()=>{
 const {compoundIdleRequest,preserveBlinkRequested,stripPreservedBlink}=await import('../packages/blink-request.ts')
 const {localCompoundIdleProposal}=await import('../apps/server/rig-edit.ts')
 const {softContext,compileSoft,missingSoft}=await import('../apps/server/puppet-motion.ts')
 const keep=multiIdle.replace('3초마다 눈을 깜빡여줘.','눈 깜빡임 현재대로 유지').replace('발 끝점만 고정되고, ','')
 assert(preserveBlinkRequested(keep))
 assert(preserveBlinkRequested('기존 눈 깜빡임은 그대로 유지하고 머리 움직임 수정'))
 assert(preserveBlinkRequested('Keep the existing blinking animation unchanged'))
 assert(!preserveBlinkRequested('눈 깜빡임 유지하지 마'))
 assert(!stripPreservedBlink(keep).includes('깜빡임'))
 assert(compoundIdleRequest(keep)?.preserveBlink)
 assert(!compoundIdleRequest(keep)?.blink)
 const f=await facialBrowserFixture(true,false,false,true),l=f.project.layers[0],rig=l.boneRig!,d=validateRigDocument(rig.document,rig.assetIds),clip=d.animations.find(a=>a.name==='Idle')!
 const constraints=deriveMotionConstraints(rig,d),anatomy=rig.parts.map((p,i)=>{const slot=d.skeleton.slots.find(s=>s.id==='slot_part_'+i)!,v=constraints.bones.find(v=>v.part===p.id);return {...p,side:v?.side??'center',verified:!!v,slot:slot.id,bone:slot.bone}})
 const pngs=new Map(Object.entries(f.files).map(([id,b64])=>[id,Buffer.from(b64,'base64')]))
 const firstFace=deriveFacialIntent(multiIdle,6,anatomy,d,false,'idle')
 const firstSoft=await softContext(rig,d,anatomy,pngs,firstFace,multiIdle,true,true)
 const first=localCompoundIdleProposal(multiIdle,6,firstSoft,false)!
 const saved=compileSoft(rig,d,clip.id,firstSoft,first.proposal).document
 const face=deriveFacialIntent(keep,6,anatomy,saved,true,'idle')
 assert.equal(face.kind,'free')
 const soft=await softContext(rig,saved,anatomy,pngs,face,keep,true,true)
 assert.equal(soft.eyeExpected,undefined);assert.deepEqual(missingSoft(soft,face,true),[])
 const proposal=localCompoundIdleProposal(keep,6,soft,true)!.proposal
 assert.deepEqual(proposal.eyes,[]);assert.deepEqual(proposal.variants,[])
 validateSoftRequests(soft,proposal,6,face,false)
 const result=compileSoft(rig,saved,clip.id,soft,proposal)
 const eyeSlots=new Set(anatomy.filter(a=>a.role==='eye').map(a=>a.slot))
 const eyeTracks=(doc:typeof saved)=>doc.animations.find(a=>a.id===clip.id)!.timelines.filter(t=>eyeSlots.has(t.id)||t.id.startsWith('wd_eye_mask_'))
 assert(eyeTracks(saved).length>3)
 assert.deepEqual(eyeTracks(result.document),eyeTracks(saved))
 assert(result.qa.puppet!.maxDisplacement>0)
 assert.equal(result.qa.eye,undefined)
 assert.deepEqual(result.document.animations.filter(a=>a.id!==clip.id),saved.animations.filter(a=>a.id!==clip.id))
 const plan=directBlinkPlan(f.project,{prompt:keep,selected:l.id})!
 assert.equal(plan.steps[0].op,'edit_motion')
 assert(plan.answer.includes('변경하지 않고'))
})
