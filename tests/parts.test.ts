import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { guides, plan, assemble, ownership } from '../packages/parts'
import { project } from '../packages/schema'
test('polygon masks preserve all visible RGBA pixels and parent relationships', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'WD 파트 '))
  process.env.WALLPAPERDIVE_HOME = dir
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const db = await import('../apps/server/storage')
  const { prepare, finishParts, partBytes } = await import('../apps/server/parts')
  const p = await db.create('mask', true),
    a = p.assets[0]
  const original = db.bytes(p.id, a.id)
  const parts = guides(true, [0, 0, 1, 1])
  assert.throws(() =>
    plan.parse([
      {
        ...parts[0],
        points: [
          [0, 0],
          [0, 1],
          [2, 0],
        ],
      },
    ]),
  )
  const mask = ownership(100, 100, [parts[0], parts[0]])
  assert.ok(mask.includes(2) && !mask.includes(1))
  const draft = await prepare(p, { id: p.id, asset: a.id, revision: p.revision, parts })
  const pixels = async (png: Buffer) => sharp(png).ensureAlpha().raw().toBuffer()
  const src = await pixels(original)
  const buffers = await Promise.all(
    draft.assets.map((asset) => pixels(partBytes(p.id, draft.job, asset.id))),
  )
  for (let i = 0; i < src.length; i += 4) {
    const owners = buffers.filter((b) => b[i + 3] > 0)
    assert.equal(owners.length, src[i + 3] ? 1 : 0)
    if (owners.length) assert.equal(owners[0].readUInt32LE(i), src.readUInt32LE(i))
  }
  const next = assemble(p, p.layers[0], parts, draft.assets, true)
  assert.ok(!next.layers[0].visible)
  assert.throws(() => project.parse({ ...next, layers: next.layers.filter((_, i) => i !== 1) }))
  await finishParts(p, draft.job, true)
  const saved = db.save(next)
  const copy = await db.create('copy', false, saved)
  assert.deepEqual(copy.layers, saved.layers)
  assert.ok(original.equals(db.bytes(p.id, a.id)))
  assert.throws(() => partBytes(p.id, draft.job, draft.assets[0].id))
})

test('color tracing excludes disconnected identical swatches and preserves high-resolution output', async () => {
  const { trace } = await import('../packages/parts')
  const rgba = new Uint8ClampedArray(8 * 8 * 4)
  for (let y = 1; y < 7; y++) for (let x = 1; x < 7; x++) if (x !== 5) rgba[(y * 8 + x) * 4 + 3] = 255
  const points = trace(rgba, 8, 8, [0.25, 0.5], 5)
  const part = { ...guides(false, [0, 0, 1, 1])[0], points }
  const mask = ownership(80, 80, [part])
  assert.equal(mask.filter((v) => v === 1).length, 2400)
  assert.equal(mask[40 * 80 + 65], 0)
  assert.throws(() => trace(rgba, 8, 8, [0, 0], 10))
})
