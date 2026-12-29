import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import {upscaleTexture,extendNeutralRgb} from '../apps/server/rig-upscale.ts'
import {fixture} from './openbone-fixture.ts'
import {remapRigTextures,restoreRigTextures} from '../packages/rig-textures.ts'
import {boneRig,type Asset} from '../packages/schema.ts'
import {renderRigPreview} from '../apps/server/openbone.ts'
import {createHash} from 'node:crypto'
const signal=new AbortController().signal
const scale=(s:number)=>(png:Buffer,w:number,h:number)=>sharp(png).resize(w*s,h*s,{kernel:'nearest'}).png().toBuffer()
test('both native scales preserve exact alpha support and opaque seams',async()=>{
 const rgb=new Uint8Array([240,5,5,0, 4,100,30,255, 20,40,80,120, 0,0,0,0])
 assert.deepEqual([...extendNeutralRgb(rgb,2,2).slice(0,3)],[4,100,30])
 const png=await sharp(rgb,{raw:{width:2,height:2,channels:4}}).png().toBuffer()
 for(const s of [2,4] as const){
  const output=await upscaleTexture(png,2,2,signal,scale(s),s)
  const {data,info}=await sharp(output).raw().toBuffer({resolveWithObject:true})
  assert.equal(info.width,4);assert.equal(info.height,4)
  for(let y=0;y<4;y++)for(let x=0;x<4;x++){
   const old=rgb[(Math.floor(y/2)*2+Math.floor(x/2))*4+3],a=data[(y*4+x)*4+3]
   if(old===0||old===255)assert.equal(a,old);else assert(a>0&&a<255)
  }
 }
})
test('OpenBone supersampled textures keep logical bones, meshes, UVs, animation and restore exactly',async()=>{
 const {parts,document,manifest,pngs}=await fixture()
 const rig=boneRig.parse({engine:'openbone',engineVersion:'0.6.0',width:120,height:120,assetIds:[...pngs.keys()],document,stateMachine:manifest.stateMachine,enabled:true,parts:parts.map(p=>({id:p.id,name:p.name,role:p.role,assetId:p.asset.id,box:p.box,restored:0}))})
 const original=structuredClone(rig),all:Asset[]=[],map=new Map<string,Asset>(),high=new Map<string,Buffer>()
 for(const p of parts){
  const a={...p.asset,name:p.name,source:'fixture',alpha:true,bytes:p.png.length};all.push(a)
  const out=await upscaleTexture(p.png,a.width,a.height,signal,scale(2),2),newAsset={...a,id:createHash('sha256').update(out).digest('hex')+'.png',width:a.width*2,height:a.height*2,bytes:out.length,derivedFrom:a.id}
  all.push(newAsset);map.set(a.id,newAsset);high.set(newAsset.id,out)
 }
 const next=remapRigTextures(rig,map,2)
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
