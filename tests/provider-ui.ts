// Browser regression of the UI's provider independence. All provider responses
// are fixtures; no CLI credentials or image API keys are used or transmitted.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import type { ImageProviderStatus, ProviderStatus } from '../apps/editor/studio'

const dir = mkdtempSync(join(tmpdir(), 'Wallpaperdive provider-ui '))
const home = join(dir, 'data')
mkdirSync(home)
const port = process.env.WD_PROVIDER_UI_PORT || '47854', url = 'http://127.0.0.1:' + port
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  !/^(PATH|WALLPAPERDIVE_IMAGE_KEY|GEMINI_API_KEY|WALLPAPERDIVE_GEMINI_IMAGE_KEY)$/i.test(k)))
// Start the real local studio/storage; intentionally no PATH or image keys, and
// replace /detect, /chat and /generate with deterministic mocked network responses.
const server = spawn(process.execPath, ['--import', 'tsx', 'apps/server/index.ts'], {
  env: { ...env, PATH: dir, PORT:port, WALLPAPERDIVE_HOME:home },
  stdio: ['ignore','pipe','inherit'],
})
try {
  let output=''
  server.stdout.on('data', c => output += String(c))
  let ready=false
  for (const until=Date.now()+20_000; Date.now()<until && server.exitCode===null;) {
    if (output.includes('Wallpaperdive '+url)) {
      try {
        const r=await fetch(url, {signal:AbortSignal.timeout(1000)})
        if(r.ok && (await r.text()).includes('name="session"')) { ready=true; break }
      } catch { /* retry bounded */ }
    }
    await new Promise(resolve=>setTimeout(resolve,150))
  }
  assert.ok(ready, output || 'provider UI test server did not start')
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  try {
    const page=await browser.newPage({viewport:{width:1440,height:900}})
    const errors:string[]=[]
    page.on('pageerror', (e)=>errors.push(e.message))
    page.on('dialog', d=>d.accept())
    page.setDefaultTimeout(8000)
    const provider=(id:ProviderStatus['id'], ready:boolean, imageInput:ProviderStatus['capabilities']['imageInput']='unavailable'): ProviderStatus => ({
      id, found:ready, ready, authentication:ready?'authenticated':'unknown',
      status:ready?'fixture 준비':'미설치', version:ready?'1.0.0-fixture':undefined,
      models:ready?[{
        model:id+'-fixture',isDefault:true,defaultReasoningEffort:'standard',
        supportedReasoningEfforts:[{reasoningEffort:'standard'},{reasoningEffort:'high'}],
      }]:[],
      capabilities:{text:ready?'ready':'unavailable',imageInput,structuredOutput:ready?'ready':'unavailable',
        nativeImageGenerate:'unavailable',referenceImageEdit:'unavailable',cancellation:'ready',
        modelCatalog:ready?'ready':'unavailable',effortOptions:ready?'ready':'unavailable'},
    })
    const image=(id:ImageProviderStatus['id'], ready:boolean, referenceImageEdit:ImageProviderStatus['capabilities']['referenceImageEdit']):ImageProviderStatus=>({
      id,ready,status:ready?'fixture 준비':'미지원',
      model:id==='api'?'openai-fixture':id==='gemini-api'?'gemini-image-fixture':undefined,
      resolutions:ready?['1024×1024','1536×1024']:[],
      capabilities:{generate:ready?'ready':'unavailable',referenceImageEdit,transparentOutput:'unknown'},
    })
    let detects=0,codexReady=false
    await page.route(url+'/detect',route=>route.fulfill({json:{
      providers:[
        provider('codex',codexReady,'ready'), provider('claude',true,'ready'), provider('gemini',true,'ready'),
        provider('grok',true), provider('cursor',false), provider('antigravity',false), provider('mock',true),
      ],
      imageProviders:[image('codex',codexReady,'ready'),image('api',true,'unavailable'),
        image('gemini-api',true,'ready'),image('manual',true,'unavailable')],
      ready:false,subscription:false,status:'미설치',diagnostic:'',feature:false,skill:false,
      marker:++detects,
    }}))
    type Captured={provider:string;model:string;effort:string;attachments:string[];prompt:string}
    const chats:Captured[]=[], generations:Captured[]=[]
    await page.route(url+'/chat',route=>{
      const q=route.request().postDataJSON() as Captured
      chats.push(q)
      return route.fulfill({contentType:'application/x-ndjson',body:JSON.stringify({record:{provider:q.provider,model:q.model,prompt:q.prompt,answer:'fixture 응답'}})+'\n'})
    })
    await page.route(url+'/generate',route=>{
      generations.push(route.request().postDataJSON() as Captured)
      // Request construction test only, not a fake downloadable image.
      return route.fulfill({contentType:'application/x-ndjson',body:JSON.stringify({status:'fixture 완료'})+'\n'})
    })
    const click=(name:string)=>page.getByRole('button',{name,exact:true}).first().click()
    const chatSelect=page.getByLabel('대화 제공자', {exact:true})
    const imageSelect=page.getByLabel('이미지 제공자', {exact:true})
    const prompt=page.locator('.assistant textarea')
    await page.goto(url)
    await page.locator('.layer').first().waitFor()
    assert.equal(await chatSelect.inputValue(),'manual')
    assert.equal(await imageSelect.inputValue(),'manual')
    await chatSelect.selectOption('claude')
    assert.equal(await chatSelect.locator('option[value=codex]').isDisabled(),true)
    assert.equal(await page.getByLabel('모델',{exact:true}).inputValue(),'claude-fixture')
    await page.getByLabel('추론',{exact:true}).selectOption('high')
    await page.locator('.assistant summary').filter({hasText:'참조 첨부'}).click()
    await page.locator('.assistant').getByLabel('cloud.png',{exact:true}).check()
    await prompt.fill('Claude 분석')
    await click('Claude Code에 전송')
    await page.getByText('fixture 응답',{exact:true}).first().waitFor()
    assert.equal(chats.length,1)
    assert.deepEqual([chats[0].provider,chats[0].model,chats[0].effort,chats[0].attachments.length],['claude','claude-fixture','high',1])
    await chatSelect.selectOption('gemini')
    assert.equal(await page.getByLabel('모델',{exact:true}).inputValue(),'gemini-fixture')
    assert.equal(await page.getByLabel('추론',{exact:true}).inputValue(),'standard')
    await chatSelect.selectOption('claude')
    assert.equal(await page.getByLabel('추론',{exact:true}).inputValue(),'high')
    await imageSelect.selectOption('gemini-api')
    assert.equal(await chatSelect.inputValue(),'claude')
    assert.equal(await page.getByLabel('도우미 작업',{exact:true}).inputValue(),'image')
    await page.locator('.assistant summary').filter({hasText:'참조 첨부'}).click()
    await page.locator('.assistant').getByLabel('cloud.png',{exact:true}).check()
    await prompt.fill('독립 이미지 복원')
    await click('이미지 생성')
    await page.waitForFunction(()=>!document.querySelector('.assistant fieldset')?.hasAttribute('disabled'))
    assert.equal(generations.length,1)
    assert.deepEqual([generations[0].provider,generations[0].model,generations[0].effort,generations[0].attachments.length],['gemini-api','','',1])
    await imageSelect.selectOption('api')
    assert.ok(await page.getByRole('button',{name:'이미지 생성',exact:true}).isDisabled())
    assert.equal(generations.length,1,'unsupported references must not be silently dropped')
    await imageSelect.selectOption('manual')
    await click('이미지·에셋')
    await page.locator('.layername').filter({hasText:'노을 하늘'}).first().click()
    await page.getByLabel('에셋 분류').selectOption('캐릭터')
    await click('AI 투명 에셋 재생성')
    // The manual-mode notice can already be visible for the previous cloud.png
    // attachment. Wait for the actual new intent to reach the controlled textarea
    // and replace the attachment, not for a notice that predates this action.
    await page.waitForFunction(()=>document.querySelector<HTMLTextAreaElement>('.assistant textarea')?.value.includes('첨부한 인물'))
    await page.getByText(/전송되지 않습니다/).waitFor()
    assert.equal(await imageSelect.inputValue(),'manual','repair must not switch to Codex or another image service')
    assert.ok((await prompt.inputValue()).includes('첨부한 인물'))
    assert.equal(await page.locator('.assistant').getByLabel('cloud.png',{exact:true}).count(),0,'old reference must be replaced')
    assert.ok(await page.locator('.assistant').getByLabel('sky.png',{exact:true}).isChecked(),'repair must attach the selected asset')
    assert.equal(generations.length,1,'preparing a repair must not transmit anything')
    assert.ok(await page.getByRole('button',{name:'이미지 생성',exact:true}).isDisabled())
    await imageSelect.selectOption('gemini-api')
    assert.equal(await chatSelect.inputValue(),'claude')
    assert.equal(await page.getByLabel('도우미 작업',{exact:true}).inputValue(),'image')
    await click('이미지 생성')
    await page.waitForFunction(()=>!document.querySelector('.assistant fieldset')?.hasAttribute('disabled'))
    assert.equal(generations.length,2)
    assert.equal(generations[1].provider,'gemini-api')
    assert.equal(generations[1].attachments.length,1)
    assert.notEqual(generations[1].attachments[0],generations[0].attachments[0],'repair must send the newly selected asset, not the stale one')
    assert.ok(generations[1].prompt.includes('첨부한 인물'),'request must use the new repair prompt')
    await page.getByLabel('도우미 작업',{exact:true}).selectOption('chat')
    assert.equal(await imageSelect.inputValue(),'gemini-api')
    assert.equal(await page.getByLabel('추론',{exact:true}).inputValue(),'high')
    await click('애니메이션')
    await click('CLI 연결')
    assert.equal(await chatSelect.inputValue(),'claude')
    assert.equal(await imageSelect.inputValue(),'gemini-api')
    assert.equal(detects,1,'tab changes should not rediscover CLIs')
    await page.reload()
    await page.waitForFunction(()=>document.querySelector('select[aria-label="추론"]')?.getAttribute('disabled')===null&&Array.from(document.querySelectorAll('select[aria-label="모델"] option')).some(x=>(x as HTMLOptionElement).value==='claude-fixture'))
    assert.equal(await chatSelect.inputValue(),'claude')
    assert.equal(await imageSelect.inputValue(),'gemini-api')
    assert.equal(await page.getByLabel('추론',{exact:true}).inputValue(),'high')
    // Distinct Codex conversation/image model choices persist independently.
    codexReady=true;await page.reload()
    await page.waitForFunction(()=>!document.querySelector('select[aria-label="대화 제공자"] option[value=codex]')?.hasAttribute('disabled'))
    await chatSelect.selectOption('codex')
    await page.getByLabel('추론',{exact:true}).selectOption('high')
    await imageSelect.selectOption('codex')
    await page.getByLabel('추론',{exact:true}).selectOption('standard')
    await page.reload()
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="모델"] option')).some(x=>(x as HTMLOptionElement).value==='codex-fixture'))
    assert.equal(await chatSelect.inputValue(),'codex')
    assert.equal(await imageSelect.inputValue(),'codex')
    assert.equal(await page.getByLabel('추론',{exact:true}).inputValue(),'high')
    await page.getByLabel('도우미 작업',{exact:true}).selectOption('image')
    assert.equal(await page.getByLabel('추론',{exact:true}).inputValue(),'standard')
    assert.deepEqual(errors,[])
    console.log('Provider UI: six CLI choices, Codex-free analysis and generation dispatch, independent models, no hidden vendor switch, no silent attachment loss, persistent tab selection OK')
  } finally {
    await browser.close()
  }
} finally {
  if(server.exitCode===null && server.signalCode===null) {
    server.kill()
    await once(server,'close')
  }
  rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}
