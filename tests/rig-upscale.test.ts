import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import {upscaleTexture,extendNeutralRgb,checkUpscaleBudget} from '../apps/server/rig-upscale.ts'
import {fixture} from './openbone-fixture.ts'
import {remapRigTextures,restoreRigTextures} from '../packages/rig-textures.ts'
import {boneRig,type Asset} from '../packages/schema.ts'
import {renderRigPreview,createRig} from '../apps/server/openbone.ts'
import {createHash} from 'node:crypto'
import {createRigPack} from '../apps/server/rig-pack.ts'
import {readZip} from '@openbone/export'
const signal=new AbortController().signal
const scale=(s:number)=>(png:Buffer,w:number,h:number)=>sharp(png).resize(w*s,h*s,{kernel:'nearest'}).png().toBuffer()
test('both native scales preserve exact alpha support and opaque seams',async()=>{
 const rgb=new Uint8Array([240,5,5,0, 4,100,30,255, 20,40,80,120, 0,0,0,0])
 assert.deepEqual([...extendNeutralRgb(rgb,2,2).slice(0,3)],[4,100,30])
 const png=await sharp(rgb,{raw:{width:2,height:2,channels:4}}).png().toBuffer()
 for(const s of [2,4] as const)for(const target of [2,4] as const){
  const calls:number[][]=[];const output=await upscaleTexture(png,2,2,signal,(png,w,h)=>{calls.push([w,h]);return scale(s)(png,w,h)},s,target)
  const {data,info}=await sharp(output).raw().toBuffer({resolveWithObject:true})
  assert.equal(info.width,2*target);assert.equal(info.height,2*target);assert.deepEqual(calls,s===2&&target===4?[[32,32],[64,64]]:[[32,32]])
  for(let y=0;y<2*target;y++)for(let x=0;x<2*target;x++){
   const old=rgb[(Math.floor(y/target)*2+Math.floor(x/target))*4+3],a=data[(y*2*target+x)*4+3]
   if(old===0||old===255)assert.equal(a,old);else assert(a>0&&a<255)
  }
 }
})
for(const target of [2,4] as const)test('OpenBone '+target+'× textures keep logical bones, meshes, UVs, animation and restore exactly',async()=>{
 const {parts,document,manifest,pngs}=await fixture()
 const rig=boneRig.parse({engine:'openbone',engineVersion:'0.6.0',width:120,height:120,assetIds:[...pngs.keys()],document,stateMachine:manifest.stateMachine,enabled:true,parts:parts.map(p=>({id:p.id,name:p.name,role:p.role,assetId:p.asset.id,box:p.box,restored:0}))})
 const original=structuredClone(rig),all:Asset[]=[],map=new Map<string,Asset>(),high=new Map<string,Buffer>()
 for(const p of parts){
  const a={...p.asset,name:p.name,source:'fixture',alpha:true,bytes:p.png.length};all.push(a)
  const out=await upscaleTexture(p.png,a.width,a.height,signal,scale(2),2,target),newAsset={...a,id:createHash('sha256').update(out).digest('hex')+'.png',width:a.width*target,height:a.height*target,bytes:out.length,derivedFrom:a.id}
  all.push(newAsset);map.set(a.id,newAsset);high.set(newAsset.id,out)
 }
 const next=remapRigTextures(rig,map,target)
 assert.equal(next.textureScale,target);assert.equal(boneRig.parse(next).textureScale,target)
 assert.deepEqual(rig,original)
 assert.deepEqual({...next.document,images:document.images},document)
 assert.deepEqual(next.parts.map(x=>x.box),rig.parts.map(x=>x.box))
 const restored=restoreRigTextures(next,all);assert.deepEqual(JSON.parse(JSON.stringify(restored)),JSON.parse(JSON.stringify(rig)))
 const before=await renderRigPreview(rig.document,pngs,0,'Idle',2),after=await renderRigPreview(next.document,high,0,'Idle',2)
 assert.equal((await sharp(after).metadata()).width,240)
 const a=await sharp(before).raw().toBuffer(),b=await sharp(after).raw().toBuffer()
 const count=(x:Buffer)=>x.filter((v,i)=>i%4===3&&v>128).length
 assert(Math.abs(count(a)-count(b))/count(a)<.03)
})

test('4× second pass can be cancelled and corrupt intermediate output is rejected',async()=>{
 const png=await sharp({create:{width:40,height:40,channels:4,background:'#abcdef'}}).png().toBuffer()
 const controller=new AbortController();let calls=0
 await assert.rejects(upscaleTexture(png,40,40,controller.signal,async(p,w,h)=>{calls++;controller.abort();return scale(2)(p,w,h)},2,4),/abort/i)
 assert.equal(calls,1)
 await assert.rejects(upscaleTexture(png,40,40,signal,async(p,w,h)=>scale(1)(p,w,h),2,4),/해상도 오류/)
})
test('4× keeps aggregate texture budget and supports 1280px-long cropped parts',async()=>{
 assert.doesNotThrow(()=>checkUpscaleBudget(960,1280,[{width:300,height:1280}],[],4))
 assert.throws(()=>checkUpscaleBudget(1280,1280,Array.from({length:7},()=>({width:1000,height:1000})),[],4),/예산 초과/)
 assert.doesNotThrow(()=>checkUpscaleBudget(1280,1280,Array.from({length:7},()=>({width:1000,height:1000})),[],2))
 const png=await sharp({create:{width:40,height:1280,channels:4,background:'#abcdef'}}).png().toBuffer()
 const calls:number[][]=[]
 const result=await upscaleTexture(png,40,1280,signal,(p,w,h)=>{calls.push([w,h]);return scale(2)(p,w,h)},2,4)
 assert.deepEqual(calls,[[40,1280],[80,2560]])
 const m=await sharp(result).metadata();assert.equal(m.width,160);assert.equal(m.height,5120)
})

test('4× texture over 4096px keeps logical dimensions and is packable',async()=>{
 const source=await sharp({create:{width:40,height:1280,channels:4,background:'#0ac'}}).png().toBuffer()
 const a:Asset={id:createHash('sha256').update(source).digest('hex')+'.png',width:40,height:1280,name:'tall.png',source:'fixture',bytes:source.length,alpha:true}
 const box={x:10,y:0,width:40,height:1280}
 const {document,manifest}=await createRig({width:60,height:1280,parts:[{id:'tall',name:'tall',role:'torso',side:'center',parentId:null,zOrder:0,pivot:[.5,.5],box,asset:a,png:source}]})
 const rig=boneRig.parse({engine:'openbone',engineVersion:'0.6.0',width:60,height:1280,assetIds:[a.id],document,stateMachine:manifest.stateMachine,enabled:true,parts:[{id:'tall',name:'tall',role:'torso',assetId:a.id,box,restored:0}]})
 const png=await upscaleTexture(source,a.width,a.height,signal,scale(4),4,4)
 const high:Asset={...a,id:createHash('sha256').update(png).digest('hex')+'.png',width:160,height:5120,bytes:png.length,derivedFrom:a.id}
 const next=remapRigTextures(rig,new Map([[a.id,high]]),4)
 assert.deepEqual(next.parts[0].box,box)
 const archive=await createRigPack(next.document,new Map([[high.id,png]]),'fixture')
 const entries=await readZip(archive)
 const original=entries.find(e=>e.name==='textures/'+high.id);assert(original);assert.deepEqual(Buffer.from(original.data),png)
 const atlas=entries.filter(e=>e.name.startsWith('atlas/')&&e.name.endsWith('.png'))
 assert(atlas.length>0)
 assert((await Promise.all(atlas.map(e=>sharp(Buffer.from(e.data)).metadata()))).some(m=>(m.height??0)>=5120||(m.width??0)>=5120),'native atlas must not silently downsample')
})
