import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync,writeFileSync,rmSync,linkSync,unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {scopedSeeRefinement,refineSeeOwnership} from '../packages/see-through.ts'
import {semanticPlan,splitSemantic,compositeParts,type SemanticPart} from '../packages/decomposition.ts'
const rect=(x:number,y:number,w:number,h:number):SemanticPart['points']=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const part=(id:string,role:SemanticPart['role'],zOrder:number,points=rect(0,0,1,1)):SemanticPart=>({id,name:id,role,side:'center',parentId:null,zOrder,points,pivot:[.5,.5]})
test('See-through raster/depth validation and scoped SAM preserve every unrelated owner and exact RGBA',async()=>{
 // Match production: Windows temporary paths can use DOS 8.3 aliases.
 const dir=realpathSync.native(mkdtempSync(path.join(tmpdir(),'wd-see-test-')))
 try{
  const {readSeePrediction}=await import('../apps/server/sam.ts')
  const w=8,h=4,n=w*h,rgba=Buffer.alloc(n*4),owners=Buffer.alloc(n),depth=Buffer.alloc(n*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=y*w+x,owner=x<3?1:x<6?2:0
   rgba.set([20+x,160-y,100,255],4*i)
   owners[i]=owner;depth.set([owner===1?200:owner===2?80:255,owner===1?200:owner===2?80:255,owner===1?200:owner===2?80:255,owner?255:0],4*i)
  }
  writeFileSync(path.join(dir,'ownership.png'),await sharp(owners,{raw:{width:w,height:h,channels:1}}).png().toBuffer())
  writeFileSync(path.join(dir,'depth.png'),await sharp(depth,{raw:{width:w,height:h,channels:4}}).png().toBuffer())
  const raw={width:w,height:h,engineId:'see-through-v3-nf4',provider:'cuda',parts:[{id:'st_legwear',name:'legwear',role:'leg',box:[0,0,3,4],pixels:12,depth:200/255},{id:'st_objects',name:'objects',role:'accessory',box:[3,0,6,4],pixels:12,depth:80/255}],overlapPixels:8,unassignedPixels:8,ownerFile:'ownership.png',depthFile:'depth.png'}
  const initial=await readSeePrediction(dir,raw,rgba,w,h,'fixture')
  // An extra hard link must remain forbidden, regardless of root spelling.
  const alias=path.join(dir,'linked-owner.png')
  linkSync(path.join(dir,'ownership.png'),alias)
  try{await assert.rejects(readSeePrediction(dir,raw,rgba,w,h,'fixture'),/링크 수/)}
  finally{unlinkSync(alias)}
  assert.equal(initial.audit.kind,'see-through');assert.equal(initial.audit.parts[0].depth,200/255)
  assert(initial.plan.parts[0].zOrder<initial.plan.parts[1].zOrder)
  assert.deepEqual(compositeParts(w,h,splitSemantic(rgba,w,h,initial.plan,undefined,initial.raster).parts),new Uint8Array(rgba))
  const revised={parts:[{...initial.plan.parts[0],name:'attempted change'},...initial.plan.parts.slice(1),part('thigh','thigh',3),part('shin','shin',4)]}
  const canonical=scopedSeeRefinement(initial.plan,revised,'st_legwear')
  assert.equal(canonical.parts.find(p=>p.id==='st_legwear')?.name,'legwear')
  const mask=new Uint8Array(n);for(let y=0;y<h;y++)for(let x=0;x<w;x++)mask[y*w+x]=y<2?1:2
  const result=refineSeeOwnership(initial.plan,initial.raster,canonical,'st_legwear',{ids:['thigh','shin'],owners:mask,overlapPixels:0},rgba)
  assert(!result.plan.parts.some(p=>p.id==='st_legwear'),'empty prior owner dropped only after all its pixels were preserved')
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const id=result.raster.ids[result.raster.owners[y*w+x]-1]
   assert.equal(id,x<3?(y<2?'thigh':'shin'):x<6?'st_objects':undefined)
  }
  assert.deepEqual(compositeParts(w,h,splitSemantic(rgba,w,h,result.plan,undefined,result.raster).parts),new Uint8Array(rgba))
  assert.throws(()=>refineSeeOwnership(initial.plan,initial.raster,canonical,'st_legwear',{ids:['thigh','shin'],owners:new Uint8Array(n).fill(1),overlapPixels:0},rgba),/shin/)
  await assert.rejects(readSeePrediction(dir,{...raw,unassignedPixels:7},rgba,w,h,'fixture'),/통계/)
  const baseRef=semanticPlan.parse({parts:[...initial.plan.parts,part('new_prop','accessory',3)]})
  const base=refineSeeOwnership(initial.plan,initial.raster,baseRef,'base',{ids:['new_prop'],owners:new Uint8Array(n).fill(1),overlapPixels:0},rgba)
  assert.equal(base.counts[0],0);assert.deepEqual(base.raster.owners.slice(0,3),new Uint8Array(3).fill(1))
 }finally{rmSync(dir,{recursive:true,force:true})}
})
test('STR native candidate reader keeps hidden generated pixels and orders depth without projecting visible source', async()=>{
 const dir=realpathSync.native(mkdtempSync(path.join(tmpdir(),'wd-str-test-')))
 try{
  const {readStrPrediction}=await import('../apps/server/sam.ts')
  const w=7,h=5,n=w*h
  const parts=await Promise.all([{id:'st_face',name:'face',role:'face',meanDepth:.7,color:[255,128,30,255]},{id:'st_front_hair',name:'front hair',role:'front_hair',meanDepth:.2,color:[120,30,255,255]}].map(async p=>{
   const rgba=Buffer.alloc(n*4),depth=Buffer.alloc(n,Math.round(p.meanDepth*255))
   for(let i=0;i<n;i++)rgba.set(p.color,4*i)
   const rgbaFile=p.id+'.png',depthFile=p.id+'_depth.png'
   writeFileSync(path.join(dir,rgbaFile),await sharp(rgba,{raw:{width:w,height:h,channels:4}}).png().toBuffer())
   writeFileSync(path.join(dir,depthFile),await sharp(depth,{raw:{width:w,height:h,channels:1}}).png().toBuffer())
   const {color,...part}=p
   return {...part,rgbaFile,depthFile}
  }))
  const engine='see-through-v3-bf16',raw={width:w,height:h,engineId:engine,provider:'cuda',parts}
  const result=await readStrPrediction(dir,raw,w,h,engine)
  assert.deepEqual(result.parts.map(p=>p.id),['st_front_hair','st_face'])
  assert.deepEqual([...result.parts[1].rgba.subarray(0,4)],[255,128,30,255])
  assert.equal(result.parts[1].depth[0],Math.round(.7*255))
  await assert.rejects(readStrPrediction(dir,raw,w,h,'see-through-v3-nf4'),/불일치/)
  await assert.rejects(readStrPrediction(dir,{...raw,parts:[{...parts[0],rgbaFile:parts[1].rgbaFile}]},w,h,engine),/ID 불일치/)
 }finally{rmSync(dir,{recursive:true,force:true})}
})
