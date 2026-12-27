import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {newLayer} from '../packages/schema.ts'
import {visibleOnly,mergeAnchoredOcclusion} from '../packages/anchored.ts'
import {splitSemantic,compositeParts,type SemanticPlan} from '../packages/decomposition.ts'
const rectangle=(x:number,y:number,w:number,h:number):[number,number][]=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const first:SemanticPlan={parts:[
 {id:'body',name:'Body',role:'torso',side:'center',parentId:null,zOrder:1,points:rectangle(.3,.2,.4,.6),pivot:[.5,.4]},
 {id:'arm',name:'Arm',role:'forearm',side:'left',parentId:'body',zOrder:2,points:rectangle(.15,.42,.7,.16),pivot:[.5,.5]}
]}
const order={parts:[
 {id:'body',zOrder:1,parentId:null,pivot:[.5,.4],occludedBy:['arm'],repairPoints:rectangle(.3,.42,.4,.16)},
 {id:'arm',zOrder:2,parentId:'body',pivot:[.5,.5]}
]}
test('anchored order may change hierarchy/order, never original visible pixel ownership or coordinates',async()=>{
 const {data}=await sharp(Buffer.from('<svg width="100" height="100"><rect x="30" y="20" width="40" height="60" fill="#975544"/><rect x="15" y="42" width="70" height="16" fill="#abcdef"/></svg>')).ensureAlpha().raw().toBuffer({resolveWithObject:true})
 const cut=splitSemantic(data,100,100,first)
 const reversed=mergeAnchoredOcclusion(first,{parts:[{id:'body',zOrder:2,parentId:null,pivot:[.5,.4]},{id:'arm',zOrder:1,parentId:'body',pivot:[.5,.5]}]})
 const fixed=splitSemantic(data,100,100,reversed,first)
 for(const p of cut.parts){const after=fixed.parts.find(v=>v.id===p.id)!;assert.deepEqual(after.box,p.box);assert.deepEqual(after.visibleMask,p.visibleMask);assert.deepEqual(after.rgba,p.rgba)}
 assert.deepEqual(compositeParts(100,100,fixed.parts),compositeParts(100,100,cut.parts))
 assert.throws(()=>splitSemantic(data,100,100,{parts:[{...reversed.parts[0],points:rectangle(.2,.2,.4,.6)},reversed.parts[1]]},first),/변경/)
 assert.throws(()=>mergeAnchoredOcclusion(first,{parts:[order.parts[0],{...order.parts[1],id:'missing'}]}),/정확히/)
 const merged=mergeAnchoredOcclusion(first,order);assert.deepEqual(merged.parts.map(p=>p.points),first.parts.map(p=>p.points))
 const layered=splitSemantic(data,100,100,merged,first);assert(layered.parts.find(p=>p.id==='body')!.repairPixels>0);assert.equal(layered.qa.rgbaMatchRate,1)
 assert.deepEqual(visibleOnly(merged),first)
})

test('anchored server cuts original, verifies hidden mask, aligns generated repair in source canvas and excludes opaque residual base',async(t)=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'wd-anchor-'));process.env.WALLPAPERDIVE_HOME=home
 const oldFetch=globalThis.fetch,oldKey=process.env.WALLPAPERDIVE_IMAGE_KEY
 process.env.WALLPAPERDIVE_IMAGE_KEY='fixture-only'
 t.after(()=>{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.WALLPAPERDIVE_IMAGE_KEY;else process.env.WALLPAPERDIVE_IMAGE_KEY=oldKey;fs.rmSync(home,{recursive:true,force:true,maxRetries:8,retryDelay:100})})
 const db=await import('../apps/server/storage.ts'),dec=await import('../apps/server/decomposition.ts'),anchor=await import('../apps/server/anchored.ts'),dive=await import('../apps/server/dive.ts')
 const png=await sharp(Buffer.from('<svg width="100" height="100"><rect width="100" height="100" fill="#f2c1aa"/><rect x="30" y="20" width="40" height="60" fill="#975544"/><rect x="15" y="42" width="70" height="16" fill="#abcdef"/></svg>')).png().toBuffer()
 const p0=await db.create('anchor'),asset=await db.store(p0.id,png,'source.png'),p=db.save({...p0,assets:[{...asset,category:'캐릭터'}],layers:[newLayer(asset)]})
 const ref={id:p.id,revision:p.revision,asset:asset.id}
 const cut=await dec.prepareDecomposition(p,{...ref,plan:first,anchored:true})
 assert.equal(cut.anchored?.phase,'cut');assert.equal(cut.anchored?.includeBase,false);assert.equal(cut.qa.rgbaMatchRate,1)
 let fg=await sharp(await dec.decompositionForegroundBytes(p.id,cut.job)).ensureAlpha().raw().toBuffer()
 assert.equal(fg[3],0);assert.equal(fg[(50*100+50)*4+3],255)
 await assert.rejects(dive.prepareRig(p,{id:p.id,revision:p.revision,job:cut.job,motion:{idleDuration:6},confirmed:true}),/가림/)
 const composed=await dec.prepareAnchoredOcclusion(p,{id:p.id,revision:p.revision,job:cut.job,order,confirmed:true})
 assert.equal(composed.anchored?.phase,'occlusion');assert.equal(composed.qa.rgbaMatchRate,1)
 const body=composed.parts.find(x=>x.id==='body')!;assert(body.repairPixels>0)
 await assert.rejects(dive.prepareRig(p,{id:p.id,revision:p.revision,job:composed.job,motion:{idleDuration:6},confirmed:true}),/실제 가림 복원 미완료/)
 const incomplete=await dive.prepareRig(p,{id:p.id,revision:p.revision,job:composed.job,motion:{idleDuration:6},confirmed:true,allowIncompleteRestoration:true});assert(incomplete.warnings.some(w=>w.includes('미복원')));await dive.decideRig(p,{id:p.id,revision:p.revision,job:incomplete.job,accept:false})
 const guide=await anchor.buildAnchoredRepairGuide(p,composed,body,'1024×1536')
 assert.equal(guide.ids.length,3);assert.equal(new Set(guide.ids).size,3)
 assert.equal(guide.fit.y,256)
 for(const image of guide.transient.values()){const m=await sharp(image).metadata();assert.equal(m.width,1024);assert.equal(m.height,1536)}
 const candidate=await sharp({create:{width:1024,height:1536,channels:4,background:{r:151,g:85,b:68,alpha:1}}}).png().toBuffer()
 const mapped=await anchor.alignAnchoredOutput(candidate,guide.fit);assert(mapped)
 assert.equal((await sharp(mapped).metadata()).width,100)
 const incompatible=await sharp({create:{width:1024,height:1024,channels:4,background:'red'}}).png().toBuffer()
 assert.equal(await anchor.alignAnchoredOutput(incompatible,guide.fit),undefined)
 let calls=0;globalThis.fetch=async(url,init)=>{calls++;assert.equal(url,'https://api.openai.com/v1/images/edits');assert.equal((init?.body as FormData).getAll('image[]').length,3);assert.match(String((init?.body as FormData).get('prompt')),/IN-PLACE MASK REPAIR/);return Response.json({data:[{b64_json:candidate.toString('base64')}]})}
 const repair=await dive.repairDive(p,{id:p.id,revision:p.revision,job:composed.job,provider:'api',model:'',effort:'',partId:body.id,brief:'complete body hidden by arm',resolution:'1024×1536',align:'exact',confirmed:true},new AbortController().signal)
 assert.equal(calls,1);assert.equal(repair.alignment,'source');assert.equal(repair.width,100)
 const approved=await dive.approveRepair(p,{id:p.id,revision:p.revision,job:repair.job,accept:true})
 assert('parts'in approved)
 if(!('parts'in approved))throw Error('repair')
 assert.equal(approved.qa.rgbaMatchRate,1);assert.equal(approved.qa.silhouetteIoU,1);assert(approved.parts.find(x=>x.id==='body')!.repairFilledPixels>0)
 const weaker=await sharp(Buffer.from('<svg width="100" height="100"><rect x="45" y="47" width="1" height="1" fill="#975544"/></svg>')).png().toBuffer()
 await assert.rejects(dec.mergeDecompositionRepair(p,{id:p.id,revision:p.revision,job:approved.job,partId:body.id,confirmed:true,requireNondecreasing:true},weaker),/기존보다 적은 픽셀/)
 assert.equal(dec.getDecompositionDraft(p.id,approved.job).qa.repairFilledPixels,approved.qa.repairFilledPixels)
 assert.deepEqual(db.bytes(p.id,asset.id),png);assert.equal(db.load(p.id).revision,p.revision)
 const savedBefore=await dec.decompositionForegroundBytes(p.id,approved.job)
 await dec.finishDecomposition(p,approved.job,false)
 const recovered=await dec.recoverAnchoredDraft(p,ref)
 assert.equal(calls,1);assert.equal(recovered.qa.rgbaMatchRate,1)
 assert(recovered.parts.find(x=>x.id==='body')?.repairFilledPixels)
 assert.deepEqual(await dec.decompositionForegroundBytes(p.id,recovered.job),savedBefore)
 const rig=await dive.prepareRig(p,{id:p.id,revision:p.revision,job:recovered.job,motion:{idleDuration:6,sway:0},confirmed:true})
 assert(!rig.bone.parts.some(x=>x.role==='base'));assert.equal(rig.bone.parts.length,2)
})

test('phase-one analyzer accepts real visible geometry and reports actual invalid candidate, never a fallback template',async()=>{
 const {parseDiveAnalysis,DivePlanError}=await import('../apps/server/dive.ts')
 const visible={parts:[{...first.parts[0],points:[...first.parts[0].points,first.parts[0].points[0]],parentId:'missing',repairPoints:[[0,0]],occludedBy:['nonexistent'],pivot:undefined},first.parts[1]]}
 const parsed=parseDiveAnalysis(JSON.stringify({plan:visible,motion:{idleDuration:99}}),true)
 assert.deepEqual(parsed.plan.parts[0].points,first.parts[0].points)
 assert.equal(parsed.plan.parts[0].parentId,null);assert.equal(parsed.plan.parts[0].repairPoints,undefined)
 assert.equal(parsed.plan.parts[1].parentId,null)
 assert(!('motion'in parsed))
 const detailed={parts:Array.from({length:30},(_,i)=>({id:'part_'+i,name:'Part '+i,role:'other',zOrder:i,points:Array.from({length:80},(_,j)=>[Number((.5+.2*Math.cos(j/80*Math.PI*2)).toFixed(5)),Number((.5+.2*Math.sin(j/80*Math.PI*2)).toFixed(5))])}))}
 const detailedText=JSON.stringify(detailed)
 assert(detailedText.length>32000)
 assert.equal(parseDiveAnalysis(detailedText,true).plan.parts.length,30)
 const invalid={parts:[first.parts[0],{...first.parts[1],zOrder:1}]}
 assert.throws(()=>parseDiveAnalysis(JSON.stringify({plan:invalid}),true),(e:unknown)=>e instanceof DivePlanError&&e.code==='DECOMPOSITION_GEOMETRY'&&e.message.includes('parts.1.zOrder')&&JSON.parse(e.candidate!).parts[1].id==='arm')
 const crossed={parts:[{...first.parts[0],points:[[.1,.1],[.8,.8],[.8,.1],[.1,.8]]}]}
 assert.throws(()=>parseDiveAnalysis(JSON.stringify(crossed),true),(e:unknown)=>e instanceof DivePlanError&&e.code==='DECOMPOSITION_GEOMETRY'&&e.message.includes('parts.0.points'))
 assert.throws(()=>parseDiveAnalysis('{"parts":[',true),(e:unknown)=>e instanceof DivePlanError&&e.code==='DECOMPOSITION_JSON_SYNTAX')
 const legacy=parseDiveAnalysis(JSON.stringify({plan:first,motion:{idleDuration:99}}))
 assert.deepEqual(legacy.plan,first);assert(!('motion'in legacy))
})

test('anchored order response validates exact IDs, reports rejected fields, and preserves valid geometry',async()=>{
 const {parseAnchorOrderAnswer,AnchorOrderError}=await import('../apps/server/anchored.ts')
 const good={parts:order.parts.map(p=>({...p,joint:null,occludedBy:p.occludedBy??[],repairPoints:p.repairPoints?[...p.repairPoints,p.repairPoints[0]]:null,repairHoles:[]}))}
 const parsed=parseAnchorOrderAnswer(JSON.stringify(good),first)
 assert.deepEqual(parsed.parts[0].repairPoints,order.parts[0].repairPoints)
 assert.equal(parsed.parts[1].joint,undefined)
 const bad={parts:[order.parts[0],{...order.parts[1],zOrder:1}]}
 assert.throws(()=>parseAnchorOrderAnswer(JSON.stringify(bad),first),e=>e instanceof AnchorOrderError&&e.code==='ANCHOR_ORDER_GEOMETRY'&&e.message.includes('parts.1.zOrder')&&JSON.parse(e.candidate!).parts[1].id==='arm')
 assert.throws(()=>parseAnchorOrderAnswer('{"parts":[',first),e=>e instanceof AnchorOrderError&&e.code==='ANCHOR_ORDER_JSON'&&e.candidate==='{"parts":[')
 assert.throws(()=>parseAnchorOrderAnswer(JSON.stringify({parts:[order.parts[0],{...order.parts[1],id:'not_approved'}]}),first),e=>e instanceof AnchorOrderError&&e.message.includes('arm')&&e.message.includes('not_approved'))
 assert.throws(()=>parseAnchorOrderAnswer(JSON.stringify({parts:[{...order.parts[0],repairPoints:[[.1,.1],[.8,.8],[.8,.1],[.1,.8]]},order.parts[1]]}),first),e=>e instanceof AnchorOrderError&&e.message.includes('parts.0.repairPoints'))
 const {anchorOrderOutputSchema}=await import('../apps/server/structured-plan.ts')
 const schema=anchorOrderOutputSchema(Array.from({length:62},(_,i)=>'part_'+i)),shape=schema.properties.parts as any
 assert.equal(shape.minItems,62);assert.equal(shape.maxItems,62);assert.equal(shape.items.properties.id.enum.length,62);assert(!JSON.stringify(schema).includes('prefixItems'))
})
