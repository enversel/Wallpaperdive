import { useState, useRef, useEffect } from 'react'
import {getLocale} from './locale'
import {
  project,
  newLayer,
  type Asset,
  type Category,
  type Project,
  type Layer,
} from '../../packages/schema'
import type { render } from '../../packages/renderer'
import { removeLibraryAsset } from '../../packages/library'
export function post(path: string, input: unknown = {}, signal?: AbortSignal) {
  return fetch('/' + path, {
    method: 'POST',
    headers: { 'X-WD': document.querySelector<HTMLMetaElement>('meta[name=session]')!.content, 'X-WD-Locale':getLocale() },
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
export const providerNames = {
  manual: '수동 편집',
  codex: 'Codex CLI',
  claude: 'Claude Code',
  gemini: 'Gemini CLI',
  grok: 'Grok CLI',
  cursor: 'Cursor CLI',
  antigravity: 'Antigravity CLI',
  mock: '로컬 테스트 · 고정 제안',
} as const
export const imageProviderNames = {
  manual: '파일 가져오기',
  codex: 'Codex ImageGen · ChatGPT 한도',
  api: 'OpenAI Images · 별도 API 과금',
  'gemini-api': 'Gemini Images · 별도 API 과금',
} as const
export type ConversationProvider = keyof typeof providerNames
export type ImageProvider = keyof typeof imageProviderNames
export type Capability = 'ready' | 'unknown' | 'unavailable' | 'error'
type ModelChoice = {
  model: string
  isDefault?: boolean
  defaultReasoningEffort?: string
  supportedReasoningEfforts: { reasoningEffort: string }[]
}
export type ProviderStatus = {
  id: Exclude<ConversationProvider, 'manual'>
  found: boolean
  ready: boolean
  status: string
  version?: string
  authentication: 'authenticated' | 'required' | 'unknown' | 'not-applicable'
  models: ModelChoice[]
  capabilities: {
    text: Capability
    imageInput: Capability
    structuredOutput: Capability
    nativeImageGenerate: Capability
    referenceImageEdit: Capability
    cancellation: Capability
    modelCatalog: Capability
    effortOptions: Capability
  }
}
export type ImageProviderStatus = {
  id: ImageProvider
  ready: boolean
  status: string
  model?: string
  resolutions: string[]
  capabilities: { generate: Capability; referenceImageEdit: Capability; transparentOutput: Capability }
}
export type ProviderInfo = {
  providers: ProviderStatus[]
  imageProviders: ImageProviderStatus[]
  ready: boolean
  subscription: boolean
  status: string
  diagnostic: string
  feature: boolean
  skill: boolean
  version?: string
}
type ModelSelection = { model: string; effort: string }
const providerPrefsKey='wd-provider-preferences-v1'
type ProviderPreferences={
 provider:ConversationProvider; imageProvider:ImageProvider
 conversationModels:Partial<Record<ConversationProvider,ModelSelection>>
 imageChoices:Partial<Record<ImageProvider,ModelSelection>>
}
function savedProviderPreferences():ProviderPreferences{
 const fallback:ProviderPreferences={provider:'manual',imageProvider:'manual',conversationModels:{},imageChoices:{}}
 try{
  const raw=JSON.parse(localStorage.getItem(providerPrefsKey)||'null')
  if(!raw||typeof raw!=='object')return fallback
  const choices=(input:unknown,keys:string[])=>{
   const result:Record<string,ModelSelection>={}
   if(input&&typeof input==='object'&&!Array.isArray(input))for(const k of keys){
    if(!Object.hasOwn(input,k))continue
    const v=(input as Record<string,unknown>)[k] as ModelSelection|undefined
    if(v&&typeof v.model==='string'&&/^[a-z0-9_.:/-]{0,96}$/i.test(v.model)&&typeof v.effort==='string'&&/^[a-z0-9_-]{0,32}$/i.test(v.effort))result[k]={model:v.model,effort:v.effort}
   }
   return result
  }
  return {
   provider:typeof raw.provider==='string'&&Object.hasOwn(providerNames,raw.provider)?raw.provider:fallback.provider,
   imageProvider:typeof raw.imageProvider==='string'&&Object.hasOwn(imageProviderNames,raw.imageProvider)?raw.imageProvider:fallback.imageProvider,
   conversationModels:choices(raw.conversationModels,Object.keys(providerNames)),
   imageChoices:choices(raw.imageChoices,Object.keys(imageProviderNames))
  }
 }catch{return fallback}
}
function validModelSelection(models: ModelChoice[], choice?: ModelSelection): ModelSelection {
  const model = choice?.model === '' ? undefined : models.find((m) => m.model === choice?.model)
    ?? models.find((m) => m.isDefault)
  if (!model) return { model: '', effort: '' }
  const effort = choice?.model === model.model && choice.effort === ''
    ? ''
    : model.supportedReasoningEfforts.find((e) =>
        e.reasoningEffort === (choice?.model === model.model ? choice.effort : model.defaultReasoningEffort))?.reasoningEffort
      ?? model.supportedReasoningEfforts.find((e) => e.reasoningEffort === model.defaultReasoningEffort)?.reasoningEffort
      ?? ''
  return { model: model.model, effort }
}
function defaultSelection(models: ModelChoice[], model: string): ModelSelection {
  const m = models.find((v) => v.model === model)
  return { model: m?.model ?? '', effort: m?.supportedReasoningEfforts.find((v) =>
    v.reasoningEffort === m.defaultReasoningEffort)?.reasoningEffort ?? '' }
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
  const [imageIntent, setImageIntent] = useState<{id?:string;category:Category;prompt:string;transparent?:boolean;sheet?:boolean;reset?:boolean}>()
  const [diveIntent, setDiveIntent] = useState<{layerId:string;brief:string;method?:string}>()
  function prepareImage(id:string,category:Category,prompt:string) {
    categorize(category); setImageIntent({id,category,prompt}); chat(true)
  }
  // Conversation and image generation have independent selections and model catalogs.
  // Local browser preferences only: no keys, account data, permissions, project files or exports.
  const [remembered] = useState(savedProviderPreferences)
  const [provider, chooseProvider] = useState<ConversationProvider>(remembered.provider)
  const [imageProvider, setImageProvider] = useState<ImageProvider>(remembered.imageProvider)
  const [providerInfo, setProviderInfo] = useState<ProviderInfo>()
  const [providerChecking, setProviderChecking] = useState(false)
  const [conversationModels, setConversationModels] = useState<Partial<Record<ConversationProvider, ModelSelection>>>(remembered.conversationModels)
  const [imageChoices, setImageChoices] = useState<Partial<Record<ImageProvider, ModelSelection>>>(remembered.imageChoices)
  useEffect(()=>{
    // Save the chosen values, not the temporary discovery fallback. Validate
    // them against the provider's real catalog after each server startup.
    try{localStorage.setItem(providerPrefsKey,JSON.stringify({provider,imageProvider,conversationModels,imageChoices}))}catch{/* Private browsing/storage disabled: current session still works. */}
  },[provider,imageProvider,conversationModels,imageChoices])
  const discovery = useRef<AbortController | null>(null)
  const activeProvider = providerInfo?.providers.find((v) => v.id === provider)
  const activeImageProvider = providerInfo?.imageProviders.find((v) => v.id === imageProvider)
  const availableModels = activeProvider?.models ?? []
  const imageModels = imageProvider === 'codex'
    ? (providerInfo?.providers.find((v) => v.id === 'codex')?.models ?? [])
    : []
  const { model, effort } = validModelSelection(availableModels, conversationModels[provider])
  const { model: imageModel, effort: imageEffort } = validModelSelection(imageModels, imageChoices[imageProvider])
  function pick(value: string) {
    setConversationModels((old) => ({ ...old, [provider]: defaultSelection(availableModels, value) }))
  }
  function setEffort(value: string) {
    setConversationModels((old) => ({ ...old, [provider]: { model, effort: value } }))
  }
  function pickImageModel(value: string) {
    setImageChoices((old) => ({ ...old, [imageProvider]: defaultSelection(imageModels, value) }))
  }
  function setImageEffort(value: string) {
    setImageChoices((old) => ({ ...old, [imageProvider]: { model: imageModel, effort: value } }))
  }
  async function refreshProviders() {
    if (discovery.current) return
    const controller = (discovery.current = new AbortController())
    setProviderChecking(true)
    try {
      const response = await post('detect', {}, controller.signal)
      const data = await response.json()
      if (!response.ok) throw Error(data.error || 'CLI 탐지 실패')
      if (!Array.isArray(data.providers) || !Array.isArray(data.imageProviders))
        throw Error('제공자 지원 정보를 확인할 수 없습니다. 서버를 업데이트하세요.')
      setProviderInfo(data)
    } catch (e) {
      if (!controller.signal.aborted) report(e)
    } finally {
      if (discovery.current === controller) {
        discovery.current = null
        setProviderChecking(false)
      }
    }
  }
  useEffect(() => {
    void refreshProviders()
    return () => {
      discovery.current?.abort()
      discovery.current = null
    }
  }, [])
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
  async function removeAsset(id: string) {
    commit(removeLibraryAsset(data.current, id))
    return flush()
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
      schemaVersion:[...all.values()].some(a=>a.generation?.provider==='gemini-api')?2:d.schemaVersion,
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
    removeAsset,
    upload,
    uploadDetailed,
    register,
    category,
    categorize,
    imageIntent,
    setImageIntent,
    diveIntent,
    setDiveIntent,
    prepareImage,
    provider,
    chooseProvider,
    providerInfo,
    providerChecking,
    refreshProviders,
    activeProvider,
    availableModels,
    model,
    pick,
    effort,
    setEffort,
    imageProvider,
    setImageProvider,
    activeImageProvider,
    imageModels,
    imageModel,
    pickImageModel,
    imageEffort,
    setImageEffort,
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
