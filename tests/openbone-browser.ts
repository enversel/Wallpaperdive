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
import { exportRigHtml } from '../apps/server/openbone'
import type { RigPlayer } from '../packages/openbone-runtime'
declare global { interface Window { rig:RigPlayer; rigError?:string } }
const {document:rigDoc,pngs}=await fixture()
const bundle=await build({stdin:{contents:"import {loadRig} from './packages/openbone-runtime';window.loadRig=loadRig",resolveDir:process.cwd()},bundle:true,platform:'browser',target:'chrome100',write:false})
const dir=await mkdtemp(join(tmpdir(),'wd-bone-browser-'))
try{
 for(const [id,png] of pngs)await writeFile(join(dir,id),png)
 await writeFile(join(dir,'runtime.js'),bundle.outputFiles[0].text)
 await writeFile(join(dir,'index.html'),`<!doctype html><meta charset="utf-8"><script src="./runtime.js"></script><script>
 const images=${JSON.stringify(Object.fromEntries([...pngs].map(([id,png])=>[id,'data:image/png;base64,'+png.toString('base64')])))};
 window.loadRig(${JSON.stringify(rigDoc)},id=>images[id]).then(rig=>window.rig=rig,e=>window.rigError=String(e))
 </script>`)
 await writeFile(join(dir,'standalone.html'),await exportRigHtml(rigDoc,pngs))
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
