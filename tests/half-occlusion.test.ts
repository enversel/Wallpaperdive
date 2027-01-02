import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import {wpdlSchema,makeUecoPlan,uecoRaster,splitUecoLayer,autoHiddenMask,type Wpdl,type ULayer} from '../packages/ueco'
import {compositeParts,semanticPlan} from '../packages/decomposition'
import {writeLayeredPsd,readLayeredPsd} from '../apps/server/psd'
import {renderRigPreview} from '../apps/server/openbone'
import {halfFixture,artWidth,red,blue,blend} from './half-occlusion-fixture'
import {rigHalfOcclusion} from '../packages/half-occlusion-renderer'
import {validateRigDocument} from '../packages/openbone-contract'
import {createRigClip} from '../packages/rig-clips'
import {halfOcclusionRegions,applyHalfOcclusionRegion,pruneHalfOcclusionReferences} from '../packages/half-occlusion'

const color=(rgba:ArrayLike<number>,w:number,x:number,y:number)=>Array.from({length:4},(_,i)=>rgba[(y*w+x)*4+i])
const almost=(a:number[],b:number[],max=2)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=max),JSON.stringify({a,b}))
const W=64,H=64,hash='a'.repeat(64)+'.png'
const polygon=(id:string,name:string,role:ULayer['role'],x:number,y:number,w:number,h:number,halfOccludedBy?:string[]):ULayer=>({id,name,role,side:'center',points:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],closed:true,strokes:[],halfOccludedBy})
const eye=polygon('eye','Eye','eye',10,20,24,12,['hair']),hair=polygon('hair','Hair','front_hair',20,12,20,28)
function wpdl(layers:ULayer[]):Wpdl{return wpdlSchema.parse({format:'WPDL',version:1,asset:hash,width:W,height:H,layers,excludeUnassigned:true,initialCap:11})}
function paint(dst:Uint8Array,x0:number,y0:number,x1:number,y1:number,rgba:number[]){for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)dst.set(rgba,(y*W+x)*4)}
function fixture(layers:ULayer[]){
 const d=wpdl(layers),src=new Uint8Array(W*H*4);paint(src,10,20,34,32,red);paint(src,20,12,40,40,blue)
 const plan=makeUecoPlan(d,src,null)
 const pieces=plan.parts.map((p,i)=>{
  const candidate=new Uint8Array(p.box.width*p.box.height*4);for(let k=0;k<candidate.length;k+=4)candidate.set(p.layer.id==='eye'?red:blue,k)
  return uecoRaster(src,W,p,plan.parts.length-i,{box:p.box,rgba:candidate}).part
 })
 const sem=semanticPlan.parse({parts:pieces.map(p=>({id:p.id,name:p.name,role:p.role,side:p.side,parentId:null,zOrder:p.zOrder,halfOccludedBy:p.halfOccludedBy,pivot:p.pivot,points:p===pieces.find(x=>x.id==='eye')?eye.points.map(([x,y])=>[x/W,y/H]):hair.points.map(([x,y])=>[x/W,y/H])}))})
 return {d,src,plan,pieces,sem}
}
test('WPDL half occlusion owns source visibly at either layer order, uses unblended hidden target candidate and PSD roundtrips',()=>{
 let previous:Uint8Array|undefined
 for(const layers of [[eye,hair],[hair,eye]]){
  const {d,src,plan,pieces,sem}=fixture(layers)
  assert.deepEqual(wpdlSchema.parse(JSON.parse(JSON.stringify(d))).layers.find(x=>x.id==='eye')!.halfOccludedBy,['hair'])
  const t=pieces.find(p=>p.id==='eye')!
  assert.equal(plan.parts.find(p=>p.layer.id==='eye')!.hiddenCount,14*12)
  assert.equal(autoHiddenMask(d,'eye',src)[24*W+22],1)
  assert.deepEqual(color(t.rgba,t.box.width,22-t.box.x,24-t.box.y),red,'target independent art not original blue hair')
  const composite=compositeParts(W,H,pieces)
  almost(color(composite,W,23,24),blend);assert.deepEqual(color(composite,W,13,24),red);assert.deepEqual(color(composite,W,37,24),blue)
  if(previous)assert.deepEqual(composite,previous);previous=composite
  const saved=writeLayeredPsd(W,H,hash,sem,pieces)
  const open=readLayeredPsd(saved,W,H,hash)
  assert.deepEqual(open.plan.parts.find(p=>p.id==='eye')!.halfOccludedBy,['hair'])
  assert.deepEqual(compositeParts(W,H,open.parts),composite)
  const reopened=open.parts.find(p=>p.id==='eye')!
  assert.deepEqual(color(reopened.rgba,reopened.box.width,22-reopened.box.x,24-reopened.box.y),red)
 }
})
test('reject malformed filter references, remove deleted source, preserve split occluder refs',()=>{
 assert.throws(()=>wpdl([{...eye,halfOccludedBy:['eye']},hair]))
 assert.throws(()=>wpdl([{...eye,halfOccludedBy:['absent']},hair]))
 assert.throws(()=>wpdl([{...eye,halfOccludedBy:['hair','hair']},hair]))
 const cut=splitUecoLayer(wpdl([eye,hair]),'hair',[[20,12],[30,12],[30,40],[20,40]],'hair_second')
 assert.deepEqual(cut.layers.find(p=>p.id==='eye')!.halfOccludedBy,['hair','hair_second'])
 assert.deepEqual(pruneHalfOcclusionReferences(cut.layers.filter(p=>p.id!=='hair')).find(p=>p.id==='eye')!.halfOccludedBy,['hair_second'])
})
test('multiple half occluders are a union, no change outside overlap and unrelated opaque layers remain',()=>{
 const all=(id:string,rgba:number[],halfOccludedBy?:string[])=>({id,box:{x:0,y:0,width:1,height:1},rgba:new Uint8Array(rgba),halfOccludedBy})
 const t=all('eye',red,['hair1','hair2']),h1=all('hair1',blue),h2=all('hair2',blue),cover=all('unrelated',[0,255,0,255])
 for(const layers of [[t,h1,h2],[h1,t,h2],[h1,h2,t]]){
  const dst=new Uint8Array(4);assert.equal(halfOcclusionRegions(layers,1,1).length,1)
  applyHalfOcclusionRegion({x:0,y:0,width:1,height:1},layers,dst);almost([...dst],blend)
 }
 const dst=new Uint8Array(4)
 applyHalfOcclusionRegion({x:0,y:0,width:1,height:1},[t,h1,h2,cover],dst);assert.deepEqual([...dst],[0,255,0,255])
 applyHalfOcclusionRegion({x:0,y:0,width:1,height:1},[t,cover,h1,h2],dst);assert.deepEqual([...dst],blue)
 const absent=all('hair1',[0,0,0,0]),original=new Uint8Array(red)
 assert.equal(applyHalfOcclusionRegion({x:0,y:0,width:1,height:1},[t,absent],original),0)
 assert.deepEqual([...original],red)
})
test('native OpenBone half occlusion follows actual weighted mesh motion, holes, either order; preserved through validator and clip edits',async()=>{
 for(const eyeAbove of [false,true]){
  const f=await halfFixture(eyeAbove),ids=[...f.pngs.keys()]
  const rules=rigHalfOcclusion(f.document);assert.equal(rules.length,1)
  const validated=validateRigDocument(JSON.parse(JSON.stringify(f.document)),ids)
  assert.deepEqual(rigHalfOcclusion(validated),rules)
  const edited=createRigClip(validated,ids,'test',2)
  assert.deepEqual(rigHalfOcclusion(edited.document),rules)
  assert.throws(()=>validateRigDocument({...validated,wdHalfOcclusion:[{target:'missing',sources:[rules[0].target]}]},ids))
  assert.ok(f.manifest.stats.weightedMeshes>0)
  const setup=await sharp(await renderRigPreview(validated,f.pngs,0)).ensureAlpha().raw().toBuffer()
  almost(color(setup,artWidth,22,24),blend);almost(color(setup,artWidth,13,24),red);almost(color(setup,artWidth,36,24),blue)
  almost(color(setup,artWidth,26,21),red) // actual transparent hole must not dim.
  const moved=await sharp(await renderRigPreview(validated,f.pngs,3)).ensureAlpha().raw().toBuffer()
  almost(color(moved,artWidth,22,24),red);almost(color(moved,artWidth,32,24),blend)
  const end=await sharp(await renderRigPreview(validated,f.pngs,6)).ensureAlpha().raw().toBuffer()
  almost(color(end,artWidth,22,24),blend)
 }
})
