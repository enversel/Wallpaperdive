/** Native runtime proof in a real offline browser: no external asset paths. */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {halfFixture,artWidth,artHeight,red,blue,blend} from './half-occlusion-fixture'
import type {RigPlayer} from '../packages/openbone-runtime'
import {exportRigHtml} from '../apps/server/openbone'
const bundle=await build({stdin:{contents:"import {loadRig} from './packages/openbone-runtime';window.loadRig=loadRig;import {setRigLoader} from './packages/renderer';import {bootWallpaper} from './packages/wallpaper-host';window.startHost=()=>{setRigLoader(async (...args)=>window.rig=await loadRig(...args));bootWallpaper()}",resolveDir:process.cwd()},bundle:true,platform:'browser',target:'chrome100',write:false})
const dir=await mkdtemp(join(tmpdir(),'wd-half-browser-'))
try{
 await writeFile(join(dir,'runtime.js'),bundle.outputFiles[0].text)
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox']:[]})
 try{
  const page=await browser.newPage(),external:string[]=[],errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message));page.on('request',req=>{if(/^https?:/.test(req.url()))external.push(req.url())})
  for(const above of [false,true]){
   const f=await halfFixture(above),assets=Object.fromEntries([...f.pngs].map(([id,png])=>[id,'data:image/png;base64,'+png.toString('base64')]))
   await writeFile(join(dir,'index.html'),`<!doctype html><meta charset="utf-8"><script src="./runtime.js"></script><script>const images=${JSON.stringify(assets)};window.loadRig(${JSON.stringify(f.document)},id=>images[id]).then(r=>window.rig=r,e=>window.rigError=String(e))</script>`)
   await page.goto(pathToFileURL(join(dir,'index.html')).href)
   await page.waitForFunction(()=>!!(window as unknown as {rig:RigPlayer}).rig)
   const frame=await page.evaluate(({w,h})=>{
    const player=(window as unknown as {rig:RigPlayer}).rig
    const frames:number[][][]=[]
    for(const time of [0,3,0]){
     player.seek(time)
     const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
     const g=canvas.getContext('2d')!;g.drawImage(player.draw(),0,0)
     frames.push([[22,24],[13,24],[36,24],[26,21],[32,24]].map(([x,y])=>Array.from(g.getImageData(x,y,1,1).data)))
    }
    const [initial,moved,end]=frames,backend=player.backend
    player.dispose();return {initial,moved,end,backend}
   },{w:artWidth,h:artHeight})
   const near=(a:number[],b:number[])=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=3),JSON.stringify({a,b,above}))
   near(frame.initial[0],blend);near(frame.initial[1],red);near(frame.initial[2],blue);near(frame.initial[3],red)
   near(frame.moved[0],red);near(frame.moved[4],blend);near(frame.end[0],blend)
   assert.equal(frame.backend,'canvas2d')
   await writeFile(join(dir,'standalone.html'),await exportRigHtml(f.document,f.pngs))
   await page.goto(pathToFileURL(join(dir,'standalone.html')).href)
   await page.waitForFunction(()=>!!(window as unknown as {wdRig:RigPlayer}).wdRig)
   const offline=await page.evaluate(()=>{
    const r=(window as unknown as {wdRig:RigPlayer}).wdRig;r.pause();r.seek(0)
    const canvas=r.draw(),g=canvas.getContext('2d')!
    return Array.from(g.getImageData(22,24,1,1).data)
   })
   near(offline,blend)
  }
  assert.deepEqual(external,[]);assert.deepEqual(errors,[])
  console.log('Offline browser: real weighted moving hair, alpha hole, eye order both ways; Canvas2D half occlusion passed')
 }finally{await browser.close()}
}finally{await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
