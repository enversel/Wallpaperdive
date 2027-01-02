import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { installFake } from './fakeCodex'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'Wallpaperdive 테스트 '))
const port = process.env.WD_TEST_PORT || '47853',
  url = 'http://127.0.0.1:' + port
const png = await sharp({ create: { width: 160, height: 240, channels: 4, background: '#00000000' } })
  .composite([
    {
      input: Buffer.from(
        '<svg width="160" height="240"><ellipse fill="#f9c995" cx="80" cy="120" rx="60" ry="110"/><path fill="#447ece" d="M25 70Q50 0 110 30L135 100L105 50L40 80Z"/><path fill="#df5647" d="M30 130H130L115 200H50Z"/></svg>',
      ),
    },
  ])
  .png()
  .toBuffer()
installFake(dir, png)
// Node deduplicates PATH/Path case-insensitively when spawning on Windows.
// Never let the E2E server find a real Codex executable.
const isolatedEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'))
const server = spawn(process.execPath, ['--import', 'tsx', 'apps/server/index.ts'], {
  env: { ...isolatedEnv, PATH: dir, PORT: port, WALLPAPERDIVE_HOME: dir },
  stdio: ['ignore', 'pipe', 'inherit'],
})
try {
  // Ignore arbitrary stdout buffering/warnings until the actual server responds.
  let serverOutput = ''
  server.stdout.on('data',chunk=>{serverOutput=(serverOutput+String(chunk)).slice(-4000)})
  let ready = false
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline && server.exitCode === null && server.signalCode === null) {
    // A port might belong to an unrelated service. Wait for our startup marker first.
    if(serverOutput.includes('Wallpaperdive '+url)) {
      try {
        const response=await fetch(url,{signal:AbortSignal.timeout(1000)})
        if(response.ok && (await response.text()).includes('name="session"')) {ready=true;break}
      } catch { /* retry bounded */ }
    }
    await new Promise(resolve=>setTimeout(resolve,150))
  }
  if(!ready)throw Error('test server not ready at '+url+' · exit='+server.exitCode+' · '+serverOutput)

  const browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(6000)
    const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
    await page.goto(url)
    await page.getByText('철길과 전봇대', { exact: true }).first().waitFor()
    assert.equal(await page.locator('.layer').count(), 5)
    for (const headers of [
      { Origin: 'https://example.org' },
      { Origin: url },
      { Origin: url, Host: 'example.org' },
    ]) {
      const r = await page.request.post(url + '/list', {
        headers: headers as Record<string, string>,
        data: {},
      })
      assert.equal(r.status(), 403)
    }
    await page.locator('.library input').setInputFiles('samples/sky.png')
    await page.waitForFunction(() => document.querySelectorAll('.layer').length === 6)
    assert.equal(await page.locator('.assets .asset-add').count(), 5)
    await page.getByLabel('레이어 이름').fill('private layer label')
    await click('애니메이션')
    await click('시작')
    await click('키프레임 추가')
    await click('0s')
    await page.getByRole('spinbutton', { name: 'X', exact: true }).fill('45')
    await click('끝')
    await click('키프레임 추가')
    await click('시작')
    await click('0s')
    await page.getByRole('spinbutton',{name:'크기',exact:true}).fill('60')
    await click('이미지·에셋')
    const overall=page.getByRole('spinbutton',{name:'전체 크기',exact:true})
    assert.equal(await overall.inputValue(),'60')
    await overall.fill('30')
    await overall.blur()
    await click('애니메이션')
    await click('0s')
    assert.equal(await page.getByRole('spinbutton',{name:'크기',exact:true}).inputValue(),'30')
    await click('키프레임 삭제')
    await click('이미지·에셋')
    assert.ok(await overall.isVisible(),'remaining key still provides whole-layer size')
    await click('상호작용')
    await page.getByLabel('트리거').selectOption('click')
    await click('효과·이펙트')
    await page.getByLabel('파티클', { exact: true }).selectOption('rain')
    await page.getByLabel('시스템 오디오 반응').check()
    await click('CLI 연결')
    await page.getByLabel('대화 제공자').selectOption('mock')
    await page.locator('textarea').fill('local secret')
    await click('테스트 제안 요청')
    await click('적용')
    await click('효과·이펙트')
    assert.equal(await page.getByLabel('파티클', { exact: true }).inputValue(), 'snow')
    await click('실행 취소')
    assert.equal(await page.getByLabel('파티클', { exact: true }).inputValue(), 'rain')
    await click('다시 실행')
    await page.getByText('저장됨', { exact: true }).waitFor()
    const roundtrip = await (async () => {
      const headers = {
        Origin: url,
        'X-WD': (await page.locator('meta[name=session]').getAttribute('content'))!,
      }
      const call = async (path: string, body: unknown = {}) =>
        (await page.request.post(url + '/' + path, { headers, data: JSON.stringify(body) })).json()
      const [first] = (await call('list')).projects
      const { project } = await call('open', first)
      const backup = await call('backup', project)
      const copy = await call('import', backup)
      const blank = await call('create', { title: 'static' })
      const { dir } = await call('export', blank)
      // Force one save so the editor restores the original after reload.
      await call('save', project)
      return {
        distinct: project.id !== copy.id,
        matching: JSON.stringify(project.layers) === JSON.stringify(copy.layers),
        dir,
      }
    })()
    assert.ok(roundtrip.distinct && roundtrip.matching)
    await page.reload()
    await page.getByText('private layer label', { exact: true }).first().waitFor()
    await click('내보내기')
    await click('전용 폴더에 내보내기')
    const folder = await page.locator('.result code').innerText()
    const out = readdirSync(folder)
    assert.equal(out.length, 8)
    for (const file of out) {
      assert.match(file, /^(index\.html|runtime\.js|scene\.js|[a-f0-9]{64}\.png)$/)
      if (!file.endsWith('png'))
        assert.doesNotMatch(
          readFileSync(join(folder, file), 'utf8'),
          /localhost|127\.0\.0\.1|https?:\/\/|local secret|private layer label|node_modules/,
        )
    }
    console.log('Studio, upload, keyframes, effects, proposals, history and export OK')
    await click('CLI 연결')
    await page.getByLabel('이미지 제공자').selectOption('codex')
    assert.equal(await page.getByLabel('추론', { exact: true }).inputValue(), 'ultra')
    await page.getByLabel('생성 분류').selectOption('캐릭터')
    await page.locator('.assistant summary').filter({ hasText: '참조 첨부' }).click()
    await page.locator('.assistant input[type=file]').setInputFiles('samples/cloud.png')
    await page.getByText(/참조 첨부 1/).waitFor()
    await page.locator('textarea').fill('test portrait')
    page.on('dialog', (dialog) => dialog.accept())
    for (const decision of ['거절', '승인 및 추가']) {
      await click('이미지 생성')
      await page.locator('.generated').waitFor()
      assert.equal(await page.locator('.layer').count(), 6)
      await click(decision)
      await page.locator('.generated').waitFor({ state: 'detached' })
    }
    assert.equal(await page.locator('.layer').count(), 7)
    await click('실행 취소')
    assert.equal(await page.locator('.layer').count(), 6)
    await click('다시 실행')
    await page.getByText('저장됨', { exact: true }).waitFor()
    await page.reload()
    await click('이미지·에셋')
    assert.equal(await page.getByLabel('에셋 분류').inputValue(), '캐릭터')
    await click('내보내기')
    await click('전용 폴더에 내보내기')
    const newFolder = await page.locator('.result code').innerText()
    assert.ok(
      readdirSync(newFolder).some(
        (f) => f.endsWith('.png') && readFileSync(join(newFolder, f)).equals(png),
      ),
    )
    assert.doesNotMatch(
      readFileSync(join(newFolder, 'scene.js'), 'utf8'),
      /test portrait|generation|references|test-model/,
    )
    console.log('Mock ImageGen preview, reject, approve, undo, redo, refresh and standalone export OK')
    await click('이미지·에셋')
    await click('CLI 연결')
    await page.getByLabel('대화 제공자').selectOption('codex')
    await click('이미지·에셋')
    await click('애니메이트')
    await click('Codex로 파트 분석')
    await page.getByText('codex 분석 제안', { exact: false }).waitFor()
    await click('분리 닫기')
    await click('애니메이트')
    await page.getByText('로컬 가이드', { exact: false }).waitFor()
    if (process.env.WD_CAPTURE)
      await page.screenshot({ path: join(process.env.WD_CAPTURE, 'parts.png') })
    await click('계획 확인 · PNG 분리')
    await page.locator('.part-canvas canvas').waitFor()
    await click('경계 수정')
    await click('계획 확인 · PNG 분리')
    await click('승인 및 등록')
    // The click starts an async write of all derived PNGs. Check the committed
    // UI only after the editor has acknowledged approval, or surface its error.
    const workshop = page.getByRole('dialog', { name: '파트 작업실' })
    await page.waitForFunction(() => !document.querySelector('.workshop') || !!document.querySelector('.workshop [role=alert]'))
    assert.deepEqual(await workshop.getByRole('alert').allTextContents(), [])
    assert.equal(await page.locator('.layer').count(), 11)
    assert.equal(await page.getByLabel('프리셋').inputValue(), 'breathe')
    // Re-enter the already-saved revision within one autosave interval.
    await page.getByText('저장됨', { exact: true }).waitFor()
    await click('실행 취소')
    assert.equal(await page.locator('.layer').count(), 7)
    await click('다시 실행')
    await page.getByText('저장됨', { exact: true }).waitFor()
    await page.reload()
    await page.getByText('머리카락', { exact: true }).first().waitFor()
    await click('애니메이션')
    assert.equal(await page.getByLabel('프리셋').inputValue(), 'sway')
    await click('내보내기')
    await click('전용 폴더에 내보내기')
    const rigDir = await page.locator('.result code').innerText()
    const rigFiles = readdirSync(rigDir)
    assert.ok(!rigFiles.some((f) => f.endsWith('.png') && readFileSync(join(rigDir, f)).equals(png)))
    console.log('Rig guides, mock plan, mask revision, idle, undo/redo and export OK')
    const importedFolder=join(dir,'we-fixture')
    mkdirSync(join(importedFolder,'2k'),{recursive:true})
    mkdirSync(join(importedFolder,'8k'),{recursive:true})
    writeFileSync(join(importedFolder,'project.json'),JSON.stringify({type:'web',file:'index.html',general:{properties:{
      wd_clock:{type:'bool',value:true}, unknown:{type:'textinput',value:'never execute'}
    }}}))
    writeFileSync(join(importedFolder,'index.html'),'<script>throw Error("must never run")</script>')
    writeFileSync(join(importedFolder,'2k','usable.png'),await sharp({create:{width:20,height:20,channels:3,background:'#ff00ff'}}).composite([{input:Buffer.from('<svg width="20" height="20"><rect x="6" y="6" width="8" height="8" fill="#123456"/></svg>')}]).png().toBuffer())
    writeFileSync(join(importedFolder,'8k','broken.png'),'wrong format')
    writeFileSync(join(importedFolder,'2k','texture.atlas'),'usable.png\nsize: 20,20\nregion\n  bounds: 0,0,20,20')
    await page.locator('button.project').click()
    await page.getByText('Wallpaper Engine 폴더 분석',{exact:true}).click()
    await page.getByLabel('Wallpaper Engine 폴더').setInputFiles(importedFolder)
    await page.getByText('호환 1개 · 제외 1개',{exact:true}).waitFor()
    await page.locator('label').filter({hasText:'wd_clock · bool'}).locator('input').check()
    await click('호환 속성 적용')
    await click('2K 호환 선택')
    const total=await page.locator('.layer').count()
    await page.getByText('라이브러리에만 등록',{exact:true}).locator('input').check()
    await click('이미지 1개 가져오기')
    await page.getByText('등록 1개 · 실패 0개',{exact:true}).waitFor()
    assert.equal(await page.locator('.layer').count(),total)
    await page.locator('.modal').getByRole('button',{name:'닫기',exact:true}).last().click()
    await page.getByText('usable.png',{exact:false}).first().waitFor()
    console.log('Folder preflight, partial compatibility, safe properties and library-only import OK')
    await page.locator('.assets .asset-add').filter({hasText:'usable.png'}).click()
    await page.getByLabel('에셋 분류').selectOption('캐릭터')
    await click('단색 배경 제거')
    await click('배경 제거 미리보기')
    await page.getByText('투명 미리보기',{exact:true}).waitFor()
    await click('승인 · 파생 레이어 추가')
    await page.getByText('투명 픽셀 확인',{exact:false}).first().waitFor()
    assert.equal(await page.locator('.layer').count(),total+2)
    console.log('Manual chroma-key preview and original-preserving registration OK')
    await page.close()
    const offline = await browser.newContext({ offline: true })
    const wp = await offline.newPage()
    const requests: string[] = []
    wp.on('request', (r) => requests.push(r.url()))
    wp.on('pageerror', (e) => errors.push(e.message))
    await wp.addInitScript(() => {
      const c = CanvasRenderingContext2D.prototype,
        rect = c.fillRect
      const w = window as any
      w.framesDrawn = 0
      w.burst = false
      w.wallpaperRegisterAudioListener = (cb: unknown) => (w.audio = cb)
      c.fillRect = function (...args) {
        if (
          args[2] === innerWidth &&
          args[3] === innerHeight &&
          this.globalCompositeOperation === 'source-over'
        )
          w.framesDrawn++
        if (args[2] === 4 && args[3] === 4) w.burst = true
        return rect.apply(this, args)
      }
    })
    const virtual = process.env.WD_VIRTUAL_ORIGIN === '1'
    if (virtual) {
      // Managed browsers can disable file: navigations. Serve only this export from
      // memory, under a nested path, without opening a socket or enabling networking.
      await offline.route('**/*', async (route) => {
        if (route.request().url().startsWith('https://offline.invalid/rig/')) {
          const f = route.request().url().split('/').at(-1)!
          if (!rigFiles.includes(f)) return route.abort()
          return route.fulfill({ path: join(rigDir, f) })
        }
        if (route.request().url().startsWith('https://offline.invalid/still/')) {
          const file = route.request().url().split('/').at(-1)!
          if (!['index.html', 'runtime.js', 'scene.js'].includes(file)) return route.abort()
          return route.fulfill({ path: join(roundtrip.dir, file) })
        }
        const path = route.request().url().split('https://offline.invalid/demo/')[1]
        if (!out.includes(path)) return route.abort()
        await route.fulfill({ path: join(folder, path) })
      })
    }
    await wp.goto(
      virtual
        ? 'https://offline.invalid/demo/index.html'
        : pathToFileURL(join(folder, 'index.html')).href,
    )
    await wp.waitForFunction(
      () => !!window.wallpaperPropertyListener && (window as any).framesDrawn > 0,
      null,
      { timeout: 5000 },
    )
    await wp.evaluate(() => {
      const api = window.wallpaperPropertyListener
      api.applyUserProperties({ wd_clock: { value: true } })
      api.applyUserProperties({ wd_amount: { value: 15 } })
      ;(window as any).audio(Array(128).fill(0.3))
    })
    assert.deepEqual(await wp.evaluate(() => [window.scene.effects.clock, window.scene.effects.count]), [
      true,
      15,
    ])
    for (const [width, height] of [
      [1920, 1080],
      [2560, 1080],
      [3840, 2160],
      [1080, 1920],
    ]) {
      await wp.setViewportSize({ width, height })

      await wp.waitForFunction(
        ([w, h]) =>
          document.querySelector('canvas')!.width === w &&
          document.querySelector('canvas')!.height === h,
        [width, height],
        { timeout: 2000 },
      )
    }
    await wp.mouse.click(540, 960)
    await wp.waitForFunction(() => (window as any).burst, null, { timeout: 2000 })
    await wp.setViewportSize({ width: 800, height: 450 })
    const count = () => wp.evaluate(() => (window as any).framesDrawn)
    for (const fps of [15, 30, 60]) {
      await wp.evaluate((fps) => window.wallpaperPropertyListener.applyGeneralProperties({ fps }), fps)
      const start = await count(),
        time = Date.now()
      await wp.waitForTimeout(1100)
      const avg = (((await count()) - start) * 1000) / (Date.now() - time)
      console.log(fps + ' fps limit, observed ' + avg.toFixed(1))
      assert.ok(avg > 0 && avg <= fps + 1.5)
    }
    await wp.evaluate(() => window.wallpaperPropertyListener.setPaused(true))
    const frozen = await count()
    await wp.waitForTimeout(300)
    assert.equal(await count(), frozen)
    await wp.evaluate(() => window.wallpaperPropertyListener.setPaused(false))
    await wp.waitForTimeout(300)
    assert.ok((await count()) > frozen)
    assert.ok(requests.every((s) => s.startsWith(virtual ? 'https://offline.invalid/demo/' : 'file:')))
    await wp.goto(
      virtual
        ? 'https://offline.invalid/still/index.html'
        : pathToFileURL(join(roundtrip.dir, 'index.html')).href,
    )
    await wp.waitForFunction(() => (window as any).framesDrawn > 0, null, { timeout: 3000 })
    await wp.waitForTimeout(100)
    const still = await count()
    await wp.waitForTimeout(400)
    assert.equal(await count(), still, 'static scenes must stop drawing')
    await wp.goto(
      virtual
        ? 'https://offline.invalid/rig/index.html'
        : pathToFileURL(join(rigDir, 'index.html')).href,
    )
    await wp.waitForFunction(() => window.scene?.layers.filter((l) => l.rig).length === 3)
    for (const width of [1920, 2560]) {
      await wp.setViewportSize({ width, height: 1080 })
      await wp.waitForTimeout(350)
      const matrices = await wp.evaluate(async () => {
        const changes = new Map<string, Set<string>>()
        const proto = CanvasRenderingContext2D.prototype,
          original = proto.drawImage
        proto.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
          const src = (args[0] as HTMLImageElement).src
          if (src) {
            if (!changes.has(src)) changes.set(src, new Set())
            changes.get(src)!.add(this.getTransform().toString())
          }
          Reflect.apply(original, this, args)
        }
        await new Promise((r) => setTimeout(r, 550))
        proto.drawImage = original
        return window.scene.layers
          .filter((l) => l.rig)
          .map((l) => [...changes].find(([src]) => src.endsWith(l.assetId!))?.[1].size || 0)
      })
      assert.ok(
        matrices.every((n) => n >= 2),
        'all three rig parts move at ' + width,
      )
    }
    console.log('Offline rig matrices animated at 1920×1080 and 2560×1080')
    assert.deepEqual(errors, [])
    console.log('Offline package, resize, FPS, properties, pause and resume OK')
  } finally {
    await browser.close()
  }
} finally {
  if(server.exitCode===null && server.signalCode===null) {
    const exited=once(server,'exit')
    server.kill()
    await Promise.race([exited,new Promise(resolve=>setTimeout(resolve,3000))])
  }
  rmSync(dir, { recursive: true, force: true, maxRetries:3, retryDelay:100 })
}
