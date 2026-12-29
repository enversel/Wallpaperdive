/** Real production browser loadRig with native controls and file:// pack preview. */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import sharp from 'sharp'
import {facialBrowserFixture} from './facial-browser-fixture.ts'
import {deriveMotionConstraints} from '../packages/motion-anatomy.ts'
import {deriveEyeControls,applyEyeControls} from '../packages/eye-controls.ts'
import {compilePuppetControls} from '../packages/puppet-controls.ts'
import {validateRigDocument} from '../packages/openbone-contract.ts'
import {createRigPack} from '../apps/server/rig-pack.ts'
import {readZip} from '@openbone/export'
import type {RigPlayer} from '../packages/openbone-runtime.ts'
declare global {interface Window {rig:RigPlayer;rigError?:string}}
const f=await facialBrowserFixture(true),rig=f.project.layers[0].boneRig!,d=validateRigDocument(rig.document,rig.assetIds),pngs=new Map(Object.entries(f.files).map(([k,v])=>[k,Buffer.from(v,'base64')])),constraints=deriveMotionConstraints(rig,d)
const anatomy=rig.parts.map((p,i)=>{const slot=d.skeleton.slots.find(s=>s.id==='slot_part_'+i)!,v=constraints.bones.find(v=>v.part===p.id);return {...p,side:v?.side??'center',verified:!!v,slot:slot.id,bone:slot.bone}})
const sources=await Promise.all(anatomy.filter(p=>p.role==='eye').map(async p=>({slot:p.slot,width:p.box.width,height:p.box.height,alpha:await sharp(pngs.get(p.assetId)!).ensureAlpha().extractChannel('alpha').raw().toBuffer()})))
const inventory=deriveEyeControls(d,anatomy,sources),idle=d.animations.find(a=>a.name==='Idle')!
assert.equal(inventory.groups.length,1);const p=compilePuppetControls(rig,d,idle.id,[{part:'hair',motion:'sway',region:'left',strength:.5,cycles:1,phase:0},{part:'hair',motion:'sway',region:'right',strength:.5,cycles:1,phase:.4},{part:'torso',motion:'breath',region:'all',strength:.5,cycles:1,phase:0}])
const doc=validateRigDocument(applyEyeControls(p.document,idle.id,inventory,[{group:inventory.groups[0].id,keys:[{time:0,openness:1},{time:1,openness:.5},{time:2,openness:0},{time:3,openness:1},{time:idle.duration,openness:1}]}]),rig.assetIds)
const bundle=await build({stdin:{contents:"import {loadRig} from './packages/openbone-runtime';window.loadRig=loadRig;",resolveDir:process.cwd()},bundle:true,platform:'browser',target:'chrome100',write:false})
const dir=await mkdtemp(join(tmpdir(),'wd-soft-runtime-'))
try{
 await writeFile(join(dir,'runtime.js'),bundle.outputFiles[0].text)
 await writeFile(join(dir,'index.html'),`<!doctype html><meta charset="utf-8"><script src="./runtime.js"></script><script>const images=${JSON.stringify(Object.fromEntries([...pngs].map(([id,png])=>[id,'data:image/png;base64,'+png.toString('base64')])))};window.loadRig(${JSON.stringify(doc)},id=>images[id]).then(r=>window.rig=r,e=>window.rigError=String(e));</script>`)
 const packed=await readZip(await createRigPack(doc,pngs,'MIT'));await writeFile(join(dir,'preview.html'),packed.find(e=>e.name==='preview.html')!.data)
 for(const disabled of [false,true]){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:disabled?['--disable-webgl']:['--enable-unsafe-swiftshader']})
  try{const page=await browser.newPage(),external:string[]=[],errors:string[]=[];page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});page.on('pageerror',e=>errors.push(e.message))
   await page.goto(pathToFileURL(join(dir,'index.html')).href);await page.waitForFunction(()=>!!window.rig||!!window.rigError);assert.equal(await page.evaluate(()=>window.rigError),undefined)
   const frames=await page.evaluate(()=>{const r=window.rig,c=document.createElement('canvas');c.width=128;c.height=128;const ctx=c.getContext('2d')!;r.pause();return [0,1,2,3,5,6].map(t=>{r.seek(t);ctx.clearRect(0,0,128,128);ctx.drawImage(r.draw(),0,0);const a=ctx.getImageData(0,0,128,128).data;let iris=0;for(let y=43;y<65;y++)for(let x=26;x<102;x++){const i=(y*128+x)*4;if(Math.abs(a[i]-96)<10&&Math.abs(a[i+1]-83)<10&&Math.abs(a[i+2]-140)<10&&a[i+3]>240)iris++}return {t,iris,backend:r.backend,hair:ctx.getImageData(20,0,88,36).data.reduce((a,v,i)=>(a+v*(i%101+1))%2147483647,0)}})})
   assert.equal(frames[0].backend,disabled?'canvas2d':'webgl2');assert(frames[0].iris>40);assert(frames[1].iris>0&&frames[1].iris<frames[0].iris,JSON.stringify(frames));assert.equal(frames[2].iris,0);assert(Math.abs(frames[3].iris-frames[0].iris)<=Math.max(5,frames[0].iris*.08));assert.equal(frames[5].iris,frames[0].iris);assert(frames[0].hair!==frames[1].hair||frames[0].hair!==frames[4].hair);assert.equal(frames[0].hair,frames[5].hair);assert.deepEqual(external,[]);assert.deepEqual(errors,[])
   console.log('Production offline '+frames[0].backend+': iris area '+frames.map(f=>f.iris).join('/')+' and puppet texture movement, exact loop')
   if(!disabled){await page.goto(pathToFileURL(join(dir,'preview.html')).href);const canvas=page.locator('canvas').first();await canvas.waitFor();assert(await canvas.evaluate(c=>c instanceof HTMLCanvasElement&&c.width>0&&c.height>0));assert.deepEqual(external,[]);assert.deepEqual(errors,[]);console.log('New-controls pack official offline preview loads')}
  }finally{await browser.close()}
 }
}finally{await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
