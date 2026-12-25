import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { installFake } from './fakeCodex'
import { newLayer, type Asset } from '../packages/schema'
test('app-server pagination, selection, attachment isolation, job binding and explicit approval', async (t) => {
  const original = process.env.PATH
  const dir = mkdtempSync(join(tmpdir(), 'WD 실기 '))
  t.after(() => {
    process.env.PATH = original
    rmSync(dir, { recursive: true, force: true })
  })
  const png = await sharp(Buffer.from([255, 0, 0, 0, 0, 0, 255, 255]), {
    raw: { width: 2, height: 1, channels: 4 },
  })
    .png()
    .toBuffer()
  installFake(dir, png)
  process.env.PATH = dir
  process.env.WALLPAPERDIVE_HOME = dir
  const db = await import('../apps/server/storage')
  const { detect } = await import('../apps/server/providers')
  const { stageImage, preview, decide, imageRequest } = await import('../apps/server/images')
  const info = await detect()
  assert.ok(info.feature && info.skill && info.subscription)
  assert.equal(info.models.length, 2)
  assert.deepEqual(
    info.models[0].supportedReasoningEfforts.map((v) => v.reasoningEffort),
    ['max', 'ultra'],
  )
  const p = await db.create('job', true)
  const q = imageRequest.parse({
    confirmed: true,
    provider: 'codex',
    id: p.id,
    revision: p.revision,
    model: 'test-model',
    effort: 'ultra',
    attachments: [p.assets[0].id],
    prompt: 'new',
    category: '캐릭터',
    transparent: true,
    sheet: false,
    resolution: '1024×1024',
    style: '',
  })
  assert.throws(() => imageRequest.parse({ ...q, confirmed: false }))
  const run = async (prompt: string, signal = AbortSignal.timeout(5000)) => {
    let asset: Asset | undefined
    await stageImage(p, { ...q, prompt }, signal, (event: any) => {
      if (event.draft) asset = event.draft
    })
    return asset!.generation!.job
  }
  for (const mode of ['path-only', 'no-tool', 'wrong-ref', 'bad-bytes']) await assert.rejects(run(mode))
  await assert.rejects(run('cancel', AbortSignal.timeout(200)))
  const first = await run('first')
  const draft = preview(p.id, first)
  assert.ok(draft.data.equals(png) && draft.asset.transparent)
  assert.throws(() => preview(crypto.randomUUID(), first))
  assert.ok(!existsSync(db.local(p.id, 'assets', draft.asset.id)))
  await decide(p, first, false)
  await assert.rejects(decide(p, first, true))
  const second = await run('second')
  assert.notEqual(first, second)
  const asset = (await decide(p, second, true)) as Asset
  assert.deepEqual(asset.generation?.references, q.attachments)
  assert.ok(db.bytes(p.id, asset.id).equals(png))
  const saved = db.save({ ...p, assets: [...p.assets, asset], layers: [...p.layers, newLayer(asset)] })
  assert.equal(db.load(saved.id).layers.at(-1)?.assetId, asset.id)
  await assert.rejects(decide(saved, second, true))
})
