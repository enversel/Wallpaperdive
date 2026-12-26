import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import sharp from 'sharp'
import {assemblyPlan,componentInventory,recognizeSheetComponents,extractComponents,validateAssembly} from '../packages/assembly.ts'
import {newLayer,type BoneRig} from '../packages/schema.ts'
import {createRigClip,setRigClipKey} from '../packages/rig-clips.ts'
import {renderRigPreview} from '../apps/server/openbone.ts'
const home=fs.mkdtempSync(join(tmpdir(),'wd-assembly-'))
process.env.WALLPAPERDIVE_HOME=home
const storage=await import('../apps/server/storage.ts'),server=await import('../apps/server/assembly.ts'),decomposition=await import('../apps/server/decomposition.ts'),dive=await import('../apps/server/dive.ts')
function rect(x:number,y:number,w:number,h:number,fill:string){return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'"/>'}
async function make(svg:string,w=100,h=100){return sharp(Buffer.from('<svg width="'+w+'" height="'+h+'">'+svg+'</svg>')).png().toBuffer()}
const source=await make(rect(35,25,30,55,'#955544')+rect(15,42,70,16,'#ddcc88'))
const sheet=await make(rect(3,3,30,55,'#955544')+rect(45,3,70,16,'#ddcc88'),130,100)
const plan=assemblyPlan.parse({parts:[
 {id:'torso',name:'Complete torso',role:'torso',parentId:null,side:'center',zOrder:1,components:[1],target:{x:.35,y:.25,width:.3,height:.55},pivot:[.5,.6]},
 {id:'arm',name:'Complete arm',role:'forearm',parentId:'torso',side:'right',zOrder:2,components:[2],target:{x:.15,y:.42,width:.7,height:.16},pivot:[.5,.5]},
]})
test('transparent component connectivity and exact extraction; reject duplicated, lost, and crossed anatomy',async()=>{
 const rgba=await sharp(sheet).ensureAlpha().raw().toBuffer()
 const inv=componentInventory(rgba,130,100)
 assert.deepEqual(inv.components.map(v=>v.box),[{x:3,y:3,width:30,height:55},{x:45,y:3,width:70,height:16}])
 assert.equal(inv.components[0].pixels,1650)
 const first=extractComponents(rgba,inv,[1],{x:0,y:0,width:130,height:100})
 assert.equal(first[(4*130+4)*4+3],255)
 assert.equal(first[(4*130+46)*4+3],0)
 assert.doesNotThrow(()=>validateAssembly(plan,inv,100,100))
 assert.throws(()=>validateAssembly({...plan,parts:[plan.parts[0],{...plan.parts[1],components:[1]}]},inv,100,100),/정확히 한/)
 assert.throws(()=>validateAssembly({...plan,parts:[{...plan.parts[0],parentId:'arm'},{...plan.parts[1],parentId:null}]},inv,100,100),/중심 파트/)
 assert.throws(()=>validateAssembly({...plan,parts:[plan.parts[0],{...plan.parts[1],target:{x:.7,y:.2,width:.4,height:.3}}]},inv,100,100),/캔버스 밖/)
 assert.throws(()=>componentInventory(new Uint8Array(10*10*4).fill(255),10,10),/떨어져/)
})
test('generated alpha noise and weak bridges recover real parts without changing the source or merging them',()=>{
 const w=240,h=180,raw=new Uint8Array(w*h*4)
 const set=(x:number,y:number,a:number)=>raw.set([99,120,170,a],4*(y*w+x))
 // Two opaque pieces connected only by a nearly transparent one-pixel line.
 for(let y=10;y<35;y++)for(let x=10;x<35;x++)set(x,y,240)
 for(let y=10;y<35;y++)for(let x=60;x<85;x++)set(x,y,240)
 for(let x=35;x<60;x++)set(x,20,1)
 for(let y=50;y<h-1;y+=3)for(let x=1;x<w-1;x+=3)set(x,y,1)
 // One genuine faint edge beside the first part and one ambiguous pixel
 // directly between two other parts.
 set(9,15,7)
 set(120,12,240);set(122,12,240);set(121,12,7)
 const original=raw.slice()
 assert.throws(()=>componentInventory(raw,w,h),/512/)
 const v=recognizeSheetComponents(raw,w,h)
 assert.equal(v.cleanup?.threshold,16)
 assert.equal(v.components.length,4)
 assert.equal(v.labels[15*w+9],v.labels[15*w+10],'antialias edge retained')
 assert.equal(v.labels[20*w+46],0,'faint bridge omitted')
 assert.equal(v.labels[12*w+121],0,'ambiguous boundary omitted')
 assert(v.cleanup!.omittedPixels>512)
 assert(v.cleanup!.fringePixels>0)
 assert.deepEqual(raw,original,'source PNG data stays intact')
 assert.deepEqual(recognizeSheetComponents(raw,w,h).components,v.components,'stable IDs on reopening')
 assert.throws(()=>recognizeSheetComponents(new Uint8Array(10*10*4).fill(255),10,10),/안전하게 인식/)
})
test('approved independent sheet yields overlapping torso/arm with no hole when raised; generation staged, reusable, source untouched',async(t)=>{
 const originalFetch=globalThis.fetch,key=process.env.WALLPAPERDIVE_IMAGE_KEY
 process.env.WALLPAPERDIVE_IMAGE_KEY='only-fixture'
 t.after(()=>{globalThis.fetch=originalFetch;if(key===undefined)delete process.env.WALLPAPERDIVE_IMAGE_KEY;else process.env.WALLPAPERDIVE_IMAGE_KEY=key;fs.rmSync(home,{recursive:true,force:true,maxRetries:8,retryDelay:100})})
 const p0=await storage.create('assembly fixture'),a=await storage.store(p0.id,source,'source.png'),p=storage.save({...p0,assets:[{...a,category:'캐릭터'}],layers:[newLayer(a)]}),ref={id:p.id,revision:p.revision,asset:a.id}
 let calls=0;globalThis.fetch=async(url,init)=>{calls++;assert.equal(url,'https://api.openai.com/v1/images/edits');assert.equal((init?.body as FormData).getAll('image[]').length,1);assert.match(String((init?.body as FormData).get('prompt')),/Completely restore/);return Response.json({data:[{b64_json:sheet.toString('base64')}]})}
 const q={...ref,provider:'api',model:'',effort:'',resolution:'1024×1024',brief:'Restore arm over body',confirmed:true}
 await assert.rejects(server.generateAssemblySheet(p,{...q,confirmed:false},AbortSignal.timeout(1000)))
 assert.equal(calls,0)
 const stage=await server.generateAssemblySheet(p,q,AbortSignal.timeout(5000))
 assert.equal(calls,1);assert.equal(stage.approved,false);assert.deepEqual(server.assemblySheetPreview(p.id,stage.job),sheet)
 assert(!storage.load(p.id).assets.some(v=>v.id===stage.asset.id))
 const job={...ref,job:stage.job}
 await assert.rejects(server.prepareAssemblySheet(p,{...job,plan,confirmed:true}),/승인/)
 const approved=await server.approveAssemblySheet(p,{...job,accept:true})
 assert('components'in approved&&approved.components.length===2)
 assert(!storage.load(p.id).assets.some(v=>v.id===stage.asset.id))
 const checkpoint=JSON.parse(storage.read(180000,p.id,'dive-recovery.json').toString())
 assert.equal(checkpoint.sheet.id,stage.asset.id)
 assert.equal(checkpoint.source,a.id)
 const rotated=await server.prepareAssemblySheet(p,{...job,plan:{...plan,parts:[plan.parts[0],{...plan.parts[1],rotation:90,target:{x:.42,y:.15,width:.16,height:.7}}]},confirmed:true})
 assert(rotated.qa.rgbaMatchRate<1&&rotated.assembly)
 assert.deepEqual(rotated.parts.find(x=>x.id==='arm')?.box,{x:42,y:15,width:16,height:70})
 await decomposition.finishDecomposition(p,rotated.job,false)
 const draft=await server.prepareAssemblySheet(p,{...job,plan,confirmed:true})
 assert(draft.assembly&&draft.assembly.sheet.generation?.provider==='api')
 const after=JSON.parse(storage.read(180000,p.id,'dive-recovery.json').toString())
 assert.deepEqual(after.plan,plan)
 assert.equal(storage.load(p.id).revision,p.revision)
 await server.approveAssemblySheet(p,{...job,accept:false})
 const recovered=await server.recoverAssemblySheet(p,ref)
 assert.deepEqual(recovered.plan,plan)
 assert.deepEqual(server.assemblySheetPreview(p.id,recovered.job),sheet)
 // The opaque torso beneath the original front arm was not polygon clipped.
 const torso=draft.parts.find(x=>x.id==='torso')!
 const torsoPx=await sharp(decomposition.decompositionBytes(p.id,draft.job,'torso')).ensureAlpha().raw().toBuffer()
 assert.equal(torsoPx[(25*torso.box.width+15)*4+3],255)
 const rig=await dive.prepareRig(p,{id:p.id,revision:p.revision,job:draft.job,motion:{idleDuration:6,sway:0,blink:false,reaction:true},confirmed:true})
 assert.equal(rig.bone.assembly?.sheetAssetId,stage.asset.id)
 const bone=rig.bone,doc=bone.document
 const role=(rig.roles as {part:string;bone:string}[]).find(v=>v.part==='arm')!
 const full=(doc as unknown as {skeleton:{bones:{id:string;rotation:number}[]}}).skeleton.bones.find(v=>v.id===role.bone)!
 const clip=createRigClip(doc,bone.assetIds,'raise',1,'wd_action_raise')
 const changed=setRigClipKey(clip.document as unknown as Record<string,unknown>,bone.assetIds,clip.id,role.bone,'rotation',.5,full.rotation+90)
 const pngs=new Map(draft.parts.map(x=>[x.asset.id,decomposition.decompositionBytes(p.id,draft.job,x.id)]))
 const frame=await renderRigPreview(changed,pngs,.5,clip.id)
 const pixel=await sharp(frame).ensureAlpha().raw().toBuffer({resolveWithObject:true})
 const sample=(x:number,y:number)=>Array.from(pixel.data.subarray(4*(y*pixel.info.width+x),4*(y*pixel.info.width+x)+4))
 // Reference torso pixel under the arm near its right edge remains after rotation.
 assert.deepEqual(sample(62,50),[149,85,68,255])
 const accepted=await dive.decideRig(p,{id:p.id,revision:p.revision,job:rig.job,accept:true})
 assert('bone'in accepted&&!!accepted.assets);if(!('bone'in accepted))throw Error('approval')
 const next=storage.save({...p,schemaVersion:2,assets:[...p.assets,...accepted.assets!],layers:[{...p.layers[0],boneRig:accepted.bone as BoneRig}]})
 assert.deepEqual(storage.bytes(p.id,a.id),source)
 const saved=storage.load(p.id);assert.deepEqual(saved.layers[0].boneRig?.assembly?.plan,plan)
 assert(saved.assets.some(x=>x.id===stage.asset.id))
 const reopen=await server.reopenAssemblySheet(saved,{id:saved.id,revision:next.revision,asset:a.id,sheet:stage.asset.id})
 assert.equal(reopen.asset.id,stage.asset.id)
 assert.deepEqual(server.assemblySheetPreview(saved.id,reopen.job),sheet)
 assert.equal(calls,1)
})
