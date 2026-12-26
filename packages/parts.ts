import { z } from 'zod'
import { newLayer, project, type Asset, type Layer, type Project } from './schema.ts'
const unit = z.number().min(0).max(1)
const point = z.tuple([unit, unit])
export const roles = {
  hair: '머리카락',
  cloth: '옷',
  chest: '상체',
  eye: '눈',
  tail: '꼬리',
  character: '인물',
  foreground: '전경',
  other: '기타',
}
const part = z.strictObject({
  name: z.string().trim().min(1).max(32),
  kind: z.enum(['hair', 'cloth', 'chest', 'eye', 'tail', 'character', 'foreground', 'other']),
  points: z.array(point).min(3).max(96),
  pivot: point,
  occlusion: z.string().max(150),
})
export type Part = z.infer<typeof part>
export type Point = Part['pivot']
export const plan = z.array(part).min(1).max(8)

// Local starting guides use only the non-transparent bounds. They do not infer anatomy.
export function guides(character: boolean, [x, y, w, h]: number[]): Part[] {
  const at = (u: number, v: number): Point => [Math.min(1, x + w * u), Math.min(1, y + h * v)]
  const guide = (kind: Part['kind'], pivot: Point, points: Point[]): Part => ({
    name: roles[kind],
    kind,
    pivot,
    points,
    occlusion: '',
  })
  if (!character)
    return [
      guide('foreground', at(0.5, 0.8), [
        at(0, 0.75),
        at(0.35, 0.64),
        at(0.78, 0.76),
        at(1, 0.6),
        at(1, 1),
        at(0, 1),
      ]),
    ]
  return [
    guide('chest', at(0.5, 0.54), [
      at(0.26, 0.32),
      at(0.5, 0.28),
      at(0.76, 0.32),
      at(0.7, 0.53),
      at(0.5, 0.56),
      at(0.29, 0.53),
    ]),
    guide('cloth', at(0.5, 0.54), [
      at(0.3, 0.53),
      at(0.7, 0.53),
      at(0.86, 0.77),
      at(0.54, 0.82),
      at(0.16, 0.76),
    ]),
    guide('hair', at(0.5, 0.05), [
      at(0.08, 0.2),
      at(0.23, 0.03),
      at(0.56, 0),
      at(0.81, 0.04),
      at(0.96, 0.34),
      at(0.74, 0.25),
      at(0.67, 0.13),
      at(0.31, 0.16),
      at(0.1, 0.32),
    ]),
  ]
}

// Even-odd scan conversion at pixel centers. Foremost polygon owns each covered pixel.
export function ownership(width: number, height: number, parts: Part[]) {
  const labels = new Uint8Array(width * height)
  parts.forEach(({ points }, index) => {
    const polygon = points.map(([x, y]) => [x * width, y * height])
    for (let row = 0; row < height; row++) {
      const y = row + 0.5,
        xs: number[] = []
      let [a, b] = polygon.at(-1)!
      for (const [x1, y1] of polygon) {
        if (b > y !== y1 > y) xs.push(a + ((x1 - a) * (y - b)) / (y1 - b))
        a = x1
        b = y1
      }
      xs.sort((a, b) => a - b)
      for (let i = 0; i + 1 < xs.length; i += 2)
        labels.fill(
          index + 1,
          row * width + Math.ceil(xs[i] - 0.5),
          row * width + Math.ceil(xs[i + 1] - 0.5),
        )
    }
  })
  return labels
}
export function assemble(p: Project, source: Layer, parts: Part[], assets: Asset[], idle: boolean) {
  const base = {
    ...source,
    id: crypto.randomUUID(),
    assetId: assets[0].id,
    name: '기본 · ' + source.name.slice(0, 65),
    visible: true,
  }
  const children = parts.map((part, i) => {
    const l = newLayer(assets[i + 1])
    l.name = part.name
    l.pixel = source.pixel
    l.rig = { parent: base.id, px: part.pivot[0], py: part.pivot[1], kind: part.kind }
    if (idle) {
      l.motion =
        part.kind === 'chest'
          ? 'breathe'
          : part.kind === 'eye'
            ? 'blink'
            : ['cloth', 'tail', 'hair'].includes(part.kind)
              ? 'sway'
              : 'none'
      l.amplitude = part.kind === 'cloth' ? 0.12 : 0.22
    }
    return l
  })
  const all = new Map(p.assets.map((a) => [a.id, a]))
  for (const a of assets) if (!all.has(a.id)) all.set(a.id, a)
  return project.parse({
    ...p,
    assets: [...all.values()],
    layers: p.layers.flatMap((l) =>
      l.id === source.id ? [{ ...l, visible: false }, base, ...children] : [l],
    ),
  })
}

// Trace the outer contour of the 4-connected color component at the clicked point.
// The editing grid is bounded to 512 px. Only the guide is sampled, never the output PNG.
export function trace(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  [u, v]: Point,
  tolerance: number,
): Point[] {
  const seed = Math.min(w - 1, Math.floor(u * w)) + w * Math.min(h - 1, Math.floor(v * h))
  if (!data[4 * seed + 3]) throw Error('투명한 영역입니다. 색이 있는 곳을 클릭하세요.')
  const seen = new Uint8Array(w * h),
    stack = [seed]
  let start = seed
  while (stack.length) {
    const i = stack.pop()!
    if (seen[i]) continue
    seen[i] = 1
    if (
      !data[4 * i + 3] ||
      [0, 1, 2].some((c) => Math.abs(data[4 * i + c] - data[4 * seed + c]) > tolerance)
    )
      continue
    seen[i] = 2
    start = Math.min(start, i)
    if (i % w) stack.push(i - 1)
    if (i % w !== w - 1) stack.push(i + 1)
    if (i >= w) stack.push(i - w)
    if (i + w < w * h) stack.push(i + w)
  }
  // Walk grid edges with filled cells on the right.
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && seen[y * w + x] === 2
  let x = start % w,
    y = Math.floor(start / w),
    dir = 0
  const path: Point[] = []
  do {
    if (path.length > 10000) throw Error('경계가 복잡합니다. 허용 오차를 바꾸거나 다각형을 사용하세요.')
    path.push([x, y])
    x += [1, 0, -1, 0][dir]
    y += [0, 1, 0, -1][dir]
    const right = [inside(x, y), inside(x - 1, y), inside(x - 1, y - 1), inside(x, y - 1)]
    const next = [1, 0, 3, 2].map((i) => (i + dir) % 4).find((d) => right[d] && !right[(d + 3) % 4])
    if (next === undefined) throw Error('색상 경계를 확인하세요.')
    dir = next
  } while (x !== start % w || y !== Math.floor(start / w))
  path.push(path[0])
  // Iterative Douglas-Peucker simplification, bounded for very jagged contours.
  for (let epsilon = 0.8; epsilon < 128; epsilon *= 1.5) {
    const jobs = [[0, path.length - 1]],
      result: Point[] = []
    while (jobs.length && result.length + jobs.length <= 96) {
      const [a, b] = jobs.pop()!,
        [x, y] = path[a],
        dx = path[b][0] - x,
        dy = path[b][1] - y
      let best = epsilon,
        index = 0
      for (let i = a + 1; i < b; i++) {
        const px = path[i][0] - x,
          py = path[i][1] - y
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)))
        const distance = Math.hypot(px - t * dx, py - t * dy)
        if (distance > best) {
          index = i
          best = distance
        }
      }
      if (index) jobs.push([index, b], [a, index])
      else result.push([x / w, y / h])
    }
    if (!jobs.length && result.length >= 3) return result
  }
  throw Error('영역이 너무 작습니다. 다른 색을 선택하세요.')
}
