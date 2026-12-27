import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import {MAX_SEMANTIC_PARTS} from '../packages/rig-limits.ts'
import {semanticPlan} from '../packages/decomposition.ts'
import {anchoredOcclusion} from '../packages/anchored.ts'
import {assemblyPlan} from '../packages/assembly.ts'
import {newLayer} from '../packages/schema.ts'
import {instantiateRig} from '../packages/openbone-runtime.ts'

test('64 semantic parts pass the real SAM request, checkpoint, occlusion, rig, storage and runtime contracts',async(t)=>{
 const cwd=process.cwd(),temp=fs.mkdtempSync(path.join(os.tmpdir(),'wd-sam-limit-')),oldHome=process.env.WALLPAPERDIVE_HOME
 process.env.WALLPAPERDIVE_HOME=path.join(temp,'projects')
 fs.mkdirSync(process.env.WALLPAPERDIVE_HOME)
 t.after(()=>{process.chdir(cwd);if(oldHome===undefined)delete process.env.WALLPAPERDIVE_HOME;else process.env.WALLPAPERDIVE_HOME=oldHome;fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:100})})
 const {parseDiveAnalysis,prepareRig,decideRig}=await import('../apps/server/dive.ts')
 const {prepareDecomposition,prepareAnchoredOcclusion,finishDecomposition,recoverAnchoredDraft}=await import('../apps/server/decomposition.ts')
 const w=80,h=80,source=Buffer.alloc(w*h*4)
 fs.mkdirSync(path.join(temp,'scripts'));fs.mkdirSync(path.join(temp,'masks'))
 const rawParts=await Promise.all(Array.from({length:MAX_SEMANTIC_PARTS},async(_,i)=>{
  const x=i%8*10+1,y=Math.floor(i/8)*10+1,id='part_'+i,mask=Buffer.alloc(w*h)
  for(let dy=0;dy<8;dy++)for(let dx=0;dx<8;dx++){
   const j=(y+dy)*w+x+dx;mask[j]=255;source.set([50+i,150,200,255],4*j)
  }
  await sharp(mask,{raw:{width:w,height:h,channels:1}}).png().toFile(path.join(temp,'masks',id+'.png'))
  return {id,name:id,role:'hair' as const,side:'center' as const,zOrder:i,points:[[x/w,y/h],[(x+8)/w,y/h],[(x+8)/w,(y+8)/h],[x/w,(y+8)/h]],pivot:[(x+4)/w,(y+4)/h]}
 }))
 source.set([1,2,3,255],0) // preserved non-rig residual
 const plan=parseDiveAnalysis(JSON.stringify({parts:rawParts}),true).plan
 assert.equal(plan.parts.length,64)
 const overflow={parts:[...plan.parts,{...plan.parts[0],id:'extra',zOrder:64}]}
 assert.throws(()=>semanticPlan.parse(overflow),/64/)
 assert.throws(()=>parseDiveAnalysis(JSON.stringify(overflow),true),/65개.*64개/)
 const order={parts:plan.parts.map(p=>({id:p.id,zOrder:63-p.zOrder,parentId:null,pivot:p.pivot}))}
 assert.equal(anchoredOcclusion.parse(order).parts.length,64)
 assert.equal(assemblyPlan.parse({parts:plan.parts.map((p,i)=>({id:p.id,name:p.name,role:p.role,side:p.side,parentId:null,zOrder:i,components:[i+1],rotation:0,target:{x:.1,y:.1,width:.1,height:.1},pivot:[.5,.5]})),ignored:[]}).parts.length,64)
 fs.writeFileSync(path.join(temp,'scripts','segmentation-engine.mjs'),`import fs from 'node:fs';import path from 'node:path';const [op,req,res]=process.argv.slice(2),id='efficientsam-ti';
 if(op==='list')console.log(JSON.stringify({engines:[{id,name:'Fixture',requirements:'CPU',sourceUrl:'https://example.invalid',downloadBytes:0,installed:true}],selected:id}));
 else if(op==='predict'){const input=JSON.parse(fs.readFileSync(req,'utf8'));if(input.parts.length!==64)throw Error('part count');const parts=input.parts.map(p=>{const maskPath=path.join(path.dirname(res),p.id+'.png');fs.copyFileSync(path.join('masks',p.id+'.png'),maskPath);return {id:p.id,maskPath,score:.95}});fs.writeFileSync(res,JSON.stringify({width:80,height:80,parts,engineId:id,provider:'cpu'}))}else throw Error('unknown op')`)
 process.chdir(temp)
 const db=await import('../apps/server/storage.ts')
 const png=await sharp(source,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
 const p0=await db.create('SAM limit'),asset=await db.store(p0.id,png,'source.png'),layer=newLayer(asset)
 const p=db.save({...p0,assets:[{...asset,category:'캐릭터'}],layers:[layer]})
 const ref={id:p.id,revision:p.revision,asset:asset.id}
 const cut=await prepareDecomposition(p,{...ref,plan,anchored:true,samEngine:'efficientsam-ti'})
 assert.equal(cut.anchored?.sam?.parts.length,64)
 assert.equal(cut.anchored?.sam?.unassignedPixels,1)
 assert.equal(cut.qa.rgbaMatchRate,1)
 assert.equal(cut.parts.length,65)
 const ordered=await prepareAnchoredOcclusion(p,{id:p.id,revision:p.revision,job:cut.job,order,confirmed:true,samReviewed:true})
 assert.equal(ordered.qa.rgbaMatchRate,1)
 await finishDecomposition(p,ordered.job,false)
 const recovered=await recoverAnchoredDraft(p,ref)
 assert.equal(recovered.anchored?.sam?.parts.length,64)
 assert.equal(recovered.qa.rgbaMatchRate,1)
 const rig=await prepareRig(p,{id:p.id,revision:p.revision,job:recovered.job,confirmed:true,motion:{idleDuration:6}})
 assert.equal(rig.bone.parts.length,64);assert.equal(rig.stats.slots,64)
 assert.ok(rig.stats.bones>80)
 const approved=await decideRig(p,{id:p.id,revision:p.revision,job:rig.job,accept:true})
 assert.ok('bone' in approved&&approved.bone&&approved.assets)
 if(!('bone'in approved)||!approved.bone||!approved.assets)throw Error('rig approval')
 const saved=db.save({...p,schemaVersion:2,assets:[...p.assets,...approved.assets.filter(a=>!p.assets.some(x=>x.id===a.id))],layers:[{...layer,boneRig:approved.bone}]})
 const reloaded=db.load(saved.id)
 assert.equal(reloaded.layers[0].boneRig?.parts.length,64)
 const player=instantiateRig(reloaded.layers[0].boneRig!.document,reloaded.layers[0].boneRig!.assetIds)
 player.advance(1);player.dispose()
 assert.deepEqual(db.bytes(p.id,asset.id),png)
})
