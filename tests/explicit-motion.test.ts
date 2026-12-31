import assert from 'node:assert/strict'
import {test} from 'node:test'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {facialBrowserFixture} from './facial-browser-fixture'
import {validateRigDocument} from '../packages/openbone-contract'
import {createRigClip} from '../packages/rig-clips'
import {compileExplicitMotion} from '../packages/explicit-motion'
import {applyRigProposal} from '../apps/server/rig-edit'
const prompt='React 애니메이션 생성 :\n목표 시간 : 3초\n트리거 : 캐릭터 범위를 좌클릭 할때\n내용 :\n0초 : eyebrow-2x를 위로 올림, 왼쪽 팔을 반시계 방향으로 15도 회전\n1.5초 : eyebrow-2x를 아래로 내림\n2.3초 이후 : 복귀'
test('literal timed Korean motion resolves texture alias and screen-side part on native bones without CLI',async()=>{
 const f=await facialBrowserFixture(false,false,true),rig=f.project.layers[0].boneRig!,d0=validateRigDocument(rig.document,rig.assetIds),created=createRigClip(d0,rig.assetIds,'Reaction',3),d=created.document,clip=d.animations.find(a=>a.id===created.id)!
 const evidence=rig.parts.map((p,i)=>({...p,verified:true,side:rig.plan?.parts.find(r=>r.id===p.id)?.side,bone:d.skeleton.slots.find(s=>s.id==='slot_part_'+i)?.bone,textureName:p.name==='eyebrow'?'eyebrow-2x.png':undefined}))
 const plan=compileExplicitMotion(prompt,d,clip.id,evidence)!
 assert(plan);assert(plan.warnings.some(w=>w.includes('이동 거리 미지정')))
 const brow=evidence.find(p=>p.name==='eyebrow')!,arm=evidence.find(p=>p.name==='Left_arm')!
 const a=d.skeleton.bones.find(b=>b.id===arm.bone)!,r=plan.ops.find(o=>o.bone===a.id&&o.property==='rotation')!
 assert(Math.abs(r.keys[0].value-a.rotation-15)<1e-7)
 assert(Math.abs(r.keys.find(k=>k.time===2.3)!.value-a.rotation-15)<1e-7)
 assert.equal(r.keys.at(-1)!.value,a.rotation)
 const moved=applyRigProposal({...rig,document:d as unknown as Record<string,unknown>},{ops:plan.ops,phases:plan.phases},clip.id)
 assert.deepEqual(moved.animations.filter(a=>a.id!==clip.id),d.animations.filter(a=>a.id!==clip.id))
 const inst=new OpenBoneInstance(moved),target=moved.animations.find(a=>a.id===clip.id)!
 try{
  const ys=[0,1.5,2.3,3].map(t=>{seekAnimation(inst.skeleton,target,t);return inst.skeleton.bones.find(b=>b.data.id===brow.bone)!.worldY})
  assert(ys[0]>ys[3]&&ys[1]<ys[3]&&Math.abs(ys[1]-ys[2])<1e-5)
 }finally{inst.dispose()}
 // User's actual original STR PSD exposed a grouped Left_handwear, not an IK chain.
 const merged=evidence.map(v=>v===arm?{...v,name:'Left_handwear',role:'hand'}:v)
 const fallback=compileExplicitMotion(prompt,d,clip.id,merged)!
 assert(fallback.warnings.some(x=>x.includes('병합 파츠 회전')))
 assert.equal(compileExplicitMotion(prompt+'\n숨도 쉬기',d,clip.id,evidence),undefined)
 assert.throws(()=>compileExplicitMotion(prompt,d0,d0.animations.find(a=>a.name==='React')!.id,evidence),/클립 길이/)
 assert.throws(()=>compileExplicitMotion(prompt,d,clip.id,evidence.filter(e=>e!==arm)),/독립 뼈대/)
 assert.throws(()=>compileExplicitMotion(prompt,d,clip.id,[...evidence,{...brow,name:'eyebrow-2x'}]),/여러 개/)
})
