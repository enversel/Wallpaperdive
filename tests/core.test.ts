import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { blank, newLayer, project, apply, hash, proposal } from '../packages/schema'
import { sample, layout, composition } from '../packages/renderer'
import { layerScaleRange,resizeLayer } from '../packages/layer-scale'
import { merge, propertyGuide } from '../packages/properties'
test('schema v1 round trip, closed properties and reference integrity', () => {
  const p = blank('테스트')
  assert.deepEqual(project.parse(JSON.parse(JSON.stringify(p))), p)
  const l = newLayer()
  for (const invalid of [
    { schemaVersion: 3 },
    { layers: [l, l] },
    { properties: ['volume'] },
    { duration: 0 },
    { layers: [{ ...l, assetId: 'f'.repeat(64) + '.png' }] },
    { layers: [{ ...l, pose: { ...l.pose, opacity: NaN } }] },
    {
      layers: [
        {
          ...l,
          keys: [
            { ...l.pose, time: 5, ease: 'linear' },
            { ...l.pose, time: 2, ease: 'linear' },
          ],
        },
      ],
    },
  ])
    assert.throws(() => project.parse({ ...p, ...invalid }))
  for (const v of ['../../x', 'C:/test', '..', 'e'.repeat(64) + '.svg'])
    assert.equal(hash.safeParse(v).success, false)
})
test('AI validation rejects unsafe operations, invalid motion and locked targets', () => {
  const p = blank('scene'),
    l = newLayer()
  p.layers = [l]
  assert.throws(() => proposal.parse({ script: 'x' }))
  assert.throws(() => apply(p, l.id, { pose: { frame: 3 } }))
  assert.equal(apply(p, l.id, { motion: 'float' }).layers[0].motion, 'float')
  l.locked = true
  assert.throws(() => apply(p, l.id, { pose: { x: 1 } }))
})
test('time based keyframes, sprite cells and screen adaptation', () => {
  const l = newLayer()
  l.frames = 6
  l.rate = 10
  assert.equal(sample(l, 0.8, { ...l.pose }).frame, 2)
  l.keys = [
    { ...l.pose, time: 0, x: 0, ease: 'linear' },
    { ...l.pose, time: 4, x: 1, ease: 'smooth' },
  ]
  for (const fps of [15, 30, 60]) assert.equal(sample(l, (2 * fps) / fps, { ...l.pose }).x, 0.5)
  assert.deepEqual(layout(2560, 1080, 'cover'), { w: 2560, h: 1440 })
  assert.deepEqual(layout(2560, 1080, 'contain'), { w: 1920, h: 1080 })
  assert.deepEqual(composition(2560,1080,'cover'),{w:2560,h:1440,x:0,y:-180,sx:1,sy:1})
  assert.deepEqual(composition(2560,1080,'contain'),{w:1920,h:1080,x:320,y:0,sx:1,sy:1})
  assert.deepEqual(composition(2560,1080,'stretch'),{w:1920,h:1080,x:0,y:0,sx:4/3,sy:1})
  assert.deepEqual(composition(1080,1920,'contain'),{w:1080,h:607.5,x:0,y:656.25,sx:1,sy:1})
})
test('partial property updates, color conversion, translation and reserved keys', () => {
  const p = blank('settings')
  merge(p, { wd_color: { value: '0 0.5 1' }, wd_clock: { value: true } }, () => {})
  merge(p, { wd_amount: { value: 17.8 }, wd_weather: { value: 'bogus' } }, () => {})
  assert.equal(p.effects.tint, '#0080ff')
  assert.equal(p.effects.count, 18)
  assert.ok(p.effects.clock)
  const guide = propertyGuide(p)
  assert.equal(guide.localization['en-us'].user_wd_clock, 'Show clock')
  assert.equal(guide.localization['ko-kr'].user_wd_clock, '시계 표시')
  assert.equal(guide.properties.wd_amount.condition, "wd_weather.value != 'off'")
})
test('storage preserves original data, rejects stale writes, links, invalid images and tampering', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), '배경 화면 '))
  process.env.WALLPAPERDIVE_HOME = dir
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const db = await import('../apps/server/storage')
  assert.equal(db.root, realpathSync.native(dir))
  assert.equal(db.resolveStorageRoot(join(dir, 'not-created')), join(db.root, 'not-created'))
  const p = await db.create('테스트', true)
  const bytes = readFileSync('samples/sky.png')
  assert.equal((await db.store(p.id, bytes, 'test.png')).id, p.assets[0].id)
  const meta = await db.inspectMetadata(bytes, 'sky.png')
  assert.equal(meta.reason, '')
  assert.ok(meta.width > 0 && meta.height > 0 && meta.frames === 1)
  await assert.rejects(db.inspectMetadata(bytes, 'test.jpg'))
  await assert.rejects(db.inspect(bytes, 'test.jpg'))
  await assert.rejects(db.inspect(Buffer.from('<script>'), 'test.png'))
  const q = db.save({ ...p, title: 'saved' })
  assert.equal(db.load(p.id).title, 'saved')
  assert.throws(() => db.save(p))
  assert.equal(JSON.parse(db.read(1e6, p.id, 'revisions', '1.json').toString()).title, p.title)
  const target = join(db.root, 'link-target')
  mkdirSync(target)
  symlinkSync(target, join(dir, 'jump'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => db.local('jump', 'secret'))
  assert.throws(() => db.resolveStorageRoot(join(dir, 'jump', 'secret')))
  writeFileSync(db.local(p.id, 'assets', q.assets[0].id), 'corrupt')
  assert.throws(() => db.exportScene(q))
})

test('uniform keyed layer resize preserves relative size animation, time, pose and bounds',()=>{
  const l=newLayer()
  l.pose.scale=.8
  l.keys=[{...l.pose,scale:.6,time:0,ease:'smooth'},{...l.pose,scale:.9,time:2,x:.75,rotation:20,ease:'linear'}]
  const old=structuredClone(l),patch=resizeLayer(l,.3),v={...l,...patch}
  assert.deepEqual(l,old)
  assert.deepEqual(patch.pose,{...old.pose,scale:.4})
  assert.deepEqual(patch.keys,[{...old.keys[0],scale:.3},{...old.keys[1],scale:.45}])
  for(const t of [0,.1,1,1.9,2,4]){
    const a=sample(l,t,{...l.pose}),b=sample(v,t,{...v.pose})
    assert.deepEqual(b,{...a,scale:a.scale*.5})
  }
  for(const n of [0,100]){
    const updated={...l,...resizeLayer(l,n)}
    assert.ok(project.safeParse({...blank('resize'),layers:[updated]}).success)
    assert.ok(Math.abs(updated.keys[1].scale/updated.keys[0].scale-1.5)<1e-10)
  }
  const single=newLayer()
  assert.equal(resizeLayer(single,.72).pose.scale,.72)
  assert.equal(layerScaleRange(single).scale,1)
})
