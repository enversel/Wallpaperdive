import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {newLayer} from '../packages/schema.ts'
import type {SemanticPart} from '../packages/decomposition.ts'
const rect=(x:number,y:number,w:number,h:number):SemanticPart['points']=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const p=(id:string,role:SemanticPart['role'],zOrder:number,points:SemanticPart['points']):SemanticPart=>({id,name:id,role,side:'center',parentId:null,zOrder,points,pivot:[.5,.5]})
test('LayerD commits front layers to the same PSD before allowing the next hidden repair; final PSD reattaches into a rig',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'wd-peel-'));process.env.WALLPAPERDIVE_HOME=home;t.after(()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:8,retryDelay:100}))
 const db=await import('../apps/server/storage.ts'),dec=await import('../apps/server/decomposition.ts'),dive=await import('../apps/server/dive.ts'),anchor=await import('../apps/server/anchored.ts')
 const {readPsd}=await import('ag-psd')
 const png=await sharp(Buffer.from('<svg width="100" height="100"><rect x="20" y="20" width="60" height="60" fill="#975544"/><rect x="15" y="40" width="70" height="20" fill="#abcdef"/><rect x="30" y="35" width="20" height="30" fill="#784afe"/></svg>')).png().toBuffer()
 const p0=await db.create('Peel'),asset=await db.store(p0.id,png,'source.png'),project=db.save({...p0,assets:[{...asset,category:'캐릭터'}],layers:[newLayer(asset)]})
 const ref={id:project.id,revision:project.revision,asset:asset.id}
 const parts=[p('body','torso',1,rect(.2,.2,.6,.6)),p('arm','forearm',2,rect(.15,.4,.7,.2)),p('hand','hand',3,rect(.3,.35,.2,.3))]
 const cut=await dec.prepareDecomposition(project,{...ref,plan:{parts},anchored:true,peel:true})
 const order={parts:[{id:'body',zOrder:1,parentId:null,pivot:[.5,.5],occludedBy:['arm','hand'],repairPoints:rect(.2,.2,.6,.6)},{id:'arm',zOrder:2,parentId:'body',pivot:[.5,.5],occludedBy:['hand'],repairPoints:rect(.15,.4,.7,.2)},{id:'hand',zOrder:3,parentId:'arm',pivot:[.5,.5]}]}
 const draft=await dec.prepareAnchoredOcclusion(project,{id:project.id,revision:project.revision,job:cut.job,order,confirmed:true})
 const file=db.local(project.id,'layerd-'+draft.anchored!.peelId+'.psd')
 const read=()=>readPsd(fs.readFileSync(file),{useImageData:true,skipCompositeImageData:true,skipThumbnail:true})
 assert.equal(draft.anchored?.peelSaved,1);assert.deepEqual(read().children?.map(l=>l.name),['[WD:hand] hand'])
 const first=read().children![0].imageData!.data
 const stamp={id:project.id,revision:project.revision,job:draft.job,confirmed:true}
 assert.throws(()=>dec.exportDecompositionPsd(project,stamp),/미복원/)
 await assert.rejects(dec.peelRemainderBytes(project.id,draft.job,'body'),/앞쪽/)
 const current=await dec.peelRemainderBytes(project.id,draft.job,'arm')
 const raw=await sharp(current).ensureAlpha().raw().toBuffer()
 assert.equal(raw[(50*100+40)*4+3],0,'front already peeled from remaining image')
 const guide=await anchor.buildAnchoredRepairGuide(project,draft,draft.parts.find(v=>v.id==='arm')!,'1024×1536')
 assert(guide.remainderIndex&&guide.ids.length>=3)
 const fill=await sharp({create:{width:100,height:100,channels:4,background:'#abcdefff'}}).png().toBuffer()
 await assert.rejects(dec.mergeDecompositionRepair(project,{...stamp,partId:'body'},fill),/맨 앞/)
 const next=await dec.mergeDecompositionRepair(project,{...stamp,partId:'arm'},fill)
 assert.equal(next.anchored?.peelSaved,2)
 assert.deepEqual(read().children?.map(l=>l.name),['[WD:arm] arm','[WD:hand] hand'])
 assert.deepEqual(read().children!.at(-1)!.imageData!.data,first)
 const back=await sharp({create:{width:100,height:100,channels:4,background:'#975544ff'}}).png().toBuffer()
 const complete=await dec.mergeDecompositionRepair(project,{...stamp,partId:'body'},back)
 assert.equal(complete.anchored?.peelSaved,3);assert.equal(complete.qa.rgbaMatchRate,1)
 const exported=dec.exportDecompositionPsd(project,stamp);assert.deepEqual(exported,fs.readFileSync(file))
 const imported=await dec.importDecompositionPsd(project,{...ref,confirmed:true},exported)
 assert(imported.psd?.imported);assert.equal(imported.parts.length,3);assert.equal(imported.qa.rgbaMatchRate,1)
 for(const part of complete.parts.filter(v=>v.id!=='base')){
  const next=imported.parts.find(p=>p.id===part.id)!
  assert.deepEqual(next.box,part.box)
  assert.deepEqual(dec.decompositionBytes(project.id,imported.job,next.id),dec.decompositionBytes(project.id,complete.job,part.id))
 }
 const rig=await dive.prepareRig(project,{id:project.id,revision:project.revision,job:imported.job,motion:{idleDuration:6,sway:0,blink:false,reaction:false},confirmed:true})
 assert.equal(rig.bone.parts.length,3)
 assert.deepEqual(db.bytes(project.id,asset.id),png)
})
