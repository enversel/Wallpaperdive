import { definitions, merge, normalizedValue, type Values } from './properties'
import type { Project } from './schema'

type Dict = Record<string, unknown>
const dict = (value: unknown): Dict =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Dict : {}
type Key = Project['properties'][number]
export type PropertyCandidate = { key: string; type: string; value: string; compatible: boolean; reason: string }
export function inspectProperties(p: Project, source: unknown): PropertyCandidate[] {
  const defs = definitions(p)
  return Object.entries(dict(dict(dict(source).general).properties)).slice(0, 100).map(([key, raw]) => {
    const prop = dict(raw), type = typeof prop.type === 'string' ? prop.type : '?'
    const value = typeof prop.value === 'string' || typeof prop.value === 'number' ||
      typeof prop.value === 'boolean' ? String(prop.value).slice(0, 120) : '—'
    // No inherited fields, arbitrary expressions, external file paths or unknown runtime meaning.
    let reason = '기존 코드에 종속된 속성 · 읽기 전용'
    if (Object.hasOwn(defs, key)) {
      const definition = defs[key as Key][2]
      reason = type !== definition.type ? '속성 유형 불일치' : ''
      if (!reason) {
        const v = prop.value
        if(key.startsWith('wd_subject_')||key==='wd_reactions'||key==='wd_motion_speed'||key==='wd_scene_scale'){
          if(v!==definition.value)reason='런타임 전용 속성 · 기본값만 가져올 수 있습니다'
        }else if(key.startsWith('wd_clock_')||key==='wd_fit'){
          const normalized=normalizedValue(p,key as Key,v)
          if(normalized===undefined||(typeof v==='number'&&normalized!==v))reason='잘못된 기본값 또는 범위 불일치'
        }
        if (key === 'wd_clock' && typeof v !== 'boolean') reason = '잘못된 기본값'
        if (key === 'wd_caption' && (typeof v !== 'string' || v.length > 80)) reason = '잘못된 기본값'
        if (key === 'wd_color' && (typeof v !== 'string' || !/^\s*(?:0(?:\.\d+)?|1(?:\.0+)?)\s+(?:0(?:\.\d+)?|1(?:\.0+)?)\s+(?:0(?:\.\d+)?|1(?:\.0+)?)\s*$/.test(v)))
          reason = '잘못된 RGB 기본값'
        if (key === 'wd_weather' && !['off', 'rain', 'snow', 'stars'].includes(String(v))) reason = '지원하지 않는 효과'
        if (key === 'wd_amount' && (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 600)) reason = '범위 불일치'
        if (key === 'wd_speed' && (typeof v !== 'number' || !Number.isFinite(v) || v < 0.1 || v > 4)) reason = '범위 불일치'
        if (key === 'wd_opacity' && v !== 100) reason = '기본 불투명도 100%만 호환'
        if ((key === 'wd_background' || key === 'wd_folder') && v !== '') reason = '외부 파일·폴더 경로는 가져오지 않습니다'
      }
    }
    return { key, type, value, compatible: !reason, reason }
  })
}
export function applyImportedProperties(p: Project, source: unknown, selected: string[]): Partial<Project> {
  const valid = inspectProperties(p, source).filter((x) => x.compatible && selected.includes(x.key))
  const raw = dict(dict(dict(source).general).properties)
  const properties = new Set(p.properties)
  const values: Values = {}
  for (const item of valid) {
    const key = item.key as Key
    if (key === 'wd_background') properties.delete('wd_folder')
    if (key === 'wd_folder') properties.delete('wd_background')
    properties.add(key)
    values[key] = { value: dict(raw[key]).value }
  }
  const copy = { ...p, properties: [...properties], effects: { ...p.effects } }
  merge(copy, values, () => {})
  return { properties: copy.properties, effects: copy.effects, fit:copy.fit }
}

export type AtlasPage = { name: string; regions: string[] }
/** A bounded, read-only summary of common Spine atlas text; never interpret paths or code. */
export function inspectAtlas(text: string): AtlasPage[] {
  const pages: AtlasPage[] = []
  let current: AtlasPage | undefined
  let pageBoundary = true
  for (const line of text.split(/\r?\n/).slice(0, 20000)) {
    const name = line.trim()
    if (!name) { pageBoundary = true; continue }
    if (name.includes(':')) continue // property line: size, bounds, xy, rotate, etc.
    if (!current || (pageBoundary && /\.(png|jpe?g|webp)$/i.test(name))) {
      if (pages.length >= 64) break
      current = { name: name.slice(0, 180), regions: [] }
      pages.push(current)
    } else if (current.regions.length < 1000) current.regions.push(name.slice(0, 180))
    pageBoundary = false
  }
  return pages
}
