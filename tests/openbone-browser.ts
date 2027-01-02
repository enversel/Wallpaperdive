/** Optional actual offline file:// WebGL + Canvas2D regression. */
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fixture } from './openbone-fixture'
import {facialBrowserFixture} from './facial-browser-fixture'
import { exportRigHtml } from '../apps/server/openbone'
import type { RigPlayer } from '../packages/openbone-runtime'
import {createRigClip,clipTrigger} from '../packages/rig-clips'
import {newLayer,blank,defaultClickImage,type Project} from '../packages/schema'
import {DocumentStore} from '@openbone/core'
declare global { interface Window { rig:RigPlayer; rigError?:string } }
const f=await fixture(),{document:rigDoc,pngs}=f
const a=createRigClip(rigDoc,[...pngs.keys()],'Cheer',1.2,'wd_action_cheer'),b=createRigClip(a.document,[...pngs.keys()],'Wave',.75,'wd_action_wave')
const store=new DocumentStore(b.document),root=store.doc.skeleton.bones[0]
for(const [id,duration,delta] of [[a.id,1.2,15],[b.id,.75,-15]] as const)store.apply('setKeys',{animation:id,target:'bone',id:root.id,property:'x',keys:[{time:0,value:root.x},{time:duration/2,value:root.x+delta},{time:duration,value:root.x}],replace:true})
const customDoc=store.doc
const bundle=await build({stdin:{contents:"import {loadRig} from './packages/openbone-runtime';window.loadRig=loadRig;import {setRigLoader} from './packages/renderer';import {bootWallpaper} from './packages/wallpaper-host';window.startHost=()=>{setRigLoader(async (...args)=>window.rig=await loadRig(...args));bootWallpaper()}",resolveDir:process.cwd()},bundle:true,platform:'browser',target:'chrome100',write:false})
const dir=await mkdtemp(join(tmpdir(),'wd-bone-browser-'))
try{
 for(const [id,png] of pngs)await writeFile(join(dir,id),png)
 await writeFile(join(dir,'runtime.js'),bundle.outputFiles[0].text)
 await writeFile(join(dir,'index.html'),`<!doctype html><meta charset="utf-8"><script src="./runtime.js"></script><script>
 const images=${JSON.stringify(Object.fromEntries([...pngs].map(([id,png])=>[id,'data:image/png;base64,'+png.toString('base64')])))};
 window.loadRig(${JSON.stringify(rigDoc)},id=>images[id]).then(rig=>window.rig=rig,e=>window.rigError=String(e))
 </script>`)
 await writeFile(join(dir,'standalone.html'),await exportRigHtml(rigDoc,pngs))
 const rigLayer=newLayer();rigLayer.pose.scale=9/16;rigLayer.assetId=f.parts[0].asset.id
 const effectId=f.parts[1].asset.id;rigLayer.trigger='click';rigLayer.action='image';rigLayer.clickImage={...defaultClickImage(effectId),duration:.8,motion:'still'}
 const bg={...newLayer(),color:'#123456',locked:true}
 const scene={...blank('region test'),schemaVersion:2,fit:'stretch',effects:{...blank('region test').effects,weather:'off',clock:false},layers:[bg,{
  ...rigLayer,boneRig:{engine:'openbone',engineVersion:'0.6.0',width:120,height:120,assetIds:[...pngs.keys()],document:customDoc,stateMachine:'Character',enabled:true,parts:[]},
  rigClickRegions:[{id:crypto.randomUUID(),name:'Head',animation:a.id,area:'circle',hx:.5,hy:.25,hw:.2,hh:.2,cooldown:3},{id:crypto.randomUUID(),name:'Hand',animation:b.id,area:'rect',hx:.75,hy:.6,hw:.2,hh:.2,cooldown:.4}]
 }]} as unknown as Project
 await writeFile(join(dir,'host.html'),`<!doctype html><style>body{margin:0}canvas{display:block}</style><canvas></canvas><script src="./runtime.js"></script><script>
 window.scene=${JSON.stringify(scene)};window.rigTextures=${JSON.stringify(Object.fromEntries([...pngs].map(([id,png])=>[id,'data:image/png;base64,'+png.toString('base64')])))};window.effectDraws=0;const originalDraw=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(...args){if(this.canvas===document.querySelector('canvas')&&args[0] instanceof HTMLImageElement&&args[0].src===window.rigTextures[${JSON.stringify(effectId)}])window.effectDraws++;return originalDraw.apply(this,args)};window.startHost()
 </script>`)

 // Actual offline host with both features on. One known merged eye pair,
 // alpha masks and live OpenBone geometry, not a mocked player.
 const face=await facialBrowserFixture(),faceLayer=face.project.layers[0],fr=faceLayer.boneRig!
 const wave=createRigClip(fr.document,fr.assetIds,'Tracked click',.7,'wd_action_tracked')
 fr.document=wave.document as unknown as Record<string,unknown>
 faceLayer.pose={...faceLayer.pose,x:.55,y:.55,scale:.55}
 faceLayer.gaze={enabled:true,strength:1,smoothness:0}
 faceLayer.rigClickRegions=[{id:crypto.randomUUID(),name:'Tracked',animation:wave.id,area:'rect',hx:.75,hy:.5,hw:.14,hh:.22,cooldown:.1}]
 face.project.fit='contain';face.project.effects={...face.project.effects,weather:'off',clock:false,cameraTracking:{enabled:true,x:.16,y:.12,smoothness:0}}
 face.project.layers.unshift({...newLayer(),color:'#123456',locked:true})
 await writeFile(join(dir,'gaze-host.html'),`<!doctype html><style>body{margin:0}canvas{display:block}</style><canvas></canvas><script src="./runtime.js"></script><script>
 window.scene=${JSON.stringify(face.project)};window.rigTextures=${JSON.stringify(Object.fromEntries(Object.entries(face.files).map(([id,b64])=>[id,'data:image/png;base64,'+b64])))};const draw=CanvasRenderingContext2D.prototype.drawImage;
 CanvasRenderingContext2D.prototype.drawImage=function(...args){if(this.canvas===document.querySelector('canvas')&&window.rig&&args[0]===window.rig.canvas){const m=this.getTransform();window.lastRigDraw={x:m.e,y:m.f,w:args[3]*m.a,h:args[4]*m.d};}return draw.apply(this,args)};window.startHost()
 </script>`)

 for(const disabled of [false,true]){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:disabled?['--disable-webgl']:['--enable-unsafe-swiftshader']})
  try{
   const page=await browser.newPage()
   const external:string[]=[];const errors:string[]=[]
   page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())})
   page.on('pageerror',e=>errors.push(e.message))
   await page.goto(pathToFileURL(join(dir,'index.html')).href)
   await page.waitForFunction(()=>window.rig||window.rigError,{},{timeout:10_000})
   assert.equal(await page.evaluate(()=>window.rigError),undefined)
   // Test retained frame after browser compositor, not just immediate synchronous draw.
   const initial=await page.evaluate(()=>{
    const r=window.rig;const c=document.createElement('canvas');c.width=120;c.height=120;const ctx=c.getContext('2d')!;ctx.drawImage(r.draw(),0,0)
    return {backend:r.backend,alpha:ctx.getImageData(60,60,1,1).data[3],state:Object.values(r.states)[0]}
   })
   assert.equal(initial.alpha,255);assert.equal(initial.state,'Idle')
   if(disabled)assert.equal(initial.backend,'canvas2d')
   else assert.equal(initial.backend,'webgl2')
   await page.evaluate(()=>window.rig.pause())
   await page.waitForTimeout(150)
   assert.equal(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=120;c.height=120;const ctx=c.getContext('2d')!;ctx.drawImage(window.rig.draw(),0,0);return ctx.getImageData(60,60,1,1).data[3]}),255)
   assert.equal(await page.evaluate(()=>{
    const r=window.rig;const c=document.createElement('canvas');c.width=120;c.height=120;const ctx=c.getContext('2d')!
    r.seek(1.5);ctx.drawImage(r.draw(),0,0);const a=c.toDataURL();ctx.clearRect(0,0,120,120)
    r.seek(7.5);ctx.drawImage(r.draw(),0,0);const b=c.toDataURL();r.seek(0);ctx.clearRect(0,0,120,120);ctx.drawImage(r.draw(),0,0)
    return a===b&&b!==c.toDataURL()
   }),true)
   const moved=await page.evaluate(()=>{
    const r=window.rig;r.resume();r.pointer('move',62,35);r.advance(.05)
    const hover=Object.values(r.states)[0];r.pointer('down',62,35);r.pointer('up',62,35);r.advance(.05)
    const react=Object.values(r.states)[0]
    r.pointer('down',62,35);r.pointer('up',62,35);r.advance(.05)
    r.pointer('move',-10,-10);for(let i=0;i<80;i++)r.advance(1/60)
    const idle=Object.values(r.states)[0]
    r.seek(1.5);const seekState=Object.values(r.states)[0];r.draw();r.resize(240,180);r.draw();const size=[r.canvas.width,r.canvas.height]
    r.dispose();return {hover,react,idle,seekState,size,ready:r.ready}
   })
   assert.deepEqual(moved,{hover:'Hover',react:'React',idle:'Idle',seekState:'Idle',size:[240,180],ready:false})
   assert.deepEqual(external,[]);assert.deepEqual(errors,[])
   console.log('Offline host runtime:',initial.backend,'passed')
   await page.setViewportSize({width:400,height:400});await page.goto(pathToFileURL(join(dir,'host.html')).href)
   await page.waitForFunction(()=>window.rig?.ready);await page.waitForTimeout(150)
   const state=()=>page.evaluate(()=>Object.values(window.rig.states)[0])
   await page.mouse.click(200,100)
   await page.waitForFunction(name=>Object.values(window.rig.states)[0]===name,clipTrigger(a.id))
   await page.waitForFunction(()=>(window as any).effectDraws>0)
   assert.equal(await state(),clipTrigger(a.id),'image effect and native clip run together')
   await page.mouse.click(256,240);assert.equal(await state(),clipTrigger(a.id),'running clip cannot be interrupted')
   await page.waitForFunction(()=>['Idle','Hover'].includes(Object.values(window.rig.states)[0]??''))
   await page.mouse.click(200,100);await page.waitForTimeout(120);assert.ok(['Idle','Hover'].includes((await state())??''),'head region cooldown prevents repeat')
   await page.mouse.click(256,240);await page.waitForFunction(name=>Object.values(window.rig.states)[0]===name,clipTrigger(b.id))
   await page.waitForFunction(()=>['Idle','Hover'].includes(Object.values(window.rig.states)[0]??''))
   await page.mouse.click(20,20);await page.waitForTimeout(120);assert.ok(['Idle','Hover'].includes((await state())??''),'unmapped region has no reaction')
   assert.deepEqual(external,[]);assert.deepEqual(errors,[])
   console.log('Offline host left-click zones, independent cooldown, two custom native clips and return passed',initial.backend)
   // A non-16:9 live rig and a 16:9 background must receive exactly the
   // same viewport transform. The old per-asset contain calculation makes
   // the character substantially smaller than this expected geometry.
   await page.setViewportSize({width:2560,height:1080})
   const geometry=async(fit:'cover'|'contain'|'stretch')=>page.evaluate(async fit=>{
    const result=await new Promise<{x:number;y:number;w:number;h:number}>((resolve,reject)=>{
      const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage
      const timeout=setTimeout(()=>{proto.drawImage=draw;reject(Error('rig frame not drawn'))},3000)
      proto.drawImage=function(...args:any[]){
        if(this.canvas===document.querySelector('canvas')&&args[0]===window.rig.canvas){
          const m=this.getTransform()
          clearTimeout(timeout);proto.drawImage=draw
          resolve({x:m.e,y:m.f,w:args[3]*m.a,h:args[4]*m.d})
        }
        return Reflect.apply(draw,this,args)
      }
      window.wallpaperPropertyListener.applyUserProperties({wd_fit:{value:fit}})
    })
    return result
   },fit)
   const cover=await geometry('cover'),contain=await geometry('contain'),stretch=await geometry('stretch')
   assert.deepEqual(cover,{x:560,y:-180,w:1440,h:1440})
   assert.deepEqual(contain,{x:740,y:0,w:1080,h:1080})
   assert.deepEqual(Object.fromEntries(Object.entries(stretch).map(([k,v])=>[k,Math.round(v)])),{x:560,y:0,w:1440,h:1080})
   await geometry('contain')
   await page.mouse.click(1550,648)
   await page.waitForFunction(name=>Object.values(window.rig.states)[0]===name,clipTrigger(b.id))
   await page.waitForFunction(()=>['Idle','Hover'].includes(Object.values(window.rig.states)[0]??''))
   // Even if the character is enlarged beyond the artboard, side bars
   // neither show any layer nor allow the rig's click regions to activate.
   await page.evaluate(()=>window.wallpaperPropertyListener.applyUserProperties({wd_subject_scale:{value:200}}))
   await page.waitForTimeout(150)
   const bar=await page.evaluate(()=>Array.from(document.querySelector('canvas')!.getContext('2d')!.getImageData(20,540,1,1).data))
   assert.deepEqual(bar,[...scene.background.slice(1).match(/../g)!.map(v=>parseInt(v,16)),255])
   await page.mouse.click(20,540);await page.waitForTimeout(120)
   assert.ok(['Idle','Hover'].includes((await state())??''))
   console.log('Ultrawide 16:9 composition: live rig relative scale, stretch geometry, letterbox clipping passed')


   // Both render backends must move only the iris in the native artboard.
   await page.setViewportSize({width:800,height:400})
   await page.goto(pathToFileURL(join(dir,'gaze-host.html')).href)
   await page.waitForFunction(()=>window.rig?.ready&&(window as any).lastRigDraw)
   const irisCentroid=()=>page.evaluate(()=>{
    const r=window.rig,c=document.createElement('canvas');c.width=r.canvas.width;c.height=r.canvas.height
    const ctx=c.getContext('2d')!;ctx.drawImage(r.draw(),0,0);const data=ctx.getImageData(0,0,c.width,c.height).data;let sum=0,n=0
    for(let i=0;i<data.length/4;i++)if(data[i*4]<145&&data[i*4+1]<135&&data[i*4+2]>105&&data[i*4+2]>data[i*4]+18&&data[i*4+3]>150){sum+=i%c.width;n++}
    return n?sum/n/c.width:0
   })
   const baseIris=await irisCentroid(),baseDraw=await page.evaluate(()=>(window as any).lastRigDraw)
   assert(baseIris>.3&&baseIris<.7)
   await page.mouse.move(790,130);await page.waitForFunction(()=>window.rig.gazeStatus().eyes===2)
   await page.waitForTimeout(160)
   const gazeIris=await irisCentroid(),movedDraw=await page.evaluate(()=>(window as any).lastRigDraw)
   assert.ok(gazeIris>baseIris+.004,'native iris follows right cursor '+JSON.stringify({baseIris,gazeIris}))
   assert.ok(movedDraw.x<baseDraw.x-50&&Math.abs(movedDraw.w-baseDraw.w)<.01,'camera pans without different per-layer scales')
   const outsideBar=await page.evaluate(()=>Array.from(document.querySelector('canvas')!.getContext('2d')!.getImageData(3,200,1,1).data))
   assert.deepEqual(outsideBar,[...face.project.background.slice(1).match(/../g)!.map(v=>parseInt(v,16)),255])
   // Dispatch a click at the actual last displayed camera-transformed region.
   await page.evaluate(({x,y,w,h})=>window.dispatchEvent(new MouseEvent('click',{clientX:x+w*.75,clientY:y+h*.5,button:0})),movedDraw)
   await page.waitForFunction(name=>Object.values(window.rig.states)[0]===name,clipTrigger(wave.id))
   await page.waitForFunction(()=>['Idle','Hover'].includes(Object.values(window.rig.states)[0]??''))
   await page.evaluate(()=>document.documentElement.dispatchEvent(new MouseEvent('mouseleave')))
   await page.waitForTimeout(160)
   const neutral=await irisCentroid(),centerDraw=await page.evaluate(()=>(window as any).lastRigDraw)
   assert.ok(Math.abs(neutral-baseIris)<.007,'iris recenters');assert.ok(Math.abs(centerDraw.x-baseDraw.x)<.01,'camera recenters')
   assert.deepEqual(external,[]);assert.deepEqual(errors,[])
   console.log('Offline camera + native eye gaze, inverse click and neutral return passed',initial.backend)
   if(!disabled){
    await page.goto(pathToFileURL(join(dir,'standalone.html')).href)
    const canvas=page.locator('canvas').first()
    await canvas.waitFor({timeout:10_000})
    assert.ok(await canvas.evaluate(c=>c instanceof HTMLCanvasElement&&c.width>0&&c.height>0))
    assert.deepEqual(external,[]);assert.deepEqual(errors,[])
    console.log('Official standalone HTML offline canvas loaded')
   }
  }finally{await browser.close()}
 }
}finally{await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
