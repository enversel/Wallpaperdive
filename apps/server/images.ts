import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { keyBackground } from '../../packages/matte.ts'
import { category, provenance, uid, type Asset, type Project } from '../../packages/schema.ts'
import { generate, productionTurn, request } from './providers.ts'
import { check, inspect, Problem, store } from './storage.ts'

export const imageRequest = request
  .omit({ provider: true, phase: true, layer: true })
  .extend({
    confirmed: z.literal(true),
    provider: z.enum(['codex', 'api']),
    category,
    style: z.string().max(160),
    resolution: z.enum(['1536×1024', '1024×1536', '1024×1024', '1920×1080']),
    transparent: z.boolean(),
    sheet: z.boolean(),
  })
  .refine(
    (q) =>
      new Set(q.attachments).size === q.attachments.length &&
      (q.provider === 'codex' || (!q.attachments.length && q.resolution === '1536×1024')),
  )
type Draft = { project: string; asset: Asset; data: Buffer; expires: number; requestedAlpha: boolean; original?: {asset: Asset; data: Buffer} }
const drafts = new Map<string, Draft>()
export async function stageImage(
  p: Project,
  q: z.infer<typeof imageRequest>,
  signal: AbortSignal,
  emit: (e: object) => void,
) {
  if (p.id !== q.id || p.revision !== q.revision) throw new Problem('프로젝트가 변경되었습니다')
  const job = randomUUID()
  const prompt =
    'Generate one original PNG wallpaper asset. ' +
    JSON.stringify({
      purpose: q.category,
      style: q.style,
      target: q.resolution,
      background: q.transparent ? 'native transparent alpha, no checkerboard or floor; if native transparency is unavailable, use a perfectly flat contrasting chroma-key background with no cast shadows' : 'opaque',
      layout: q.sheet
        ? 'parts sheet: separate, aligned, non-overlapping parts of the same subject at consistent scale, with margins'
        : 'one composition',
      description: q.prompt,
    })
  const { output, model, effort } =
    q.provider === 'codex'
      ? await productionTurn(p, q, prompt, true, signal, emit)
      : { output: await generate(prompt, q.transparent, signal), model: 'gpt-image-1.5', effort: '' }
  if (!output) throw new Problem('이미지 누락')
  const info = await inspect(
    output,
    q.category + '-' + job.slice(0, 8) + '.png',
    q.provider === 'codex' ? 'Codex ImageGen' : 'OpenAI Images',
  )
  if (p.assets.some((a) => a.id === info.id)) throw new Problem('기존 이미지와 동일한 결과입니다')
  const generation = provenance.parse({
    job,
    provider: q.provider,
    model,
    effort,
    references: q.attachments,
    output: info.id,
  })
  const asset = { ...info, category: q.category, generation }
  signal.throwIfAborted()
  check(p)
  if (drafts.size >= 4) drafts.delete(drafts.keys().next().value!)
  drafts.set(job, { project: p.id, asset, data: output, expires: Date.now() + 900000, requestedAlpha: q.transparent })
  setTimeout(() => drafts.delete(job), 900000).unref()
  emit({ draft: asset, requestedAlpha: q.transparent })
}
export function preview(id: string, job: string) {
  const draft = drafts.get(uid.parse(job))
  if (!draft || draft.project !== uid.parse(id) || draft.expires <= Date.now())
    throw new Problem('미리보기 만료 또는 처리 완료')
  return draft
}
export async function keyDraft(p: Project, job: string, color: string, tolerance: number) {
  const draft = preview(p.id, job)
  const original = draft.original ?? { asset: draft.asset, data: draft.data }
  const { width, height } = original.asset
  if (width * height > 12_000_000) throw new Problem('단색 배경 제거는 최대 1,200만 픽셀까지 지원합니다')
  try {
    const raw = await sharp(original.data, { limitInputPixels: 12_000_000 }).autoOrient().toColourspace('srgb').ensureAlpha().raw().toBuffer()
    const result = keyBackground(raw, width, height, color, tolerance)
    const png = await sharp(Buffer.from(result.rgba), {raw:{width,height,channels:4}}).png().toBuffer()
    const info = await inspect(png, '투명-' + original.asset.name, '단색 배경 제거')
    const asset = { ...info, category: original.asset.category, derivedFrom: original.asset.id,
      generation: { ...original.asset.generation!, output: info.id } }
    check(p)
    draft.original = original; draft.asset = asset; draft.data = png
    return asset
  } catch (e) { throw new Problem(e instanceof Error ? e.message : '단색 배경 제거 실패') }
}
export async function resetDraft(p: Project, job: string) {
  const draft = preview(p.id, job)
  if(draft.original) {
    draft.asset=draft.original.asset; draft.data=draft.original.data; draft.original=undefined
  }
  return draft.asset
}
export async function decide(p: Project, job: string, accept: boolean, allowOpaque = false) {
  const { asset, data, original, requestedAlpha } = preview(p.id, job)
  if (accept && requestedAlpha && !asset.transparent && !allowOpaque)
    throw new Problem('투명 배경이 아닙니다. 배경 제거 또는 불투명 원본 승인을 선택하세요.')
  drafts.delete(job)
  if (!accept) return {}
  if (asset.generation!.references.some((id) => !p.assets.some((a) => a.id === id)))
    throw new Problem('참조 이미지가 변경되었습니다')
  if(original) {
    const stored=await store(p.id,original.data,original.asset.name,original.asset.source)
    if(stored.id!==original.asset.id)throw new Problem('원본 이미지 손상')
  }
  const verified = await store(p.id, data, asset.name, asset.source)
  if (verified.id !== asset.id) throw new Problem('생성 파일 손상')
  return original ? { ...asset, original: original.asset } : asset
}
