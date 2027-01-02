import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { createRig, exportRigHtml, renderRigPreview } from '../apps/server/openbone'
import { fixture } from './openbone-fixture'
import { instantiateRig, validateRigDocument } from '../packages/openbone-runtime'
import {createRigClip,deleteRigClip,clipTrigger,playableClips,resizeRigClip,enableRigReact,setRigClipKey} from '../packages/rig-clips'
import {findRigClickRegion} from '../packages/renderer'
import type {RigClickRegion} from '../packages/schema'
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

test('two named native clips enter their own states and return to base; overlap and bounds deterministic',async()=>{
 const {document,pngs}=await fixture(),ids=[...pngs.keys()],before=JSON.stringify(document)
 const a=createRigClip(document,ids,'만세',2,'wd_action_cheer')
 const b=createRigClip(a.document,ids,'인사',1.2,'wd_action_wave')
 assert.equal(JSON.stringify(document),before,'never mutate previously approved document')
 assert.deepEqual(playableClips(b.document).map(v=>v.name),['React','만세','인사'])
 const root=b.document.skeleton.bones[0]
 const edited=setRigClipKey(b.document,ids,a.id,root.id,'rotation',.4,root.rotation+20)
 assert.equal(edited.animations.find(v=>v.id===a.id)!.timelines[0].keys[0].value,root.rotation+20)
 assert.deepEqual(edited.animations.find(v=>v.id===b.id),b.document.animations.find(v=>v.id===b.id))
 assert.throws(()=>setRigClipKey(b.document,ids,a.id,root.id,'rotation',3,10))
 assert.throws(()=>createRigClip(b.document,ids,'만세',2))
 assert.throws(()=>createRigClip(b.document,ids,'invalid',13))
 const zone=(name:string,clip:string,hx:number,hy:number,hw=.2,hh=.2):RigClickRegion=>({id:crypto.randomUUID(),name,animation:clip,area:'circle',hx,hy,hw,hh,cooldown:.4})
 const head=zone('head',a.id,.5,.25),hand=zone('hand',b.id,.75,.6)
 assert.equal(findRigClickRegion([head,hand],.5,.25)?.animation,a.id)
 assert.equal(findRigClickRegion([head,hand],.75,.6)?.animation,b.id)
 assert.equal(findRigClickRegion([head,hand],.9,.9),undefined)
 assert.equal(findRigClickRegion([head,{...hand,hx:.5,hy:.25}],.5,.25)?.id,hand.id)
 const player=instantiateRig(b.document,ids),state=()=>Object.values(player.stateMachine!.activeStates)[0]
 player.stateMachine!.setBool('hovered',true)
 player.stateMachine!.fire(clipTrigger(a.id));player.advance(.05)
 assert.equal(state(),clipTrigger(a.id),'custom trigger before simultaneous hover')
 for(let i=0;i<150;i++)player.advance(1/60)
 assert.equal(state(),'Hover')
 player.stateMachine!.fire(clipTrigger(b.id));player.advance(.05)
 assert.equal(state(),clipTrigger(b.id))
 player.stateMachine!.setBool('hovered',false)
 for(let i=0;i<100;i++)player.advance(1/60)
 assert.equal(state(),'Idle');player.dispose()
 const removed=deleteRigClip(b.document,ids,a.id)
 assert.deepEqual(playableClips(removed).map(v=>v.name),['React','인사'])
 assert.throws(()=>deleteRigClip(b.document,ids,b.document.animations[0].id))
 const tampered=structuredClone(b.document);tampered.stateMachines[0].layers[0].states.find(s=>s.animation===a.id)!.onComplete=undefined
 assert.throws(()=>validateRigDocument(tampered,ids))
})

test('new rig rejects a central body part below a movable limb ancestor',async()=>{
 const {parts}=await fixture()
 // Acyclic face → hair → tail → body: indirect limb ancestor must be rejected.
 const changed=parts.map(p=>p.id==='face'?{...p,parentId:'hair'}:p.id==='hair'?{...p,parentId:'tail'}:p)
 await assert.rejects(createRig({width:120,height:120,parts:changed}),/중심 부위/)
})

test('STR disabled React can be explicitly enabled, resized to three seconds and returns to Idle without altering other clips',async()=>{
 const {document,pngs}=await fixture(),ids=[...pngs.keys()],copy=structuredClone(document),l=copy.stateMachines[0].layers[0],reactState=l.states.find(s=>s.name==='React')!
 l.transitions=l.transitions.filter(t=>t.to!==reactState.id)
 const old=copy.animations.find(a=>a.name==='React')!
 assert.equal(old.duration,.65);assert(!playableClips(copy).some(a=>a.id===old.id))
 const resized=resizeRigClip(copy,ids,old.id,3)
 const target=resized.animations.find(a=>a.id===old.id)!
 assert.equal(target.duration,3)
 assert.equal(target.timelines[0].keys.at(-1)!.time,3)
 assert.deepEqual(resized.animations.filter(a=>a.id!==old.id),copy.animations.filter(a=>a.id!==old.id))
 assert.deepEqual(resized.stateMachines,copy.stateMachines)
 const d=enableRigReact(resized,ids)
 assert.deepEqual(d.animations,resized.animations);assert.deepEqual(enableRigReact(d,ids),d)
 const player=instantiateRig(d,ids)
 const state=()=>Object.values(player.stateMachine!.activeStates)[0]
 player.stateMachine!.fire('interact');player.advance(.05);assert.equal(state(),'React')
 for(let i=0;i<120;i++)player.advance(1/60)
 assert.equal(state(),'React')
 for(let i=0;i<100;i++)player.advance(1/60)
 assert.equal(state(),'Idle');player.dispose()
})
