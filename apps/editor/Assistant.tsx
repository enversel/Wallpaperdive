import {ui} from './coreMessages'
import {JobElapsed} from './JobElapsed'
import { useRef, useState, useEffect } from 'react'
import { Sparkles, RefreshCw, Send, Square, X } from 'lucide-react'
import {
  apply,
  categories,
  type Asset,
  type Category,
  type Change,
  type Project,
} from '../../packages/schema'
import { api, post, tabs, providerNames, imageProviderNames, type Studio, type ConversationProvider, type ImageProvider, type Capability } from './studio'
import { Check, Icon } from './controls'
const capabilityLabel: Record<Capability, string> = {
  ready: '사용 가능',
  unknown: '미확인',
  unavailable: '미지원',
  error: '오류',
}
export function Assistant({ s }: { s: Studio }) {
  const { p, report, provider, activeProvider, activeImageProvider, providerInfo: info } = s
  const [mode, setMode] = useState<'chat' | 'image'>('chat')
  const [chatPrompt, setChatPrompt] = useState(''), [imagePrompt, setImagePrompt] = useState('')
  const [chatFiles, setChatFiles] = useState<string[]>([]), [imageFiles, setImageFiles] = useState<string[]>([])
  const [job, start] = useState('')
  const [change, set] = useState<{ base: Project; id?: string; q: Change }>()
  const source = s.imageProvider
  const [alpha, transparent] = useState(false), [draft, stage] = useState<Asset>()
  const [requestedAlpha, requested] = useState(false), [matteColor, setMatteColor] = useState('#ff00ff'), [matteTolerance,setMatteTolerance]=useState(30)
  const [style, describe] = useState(''),
    [resolution, resize] = useState('1536×1024'),
    [sheet, split] = useState(false)
  const cancel = useRef<AbortController | null>(null)
  const imageMode = mode === 'image'
  const input = imageMode ? imagePrompt : chatPrompt,
    type = imageMode ? setImagePrompt : setChatPrompt,
    files = imageMode ? imageFiles : chatFiles,
    attach = imageMode ? setImageFiles : setChatFiles
  const generate = imageMode && source !== 'manual'
  const models = imageMode ? s.imageModels : s.availableModels,
    model = imageMode ? s.imageModel : s.model,
    effort = imageMode ? s.imageEffort : s.effort,
    pick = imageMode ? s.pickImageModel : s.pick,
    setEffort = imageMode ? s.setImageEffort : s.setEffort
  const selected = models.find((m) => m.model === model)
  const diveTarget = s.layer && !s.layer.locked && s.layer.assetId &&
    p.assets.find((a) => a.id === s.layer!.assetId)?.category === '캐릭터' ? s.layer : undefined
  const refs = p.assets.filter((a) => files.includes(a.id))
  const refsAllowed = imageMode
    ? activeImageProvider?.capabilities.referenceImageEdit === 'ready'
    : activeProvider?.capabilities.imageInput === 'ready'
  const resolutions = activeImageProvider?.resolutions ?? []
  const target = resolutions.includes(resolution) ? resolution : resolutions[0]
  const selectedName = imageMode ? imageProviderNames[source] : providerNames[provider]
  const chatReady = provider === 'mock' || (provider !== 'manual' && activeProvider?.ready && activeProvider.capabilities.text === 'ready')
  const imageReady = generate && activeImageProvider?.ready && activeImageProvider.capabilities.generate === 'ready' && !!target
  const canRequest = (imageMode ? imageReady : chatReady) &&
    files.length === refs.length && (!refs.length || refsAllowed) &&
    refs.reduce((n, a) => n + a.bytes, 0) <= 20 * 1024 ** 2
  function choose(value: ConversationProvider) {
    s.chooseProvider(value)
    setChatFiles([])
    setMode('chat')
  }
  function chooseImage(value: ImageProvider) {
    s.setImageProvider(value)
    setMode('image')
  }
  useEffect(() => {
    if (!s.imageIntent || job || draft) return
    // Do not switch accounts/vendors merely because the user requested a repair.
    // The user selects a reference-compatible image provider and confirms sending.
    setMode('image')
    setImageFiles(s.imageIntent.id?[s.imageIntent.id]:[])
    setImagePrompt(s.imageIntent.prompt)
    transparent(s.imageIntent.transparent??['캐릭터', '모브', '이펙트'].includes(s.imageIntent.category))
    if(s.imageIntent.reset){split(s.imageIntent.sheet===true);describe('')}
    s.setImageIntent(undefined)
  }, [s.imageIntent, job, draft])
  useEffect(() => {
    if (source !== 'manual'&&!s.imageIntent) transparent(['캐릭터', '모브', '이펙트'].includes(s.category))
  }, [source, s.category])
  useEffect(() => () => cancel.current?.abort(), [])
  async function run() {
    if (!input.trim() || job || !canRequest || (generate && draft)) return
    const base = p, id = s.selected
    if (!imageMode && refs.length && !confirm(
      ui('{name}에 선택한 이미지와 요청 내용을 전송할까요?',{name:ui(providerNames[provider])})+'\n' + refs.map((a) => a.name).join(', '),
    )) return
    if (generate && !confirm([
      selectedName,
      ui(s.category)+' · '+ui('{name} · 목표 {target}',{name:style||ui('자유 스타일'),target})+' · '+
        ui(alpha?'투명 요청':'불투명')+' · '+ui(sheet?'파트 시트':'단일 구성'),
      ui('참조 전송 · {names}',{names:refs.map(a=>a.name).join(', ')||ui('없음')}),
      ui('설명과 위 설정을 보내 이미지 한 장을 요청할까요?'),
    ].join('\n'))) return
    const controller = (cancel.current = new AbortController())
    start('응답 대기 중')
    set(undefined)
    try {
      const ref = await s.flush()
      const common = { ...ref, model, effort, attachments: refs.map((a) => a.id), prompt: input }
      const response = await post(
        generate ? 'generate' : 'chat',
        generate
          ? {
              ...common,
              confirmed: true,
              provider: source,
              style,
              resolution: target,
              category: s.category,
              transparent: alpha,
              sheet,
            }
          : { ...common, phase: tabs[s.tab], layer: id, provider },
        controller.signal,
      )
      if (!response.ok) throw Error((await response.json()).error)
      const stream = response.body!.pipeThrough(new TextDecoderStream()).getReader()
      let buf = ''
      while (true) {
        const { done, value } = await stream.read()
        if (done) break
        buf += value
        const lines = buf.split('\n')
        buf = lines.pop()!
        for (const line of lines) {
          const e = JSON.parse(line)
          if (e.error) throw Error(e.error)
          if (e.status) start(e.status)
          if (e.draft) {stage(e.draft); requested(e.requestedAlpha === true)}
          if (e.record) {
            s.setRecords((r) => [...r, e.record].slice(-30))
            type('')
            attach([])
          }
          if (e.change) set({ base, id, q: e.change })
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) report(e)
    } finally {
      start('')
      cancel.current = null
    }
  }
  const open = s.ai || s.tab === 0
  return (
    <div className={open ? 'assistant open' : 'assistant'} hidden={!open} data-agent-image-mode={mode} data-agent-job={job?'busy':'idle'} data-agent-draft={draft?'ready':'none'}>
      <h3>
        <Sparkles />
        {ui("AI 도우미")}
        <b />
        <Icon
          title={ui("닫기")}
          i={X}
          click={() => {
            s.chat(false)
            if (!s.tab) s.setTab(1)
          }}
        />
      </h3>
      <fieldset disabled={!!job}>
        <div className="row">
          {ui("대화·분석 제공자")}
          <Icon i={RefreshCw} title={ui("CLI 탐지")} click={s.refreshProviders} disabled={s.providerChecking}>
            {ui("CLI 탐지")}
          </Icon>
        </div>
        <select aria-label={ui("대화 제공자")} value={provider} onChange={(e) => choose(e.target.value as ConversationProvider)}>
          <option value="manual">{ui(providerNames.manual)}</option>
          {(['codex', 'claude', 'gemini', 'grok', 'cursor', 'antigravity'] as const).map((id) => {
            const detected = info?.providers.find((v) => v.id === id)
            return <option key={id} value={id} disabled={!detected?.ready}>
              {ui(providerNames[id])} · {ui(detected?.status || '탐지 필요')}
            </option>
          })}
          <option value="mock">{ui(providerNames.mock)}</option>
        </select>
        {s.providerChecking && <p>{ui("설치 · 계정 · 모델 확인 중…")}</p>}
        {info && (
          <details>
            <summary>{ui("CLI 연결 및 기능 상태")}</summary>
            {(['codex', 'claude', 'gemini', 'grok', 'cursor', 'antigravity'] as const).map((id) => {
              const v = info.providers.find((entry) => entry.id === id)
              return <div key={id}>
                <p>{ui(providerNames[id])} · {v?.version || ui('버전 미확인')} · {ui(v?.status || '탐지 필요')}</p>
                {v?.authentication === 'unknown' && <p>{ui("계정 상태 미확인 · 실제 요청에서 확인합니다.")}</p>}
                {v?.authentication === 'required' && <p>{ui("해당 CLI의 공식 로그인 후 다시 탐지하세요.")}</p>}
                {v && <p>{ui("대화")} {ui(capabilityLabel[v.capabilities.text])} · {ui('이미지 분석')} {ui(capabilityLabel[v.capabilities.imageInput])}
                  {' · '}{ui("구조화 제안")} {ui(capabilityLabel[v.capabilities.structuredOutput])} · {ui('모델 목록')} {ui(capabilityLabel[v.capabilities.modelCatalog])}
                  {' · '}{ui("추론")} {ui(capabilityLabel[v.capabilities.effortOptions])} · {ui('이미지 생성')} {ui(capabilityLabel[v.capabilities.nativeImageGenerate])}
                  {' · '}{ui("참조 편집")} {ui(capabilityLabel[v.capabilities.referenceImageEdit])} · {ui('중지')} {ui(capabilityLabel[v.capabilities.cancellation])}</p>}
              </div>
            })}
            {info.diagnostic && <p>{ui('Codex 진단')} · {info.diagnostic}</p>}
          </details>
        )}
        <h4>{ui("이미지 제공자 · 별도 선택")}</h4>
        <select aria-label={ui("이미지 제공자")} value={source} onChange={(e) => chooseImage(e.target.value as ImageProvider)}>
          <option value="manual">{imageProviderNames.manual}</option>
          {(['codex', 'api', 'gemini-api'] as const).map((id) => {
            const detected = info?.imageProviders.find((v) => v.id === id)
            return <option key={id} value={id} disabled={!detected?.ready}>
              {ui(imageProviderNames[id])} · {ui(detected?.status || '탐지 필요')}
            </option>
          })}
        </select>
        <p>{ui("대화·이미지 제공자 및 모델·추론 설정은 이 브라우저에 별도로 저장됩니다. 서버 재실행 후에도 유지되며, 실제 지원 여부는 다시 확인합니다.")}</p>
        <label className="row">{ui("도우미 작업")}
          <select aria-label={ui("도우미 작업")} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
            <option value="chat">{ui("대화 · 분석")}</option>
            <option value="image">{ui("이미지 생성 · 복원")}</option>
          </select>
        </label>
        {((!imageMode && provider !== 'manual' && provider !== 'mock') || generate) && <>
          <h4>{imageMode ? ui("이미지 생성 모델") : ui("대화·분석 모델")}</h4>
          {imageMode && source !== 'codex' ? <p>
            {activeImageProvider?.model || ui('기본 모델')} · {ui('독립 API 설정(대화 모델과 별개)')}
          </p> : <>
            <select aria-label={ui("모델")} value={model} onChange={(e) => pick(e.target.value)}>
              <option value="">{ui("CLI 기본 모델")}</option>
              {models.map((m) => <option key={m.model} value={m.model}>{m.model}{m.isDefault ? ' · '+ui('기본') : ''}</option>)}
            </select>
            <select aria-label={ui("추론")} disabled={!selected?.supportedReasoningEfforts.length} value={effort}
                onChange={(e) => setEffort(e.target.value)}>
              <option value="">{ui("기본 추론")}</option>
              {selected?.supportedReasoningEfforts.map((v) => <option key={v.reasoningEffort}>{v.reasoningEffort}</option>)}
            </select>
          </>}
          {!imageMode && activeProvider?.authentication === 'unknown' &&
            <p>{ui("로그인 여부는 실제 요청에서 확인됩니다. 오류 시 해당 CLI에서 로그인 후 다시 탐지하세요.")}</p>}
        </>}
        {imageMode && source === 'manual' && <p>
          {ui("파일을 직접 가져오거나, 이미지 생성·편집을 지원하는 제공자를 선택하세요.")}
          {refs.length > 0 && ' '+ui('첨부 및 복원 요청은 선택한 제공자에게 직접 보내기 전까지 전송되지 않습니다.')}
        </p>}
        {generate && (
          <>
            <label className="row">
              {ui("목적")}
              <select aria-label={ui("생성 분류")} value={s.category} onChange={(e) => {
                s.categorize(e.target.value as Category)
                transparent(['캐릭터', '모브', '이펙트'].includes(e.target.value))
              }}>
                {categories.map((c) => <option key={c} value={c}>{ui(c)}</option>)}
              </select>
            </label>
            <input placeholder={ui("스타일 · 예: 수채화")} maxLength={160} value={style} onChange={(e) => describe(e.target.value)} />
            <label className="row">
              {ui("목표 크기")}
              <select aria-label={ui("이미지 목표 크기")} value={target || ''} onChange={(e) => resize(e.target.value)}>
                {resolutions.length ? resolutions.map((v) => <option key={v}>{v}</option>) : <option value="">{ui("미확인")}</option>}
              </select>
            </label>
            <Check text={ui("투명 배경")} value={alpha} set={transparent} />
            {alpha && activeImageProvider?.capabilities.transparentOutput !== 'ready' &&
              <p>{ui("실제 투명 출력은 보장되지 않습니다. 결과를 확인하고 단색 배경 제거·수동 보정할 수 있습니다.")}</p>}
            <Check text={ui("파트 시트 구성 요청")} value={sheet} set={split} />
            <p>{ui('한 장 · {billing} · 결과의 투명도와 실제 크기를 검사합니다.',{billing:ui(source==='codex'?'ChatGPT 계정 한도 사용':'선택한 API 계정 과금')})}</p>
            {activeImageProvider &&
              <p>{ui("생성")} {ui(capabilityLabel[activeImageProvider.capabilities.generate])} · {ui('참조 이미지 편집')} {ui(capabilityLabel[activeImageProvider.capabilities.referenceImageEdit])}</p>}
          </>
        )}
        {!imageMode && s.records.length > 0 && (
          <details>
            <summary>{ui('로컬 기록 ({count})',{count:s.records.length})}</summary>
            {s.records.map((r, i) => <p key={i}>{r.provider} {r.model} · {r.prompt}<br />{r.answer}</p>)}
          </details>
        )}
        {!imageMode && provider !== 'manual' && provider !== 'mock' && <p>
          {ui('요청 내용은 {provider}의 선택 계정으로 전송되며 해당 계정의 사용량이 적용될 수 있습니다.',{provider:ui(providerNames[provider])})}
        </p>}
        {files.length !== refs.length && <p className="warn">{ui("첨부 에셋이 변경됐습니다.")} <button onClick={() => attach([])}>{ui("첨부 해제")}</button></p>}
        {(refsAllowed || refs.length > 0) && (
          <>
            {!imageMode && refsAllowed && <p>{ui("현재 단계·선택 레이어·효과·요청 및 선택한 첨부 이미지만 전송합니다.")}</p>}
            {!refsAllowed && refs.length > 0 && <p className="warn">{ui("선택한 제공자는 참조 이미지 입력·편집 여부가 확인되지 않았습니다. 첨부를 해제하거나 지원되는 제공자를 선택하세요. 첨부 없이 몰래 전송하지 않습니다.")}</p>}
            <details open={!!refs.length}>
              <summary>{ui('참조 첨부 {count}/4 · 최대 20 MiB',{count:refs.length})}</summary>
              {refsAllowed && <label className="outline">
                {ui("사진 추가 · 라이브러리에 보관")}
                <input hidden type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
                  const uploaded = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  try {
                    const added = await s.upload(uploaded, false, undefined, true)
                    attach((old) => [...new Set([...old, ...added.map((a) => a.id)])].slice(0, 4))
                  } catch (err) { report(err) }
                }} />
              </label>}
              {p.assets.filter((a) => refsAllowed || files.includes(a.id)).map((a) => <Check key={a.id} text={a.name}
                value={files.includes(a.id)} set={(v) => attach((old) => v && refsAllowed
                  ? [...new Set([...old,a.id])].slice(0, 4) : old.filter((id) => id !== a.id))} />)}
              {refs.reduce((n, a) => n + a.bytes, 0) > 20 * 1024 ** 2 && <p className="warn">{ui("참조 이미지 합계 20 MiB를 초과했습니다.")}</p>}
            </details>
          </>
        )}
        {(!imageMode && (provider !== 'manual' || diveTarget)) || imageMode ? <>
          <textarea value={input} maxLength={4000} onChange={(e) => type(e.target.value)}
            placeholder={imageMode ? ui("생성하거나 복원할 이미지 설명") : ui("장면을 어떻게 바꿀까요?")} />
          {(imageMode || provider !== 'manual') && <button className="primary wide" data-agent-target={imageMode?'image-generate':undefined}
            disabled={!input.trim() || !canRequest || (s.providerChecking && (imageMode || provider !== 'mock')) || (generate && !!draft)}
            onClick={run}>
            <Send />
            {imageMode ? ui("이미지 생성") : provider === 'mock' ? ui("테스트 제안 요청") : ui('{name}에 전송',{name:provider==='codex'?'Codex':ui(providerNames[provider])})}
          </button>}
          {diveTarget && <button className="outline wide" disabled={!input.trim()} onClick={() => {
            s.setDiveIntent({ layerId: diveTarget.id, brief: input.trim() })
            s.setTab(2)
            s.chat(false)
          }}><Sparkles /> {ui("Dive 제작 시작")}</button>}
        </> : <p>{ui("수동으로 이미지·레이어·리깅을 편집할 수 있습니다. AI 분석에는 지원되는 대화 제공자를 선택하세요.")}</p>}
      </fieldset>
      {!job &&
        !change &&
        !imageMode &&
        provider !== 'manual' &&
        s.records.at(-1)?.provider === provider && <p>{s.records.at(-1)?.answer}</p>}
      {job && (
        <p>
          {ui(job)}<JobElapsed active={!!job}/>
          {cancel.current && (
            <button data-agent-cancel onClick={() => cancel.current?.abort()}>
              <Square />
              {ui("중지")}
            </button>
          )}
        </p>
      )}
      {draft && (
        <div className="result">
          <h4>{ui("승인 대기 · 15분")}</h4>
          <img className="generated" src={'/draft/' + p.id + '/' + draft.generation!.job + '?v=' + draft.id} />
          <p>
            {draft.source} · {draft.category} · {draft.width} × {draft.height} ·{' '}
            {draft.transparent ? ui("투명 확인") : ui("불투명")}
          </p>
          {requestedAlpha && !draft.transparent && <p className="warn">{ui("투명 배경이 아닙니다. 단색 배경을 직접 제거하거나 불투명 원본으로 승인하세요.")}</p>}
          {(!draft.transparent || draft.derivedFrom) && <details open>
            <summary>{ui("단색 배경 제거 · 원본 보존")}</summary>
            <p>{ui("이미지 가장자리에 이어진 선택 색만 제거합니다. 배경색과 비슷한 캐릭터 부분은 미리보기로 확인하세요.")}</p>
            <label className="row">{ui("배경색")}<input type="color" value={matteColor} onChange={e=>setMatteColor(e.target.value)}/></label>
            <label className="row">{ui("허용 오차")}<input type="range" min={0} max={100} value={matteTolerance} onChange={e=>setMatteTolerance(+e.target.value)}/>{matteTolerance}</label>
            <button disabled={!!job} onClick={async ()=>{
              start('단색 배경 처리 중')
              try {stage(await api('draft/key',{...(await s.flush()),job:draft.generation!.job,color:matteColor,tolerance:matteTolerance}))}
              catch(e){report(e)} finally{start('')}
            }}>{ui("배경 제거 미리보기")}</button>
            {draft.derivedFrom && <button disabled={!!job} onClick={async ()=>{
              try{stage(await api('draft/reset',{...(await s.flush()),job:draft.generation!.job}))}catch(e){report(e)}
            }}>{ui("원본으로 복원")}</button>}
          </details>}
          {[true, false].map((accept) => (
            <button
              key={String(accept)} data-agent-target={accept?'image-approve':undefined} data-agent-reject={!accept?'image':undefined}
              disabled={!!job}
              onClick={async () => {
                start('처리 중')
                try {
                  if (accept && (p.layers.length >= 64 || p.assets.length + (draft.derivedFrom ? 2 : 1) > 128))
                    throw Error('레이어 또는 에셋 한도를 확인하세요')
                  const asset = await api('decide', {
                    ...(await s.flush()),
                    job: draft.generation!.job,
                    accept,
                    allowOpaque: accept && requestedAlpha && !draft.transparent,
                  })
                  if (accept) {
                    const {original,...value}=asset
                    s.register([value],undefined,false,original?[original]:[])
                    s.chat(false)
                    setImageFiles([])
                    setImagePrompt('')
                  }
                  stage(undefined)
                } catch (e) {
                  report(e)
                  if (!accept) stage(undefined)
                } finally {
                  start('')
                }
              }}
            >
              {accept ? (requestedAlpha && !draft.transparent ? ui("불투명 원본으로 승인") : ui("승인 및 추가")) : ui("거절")}
            </button>
          ))}
        </div>
      )}
      {change && (
        <>
          <h4>{ui("변경 제안")}</h4>
          <code>
            {JSON.stringify(
              {
                effects:
                  change.q.effects &&
                  Object.fromEntries(
                    Object.keys(change.q.effects).map((k) => [
                      k,
                      change.base.effects[k as keyof Project['effects']],
                    ]),
                  ),
                ...Object.fromEntries(
                  Object.keys(change.q)
                    .filter((k) => k !== 'effects')
                    .map((k) => [
                      k,
                      Reflect.get(change.base.layers.find((l) => l.id === change.id) ?? {}, k),
                    ]),
                ),
              },
              null,
              2,
            )}
          </code>
          ↓<code>{JSON.stringify(change.q, null, 2)}</code>
          {change.base !== p ? (
            <p>{ui("장면이 변경되었습니다. 다시 요청하세요.")}</p>
          ) : (
            <button
              className="primary"
              onClick={() => {
                s.commit(apply(p, change.id, change.q))
                set(undefined)
              }}
            >
              {ui("적용")}
            </button>
          )}
          <button onClick={() => set(undefined)}>{ui("거절")}</button>
        </>
      )}
    </div>
  )
}
