import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const dir = mkdtempSync(join(tmpdir(), 'Wallpaperdive-library-'))
const port = process.env.WD_LIBRARY_TEST_PORT || '47868'
const url = 'http://127.0.0.1:' + port
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PATH'))
const server = spawn(process.execPath, ['--import', 'tsx', 'apps/server/index.ts'], {
  env: { ...env, PATH: dir, PORT: port, WALLPAPERDIVE_HOME: dir },
  stdio: ['ignore', 'pipe', 'inherit'],
})
try {
  let output = ''
  server.stdout.on('data', c => { output += String(c) })
  const end = Date.now() + 30_000
  let ready = false
  while (Date.now() < end && server.exitCode === null) {
    if (output.includes('Wallpaperdive ' + url)) {
      try {
        if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break }
      } catch {}
    }
    await new Promise(r => setTimeout(r, 150))
  }
  assert.ok(ready, output)
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ||
    (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined) })
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
    const errors:string[] = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(12_000)
    await page.goto(url)
    await page.locator('.assets .asset-card').first().waitFor()
    const deletion = page.getByRole('button', { name: 'sky.png 에셋 삭제', exact: true })
    await deletion.click()
    await page.getByText(/사용 중인 에셋은 삭제할 수 없습니다/).waitFor()
    assert.equal(await page.locator('.assets .asset-add').count(), 5)
    await page.locator('.error').click()
    // Remove only the scene layer; the corresponding asset now has no live references.
    await page.getByRole('button', { name: '노을 하늘', exact: true }).click()
    await page.getByRole('button', { name: '이미지·에셋', exact: true }).click()
    await page.getByRole('button', { name: '레이어 삭제', exact: true }).click()
    const choose = async (accept:boolean, trigger:()=>Promise<unknown>) => {
      page.once('dialog', d => accept ? d.accept() : d.dismiss())
      await trigger()
    }
    await choose(false, () => deletion.click())
    assert.equal(await deletion.count(), 1)
    await choose(true, () => deletion.click())
    await deletion.waitFor({ state:'detached' })
    await page.getByText('저장됨', { exact:true }).waitFor()
    assert.equal(await page.locator('.assets .asset-add').count(), 4)
    await page.getByRole('button', { name:'실행 취소', exact:true }).click()
    await deletion.waitFor()
    await page.getByRole('button', { name:'다시 실행', exact:true }).click()
    await deletion.waitFor({ state:'detached' })
    await page.getByText('저장됨', { exact:true }).waitFor()
    await page.reload()
    await page.locator('.assets .asset-add').first().waitFor()
    assert.equal(await page.locator('.assets .asset-add').count(), 4)
    const headers = { Origin:url, 'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))! }
    const call = async (route:string, data:unknown = {}) =>
      (await page.request.post(url+'/'+route, { headers, data:JSON.stringify(data) })).json()
    const [first] = (await call('list')).projects
    const another = await call('create', { title:'삭제 시험' })
    const refused = await call('delete-project', { id:another.id, revision:another.revision, confirmed:false })
    assert.ok(refused.error)
    const stale = await call('delete-project', { id:another.id, revision:another.revision+1, confirmed:true })
    assert.ok(stale.error)
    await page.locator('button.project').click()
    const removeOther = page.getByRole('button',{ name:'삭제 시험 프로젝트 삭제', exact:true })
    await removeOther.waitFor()
    await choose(false, () => removeOther.click())
    assert.equal(await removeOther.count(), 1)
    await choose(true, () => removeOther.click())
    await removeOther.waitFor({ state:'detached' })
    const removeCurrent = page.getByRole('button',{ name:'노을빛 해안선 프로젝트 삭제', exact:true })
    await choose(true, () => removeCurrent.click())
    await page.locator('button.project').filter({ hasText:'새 프로젝트' }).waitFor()
    assert.equal(await page.locator('.layer').count(), 0)
    assert.equal(await page.locator('.assets .asset-add').count(), 0)
    const { projects } = await call('list')
    assert.equal(projects.length, 1)
    assert.equal(projects[0].title, '새 프로젝트')
    const recovered = readdirSync(join(dir, 'trash'))
    assert.ok(recovered.some(name => name.startsWith(first.id+'-')))
    assert.ok(recovered.some(name => name.startsWith(another.id+'-')))
    assert.deepEqual(errors, [])
    console.log('Library dependency guard, cancel/confirm, Undo/Redo, reload, project trash and active-project fallback OK')
  } finally { await browser.close() }
} finally {
  const ended = once(server, 'exit')
  if (server.exitCode === null && server.signalCode === null) {
    server.kill()
    await ended
  }
  rmSync(dir, {recursive:true,force:true})
}
