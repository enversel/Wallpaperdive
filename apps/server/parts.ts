import {parseModelJson} from './model-json.ts'
import { z } from 'zod'
import sharp from 'sharp'
import { randomUUID } from 'node:crypto'
import { hash, uid, type Project, type Asset } from '../../packages/schema.ts'
import { plan, ownership } from '../../packages/parts.ts'
import { analyzeVision, request } from './providers.ts'
import { bytes, check, inspect, Problem, store } from './storage.ts'

const source = z.strictObject({ id: uid, revision: z.int(), asset: hash })
const analyze = source.extend({
  model: request.shape.model,
  effort: request.shape.effort,
  confirmed: z.literal(true),
  provider: request.shape.provider.optional(),
})
export async function suggest(p: Project, input: unknown, signal: AbortSignal) {
  const q = analyze.parse(input),
    a = p.assets.find((v) => v.id === q.asset)
  if (!a) throw new Problem('원본 누락')
  const prompt =
    'Identify visible ' +
    (a.category === '캐릭터'
      ? 'animated parts including separate hair, chest, cloth, eyes and tail where present'
      : 'scene elements such as people and foreground') +
    '. Trace tight silhouette polygons in back-to-front order. Leave remaining base visible. Use normalized [x,y] coordinates from the top left. Pivot at attachment. Korean name and occlusion description. Return ONLY a JSON array matching ' +
    JSON.stringify(z.toJSONSchema(plan))
  const { answer } = await analyzeVision(
    p,
    { ...q, attachments: [a.id] },
    prompt,
    signal,
    () => {},
  )
  try {
    return plan.parse(parseModelJson(answer))
  } catch {
    throw new Problem('분리 계획 형식 오류 · 다각형을 직접 조정하세요')
  }
}
const split = source.extend({ parts: plan })
type Preview = { project: string; revision: number; chunks: { asset: Asset; png: Buffer }[] }
const pending = new Map<string, Preview>()
export async function prepare(p: Project, input: unknown) {
  const q = split.parse(input),
    a = p.assets.find((v) => v.id === q.asset)
  if (!a || q.revision !== p.revision) throw new Problem('원본을 다시 확인하세요')
  const { width, height } = a,
    n = width * height
  if (n * (q.parts.length + 1) > 50_000_000)
    throw new Problem('파생 이미지 합계 5천만 픽셀 초과 · 파트 수를 줄여 주세요')
  const rgba = await sharp(bytes(p.id, a.id), { limitInputPixels: 40_000_000 })
    .autoOrient()
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer()
  const mask = ownership(width, height, q.parts)
  const chunks: Preview['chunks'] = []
  let size = 0
  for (let index = 0; index <= q.parts.length; index++) {
    const out = Buffer.alloc(4 * n)
    let count = 0
    for (let i = 0; i < n; i++)
      if (mask[i] === index && rgba[4 * i + 3]) {
        out.writeUInt32LE(rgba.readUInt32LE(i * 4), i * 4)
        count++
      }
    const part = q.parts[index - 1]
    const name = part?.name ?? '기본'
    if (!count) throw new Problem(name + ' 영역에 보이는 픽셀이 없습니다. 범위와 순서를 확인하세요.')
    const png = await sharp(out, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer()
    if ((size += png.length) > 64 * 1024 ** 2) throw new Problem('파생 PNG 합계 64 MiB 초과')
    const info = await inspect(png, name + '.png', '다각형 분리')
    const asset: Asset = {
      ...info,
      derivedFrom: a.id,
      category:
        part?.kind === 'foreground' ? '전경' : part?.kind === 'character' ? '캐릭터' : a.category,
    }
    chunks.push({ asset, png })
  }
  check(p)
  const job = randomUUID()
  if (pending.size >= 3) pending.delete(pending.keys().next().value!)
  pending.set(job, { project: p.id, revision: p.revision, chunks })
  setTimeout(() => pending.delete(job), 900000).unref()
  return { job, assets: chunks.map((x) => x.asset) }
}
function lookup(id: string, job: string) {
  const draft = pending.get(uid.parse(job))
  if (!draft || draft.project !== uid.parse(id)) throw new Problem('분리 미리보기가 만료됐습니다')
  return draft
}
export function partBytes(id: string, job: string, key: string) {
  const chunk = lookup(id, job).chunks.find((c) => c.asset.id === hash.parse(key))
  if (!chunk) throw new Problem('분리 이미지 누락')
  return chunk.png
}
export async function finishParts(p: Project, job: string, accept: boolean) {
  const draft = lookup(p.id, job)
  pending.delete(job)
  if (!accept) return {}
  if (p.revision !== draft.revision) throw new Problem('프로젝트가 변경되었습니다. 다시 분리하세요.')
  for (const { asset, png } of draft.chunks) {
    const verified = await store(p.id, png, asset.name, asset.source)
    if (verified.id !== asset.id) throw new Problem('파생 이미지 손상')
  }
  check(p)
  return { ok: true }
}
