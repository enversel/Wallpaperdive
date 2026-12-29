import assert from 'node:assert/strict'
import test from 'node:test'
import { createDocument, validate, type OpenBoneDocument, type MeshAttachment } from '@openbone/core'
import { OpenBoneInstance } from '@openbone/runtime'
import { CanvasRenderer } from '@openbone/render-canvas'
import { createCanvas } from '@napi-rs/canvas'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

/** Synthetic native OpenBone fixture, no generated or user artwork. Native test is independent of WD's document allowlist. */
function nativeFixture(){
 const document=createDocument('Deform and clip',{width:80,height:80,originX:40,originY:40})
 const source=createCanvas(8,8), ctx=source.getContext('2d')
 ctx.fillStyle='#fa2020';ctx.fillRect(0,0,8,8)
 const png=source.toBuffer('image/png'), asset=createHash('sha256').update(png).digest('hex')+'.png'
 document.images=[{id:'red',name:'red',src:asset,width:8,height:8}]
 const root=document.skeleton.bones[0];root.id='test_root'
 document.skeleton.bones.push({...root,id:'clip_bone',name:'clip bone',parent:root.id})
 function slot(id:string,bone:string){document.skeleton.slots.push({id,name:id,bone,color:'#ffffff',attachment:id,blend:'normal'})}
 const mesh=(name:string,quad:number[]):MeshAttachment=>({type:'mesh',name,image:'red',vertices:quad,uvs:[0,1,1,1,1,0,0,0],triangles:[0,1,2,0,2,3],hull:4,color:'#ffffff'})
 const mask={type:'clipping' as const,name:'mask',vertices:[-10,-10,10,-10,10,10,-10,10],end:'eye'}
 const eye=mesh('eye',[-18,-7,18,-7,18,7,-18,7])
 const weighted=mesh('weighted',[-12,-30,-2,-30,-2,-18,-12,-18]);weighted.weights=Array.from({length:4},(_,i)=>[
  {bone:root.id,x:weighted.vertices[i*2],y:weighted.vertices[i*2+1],weight:.6},
  {bone:'clip_bone',x:weighted.vertices[i*2],y:weighted.vertices[i*2+1],weight:.4},
 ])
 slot('mask','clip_bone');slot('eye',root.id);slot('weighted',root.id)
 document.skeleton.skins[0].attachments={mask:{mask},eye:{eye},weighted:{weighted}}
 const zero=Array(8).fill(0), grow=[0,0,10,0,10,0,0,0], key=(value:number[])=>[{time:0,value:zero,curve:'linear' as const},{time:1,value,curve:'linear' as const}]
 document.animations=[{id:'motion',name:'motion',duration:1,timelines:[
  {target:'bone',id:'clip_bone',property:'scaleX',keys:[{time:0,value:1,curve:'linear'},{time:1,value:2,curve:'linear'}]},
  {target:'deform',id:'eye',attachment:'eye',property:'offsets',keys:key(grow)},
  {target:'deform',id:'weighted',attachment:'weighted',property:'offsets',keys:key(grow)},
 ],events:[]}]
 return {document,source,png}
}
function pose(doc:OpenBoneDocument, t:number){const instance=new OpenBoneInstance(doc);instance.play('motion',false);instance.advance(t);instance.advance(0);return instance}

test('OpenBone 0.6 native clipping and deform poses, incl. weighted local offset convention',()=>{
 const {document,source}=nativeFixture()
 assert.deepEqual(validate(document).filter(x=>x.level==='error'),[])
 const a=pose(document,0), b=pose(document,.5), c=pose(document,1)
 try{
  for(const [instance,t] of [[a,0],[b,.5],[c,1]] as const){
   const items=instance.drawList()
   assert.deepEqual(items.map(i=>i.slot.data.id),['eye','weighted'])
   assert.ok(items[0].clip);assert.equal(items[1].clip,undefined,'end slot inclusive; following slots are not clipped')
   assert.equal(items[0].clip.polygon[2],10*(1+t),'mask scales via its bone')
   assert.ok(Math.abs(items[0].vertices[2]-(18+10*t))<1e-4,'unweighted offset is slot bone local')
   const expected=(-2+10*t)*(.6+.4*(1+t))
   assert.ok(Math.abs(items[1].vertices[2]-expected)<1e-4,'weighted offset is shared per vertex inside each influence local space')
   const canvas=createCanvas(80,80), ctx=canvas.getContext('2d')
   new CanvasRenderer(ctx as unknown as CanvasRenderingContext2D,()=>source as any).render(instance.skeleton,{background:null})
   assert.equal(ctx.getImageData(40,40,1,1).data[3],255)
   assert.equal(ctx.getImageData(40+13,40,1,1).data[3],t===0?0:255,'interior of expanding clip becomes visible')
   assert.equal(ctx.getImageData(40+24,40,1,1).data[3],0,'outside clip remains transparent')
   assert.equal(ctx.getImageData(40-8,40+24,1,1).data[3],255,'following weighted mesh remains visible outside mask')
  }
 }finally{a.dispose();b.dispose();c.dispose()}
})

// Opt-in on Chromium-equipped builders. In a browser this exercises actual WebGL2 stencil and
// browser Canvas2D pixels through a local file URL, without CDN scripts or external image fetches.
test('native Canvas2D and WebGL2 perform equivalent animated clip and deform offline',{skip:!process.env.WD_NATIVE_BROWSER},async()=>{
 const {document,png}=nativeFixture()
 const dir=await mkdtemp(join(tmpdir(),'wd-native-clip-'))
 try{
  const bundle=await build({stdin:{contents:`import {OpenBoneInstance} from '@openbone/runtime';import {CanvasRenderer} from '@openbone/render-canvas';import {WebGLRenderer} from '@openbone/render-webgl';window.renderNative=async(doc,data,backend,t)=>{const image=new Image();image.src=data;await image.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=80;const instance=new OpenBoneInstance(doc);instance.play('motion',false);instance.advance(t);instance.advance(0);let renderer;if(backend==='webgl2'){if(!canvas.getContext('webgl2',{stencil:true,premultipliedAlpha:true,preserveDrawingBuffer:true}))throw Error('no GL');renderer=new WebGLRenderer(canvas,()=>image);renderer.render(instance.skeleton,{x:0,y:0,zoom:1},[0,0,0,0])} else {renderer=new CanvasRenderer(canvas.getContext('2d'),()=>image);renderer.render(instance.skeleton,{background:null})} const sample=document.createElement('canvas');sample.width=sample.height=80;const ctx=sample.getContext('2d');ctx.drawImage(canvas,0,0);const alpha=[[40,40],[53,40],[64,40],[32,64]].map(([x,y])=>ctx.getImageData(x,y,1,1).data[3]);instance.dispose();renderer.dispose?.();return alpha}`,resolveDir:process.cwd()},bundle:true,platform:'browser',target:'chrome100',write:false})
  await writeFile(join(dir,'native.js'),bundle.outputFiles[0].text)
  await writeFile(join(dir,'index.html'),'<!doctype html><script src="native.js"></script>')
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/lib/chromium/chromium')?'/usr/bin/chromium':undefined),args:['--enable-unsafe-swiftshader']})
  try{
   const page=await browser.newPage(), remote:string[]=[]
   page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url())})
   await page.goto(pathToFileURL(join(dir,'index.html')).href)
   for(const backend of ['canvas2d','webgl2'])for(const t of [0,.5,1]){
    const alpha=await page.evaluate(async ({doc,data,backend,t})=> (window as any).renderNative(doc,data,backend,t),{doc:document,data:'data:image/png;base64,'+png.toString('base64'),backend,t})
    assert.deepEqual(alpha,[255,t===0?0:255,0,255],`${backend} @ ${t}s`)
   }
   assert.deepEqual(remote,[])
  }finally{await browser.close()}
 }finally{await rm(dir,{recursive:true,force:true})}
})
