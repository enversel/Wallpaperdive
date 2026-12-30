import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {readZip} from '@openbone/export'
import {facialBrowserFixture} from './facial-browser-fixture.ts'
import {deriveEyeControls,applyEyeControls} from '../packages/eye-controls.ts'
import {validateRigDocument} from '../packages/openbone-contract.ts'
import {deriveMotionConstraints} from '../packages/motion-anatomy.ts'
import {createRigPack} from '../apps/server/rig-pack.ts'
import {renderEyeCloseup} from '../apps/server/motion-review.ts'
async function fixture(){
 const f=await facialBrowserFixture(),rig=f.project.layers[0].boneRig!,d=validateRigDocument(rig.document,rig.assetIds),pngs=new Map(Object.entries(f.files).map(([k,v])=>[k,Buffer.from(v,'base64')]))
 const constraints=deriveMotionConstraints(rig,d),anatomy=rig.parts.map((p,i)=>{const slot=d.skeleton.slots.find(s=>s.id==='slot_part_'+i)!,v=constraints.bones.find(v=>v.part===p.id);return {...p,side:v?.side??'center',verified:!!v,slot:slot.id,bone:slot.bone}})
 const sources=await Promise.all(anatomy.filter(p=>p.role==='eye').map(async p=>({slot:p.slot,width:p.box.width,height:p.box.height,alpha:await sharp(pngs.get(p.assetId)!).ensureAlpha().extractChannel('alpha').raw().toBuffer()})))
 const inventory=deriveEyeControls(d,anatomy,sources),a=d.animations.find(a=>a.name==='Idle')!
 assert.equal(inventory.groups.length,1,JSON.stringify(inventory.warnings))
 const keys=[{time:0,openness:1},{time:1,openness:.5},{time:2,openness:0},{time:3,openness:1},{time:a.duration,openness:1}],out=applyEyeControls(d,a.id,inventory,[{group:inventory.groups[0].id,keys}])
 return {d,out,ids:rig.assetIds,pngs,inventory,keys,clip:a.id}
}
test('host accepts generated eye clips and exact unweighted deform but rejects hostile geometry, targets and draw order',async()=>{
 const {d,out,ids}=await fixture(),valid=validateRigDocument(out,ids),mask=valid.skeleton.slots.find(s=>s.id.startsWith('wd_eye_mask_'))!,a=Object.values(valid.skeleton.skins[0].attachments[mask.id])[0];assert.equal(a.type,'clipping');assert.equal(mask.attachment,null)
 assert.deepEqual(valid.images,d.images);assert(valid.animations.some(a=>a.timelines.some(t=>t.target==='deform')))
 const badPoly=structuredClone(valid),poly=Object.values(badPoly.skeleton.skins[0].attachments[mask.id])[0];if(poly.type==='clipping')poly.vertices=[0,0,10,10,0,10,10,0];assert.throws(()=>validateRigDocument(badPoly,ids),/클리핑/)
 const wrong=structuredClone(valid),clip=Object.values(wrong.skeleton.skins[0].attachments[mask.id])[0];if(clip.type==='clipping')clip.end=wrong.skeleton.slots.find(s=>s.name==='face 0')!.id;assert.throws(()=>validateRigDocument(wrong,ids),/클리핑/)
 const moved=structuredClone(valid),slots=moved.skeleton.slots,i=slots.findIndex(s=>s.id===mask.id);slots.push(...slots.splice(i,1));assert.throws(()=>validateRigDocument(moved,ids),/순서/)
 const offsets=structuredClone(valid),tl=offsets.animations.flatMap(a=>a.timelines).find(t=>t.target==='deform')!;if(tl.target==='deform')tl.keys[0].value.push(1,2);assert.throws(()=>validateRigDocument(offsets,ids),/정점/)
 const wrongDraw=structuredClone(valid),order=wrongDraw.skeleton.slots.map(s=>s.id);order.push(...order.splice(order.indexOf(mask.id),1));wrongDraw.animations[0].timelines.push({target:'drawOrder',id:'skeleton',property:'order',keys:[{time:0,value:order,curve:'stepped'}]});assert.throws(()=>validateRigDocument(wrongDraw,ids),/가림 순서/)
})
test('host native pack and actual eye close-up preserve new deform and clipping structures',async()=>{
 const f=await fixture(),sheet=await renderEyeCloseup(f.d,f.out,f.pngs,f.clip,f.inventory.groups,f.keys);assert(sheet&&sheet.length>1000)
 const zip=await readZip(await createRigPack(f.out,f.pngs,'MIT fixture')),obone=zip.find(e=>e.name==='character.obone')!,doc=JSON.parse(Buffer.from(obone.data).toString());assert(doc.animations.some((a:any)=>a.timelines.some((t:any)=>t.target==='deform')));assert(Object.values(doc.skeleton.skins[0].attachments).some((a:any)=>Object.values(a).some((x:any)=>x.type==='clipping')));assert(zip.some(e=>e.name==='preview.html'));assert(zip.filter(e=>e.name.startsWith('textures/')).length===f.ids.length)
})

test('partial permission cannot silently omit a technically available requested eye gesture',async()=>{
 const {inventory}=await fixture();const {validateSoftRequests}=await import('../apps/server/puppet-motion.ts');const {deriveFacialIntent}=await import('../packages/facial-intent.ts');const f=await fixture(),face=deriveFacialIntent('blink',6,[],f.d,false,'free');assert.throws(()=>validateSoftRequests({eye:inventory,eyeExpected:{kind:'blink',groups:[inventory.groups[0].id],anyOne:false},puppet:[]},{eyes:[],puppet:[]},6,face,true),/계획이 누락/)
})
