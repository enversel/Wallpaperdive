import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {isPsdLash} from '../packages/psd-eye-material.ts'
import {foregroundFrame} from '../packages/dday-foreground.ts'
import {semanticPlan,compositeParts,type DecomposedPart} from '../packages/decomposition.ts'
import {rigHalfOcclusion} from '../packages/half-occlusion-renderer'
import {validateRigDocument} from '../packages/openbone-contract.ts'
import {restoreRigTextures} from '../packages/rig-textures.ts'
const dir=mkdtempSync(join(tmpdir(),'wd-psd-eye-'));process.env.WALLPAPERDIVE_HOME=dir
const {writeLayeredPsd,readLayeredPsd}=await import('../apps/server/psd.ts')
const {decodePsdClosedLash}=await import('../apps/server/psd-brow.ts')
const db=await import('../apps/server/storage.ts'),d=await import('../apps/server/decomposition.ts')
const {prepareRig,decideRig,rigPartBytes}=await import('../apps/server/dive.ts')
const {prepareDraftUpscale}=await import('../apps/server/rig-upscale.ts')
const W=120,H=100,w=68,h=18
const svg=(width:number,height:number,body:string)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'">'+body+'</svg>')
const png=(width:number,height:number,body:string)=>sharp(svg(width,height,body)).png().toBuffer()
const open=await png(w,h,'<path d="M4 12 Q34 -4 64 12" stroke="#802040" stroke-width="3" fill="none"/>')
const closed=await png(w,h,'<path d="M4 5 Q34 20 64 5" stroke="#802040" stroke-width="3" fill="none"/>')
async function framed(){
 const f=foregroundFrame(w,h,1024,48),v=await sharp(closed).resize(f.width,f.height,{kernel:'linear'}).png().toBuffer()
 return sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).composite([{input:v,left:f.x,top:f.y}]).png().toBuffer()
}
test('pre-rig closed lash targets only independent named lash; fixed frame transparent variant required',async()=>{
 assert(isPsdLash({role:'eye',name:'Left_eyelash'}));assert(isPsdLash({role:'eye',name:'속눈썹'}))
 assert(!isPsdLash({role:'eye',name:'eyewhite'}));assert(!isPsdLash({role:'eye',name:'eyes'}));assert(!isPsdLash({role:'brow',name:'eyebrow'}))
 const v=await decodePsdClosedLash(await framed(),open,w,h),m=await sharp(v).metadata()
 assert(m.hasAlpha);assert.equal(m.width,w);assert.equal(m.height,h)
 await assert.rejects(decodePsdClosedLash(await png(1024,1024,''),open,w,h))
 await assert.rejects(decodePsdClosedLash(await png(1024,1024,'<rect width="1024" height="1024" fill="blue"/>'),open,w,h))
})
test('approved alternate persists in hidden PSD layer, remaps through upscale and native rig without altering setup or animating',async t=>{
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const face=await png(90,80,'<rect width="90" height="80" rx="5" fill="#fff4db"/>')
 const part=async(id:string,name:string,role:DecomposedPart['role'],x:number,y:number,width:number,height:number,zOrder:number,art:Buffer,parentId:string|null)=>{
  const rgba=await sharp(art).ensureAlpha().raw().toBuffer(),visibleMask=new Uint8Array(width*height)
  let visiblePixels=0
  for(let i=0;i<visibleMask.length;i++)if(rgba[i*4+3]){visibleMask[i]=255;visiblePixels++}
  return {id,name,role,side:'center' as const,parentId,zOrder,pivot:[(x+width/2)/W,(y+height/2)/H] as [number,number],box:{x,y,width,height},rgba,visibleMask,repairMask:new Uint8Array(width*height),visiblePixels,repairPixels:0,repairFilledPixels:0,repairRequestedPixels:0}
 }
 const hair=await png(30,60,'<path d="M0 0H30V60L8 30Z" fill="#303040"/>')
 const parts:DecomposedPart[]=[await part('face','face','face',15,10,90,80,1,face,null),{...await part('lash','eyelash','eye',26,35,w,h,2,open,'face'),halfOccludedBy:['hair']},await part('hair','front_hair','front_hair',40,10,30,60,3,hair,'face')]
 const plan=semanticPlan.parse({parts:parts.map(({id,name,role,side,zOrder,pivot,parentId,halfOccludedBy,box:b})=>({id,name,role,side,zOrder,pivot,parentId,halfOccludedBy,points:[[b.x/W,b.y/H],[(b.x+b.width)/W,b.y/H],[(b.x+b.width)/W,(b.y+b.height)/H],[b.x/W,(b.y+b.height)/H]]}))})
 const base=await db.create('eye fixture',false),asset=await db.store(base.id,await sharp(compositeParts(W,H,parts),{raw:{width:W,height:H,channels:4}}).png().toBuffer(),'source.png')
 const p=db.save({...base,assets:[asset]}),ref={id:p.id,revision:p.revision},input={...ref,asset:asset.id,confirmed:true}
 const imported=await d.importDecompositionPsd(p,input,writeLayeredPsd(W,H,asset.id,plan,parts))
 const before=d.decompositionCompositeBytes(p.id,imported.job),src=d.decompositionBytes(p.id,imported.job,'lash')
 const original=imported.parts.find(x=>x.id==='lash')!.asset.id
 await assert.rejects(d.applyPsdClosedLashes(p,imported.job,[{id:'face',original:imported.parts[0].asset.id,png:closed}]))
 await assert.rejects(d.applyPsdClosedLashes(p,imported.job,[{id:'lash',original,png:src}]))
 const updated=await d.applyPsdClosedLashes(p,imported.job,[{id:'lash',original,png:closed}])
 assert.deepEqual(updated.parts,imported.parts);assert.deepEqual(updated.plan,imported.plan)
 assert.deepEqual(d.decompositionCompositeBytes(p.id,imported.job),before);assert.deepEqual(d.decompositionBytes(p.id,imported.job,'lash'),src)
 assert.equal(updated.closedLashes?.length,1)
 const exported=d.exportDecompositionPsd(p,{...ref,job:updated.job,confirmed:true})
 const round=readLayeredPsd(exported,W,H,asset.id);assert.equal(round.parts.length,3);assert.deepEqual(round.plan.parts.find(v=>v.id==='lash')?.halfOccludedBy,['hair']);assert.equal(round.closedLashes.length,1);assert.deepEqual(round.closedLashes[0].box,parts[1].box)
 for(const old of parts)assert.deepEqual(round.parts.find(x=>x.id===old.id)!.rgba,new Uint8Array(old.rgba))
 const reimported=await d.importDecompositionPsd(p,input,exported)
 assert.equal(reimported.closedLashes?.[0].asset.id,updated.closedLashes![0].asset.id)
 const without=await prepareRig(p,{...ref,job:reimported.job,confirmed:true,motion:{idleDuration:6,sway:0,blink:false,reaction:false}})
 const native=validateRigDocument(without.bone.document,without.bone.assetIds)
 const lashSlot=native.skeleton.slots.find(s=>s.name==='eye 1')!,att=native.skeleton.skins[0].attachments[lashSlot.id]
 assert(att.closed_lash);assert.equal(rigHalfOcclusion(native)[0]?.target,lashSlot.id);assert.notEqual(lashSlot.attachment,'closed_lash')
 assert.equal(native.animations.some(a=>a.timelines.some(t=>t.target==='slot'&&t.property==='attachment')),false)
 assert.deepEqual(rigPartBytes(p.id,without.job,reimported.closedLashes![0].asset.id),d.decompositionClosedLashBytes(p.id,reimported.job,'lash'))
 const token=await prepareDraftUpscale(p,{...ref,job:reimported.job,engine:'realcugan-2x',scale:2,confirmed:true},new AbortController().signal,async(png,w,h)=>sharp(png).resize(w*2,h*2,{kernel:'nearest'}).png().toBuffer())
 assert.equal(token.parts,4)
 const withUpscale=await prepareRig(p,{...ref,job:reimported.job,confirmed:true,upscaleToken:token.token,motion:{idleDuration:6,sway:0,blink:false,reaction:false}})
 const up=validateRigDocument(withUpscale.bone.document,withUpscale.bone.assetIds),closedAtt=up.skeleton.skins[0].attachments[lashSlot.id].closed_lash
 assert(closedAtt.type==='region');assert.equal(up.images.find(i=>i.id===closedAtt.image)!.width,w*2)
 const result=await decideRig(p,{...ref,job:withUpscale.job,accept:true});assert('assets'in result&&result.assets)
 const restored=restoreRigTextures(withUpscale.bone,result.assets!)
 const restoredDoc=validateRigDocument(restored.document,restored.assetIds)
 assert.deepEqual(rigHalfOcclusion(restoredDoc),rigHalfOcclusion(native));assert.deepEqual(restoredDoc.images,native.images)
 assert.deepEqual(restoredDoc.skeleton.skins[0].attachments[lashSlot.id],native.skeleton.skins[0].attachments[lashSlot.id])
 assert.deepEqual(restoredDoc.skeleton.skins[0].attachments,up.skeleton.skins[0].attachments) // original-size coordinates, native weights and variants survive texture restoration
 assert.deepEqual(restoredDoc.animations,up.animations)
 assert.equal(restoredDoc.animations.length,native.animations.length)
})
