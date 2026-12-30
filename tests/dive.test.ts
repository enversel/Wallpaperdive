import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import sharp from 'sharp'
import {newLayer, type BoneRig} from '../packages/schema.ts'
import {fixture} from './openbone-fixture.ts'
import {renderRigPreview} from '../apps/server/openbone.ts'
import {createRigClip} from '../packages/rig-clips.ts'

const dir=fs.mkdtempSync(join(tmpdir(),'dive-test-'))
process.env.WALLPAPERDIVE_HOME=dir
const {applyRigProposal,rigEditOutputSchema,parseRigEditAnswer}=await import('../apps/server/rig-edit.ts')
test('AI rig edit broker applies real OpenBone keys, rejects invalid references/ranges and preserves source',async()=>{
 const f=await fixture(),rig:BoneRig={engine:'openbone',engineVersion:'0.6.0',width:120,height:120,assetIds:[...f.pngs.keys()],document:f.document as unknown as Record<string,unknown>,stateMachine:'Character',enabled:true,parts:f.parts.map(p=>({id:p.id,name:p.name,role:p.role,assetId:p.asset.id,box:p.box,restored:0}))}
 const tail=f.manifest.roles.find(x=>x.role==='tail')!,bone=f.document.skeleton.bones.find(x=>x.id===tail.bone)!,idle=f.document.animations.find(x=>x.name==='Idle')!
 const input={ops:[{op:'setKeys',animation:idle.id,bone:bone.id,property:'rotation',keys:[{time:0,value:bone.rotation},{time:idle.duration/4,value:bone.rotation+15},{time:idle.duration,value:bone.rotation}]}]}
 const before=JSON.stringify(rig.document),doc=applyRigProposal(rig,input)
 assert.equal(JSON.stringify(rig.document),before)
 assert.notDeepEqual(doc.animations,f.document.animations)
 const png0=await renderRigPreview(f.document,f.pngs,idle.duration/4),png1=await renderRigPreview(doc,f.pngs,idle.duration/4)
 assert.notDeepEqual(png0,png1)
 assert.throws(()=>applyRigProposal(rig,{ops:[{...input.ops[0],bone:'outside'}]}))
 assert.throws(()=>applyRigProposal(rig,{ops:[{...input.ops[0],keys:[{time:0,value:bone.rotation+900}]}]}))
 assert.throws(()=>applyRigProposal(rig,{ops:[{...input.ops[0],keys:[{time:idle.duration+1,value:bone.rotation}]}]}))
 assert.throws(()=>applyRigProposal(rig,{ops:[{...input.ops[0],script:'outside'}]}))
 const custom=createRigClip(rig.document,rig.assetIds,'만세',2,'wd_action_test')
 const customRig={...rig,document:custom.document as unknown as Record<string,unknown>}
 assert.throws(()=>applyRigProposal(customRig,input,custom.id),/선택한 애니메이션/)
 assert.throws(()=>applyRigProposal(customRig,{ops:[{op:'pose',bone:bone.id,property:'rotation',value:bone.rotation+5}]},custom.id))
 const selectedInput={ops:[{...input.ops[0],animation:custom.id,keys:[{time:0,value:bone.rotation},{time:1,value:bone.rotation+25},{time:2,value:bone.rotation}]}]}
 const changed=applyRigProposal(customRig,selectedInput,custom.id)
 assert.deepEqual(changed.animations.find(a=>a.id===idle.id),f.document.animations.find(a=>a.id===idle.id))
 assert.notDeepEqual(await renderRigPreview(custom.document,f.pngs,1,custom.id),await renderRigPreview(changed,f.pngs,1,custom.id))

})
test('rig edit structured schema constrains the selected clip and supports smooth native easing',async()=>{
 const f=await fixture(),rig:BoneRig={engine:'openbone',engineVersion:'0.6.0',width:120,height:120,assetIds:[...f.pngs.keys()],document:f.document as unknown as Record<string,unknown>,stateMachine:'Character',enabled:true,parts:f.parts.map(p=>({id:p.id,name:p.name,role:p.role,assetId:p.asset.id,box:p.box,restored:0}))}
 const idle=f.document.animations.find(a=>a.name==='Idle')!,h=f.manifest.roles.find(x=>x.role==='front_hair')!,hair=f.document.skeleton.bones.find(x=>x.id===h.bone)!
 const schema=rigEditOutputSchema(f.document,idle.id)
 const op=(schema.properties.ops as {items:any}).items
 assert.deepEqual(op.properties.op.enum,['setKeys'])
 assert.deepEqual(op.properties.animation.enum,[idle.id])
 assert(op.properties.bone.enum.includes(hair.id));assert.equal(op.properties.keys.items.properties.time.maximum,idle.duration)
 assert(op.properties.keys.items.properties.curve.enum.includes('easeInOut'))
 assert(!JSON.stringify(schema).includes('prefixItems'))
 const ops=[{op:'setKeys',animation:idle.id,bone:hair.id,property:'rotation',keys:[{time:0,value:hair.rotation,curve:'easeInOut'},{time:idle.duration/2,value:hair.rotation+5,curve:[.42,0,.58,1]},{time:idle.duration,value:hair.rotation,curve:'easeInOut'}]}]
 const result=applyRigProposal(rig,parseRigEditAnswer(JSON.stringify({ops})),idle.id)
 const changed=result.animations.find(a=>a.id===idle.id)!
 assert.deepEqual(changed.timelines.find(t=>t.id===hair.id&&t.property==='rotation')!.keys[0].curve,[.42,0,.58,1])
 assert.deepEqual(changed.timelines.filter(t=>t.id!==hair.id),idle.timelines.filter(t=>t.id!==hair.id))
 assert.deepEqual(result.animations.filter(a=>a.id!==idle.id),f.document.animations.filter(a=>a.id!==idle.id))
 assert.throws(()=>parseRigEditAnswer('I cannot generate a valid motion response.'),/기존 모션을 유지/)
 assert.throws(()=>parseRigEditAnswer(JSON.stringify({ops:[{...ops[0],keys:[{time:0,value:0,curve:'unsupported'}]}]})),/keys.0.curve/)
 assert.throws(()=>parseRigEditAnswer(JSON.stringify({ops:[{...ops[0],keys:[{time:0,value:0,curve:[2,0,.5,1]}]}]})),/curve/)
})
test('AI restoration staged result is retained before approval, applied only inside accepted mask with provider provenance; no-Codex save/export',async(t)=>{
 const old=process.env.WALLPAPERDIVE_HOME,oldKey=process.env.WALLPAPERDIVE_IMAGE_KEY,originalFetch=globalThis.fetch
 process.env.WALLPAPERDIVE_HOME=dir;process.env.WALLPAPERDIVE_IMAGE_KEY='mock-only'
 t.after(()=>{globalThis.fetch=originalFetch;if(old===undefined)delete process.env.WALLPAPERDIVE_HOME;else process.env.WALLPAPERDIVE_HOME=old;if(oldKey===undefined)delete process.env.WALLPAPERDIVE_IMAGE_KEY;else process.env.WALLPAPERDIVE_IMAGE_KEY=oldKey;fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})})
 // storage's module is imported after root is set; earlier pure broker test must
 // not initialize storage outside this process fixture.
 const storage=await import('../apps/server/storage.ts'),decomp=await import('../apps/server/decomposition.ts'),dive=await import('../apps/server/dive.ts')
 const source=await sharp({create:{width:24,height:24,channels:4,background:'#00000000'}}).composite([{input:Buffer.from('<svg width="24" height="24"><rect x="5" y="5" width="14" height="16" fill="#f5bd8d"/><rect x="4" y="3" width="16" height="7" fill="#46267a"/></svg>')}]).png().toBuffer()
 const repair=await sharp({create:{width:48,height:48,channels:4,background:'#f5bd8d'}}).png().toBuffer()
 const p0=await storage.create('dive fixture'),a=await storage.store(p0.id,source,'source.png'),p=storage.save({...p0,assets:[{...a,category:'캐릭터'}],layers:[newLayer(a)]})
 const parts=[{id:'face',name:'face',role:'face',zOrder:1,points:[[.2,.2],[.8,.2],[.8,.9],[.2,.9]],pivot:[.5,.5],repairPoints:[[.2,.2],[.8,.2],[.8,.43],[.2,.43]],occludedBy:['hair']},{id:'hair',name:'hair',role:'hair',zOrder:2,points:[[.16,.12],[.84,.12],[.84,.43],[.16,.43]],pivot:[.5,.18]}]
 const ref={id:p.id,revision:p.revision};const draft=await decomp.prepareDecomposition(p,{...ref,asset:a.id,plan:{parts}})
 let network=0;globalThis.fetch=async(url,init)=>{network++;assert.equal(url,'https://api.openai.com/v1/images/edits');assert((init?.body as FormData).getAll('image[]').length===1);return Response.json({data:[{b64_json:repair.toString('base64')}]})}
 const pos={x:0,y:0,width:24,height:24}
 const candidate=await dive.repairDive(p,{...ref,job:draft.job,partId:'face',provider:'api',model:'',effort:'',resolution:'1024×1024',brief:'match source',confirmed:true},AbortSignal.timeout(5000))
 assert.equal(network,1);assert.equal(candidate.width,48);assert.equal(decomp.getDecompositionDraft(p.id,draft.job).qa.repairFilledPixels,0)
 assert.deepEqual(dive.repairPreview(p.id,candidate.job),repair)
 await assert.rejects(dive.approveRepair(p,{...ref,job:candidate.job,accept:true}),/정합 영역/)
 assert.equal(network,1);assert.deepEqual(dive.repairPreview(p.id,candidate.job),repair)
 const approved=await dive.approveRepair(p,{...ref,job:candidate.job,accept:true,placement:pos});assert('qa' in approved&&approved.qa.repairFilledPixels>0);assert('qa' in approved&&approved.qa.rgbaMatchRate===1)
 const rig=await dive.prepareRig(p,{...ref,job:draft.job,motion:{idleDuration:6,sway:.5,blink:false,reaction:true},confirmed:true})
 assert(rig.bone.parts.some(x=>x.generation?.provider==='api'&&x.restored>0))
 const accepted=await dive.decideRig(p,{...ref,job:rig.job,accept:true});assert('bone' in accepted&&!!accepted.bone);if(!('bone' in accepted))throw Error('rig approval')
 storage.save({...p,schemaVersion:2,assets:[...new Map([...p.assets,...accepted.assets!].map(x=>[x.id,x])).values()],layers:[{...p.layers[0],boneRig:accepted.bone}]})
 assert.equal(storage.load(p.id).layers[0].boneRig?.engine,'openbone');assert.equal(network,1)
})
