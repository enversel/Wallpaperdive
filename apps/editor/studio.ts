import { useState, useRef, useEffect } from 'react'
import {
  project,
  newLayer,
  type Asset,
  type Category,
  type Project,
  type Layer,
} from '../../packages/schema'
import type { render } from '../../packages/renderer'
export function post(path: string, input: unknown = {}, signal?: AbortSignal) {
  return fetch('/' + path, {
    method: 'POST',
    headers: { 'X-WD': document.querySelector<HTMLMetaElement>('meta[name=session]')!.content },
    body: input instanceof Blob ? input : JSON.stringify(input),
    signal,
  })
}
export async function api(path: string, input: unknown = {}) {
  const r = await post(path, input)
  const result = await r.json()
  if (!r.ok) throw Error(result.error)
  return result
}
export const tabs = ['CLI 연결', '이미지·에셋', '애니메이션', '상호작용', '효과·이펙트', '설정·내보내기']
export function locationOf(p: Project, id: string) {
  return '/image/' + p.id + '/' + id
}
export type RecordItem = { prompt: string; answer: string; provider: string; model: string }
export type Studio = ReturnType<typeof useStudio>
export function useStudio(initial: Project, history: RecordItem[]) {
  const [p, show] = useState(initial),
    [tab, setTab] = useState(0),
    [selected, select] = useState(initial.layers.at(-1)?.id)
  const [status, setStatus] = useState('저장됨'),
    [error, setError] = useState(''),
    [records, setRecords] = useState(history)
  const [playing, play] = useState(true),
    [preview, view] = useState(false),
    [ai, chat] = useState(false)
  const [tool, setTool] = useState('move'),
    [fps, limit] = useState(30)
  const renderer = useRef<ReturnType<typeof render> | null>(null),
    time = useRef(0)
  const data = useRef({
    current: p,
    before: [] as Project[],
    after: [] as Project[],
    saved: p,
    queue: Promise.resolve(),
    rev: p.revision,
    timeout: 0,
    last: '',
    at: 0,
  }).current
  const [category, categorize] = useState<Category>('소품')
  const [imageIntent, setImageIntent] = useState<{id:string;category:Category;prompt:string}>()
  function prepareImage(id:string,category:Category,prompt:string) {
    categorize(category); setImageIntent({id,category,prompt}); chat(true)
  }
  const [model, pick] = useState(''),
    [effort, setEffort] = useState('')
  const layer = p.layers.find((l) => l.id === selected)
  function report(e: unknown) {
    setError(e instanceof Error ? e.message : String(e))
  }
  function flush() {
    clearTimeout(data.timeout)
    const job = data.queue.then(async () => {
      const current = data.current
      // Undo followed by redo within the debounce window can restore the
      // exact saved object. There is no write to await in this case.
      if (data.saved === current) {
        setStatus('저장됨')
        return
      }
      setStatus('저장 중')
      const r = await api('save', { ...current, revision: data.rev })
      data.rev = r.revision
      data.saved = current
      if (data.current === current) setStatus('저장됨')
    })
    data.queue = job.catch((e) => {
      report(e)
      setStatus('저장 재시도')
    })
    return job.then(() => ({ id: p.id, revision: data.rev }))
  }
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      if (data.current !== data.saved) e.preventDefault()
    }
    window.addEventListener('beforeunload', unload)
    return () => {
      clearTimeout(data.timeout)
      window.removeEventListener('beforeunload', unload)
    }
  }, [])
  function commit(next: Project, group = '', travel = false) {
    if (new TextEncoder().encode(JSON.stringify(next)).length > 1_950_000) {
      setError('장면 데이터 크기 제한에 도달했습니다. 키프레임 수를 줄여 주세요.')
      return
    }
    const result = project.safeParse(next)
    if (!result.success) {
      setError(result.error.issues[0].message)
      return
    }
    if (!travel) {
      if (!group || group !== data.last || Date.now() - data.at > 500) data.before.push(data.current)
      if (data.before.length > 80) data.before.shift()
      data.after = []
    }
    data.at = Date.now()
    data.last = group
    data.current = next
    show(next)
    setStatus('저장 대기')
    clearTimeout(data.timeout)
    data.timeout = window.setTimeout(() => flush().catch(report), 450)
  }
  function undo(redo = false) {
    const next = (redo ? data.after : data.before).pop()
    if (next) {
      if (!next.layers.some((l) => l.id === selected)) select(next.layers.at(-1)?.id)
      ;(redo ? data.before : data.after).push(data.current)
      commit(next, '', true)
    }
  }
  function update(patch: Partial<Project>, group = '') {
    commit({ ...data.current, ...patch }, group)
  }
  function edit(patch: Partial<Layer>, id = selected, group = '') {
    update({ layers: data.current.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }, group)
  }
  function add(a?: Asset) {
    const l = newLayer(a)
    if (data.current.layers.length) l.pose.scale = 0.55
    update({ layers: [...data.current.layers, l] })
    select(l.id)
    setTab(1)
  }
  function register(assets: Asset[], original?: Layer, libraryOnly = false, companions: Asset[] = [], hideOriginal = false) {
    const d = data.current,
      all = new Map(d.assets.map((a) => [a.id, a]))
    for (const a of companions) if (!all.has(a.id)) all.set(a.id,a)
    const layers = assets.map((a, i) => {
      if (!all.has(a.id)) all.set(a.id, a)
      const l = newLayer(a)
      if (original)
        return { ...original, id: l.id, name: hideOriginal ? '투명 · ' + original.name.slice(0,70) : '마스크', assetId: a.id, trigger: 'off' as const }
      if ((i || d.layers.length) && a.category !== '배경') l.pose.scale = 0.65
      return l
    })
    const next = project.parse({
      ...d,
      assets: [...all.values()],
      layers: libraryOnly ? d.layers : [...d.layers.map(l=>hideOriginal && l.id===original?.id ? {...l,visible:false} : l), ...layers],
    })
    commit(next)
    if (!libraryOnly) {
      select(layers.at(-1)?.id)
      setTab(1)
    }
  }
  async function uploadDetailed(files: File[], derived = false, original?: Layer, libraryOnly = false) {
    const assets: Asset[] = [], failed: string[] = []
    for (const file of files) {
      try {
        if (file.size > 32 * 1024 ** 2) throw Error('이미지 한 장은 32 MiB 이하여야 합니다.')
        if (!libraryOnly && data.current.layers.length + assets.length >= 64)
          throw Error('최대 64개 레이어')
        const a: Asset = await api(
          'upload?id=' + p.id + '&name=' + encodeURIComponent(file.name) + (derived ? '&derived=1' : ''),
          file,
        )
        const existing = new Map([...data.current.assets, ...assets].map((a) => [a.id, a]))
        existing.set(a.id, a)
        if (existing.size > 128 || [...existing.values()].reduce((n, a) => n + a.width * a.height, 0) > 200_000_000)
          throw Error('에셋 수 또는 전체 픽셀 한도 초과')
        assets.push({
          ...a,
          category: original ? p.assets.find((x) => x.id === original.assetId)?.category : category,
          derivedFrom: original?.assetId ?? undefined,
        })
      } catch (e) {
        failed.push(file.name + ' · ' + (e as Error).message)
      }
    }
    if (assets.length) register(assets, original, libraryOnly)
    return { assets, failed }
  }
  async function upload(files: File[], derived = false, original?: Layer, libraryOnly = false) {
    const result = await uploadDetailed(files, derived, original, libraryOnly)
    if (result.failed.length) report(result.failed.join(' / '))
    return result.assets
  }
  function go(t: number) {
    time.current = t
    play(false)
    renderer.current?.play(false)
    renderer.current?.seek(t)
  }
  return {
    p,
    tab,
    setTab,
    selected,
    select,
    layer,
    update,
    edit,
    add,
    upload,
    uploadDetailed,
    register,
    category,
    categorize,
    imageIntent,
    setImageIntent,
    prepareImage,
    model,
    pick,
    effort,
    setEffort,
    flush,
    status,
    error,
    setError,
    report,
    undo,
    data,
    commit,
    playing,
    play,
    preview,
    view,
    tool,
    setTool,
    fps,
    limit,
    renderer,
    time,
    go,
    records,
    setRecords,
    ai,
    chat,
  }
}
