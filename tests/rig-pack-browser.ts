/** Actual authenticated export route, extracted local HTML playback, source untouched. Run after npm run build. */
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {remapRigTextures} from '../packages/rig-textures'
import {upscaleTexture} from '../apps/server/rig-upscale'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {readZip} from '@openbone/export'
import {fixture} from './openbone-fixture'
import {blank,newLayer,project,type BoneRig,type Asset} from '../packages/schema'
const dir=await mkdtemp(join(tmpdir(),'wd-pack-'))
const {document,parts,pngs,preview}=await fixture(),p=blank('Pack fixture'),l=newLayer()
p.assets=parts.map(a=>({...a.asset,name:a.name+'.png',bytes:a.png.length,source:'fixture',alpha:true,transparent:true}))
const previewId=createHash('sha256').update(preview).digest('hex')+'.png'
p.assets.push({id:previewId,name:'source.png',width:document.width,height:document.height,bytes:preview.length,source:'fixture',alpha:true,transparent:true})
l.assetId=previewId;p.schemaVersion=2
l.boneRig={engine:'openbone',engineVersion:'0.6.0',stateMachine:'Character',enabled:true,width:document.width,height:document.height,assetIds:[...pngs.keys()],document:document as unknown as BoneRig['document'],parts:parts.map(a=>({id:a.id,name:a.name,role:a.role,assetId:a.asset.id,box:a.box,restored:0}))}
// Persist a genuine 4× rig (original PNGs also retained), then exercise
// the normal export and runtime at a larger display coverage than the artboard.
const high=new Map<string,Asset>()
for(const part of parts){
 const a=p.assets.find(v=>v.id===part.asset.id)!
 const png=await upscaleTexture(part.png,a.width,a.height,new AbortController().signal,(p,w,h)=>sharp(p).resize(w*4,h*4,{kernel:'nearest'}).png().toBuffer(),4,4)
 const b:Asset={...a,id:createHash('sha256').update(png).digest('hex')+'.png',width:a.width*4,height:a.height*4,bytes:png.length,derivedFrom:a.id}
 high.set(a.id,b);p.assets.push(b);pngs.set(b.id,png)
}
l.boneRig=remapRigTextures(l.boneRig,high,4)
// Landscape scene plus off-centre, non-16:9 live character.
l.pose={...l.pose,x:.35,y:.55,scale:.35}
p.layers=[{...newLayer(),color:'#123456',locked:true},l]
p.effects={...p.effects,clock:true,clockStyle:'bold',clockColor:'#ffffff',weather:'off',cx:.7,cy:.3,parallax:0,pulse:0,audio:false}
project.parse(p)
await mkdir(join(dir,p.id,'assets'),{recursive:true})
await mkdir(join(dir,p.id,'revisions'),{recursive:true})
const saved=JSON.stringify(p)
await writeFile(join(dir,p.id,'wallpaperdive.json'),saved)
for(const [id,png] of pngs)await writeFile(join(dir,p.id,'assets',id),png)
await writeFile(join(dir,p.id,'assets',previewId),preview)
for(const a of p.assets)await writeFile(join(dir,p.id,'assets',a.id+'.json'),JSON.stringify(a))
const port=process.env.WD_PACK_TEST_PORT||'47871',url='http://127.0.0.1:'+port
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...process.env,PORT:port,WALLPAPERDIVE_HOME:dir},stdio:['ignore','pipe','inherit']})
try {
 let output='';server.stdout.on('data',c=>{output+=String(c)})
 for(let i=0;i<100&&!output.includes('Wallpaperdive '+url);i++){await new Promise(r=>setTimeout(r,150));if(server.exitCode!==null)break}
 assert.match(output,/Wallpaperdive http:/)
 // HTTP roundtrip is exercised even on headless machines without Chromium.
 const html=await (await fetch(url)).text()
 const token=html.match(/<meta name="session" content="([a-f0-9]+)"/)?.[1]
 assert.ok(token,'fresh auth token')
 const request=(revision:number,headers:Record<string,string>)=>fetch(url+'/dive/asset-pack',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id:p.id,revision,layer:l.id})})
 const headers={Origin:url,'X-WD':token}
 assert.equal((await request(p.revision,{})).status,403)
 assert.ok(!(await request(p.revision+1,headers)).ok)
 const response=await request(p.revision,headers)
 if(!response.ok)throw Error(await response.text())
 assert.match(response.headers.get('content-type')??'',/application\/zip/)
 assert.match(response.headers.get('content-disposition')??'',/OpenBone-character\.zip/)
 const entries=await readZip(new Uint8Array(await response.arrayBuffer()))
 for(const a of high.values())assert(entries.some(e=>e.name==='textures/'+a.id&&Buffer.from(e.data).equals(pngs.get(a.id)!)))
 const pack=join(dir,'pack')
 for(const e of entries){const file=join(pack,e.name);await mkdir(dirname(file),{recursive:true});await writeFile(file,e.data)}
 assert.equal(await readFile(join(dir,p.id,'wallpaperdive.json'),'utf8'),saved)
 console.log('Authenticated native asset pack route, stale and unauthorized rejection, unmodified source OK')
 if(process.env.WD_PACK_API_ONLY!=='1'){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--enable-unsafe-swiftshader']})
  try{
   const page=await browser.newPage(),errors:string[]=[],external:string[]=[]
   page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())})
   await page.goto(pathToFileURL(join(pack,'preview.html')).href)
   const canvas=page.locator('canvas').first();await canvas.waitFor({timeout:10_000})
   assert.ok(await canvas.evaluate(c=>c instanceof HTMLCanvasElement&&c.width>0&&c.height>0))
   assert.deepEqual(external,[]);assert.deepEqual(errors,[])
   console.log('Offline native pack preview canvas OK')
   // Reproduce the user's actual editor workflow from a saved rig project.
   const studio=await browser.newPage({viewport:{width:1440,height:900}})
   const studioErrors:string[]=[];studio.on('pageerror',e=>studioErrors.push(e.message))
   await studio.addInitScript(()=>{
     const draw=CanvasRenderingContext2D.prototype.drawImage
     CanvasRenderingContext2D.prototype.drawImage=function(...args:any[]){
       if(this.canvas.hasAttribute('data-agent-scene')&&args[0] instanceof HTMLCanvasElement&&args.length===5){
         const m=this.getTransform()
         ;(window as any).rigGeometry={x:m.e,y:m.f,w:args[3]*m.a,h:args[4]*m.d,raster:args[0].width}
       }
       return Reflect.apply(draw,this,args)
     }
     const fillText=CanvasRenderingContext2D.prototype.fillText
     CanvasRenderingContext2D.prototype.fillText=function(...args:any[]){
       if(this.canvas.hasAttribute('data-agent-scene')&&/^\d{2}:\d{2}/.test(args[0])){
         const m=this.getTransform()
         ;(window as any).clockGeometry={x:m.e+args[1]*m.a,y:m.f+args[2]*m.d,size:parseFloat(this.font.match(/([0-9.]+)px/)?.[1]??'0')*m.d}
       }
       return Reflect.apply(fillText,this,args)
     }
   })
   await studio.goto(url)
   await studio.locator('button.project').filter({hasText:p.title}).waitFor()
   await studio.getByRole('button',{name:'내보내기',exact:true}).click()
   await studio.getByLabel('미리보기 해상도').selectOption('2560 × 1080')
   const fit=studio.getByLabel('화면 맞춤',{exact:true})
   const checkGeometry=async(mode:string,expected:{x:number;y:number;w:number;h:number})=>{
     await fit.selectOption(mode)
     await studio.waitForFunction(expected=>{
       const g=(window as any).rigGeometry
       return g&&Object.entries(expected).every(([k,v])=>Math.abs(g[k]-v)<.1)
     },expected)
   }
   // Live rig has a square artboard; the layer's authored relative size is
   // 35% of composition width, both before and after the fit switch.
   await checkGeometry('cover',{x:448,y:164,w:896,h:896})
   await checkGeometry('contain',{x:656,y:258,w:672,h:672})
   const bar=await studio.locator('canvas[data-agent-scene]').evaluate((c:HTMLCanvasElement)=>Array.from(c.getContext('2d')!.getImageData(20,540,1,1).data))
   assert.deepEqual(bar,[...p.background.slice(1).match(/../g)!.map(v=>parseInt(v,16)),255])
   await checkGeometry('cover',{x:448,y:164,w:896,h:896})
   await checkGeometry('contain',{x:656,y:258,w:672,h:672})
   const clock=await studio.evaluate(()=>(window as any).clockGeometry)
   assert.ok(Math.abs(clock.x-(320+1920*.7))<.1&&Math.abs(clock.y-1080*.3)<.1&&Math.abs(clock.size-1080*(p.effects.clockSize??.105))<.1)
   assert.equal(await studio.evaluate(()=>(window as any).rigGeometry.raster),480)
   assert.deepEqual(studioErrors,[])
   await studio.getByText('저장됨',{exact:true}).waitFor()
   await studio.getByRole('button',{name:'전용 폴더에 내보내기',exact:true}).click()
   const exported=await studio.locator('.result code').innerText()
   assert.match(await readFile(join(exported,'scene.js'),'utf8'),/"textureScale":4/)
   const offline=await browser.newContext({offline:true,viewport:{width:2560,height:1080}})
   const wp=await offline.newPage(),wpErrors:string[]=[]
   wp.on('pageerror',e=>wpErrors.push(e.message))
   await wp.addInitScript(()=>{
    const draw=CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage=function(...args:any[]){
     if(this.canvas===window.document.querySelector('canvas')&&args[0] instanceof HTMLCanvasElement&&args.length===5)(window as any).rigRaster=args[0].width
     return Reflect.apply(draw,this,args)
    }
   })
   await wp.goto(pathToFileURL(join(exported,'index.html')).href)
   await wp.waitForFunction(()=>(window as any).rigRaster===480)
   // Main canvas must actually show the figure, not just a blank raster.
   await wp.waitForFunction(()=>{
     const c=window.document.querySelector('canvas')!,pixel=c.getContext('2d')!.getImageData(992,594,1,1).data
     return pixel[0]!==0x12||pixel[1]!==0x34||pixel[2]!==0x56
   })
   assert.deepEqual(wpErrors,[])
   await offline.close()
   await studio.close()
   console.log('Studio 2560×1080 actual OpenBone composition preserves relative character scale, position and solid bars')

  }finally{await browser.close()}
 }
} finally {
 if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done}
 await rm(dir,{recursive:true,force:true})
}
