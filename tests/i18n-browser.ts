import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {LOCALES} from '../packages/i18n'
const dir=mkdtempSync(join(tmpdir(),'Wallpaperdive locale ')),port=process.env.WD_LOCALE_PORT||'47961',origin='http://127.0.0.1:'+port
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...env,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:dir,WALLPAPERDIVE_LOCALE:''},stdio:['ignore','pipe','inherit']})
const titles=['CLI 연결','CLI connection','CLI 连接','CLI 接続','Подключение CLI','Conexión CLI','Conexão CLI','CLI-Verbindung','Connexion CLI','Połączenie CLI']
try{
 let output='';server.stdout.on('data',v=>output+=String(v));let ok=false
 for(const end=Date.now()+20000;Date.now()<end&&server.exitCode===null;){if(output.includes('Wallpaperdive '+origin)){try{if((await fetch(origin,{signal:AbortSignal.timeout(1000)})).ok){ok=true;break}}catch{}}await new Promise(r=>setTimeout(r,150))}
 assert(ok,output)
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox']:[]})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'ja-JP'}),errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000)
  await page.goto(origin);await page.locator('.layer').first().waitFor()
  const choose=page.locator('[data-editor-language]')
  await choose.waitFor()
  assert.equal(await choose.inputValue(),'ja-JP');assert.equal(await page.locator('html').getAttribute('lang'),'ja-JP')
  assert.equal(await choose.locator('option').count(),10)
  const headers={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const call=async(route:string,data:unknown={})=>{const r=await page.request.post(origin+'/'+route,{headers,data});const v=await r.json();assert(r.ok(),JSON.stringify(v));return v}
  const list=await call('list'),id=list.projects[0].id,original=(await call('open',{id})).project
  for(const [i,l] of LOCALES.entries()){
   await choose.selectOption(l)
   await page.waitForFunction(locale=>document.documentElement.lang===locale,l)
   await page.getByRole('button',{name:titles[i],exact:true}).first().waitFor()
   await page.waitForFunction(async locale=>{const token=document.querySelector<HTMLMetaElement>('meta[name=session]')!.content;const r=await fetch('/ui-locale',{method:'POST',headers:{'X-WD':token},body:'{}'});return (await r.json()).locale===locale},l)
  }
  assert.deepEqual((await call('open',{id})).project,original)
  assert.deepEqual(JSON.parse(readFileSync(join(dir,'locale.json'),'utf8')),{version:1,locale:'pl-PL'})
  await page.reload();await choose.waitFor();assert.equal(await choose.inputValue(),'pl-PL')
  const updatedToken=(await page.locator('meta[name=session]').getAttribute('content'))!
  const bad=await page.request.post(origin+'/ui-locale',{headers:{Origin:origin,'X-WD':updatedToken},data:{locale:'unsupported'}})
  assert.equal(bad.status(),400)
  const forbidden=await page.request.post(origin+'/ui-locale',{headers:{Origin:'https://other.invalid','X-WD':updatedToken},data:{locale:'ko-KR'}})
  assert.equal(forbidden.status(),403)
  assert.equal(JSON.parse(readFileSync(join(dir,'locale.json'),'utf8')).locale,'pl-PL')
  assert.deepEqual(errors,[])
  console.log('Ten editor locales: Windows/browser initial language, live headings, stable project JSON, shared saved preference and access checks passed.')
 }finally{await browser.close()}
}finally{if(server.exitCode===null){server.kill();await once(server,'exit')}rmSync(dir,{recursive:true,force:true})}
