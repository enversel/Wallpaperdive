import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync, symlinkSync, utimesSync, realpathSync } from 'node:fs'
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
  const opaque = await sharp({create:{width:5,height:5,channels:3,background:'#ff00ff'}})
    .composite([{input:Buffer.from('<svg width="5" height="5"><rect x="1" y="1" width="3" height="3" fill="#0000ff"/></svg>')}]).png().toBuffer()
  installFake(dir, png, opaque)
  process.env.PATH = dir
  process.env.WALLPAPERDIVE_HOME = dir
  const db = await import('../apps/server/storage')
  const { detect, analyzeVision } = await import('../apps/server/providers')
  const { readGeneratedImage } = await import('../apps/server/image-result')
  const { stageImage, preview, decide, imageRequest, keyDraft, resetDraft } = await import('../apps/server/images')
  const thread = '223f23f1-970a-4c1f-af0f-827f021289ad'
  const canonical = realpathSync.native(dir)
  const artifacts = join(canonical, 'generated_images', thread)
  mkdirSync(artifacts, { recursive: true })
  const expected = join(artifacts, 'tool.png'), start = Date.now()
  writeFileSync(expected, png)
  assert.ok(readGeneratedImage({ id: 'tool', savedPath: expected }, thread, canonical, start, canonical).equals(png))
  assert.throws(() => readGeneratedImage({ id: 'wrong', savedPath: expected }, thread, canonical, start, canonical))
  assert.throws(() => readGeneratedImage({ id: 'tool', savedPath: expected }, crypto.randomUUID(), join(canonical, 'other'), start, canonical))
  utimesSync(expected, new Date(1000), new Date(1000))
  assert.throws(() => readGeneratedImage({ id: 'tool', savedPath: expected }, thread, canonical, start, canonical))
  if (process.platform !== 'win32') {
    const link = join(artifacts, 'linked.png')
    symlinkSync(expected, link)
    assert.throws(() => readGeneratedImage({ id: 'linked', savedPath: link }, thread, canonical, start, canonical))
  }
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
  const long=await analyzeVision(p,{...q,provider:'codex'},'long-json-fixture',AbortSignal.timeout(5000),()=>{})
  assert(long.answer.length>32000);assert.deepEqual(JSON.parse(long.answer),{parts:[]})
  await assert.rejects(analyzeVision(p,{...q,provider:'codex'},'long-json-fixture over-limit',AbortSignal.timeout(5000),()=>{}),/크기 한도 초과/)
  const {analyzeDive}=await import('../apps/server/dive.ts')
  const structured=await analyzeDive(p,{id:p.id,revision:p.revision,asset:p.assets[0].id,provider:'codex',model:'test-model',effort:'ultra',confirmed:true,brief:'structured-plan-fixture',anchored:true,sam:true},AbortSignal.timeout(5000))
  assert.equal(structured.plan.parts.length,1)
  assert.equal(structured.plan.parts[0].name,'앞머리 ১৭','quoted Unicode is preserved')
  assert.equal(structured.plan.parts[0].points[0][0],.17)
  assert.deepEqual(structured.plan.parts[0].samPoints,[[.5,.16,1]])
  const {prepareDecomposition}=await import('../apps/server/decomposition.ts')
  const {inferAnchoredOcclusion}=await import('../apps/server/anchored.ts')
  const cut=await prepareDecomposition(p,{id:p.id,revision:p.revision,asset:p.assets[0].id,plan:structured.plan,anchored:true})
  const anch=await inferAnchoredOcclusion(p,{id:p.id,revision:p.revision,job:cut.job,provider:'codex',model:'test-model',effort:'ultra',confirmed:true,brief:'anchor-schema-fixture'},AbortSignal.timeout(5000))
  assert.equal(anch.order.parts[0].id,'hair');assert.equal(anch.order.parts[0].repairPoints,undefined)

  assert.throws(() => imageRequest.parse({ ...q, confirmed: false }))
  const run = async (prompt: string, signal = AbortSignal.timeout(5000)) => {
    let asset: Asset | undefined
    await stageImage(p, { ...q, prompt }, signal, (event: any) => {
      if (event.draft) asset = event.draft
    })
    return asset!.generation!.job
  }
  // A cleanup error must not masquerade as rejection of an invalid tool result.
  for (const [mode, reason] of [
    ['path-only', /ImageGen PNG 데이터 없음/],
    ['no-tool', /ImageGen 도구 출력 없음/],
    ['wrong-ref', /예상하지 않은 참조/],
    ['bad-bytes', /이미지 형식/],
  ] as const) await assert.rejects(run(mode), reason)
  const delayed = await run('delay-close')
  const marker = join(dir, 'closed.json')
  assert.ok(existsSync(marker), 'wait for app-server to finish after stdin EOF')
  const { cwd, attachment } = JSON.parse(readFileSync(marker, 'utf8'))
  assert.ok(attachment, 'keep the attachment until the child closes')
  assert.ok(!existsSync(cwd), 'release and remove the job directory before returning')
  await decide(p, delayed, false)
  await assert.rejects(run('cancel', AbortSignal.timeout(200)))
  for (const mode of ['early-event', 'saved-artifact']) {
    const job = await run(mode)
    assert.ok(preview(p.id, job).data.equals(png))
    await decide(p, job, false)
  }
  const opaqueJob = await run('opaque-test')
  assert.equal(preview(p.id,opaqueJob).asset.transparent,false)
  await assert.rejects(decide(p,opaqueJob,true))
  const keyed = await keyDraft(p,opaqueJob,'#ff00ff',0)
  assert.ok(keyed.transparent && keyed.derivedFrom)
  assert.equal((await resetDraft(p,opaqueJob)).transparent,false)
  await keyDraft(p,opaqueJob,'#ff00ff',0)
  const pair=await decide(p,opaqueJob,true) as Asset & {original:Asset}
  assert.ok(pair.transparent&&pair.original.id===pair.derivedFrom)
  assert.ok(db.bytes(p.id,pair.original.id).equals(opaque))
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
