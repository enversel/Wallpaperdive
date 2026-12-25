import { z } from 'zod'
import { randomUUID } from 'node:crypto'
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
type Draft = { project: string; asset: Asset; data: Buffer; expires: number }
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
      background: q.transparent ? 'transparent alpha, no checkerboard' : 'opaque',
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
  if (q.transparent && !info.transparent)
    throw new Problem('투명 배경 요청 불일치 · 투명 픽셀과 보이는 영역을 확인할 수 없습니다')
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
  drafts.set(job, { project: p.id, asset, data: output, expires: Date.now() + 900000 })
  setTimeout(() => drafts.delete(job), 900000).unref()
  emit({ draft: asset })
}
export function preview(id: string, job: string) {
  const draft = drafts.get(uid.parse(job))
  if (!draft || draft.project !== uid.parse(id) || draft.expires <= Date.now())
    throw new Problem('미리보기 만료 또는 처리 완료')
  return draft
}
export async function decide(p: Project, job: string, accept: boolean) {
  const { asset, data } = preview(p.id, job)
  drafts.delete(job)
  if (!accept) return {}
  if (asset.generation!.references.some((id) => !p.assets.some((a) => a.id === id)))
    throw new Problem('참조 이미지가 변경되었습니다')
  const verified = await store(p.id, data, asset.name, asset.source)
  if (verified.id !== asset.id) throw new Problem('생성 파일 손상')
  return asset
}
