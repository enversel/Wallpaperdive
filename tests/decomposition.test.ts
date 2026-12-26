import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {mkdtempSync, rmSync, existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {
  semanticPlan, splitSemantic, mergeHidden, compositeParts, measureDecomposition,
  type SemanticPart, type SemanticPoint,
} from '../packages/decomposition.ts'

function rect(x:number,y:number,x2:number,y2:number):SemanticPoint[] {
  return [[x,y],[x2,y],[x2,y2],[x,y2]]
}
const w=8,h=6
function pixels() {
  const rgba=new Uint8Array(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4
    rgba.set([x*27+13,y*37+9,(x+y)*7,255],i)
    if(x===7||y===5)rgba[i+3]=0
    if(x===4&&y===2)rgba[i+3]=100
  }
  return rgba
}
const parts: SemanticPart[]=[
  {id:'front',name:'앞머리',role:'front_hair',side:'center',parentId:'back',zOrder:9,
    points:rect(.5,0,.875,5/6),holes:[rect(.625,1/6,.75,2/6)],pivot:[.625,.2]},
  {id:'back',name:'얼굴',role:'face',side:'center',parentId:null,zOrder:2,
    points:rect(.125,0,.75,5/6),pivot:[.4,.5],
    repairPoints:rect(.5,0,1,1),occludedBy:['front']},
]
test('semantic masks give each alpha-positive pixel a single original owner; holes, fallback and tight crop',()=>{
  const src=pixels()
  const d=splitSemantic(src,w,h,{parts})
  const back=d.parts.find(p=>p.id==='back')!,front=d.parts.find(p=>p.id==='front')!
  const base=d.parts.find(p=>p.id==='base')!
  assert.deepEqual(d.parts.map(p=>p.id),['base','back','front'])
  assert.deepEqual(base.box,{x:0,y:0,width:1,height:5})
  assert.ok(back.box.x===1 && back.box.width>=5)
  assert.equal(front.box.x,4)
  assert.equal(front.box.width,3)
  assert.equal(d.qa.sourceVisiblePixels,35)
  assert.equal(d.qa.assignedVisiblePixels,30)
  assert.equal(d.qa.fallbackVisiblePixels,5)
  assert.equal(d.qa.overlapPixels,9)
  assert.equal(d.qa.rgbaMatchRate,1)
  assert.equal(d.qa.silhouetteIoU,1)
  assert.equal(back.repairRequestedPixels,24)
  assert.equal(back.repairPixels,13) // opaque front pixels only; one transparent hole and one semitransparent pixel excluded
  assert.equal(front.parentId,'back')
  const recon=compositeParts(w,h,d.parts)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=(y*w+x)*4
    const candidates=d.parts.filter(p=>x>=p.box.x&&y>=p.box.y&&x<p.box.x+p.box.width&&y<p.box.y+p.box.height&&p.visibleMask[(y-p.box.y)*p.box.width+x-p.box.x]>0)
    assert.equal(candidates.length,src[k+3]?1:0)
    if(src[k+3])assert.deepEqual(recon.slice(k,k+4),src.slice(k,k+4))
    else assert.equal(recon[k+3],0)
  }
  const repair=new Uint8Array(w*h*4)
  for(let i=0;i<repair.length;i+=4)repair.set([250,3,117,255],i)
  const fitted=mergeHidden(back,repair,w,h,w,h)
  assert.equal(fitted.repairFilledPixels,back.repairPixels)
  for(let i=0;i<back.visibleMask.length;i++){
    const before=back.rgba.slice(i*4,i*4+4),after=fitted.rgba.slice(i*4,i*4+4)
    if(back.repairMask[i])assert.deepEqual([...after],[250,3,117,255])
    else assert.deepEqual(before,after)
  }
  const changed=d.parts.map(p=>p.id==='back'?fitted:p)
  const qa=measureDecomposition(src,w,h,changed,d.qa.overlapPixels)
  assert.equal(qa.rgbaMatchRate,1,'opaque front part covers all repaired pixels at setup')
  assert.equal(qa.silhouetteIoU,1)
  assert.equal(qa.repairFilledPixels,13)
  const tiny=new Uint8Array([255,12,12,255])
  assert.throws(()=>mergeHidden(back,tiny,1,1,w,h),/정합 영역/)
  assert.throws(()=>mergeHidden(back,tiny,1,1,w,h,{x:8,y:0,width:1,height:1}),/정합 좌표/)
  const partially=mergeHidden(back,tiny,1,1,w,h,{x:4,y:0,width:1,height:1})
  assert.equal(partially.repairFilledPixels,1)
  const sparse=measureDecomposition(src,w,h,d.parts.map(p=>p.id==='back'?partially:p))
  assert.equal(sparse.rgbaMatchRate,1)
  assert.ok(sparse.warnings.some(s=>s.includes('일부만')))
})

test('semantic plans reject invalid geometry, unsafe references, depth cycles, and invalid budgets',()=>{
  const valid=semanticPlan.parse({parts})
  assert.equal(valid.parts.length,2)
  for(const input of [
    {parts:[...parts,{...parts[0],zOrder:10}]},
    {parts:[{...parts[0],id:'../evil'},parts[1]]},
    {parts:[{...parts[0],id:'base'},parts[1]]},
    {parts:[{...parts[0],parentId:'missing'},parts[1]]},
    {parts:[parts[0],{...parts[1],parentId:'front'}]},
    {parts:[{...parts[0],zOrder:2},parts[1]]},
    {parts:[{...parts[0],points:[[0,0],[.8,.8],[0,.8],[.8,0]]},parts[1]]},
    {parts:[{...parts[0],holes:[rect(0,0,.2,.2)]},parts[1]]},
    {parts:[{...parts[0],holes:[rect(.55,.2,.7,.4),rect(.6,.25,.8,.5)]},parts[1]]},
    {parts:[parts[0],{...parts[1],occludedBy:['back']}]},
    {parts:[parts[0],{...parts[1],occludedBy:[]}]},
    {parts:[{...parts[0],script:'fetch("secret")'},parts[1]]},
  ]) assert.equal(semanticPlan.safeParse(input).success,false)
  assert.throws(()=>splitSemantic(new Uint8Array(4),100000,100000,{parts}))
  assert.throws(()=>splitSemantic(new Uint8Array(w*h*4),w,h,{parts}),/보이는 픽셀/)
})

test('decomposition routes preserve original bytes, isolate drafts and revision, require approval and expose QA/repair masks',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'WD semantic '))
  process.env.WALLPAPERDIVE_HOME=dir
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const db=await import('../apps/server/storage.ts')
  const server=await import('../apps/server/decomposition.ts')
  const original=await sharp(pixels(),{raw:{width:w,height:h,channels:4}}).png().toBuffer()
  const repair=await sharp({create:{width:w,height:h,channels:4,background:{r:255,g:5,b:3,alpha:1}}}).png().toBuffer()
  const p0=await db.create('semantic')
  const a=await db.store(p0.id,original,'source.png')
  const b=await db.store(p0.id,repair,'estimate.png')
  const p=db.save({...p0,assets:[a,b]})
  const input={id:p.id,revision:p.revision,asset:a.id,plan:{parts}}
  assert.ok(server.decompositionPrompt(p,a.id).includes('top-left'))
  assert.deepEqual(server.parseSemanticPlan('```json\n'+JSON.stringify({parts})+'\n```').parts, semanticPlan.parse({parts}).parts)
  assert.throws(()=>server.parseSemanticPlan('not JSON'))
  await assert.rejects(server.prepareDecomposition(p,{...input,id:crypto.randomUUID()}))
  const d=await server.prepareDecomposition(p,input)
  assert.equal(d.qa.rgbaMatchRate,1)
  const f=d.parts.find(v=>v.id==='back')!
  assert.equal(existsSync(db.local(p.id,'assets',f.asset.id)),false,'draft not saved prematurely')
  const maskMeta=await sharp(server.decompositionBytes(p.id,d.job,'back','repairMask')).metadata()
  assert.equal(maskMeta.width,f.box.width)
  assert.equal(maskMeta.height,f.box.height)
  const composite=await sharp(server.decompositionCompositeBytes(p.id,d.job)).raw().toBuffer()
  const decoded=await sharp(original).raw().toBuffer()
  for(let i=0;i<decoded.length;i+=4)if(decoded[i+3])assert.deepEqual(composite.subarray(i,i+4),decoded.subarray(i,i+4))
  const other=await db.create('other')
  assert.throws(()=>server.getDecompositionDraft(other.id,d.job))
  assert.throws(()=>server.decompositionBytes(p.id,d.job,'../secret'))
  await assert.rejects(server.mergeDecompositionRepair(p,{id:p.id,revision:p.revision,job:d.job,partId:'back',repairAsset:b.id,confirmed:false}))
  const args={id:p.id,revision:p.revision,job:d.job,partId:'back',confirmed:true} as const
  await assert.rejects(server.mergeDecompositionRepair(p,{...args,repairAsset:b.id},repair))
  await assert.rejects(server.mergeDecompositionRepair(p,args,Buffer.from('not PNG')))
  const merged=await server.mergeDecompositionRepair(p,{...args,repairAsset:b.id})
  assert.equal(merged.qa.rgbaMatchRate,1)
  assert.equal(merged.qa.repairFilledPixels,13)
  const back=merged.parts.find(x=>x.id==='back')!
  assert.equal(back.repairSource,b.id)
  assert.notEqual(back.asset.id,f.asset.id)
  assert.equal(existsSync(db.local(p.id,'assets',back.asset.id)),false)
  const accepted=await server.finishDecomposition(p,d.job,true)
  assert.ok(accepted.ok)
  if(!accepted.ok)throw Error('approval failed')
  assert.equal(accepted.parts.length,3)
  assert.equal(db.load(p.id).revision,p.revision,'caller owns the atomic project mutation')
  assert.equal(db.load(p.id).assets.length,2,'draft assets not automatically inserted into project')
  assert.ok(original.equals(db.bytes(p.id,a.id)))
  assert.ok(existsSync(db.local(p.id,'assets',back.asset.id)))
  assert.throws(()=>server.getDecompositionDraft(p.id,d.job))
  const canceled=await server.prepareDecomposition(p,input)
  assert.deepEqual(await server.finishDecomposition(p,canceled.job,false),{ok:false})
  assert.throws(()=>server.getDecompositionDraft(p.id,canceled.job))
  const stale=await server.prepareDecomposition(p,input)
  const pNext=db.save({...p,title:'new revision'})
  assert.throws(()=>server.getDecompositionDraft(p.id,stale.job))
  await assert.rejects(server.finishDecomposition(pNext,stale.job,true))
  await assert.rejects(server.prepareDecomposition(pNext,input))
})
