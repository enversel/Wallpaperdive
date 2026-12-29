import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blank, newLayer, type Asset, type BoneRig } from '../packages/schema.ts'
import { assetUsage, removeLibraryAsset } from '../packages/library.ts'

function picture(n: number): Asset {
  return { id: n.toString(16).padStart(64, '0') + '.png', name: 'asset ' + n, source: 'test',
    width: 2, height: 2, bytes: 10, alpha: true }
}

test('library deletion protects layers, rig textures, restoration evidence and source lineage', () => {
  const p = blank('test')
  const [a, b, c, d] = [1, 2, 3, 4].map(picture)
  p.assets = [a, b, c, d]
  p.layers = [newLayer(a)]
  assert.equal(assetUsage(p, a.id).length, 1)
  assert.throws(() => removeLibraryAsset(p, a.id), /사용 중/)
  assert.equal(removeLibraryAsset(p, b.id).assets.length, 3)
  assert.equal(p.assets.length, 4, 'original state is unchanged for Undo')
  p.assets[2] = { ...c, derivedFrom: b.id }
  assert.throws(() => removeLibraryAsset(p, b.id), /연결 에셋/)
  p.assets[2] = c
  p.assets[3] = { ...d, generation: { job: crypto.randomUUID(), provider: 'codex', model: '', effort: '',
    output: d.id, references: [b.id] } }
  assert.equal(assetUsage(p, b.id).length, 1)
  p.layers[0].boneRig = { assetIds: [b.id], assembly: { sheetAssetId: c.id },
    parts: [{ assetId: b.id, repairSource: d.id }] } as BoneRig
  for (const id of [a.id, b.id, c.id, d.id]) assert.ok(assetUsage(p, id).length)
})

test('library removal preserves revision bytes; project removal moves complete directory and rejects stale data', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'library-test-'))
  process.env.WALLPAPERDIVE_HOME = dir
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const db = await import('../apps/server/storage.ts')
  const p = await db.create('first')
  const q = await db.create('second')
  const original = readFileSync('samples/sky.png')
  const asset = await db.store(p.id, original, 'sky.png')
  const derived = await db.store(p.id, readFileSync('samples/cloud.png'), 'cloud.png')
  const withAssets = db.save({ ...p, assets: [asset, { ...derived, derivedFrom: asset.id }] })
  assert.throws(() => db.save({ ...withAssets, assets: withAssets.assets.slice(1) }), /사용 중/)
  const detached = db.save(removeLibraryAsset(withAssets, derived.id))
  const removed = db.save(removeLibraryAsset(detached, asset.id))
  assert.equal(db.load(p.id).assets.length, 0)
  assert.deepEqual(db.bytes(p.id, asset.id), original)
  assert.equal(JSON.parse(db.read(2e6, p.id, 'revisions', String(detached.revision)+'.json').toString()).assets[0].id, asset.id)
  assert.throws(() => db.trashProject(p.id, detached.revision), /다른 창/)
  assert.throws(() => db.trashProject('../', removed.revision))
  assert.deepEqual(db.list().map(x => x.id).sort(), [p.id, q.id].sort())
  const { projects } = db.trashProject(p.id, removed.revision)
  assert.deepEqual(projects.map(x => x.id), [q.id])
  assert.equal(existsSync(db.local(p.id)), false)
  const [archived] = readdirSync(db.local('trash'))
  assert.ok(archived.startsWith(p.id + '-'))
  assert.deepEqual(db.read(32e6, 'trash', archived, 'assets', asset.id), original)
  assert.deepEqual(JSON.parse(db.read(2e6, 'trash', archived, 'wallpaperdive.json').toString()), removed)
  assert.equal(db.load(q.id).title, 'second')
})
