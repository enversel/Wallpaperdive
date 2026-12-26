import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { createRig, exportRigHtml, renderRigPreview } from '../apps/server/openbone'
import { fixture } from './openbone-fixture'
import { instantiateRig, validateRigDocument } from '../packages/openbone-runtime'
test('native OpenBone weighted rig, local PNG rendering and movement',async()=>{
 const {document,manifest,preview,pngs}=await fixture()
 assert.equal(document.format,'openbone')
 assert.equal(manifest.engineVersion,'0.6.0')
 assert.equal(manifest.stats.weightedMeshes,2)
 assert.ok(manifest.stats.vertices>10&&manifest.stats.triangles>4)
 assert.equal(manifest.roles.length,5)
 assert.equal(preview.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
 assert.equal((await sharp(preview).metadata()).width,120)
 const image=await sharp(preview).ensureAlpha().raw().toBuffer()
 assert.ok(image.some((v,i)=>i%4===3&&v>200),'must actually render')
 assert.deepEqual(validateRigDocument(JSON.parse(JSON.stringify(document)),[...pngs.keys()]),document)
 const moved=await renderRigPreview(document,pngs,1.5,'Idle')
 assert.notDeepEqual(moved,preview)
 const atEnd=await renderRigPreview(document,pngs,6,'Idle')
 const raw=await sharp(atEnd).raw().toBuffer(),start=await sharp(preview).raw().toBuffer()
 assert.ok(raw.every((v,i)=>Math.abs(v-start[i])<=2),'loop closes at initial pose')
 const tail=manifest.roles.find(r=>r.part==='tail')!
 const a=Object.values(document.skeleton.skins[0].attachments[tail.slot])[0]
 assert.equal(a.type,'mesh')
 assert.ok(a.type==='mesh'&&a.weights?.some(w=>w.length>1))
})
test('actual native state machine processes pointer and returns to hover/idle',async()=>{
 const {document,pngs}=await fixture()
 const player=instantiateRig(document,[...pngs.keys()])
 const state=()=>Object.values(player.stateMachine!.activeStates)[0]
 assert.equal(state(),'Idle')
 const move=(type:'move'|'down'|'up',x:number,y:number)=>player.pointer(type,...player.artboardToSkeleton(x,y))
 move('move',62,35);player.advance(.05)
 assert.equal(state(),'Hover')
 move('down',62,35);move('up',62,35);player.advance(.05)
 assert.equal(state(),'React')
 move('move',-10,-10)
 for(let i=0;i<80;i++)player.advance(1/60)
 assert.equal(state(),'Idle')
 player.dispose()
})
test('strict validation rejects external URLs, code, malformed mesh, parent cycles and unknown images',async()=>{
 const {document,pngs,parts}=await fixture()
 const ids=[...pngs.keys()]
 const mutate=(fn:(d:any)=>void)=>{const d=structuredClone(document);fn(d);return d}
 assert.throws(()=>validateRigDocument(mutate(d=>d.images[0].src='https://example.com/p.png'),ids))
 assert.throws(()=>validateRigDocument(mutate(d=>d.scripts.push({code:'eval()'})),ids))
 assert.throws(()=>validateRigDocument(mutate(d=>d.skeleton.bones[1].parent=d.skeleton.bones[1].id),ids))
 assert.throws(()=>validateRigDocument(mutate(d=>{const a:any=Object.values(d.skeleton.skins[0].attachments).flatMap((o:any)=>Object.values(o)).find((a:any)=>a.type==='mesh');a.triangles[0]=1023}),ids))
 assert.throws(()=>validateRigDocument(document,[]))
 assert.throws(()=>validateRigDocument(mutate(d=>d.stateMachines[0].listeners[0].actions.push({type:'runScript',script:'x'})),ids))
 await assert.rejects(createRig({width:120,height:120,parts:parts.map((p,i)=>i===0?{...p,png:Buffer.from('bad')}:p)}),/불일치/)
})
test('official OpenBone single-file HTML export is self-contained',async()=>{
 const {document,pngs}=await fixture()
 const html=await exportRigHtml(document,pngs)
 const body=html.toString()
 assert.ok(body.startsWith('<!DOCTYPE html>')||body.startsWith('<!doctype html>'))
 assert.ok(body.length>5000)
 assert.ok(body.includes('Character'))
 assert.ok(!/<script[^>]+src=["']https?:/i.test(body))
})
test('rigging preserves small detached alpha details with native grid fallback',async()=>{
 const {parts}=await fixture()
 const hair=parts.find(p=>p.role==='front_hair')!
 const {width:w,height:h}=hair.box
 const raw=await sharp(hair.png).ensureAlpha().raw().toBuffer()
 raw.set([255,0,90,255],4*((h-1)*w+w-1))
 hair.png=await sharp(raw,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
 const {createHash}=await import('node:crypto')
 hair.asset.id=createHash('sha256').update(hair.png).digest('hex')+'.png'
 const {document,manifest}=await createRig({width:120,height:120,parts})
 assert.ok(manifest.warnings.some(w=>w.includes(hair.name)&&w.includes('격자 메쉬')))
 const slot=manifest.roles.find(r=>r.part===hair.id)!.slot
 const mesh=Object.values(document.skeleton.skins[0].attachments[slot])[0]
 assert.ok(mesh.type==='mesh'&&mesh.uvs.some((v,i)=>i%2===0&&v===1&&mesh.uvs[i+1]===1))
})
