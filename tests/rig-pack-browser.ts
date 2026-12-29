/** Actual authenticated export route, extracted local HTML playback, source untouched. Run after npm run build. */
import assert from 'node:assert/strict'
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
import {blank,newLayer,project,type BoneRig} from '../packages/schema'
const dir=await mkdtemp(join(tmpdir(),'wd-pack-'))
const {document,parts,pngs,preview}=await fixture(),p=blank('Pack fixture'),l=newLayer()
p.assets=parts.map(a=>({...a.asset,name:a.name+'.png',bytes:a.png.length,source:'fixture',alpha:true,transparent:true}))
const previewId=createHash('sha256').update(preview).digest('hex')+'.png'
p.assets.push({id:previewId,name:'source.png',width:document.width,height:document.height,bytes:preview.length,source:'fixture',alpha:true,transparent:true})
l.assetId=previewId;p.schemaVersion=2
l.boneRig={engine:'openbone',engineVersion:'0.6.0',stateMachine:'Character',enabled:true,width:document.width,height:document.height,assetIds:[...pngs.keys()],document:document as unknown as BoneRig['document'],parts:parts.map(a=>({id:a.id,name:a.name,role:a.role,assetId:a.asset.id,box:a.box,restored:0}))}
p.layers=[l];project.parse(p)
await mkdir(join(dir,p.id,'assets'),{recursive:true})
const saved=JSON.stringify(p)
await writeFile(join(dir,p.id,'wallpaperdive.json'),saved)
for(const [id,png] of pngs)await writeFile(join(dir,p.id,'assets',id),png)
await writeFile(join(dir,p.id,'assets',previewId),preview)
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
  }finally{await browser.close()}
 }
} finally {
 if(server.exitCode===null&&server.signalCode===null){const done=once(server,'exit');server.kill();await done}
 await rm(dir,{recursive:true,force:true})
}
