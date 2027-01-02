import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'Wallpaperdive media ')),port=process.env.WD_MEDIA_PORT||'47918',origin='http://127.0.0.1:'+port
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...env,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:dir},stdio:['ignore','pipe','inherit']})
try{
 let output='';server.stdout.on('data',v=>output+=String(v));let ok=false
 for(const end=Date.now()+20000;Date.now()<end&&server.exitCode===null;){if(output.includes('Wallpaperdive '+origin)){try{if((await fetch(origin,{signal:AbortSignal.timeout(1000)})).ok){ok=true;break}}catch{}}await new Promise(r=>setTimeout(r,150))}
 assert(ok,output)
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox']:[]})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000)
  await page.goto(origin);await page.locator('.layer').first().waitFor()
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).first().click()
  await page.locator('button.project').click();await page.getByLabel('프로젝트 이름').fill('미디어 위젯 회귀');await click('새 프로젝트')
  await page.locator('button.project').filter({hasText:'미디어 위젯 회귀'}).waitFor()
  await click('효과·이펙트');await page.getByLabel('미디어 위젯 표시').check()
  const select=page.getByLabel('디자인',{exact:true})
  assert.equal(await select.locator('option').count(),4)
  for(const style of ['minimal','vinyl','album','glass']){await select.selectOption(style);await page.getByText('저장됨',{exact:true}).waitFor()}
  await page.getByLabel('강조색',{exact:true}).fill('#ff0080')
  await page.getByRole('spinbutton',{name:'크기',exact:true}).fill('58');await page.getByRole('spinbutton',{name:'크기',exact:true}).press('Tab')
  await select.selectOption('album')
  await page.getByText('저장됨',{exact:true}).waitFor()
  const headers={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const call=async(route:string,data:unknown={})=>{const r=await page.request.post(origin+'/'+route,{headers,data});const v=await r.json();assert(r.ok(),JSON.stringify(v));return v}
  const id=(await call('list')).projects.find((v:any)=>v.title==='미디어 위젯 회귀').id
  const p=(await call('open',{id})).project
  assert.equal(p.effects.media.style,'album');assert.equal(p.effects.media.size,.58);assert.equal(p.effects.media.color,'#ff0080');assert(p.effects.media.enabled);assert(p.properties.includes('wd_media_style'))
  await page.reload();await page.locator('button.project').waitFor();await click('효과·이펙트')
  assert.equal(await page.getByLabel('디자인',{exact:true}).inputValue(),'album')
  await click('내보내기');await click('전용 폴더에 내보내기');const exported=await page.locator('.result code').innerText()
  const offline=await browser.newContext({viewport:{width:2560,height:1080}})
  const wp=await offline.newPage();wp.on('pageerror',e=>errors.push(e.message))
  await wp.addInitScript(()=>{
   const g=window as unknown as Record<string,any>;g.mediaTest={}
   for(const n of ['Status','Properties','Thumbnail','Playback','Timeline'])g['wallpaperRegisterMedia'+n+'Listener']=(fn:any)=>g.mediaTest[n]=fn
  })
  if(process.env.WD_VIRTUAL_ORIGIN==='1')await offline.route('https://wallpaperdive.invalid/**',r=>{const name=new URL(r.request().url()).pathname.split('/').at(-1)!;return r.fulfill({body:readFileSync(join(exported,name)),contentType:name.endsWith('.js')?'text/javascript':name.endsWith('.png')?'image/png':'text/html'})})
  await wp.goto(process.env.WD_VIRTUAL_ORIGIN==='1'?'https://wallpaperdive.invalid/index.html':pathToFileURL(join(exported,'index.html')).href)
  await wp.waitForFunction(()=>Object.keys((window as any).mediaTest).length===5)
  const canvas=wp.locator('canvas')
  const pixels=()=>canvas.evaluate((c:HTMLCanvasElement)=>{const d=c.getContext('2d')!.getImageData(130,900,1,1).data;return Array.from(d)})
  const off=await pixels()
  await wp.evaluate(()=>{const m=(window as any).mediaTest;m.Status({enabled:true});m.Properties({title:'The demo',artist:'Demo Artist'});m.Playback({state:2});m.Timeline({position:42,duration:100})})
  await wp.waitForFunction((off)=>{const c=document.querySelector('canvas')!,d=c.getContext('2d')!.getImageData(130,900,1,1).data;return Array.from(d).some((x,i)=>Math.abs(x-off[i])>20)},off)
  const album=await pixels();assert.notDeepEqual(album,off)
  await wp.evaluate(()=>{(window as any).wallpaperPropertyListener.applyUserProperties({wd_media_style:{value:'glass'},wd_media_x:{value:0},wd_media_y:{value:0}})})
  await wp.waitForFunction((off)=>{const c=document.querySelector('canvas')!,d=c.getContext('2d')!.getImageData(130,900,1,1).data;return Array.from(d).every((x,i)=>Math.abs(x-off[i])<=1)},off)
  await wp.evaluate(()=>{(window as any).wallpaperPropertyListener.applyUserProperties({wd_media_style:{value:'album'},wd_media_y:{value:96}})})
  await wp.waitForFunction((off)=>{const c=document.querySelector('canvas')!,d=c.getContext('2d')!.getImageData(130,900,1,1).data;return Array.from(d).some((x,i)=>Math.abs(x-off[i])>20)},off)
  await wp.evaluate(()=>{(window as any).mediaTest.Playback({state:0})})
  await wp.waitForFunction((off)=>{const c=document.querySelector('canvas')!,d=c.getContext('2d')!.getImageData(130,900,1,1).data;return Array.from(d).every((x,i)=>Math.abs(x-off[i])<=1)},off)
  assert.deepEqual(errors,[])
  await offline.close()
  console.log('Media widget editor save/reload, all four options, offline export, native media event registration, missing-media hide and native style/position update passed.')
 }finally{await browser.close()}
}finally{if(server.exitCode===null){server.kill();await once(server,'exit')}rmSync(dir,{recursive:true,force:true})}
