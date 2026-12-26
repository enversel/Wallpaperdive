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
import { api, post, tabs, type Studio } from './studio'
import { Check, Icon } from './controls'
import type { detect } from '../server/providers'
type Info = Awaited<ReturnType<typeof detect>>
export function Assistant({ s, imageAPI }: { s: Studio; imageAPI: boolean }) {
  const { p, report, model, pick, effort, setEffort } = s
  const [info, show] = useState<Info>(),
    [provider, choose] = useState('manual'),
    [checking, scan] = useState(false)
  const [input, type] = useState(''),
    [job, start] = useState(''),
    [files, attach] = useState<string[]>([])
  const [change, set] = useState<{ base: Project; id?: string; q: Change }>()
  const [source, image] = useState('local'),
    [alpha, transparent] = useState(false),
    [draft, stage] = useState<Asset>()
  const [requestedAlpha, requested] = useState(false), [matteColor, setMatteColor] = useState('#ff00ff'), [matteTolerance,setMatteTolerance]=useState(30)
  const [style, describe] = useState(''),
    [resolution, resize] = useState('1536×1024'),
    [sheet, split] = useState(false)
  const cancel = useRef<AbortController | null>(null)
  const generate = source !== 'local',
    codex = source === 'codex' || (!generate && provider === 'codex')
  const selected = info?.models.find((m) => m.model === model)
  const refs = codex ? p.assets.filter((a) => files.includes(a.id)) : []
  async function refresh() {
    scan(true)
    try {
      const next: Info = await api('detect')
      show(next)
      const m = next.models.find((m) => m.isDefault)
      pick(m?.model || '')
      setEffort(
        m?.supportedReasoningEfforts.find((x) => x.reasoningEffort === m.defaultReasoningEffort)
          ?.reasoningEffort || '',
      )
    } catch (e) {
      report(e)
    } finally {
      scan(false)
    }
  }
  useEffect(()=>{
    if (!s.imageIntent || job || draft) return
    // Prepare, but never send a subscription request until the user confirms.
    image('codex'); attach([s.imageIntent.id]); type(s.imageIntent.prompt)
    transparent(['캐릭터','모브','이펙트'].includes(s.imageIntent.category))
    s.setImageIntent(undefined)
  },[s.imageIntent, job, draft])
  useEffect(() => {
    if (source !== 'local') transparent(['캐릭터', '모브', '이펙트'].includes(s.category))
  }, [source,s.category])
  useEffect(() => {
    void refresh()
    return () => cancel.current?.abort()
  }, [])
  async function run() {
    if (!input.trim() || job) return
    const base = p,
      id = s.selected
    const target = source === 'api' ? '1536×1024' : resolution
    if (
      generate &&
      !confirm(
        [
          source === 'api' ? 'OpenAI Images · 별도 API 과금' : 'Codex ImageGen · ChatGPT 계정 한도 사용',
          s.category +
            ' · ' +
            (style || '자유 스타일') +
            ' · 목표 ' +
            target +
            ' · ' +
            (alpha ? '투명' : '불투명') +
            ' · ' +
            (sheet ? '파트 시트' : '단일 구성'),
          '참조 전송 · ' + (refs.map((a) => a.name).join(', ') || '없음'),
          '설명과 위 설정을 보내 이미지 한 장을 요청할까요?',
        ].join('\n'),
      )
    )
      return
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
    <div className={open ? 'assistant open' : 'assistant'} hidden={!open}>
      <h3>
        <Sparkles />
        AI 도우미
        <b />
        <Icon
          title="닫기"
          i={X}
          click={() => {
            s.chat(false)
            if (!s.tab) s.setTab(1)
          }}
        />
      </h3>
      <fieldset disabled={!!job}>
        <div className="row">
          대화 제공자
          <Icon i={RefreshCw} title="CLI 탐지" click={refresh} disabled={checking}>
            CLI 탐지
          </Icon>
        </div>
        <select
          aria-label="대화 제공자"
          value={provider}
          onChange={(e) => {
            choose(e.target.value)

            attach([])
          }}
        >
          <option value="manual">수동 편집</option>
          <option disabled={!info?.ready} value="codex">
            Codex · {info?.status || '탐지 필요'}
          </option>
          <option value="mock">로컬 테스트 · 고정 제안</option>
        </select>
        {checking && <p>설치 · 계정 · 모델 확인 중…</p>}
        {info && (
          <>
            <details>
              <summary>
                {info.version || 'Codex'} · {info.status}
                {info.subscription ? ' · ChatGPT' : ''}
              </summary>
              {!info.ready && <p>터미널에서 codex login 후 CLI 탐지를 누르세요.</p>}
              {info.other.map((v) => (
                <p key={v.id}>
                  {v.id} · {v.found ? '경로 감지' : '경로 없음'} · 연결 미지원
                </p>
              ))}
            </details>
            <p>
              모델 {info.models.length}개 · ImageGen {info.feature ? '활성' : '미확인'} · 스킬{' '}
              {info.skill ? '감지' : '미확인'}
            </p>
            {info.diagnostic && <p>{info.diagnostic}</p>}
          </>
        )}
        {info?.ready && (
          <>
            <select
              aria-label="모델"
              value={model}
              onChange={(e) => {
                pick(e.target.value)
                setEffort('')
              }}
            >
              <option value="">CLI 기본 모델</option>
              {info?.models.map((m) => (
                <option key={m.model} value={m.model}>
                  {m.model}
                  {m.isDefault ? ' · 기본' : ''}
                </option>
              ))}
            </select>
            <select
              aria-label="추론"
              disabled={!selected}
              value={effort}
              onChange={(e) => setEffort(e.target.value)}
            >
              <option value="">기본 추론</option>
              {selected?.supportedReasoningEfforts.map((v) => (
                <option key={v.reasoningEffort}>{v.reasoningEffort}</option>
              ))}
            </select>
          </>
        )}
        <h4>이미지 제공자</h4>
        <select aria-label="이미지 제공자" value={source} onChange={(e) => image(e.target.value)}>
          <option value="local">파일 가져오기</option>
          <option value="codex" disabled={!info?.subscription || !info.feature}>
            Codex ImageGen · ChatGPT 한도
          </option>
          <option value="api" disabled={!imageAPI}>
            OpenAI Images {imageAPI ? '' : '· 서버 키 필요'}
          </option>
        </select>
        {!info?.subscription && info?.ready && <p>구독 생성에는 ChatGPT 로그인이 필요합니다.</p>}
        {generate && (
          <>
            <label className="row">
              목적
              <select
                aria-label="생성 분류"
                value={s.category}
                onChange={(e) => {
                  s.categorize(e.target.value as Category)
                  transparent(['캐릭터', '모브', '이펙트'].includes(e.target.value))
                }}
              >
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <input
              placeholder="스타일 · 예: 수채화"
              maxLength={160}
              value={style}
              onChange={(e) => describe(e.target.value)}
            />
            {source === 'codex' ? (
              <label className="row">
                목표 크기
                <select value={resolution} onChange={(e) => resize(e.target.value)}>
                  {['1536×1024', '1024×1536', '1024×1024', '1920×1080'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            ) : (
              <p>gpt-image-1.5 · 1536 × 1024 · 별도 API 과금</p>
            )}
            <Check text="투명 배경" value={alpha} set={transparent} />
            <Check text="파트 시트 구성 요청" value={sheet} set={split} />
            {source === 'codex' && (
              <p>한 장 · 계정 한도 사용 · 실제 생성 가능 여부와 크기는 결과에서 확인합니다.</p>
            )}
          </>
        )}
        {!generate && s.records.length > 0 && (
          <details>
            <summary>로컬 기록 ({s.records.length})</summary>
            {s.records.map((r, i) => (
              <p key={i}>
                {r.provider} {r.model} · {r.prompt}
                <br />
                {r.answer}
              </p>
            ))}
          </details>
        )}
        {codex && (
          <>
            {!generate && (
              <p>
                현재 단계, 선택 레이어 설정, 효과, 문구와 선택한 첨부를 전송합니다. 계정 한도가 소모될 수
                있습니다.
              </p>
            )}
            <details open={!!refs.length}>
              <summary>참조 첨부 {refs.length}/4 · 최대 20 MiB</summary>
              <label className="outline">
                사진 추가 · 라이브러리에 보관
                <input
                  hidden
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp"
                  onChange={async (e) => {
                    const files = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    try {
                      const added = await s.upload(files, false, undefined, true)
                      attach((old) => [...new Set([...old, ...added.map((a) => a.id)])].slice(0, 4))
                    } catch (err) {
                      report(err)
                    }
                  }}
                />
              </label>
              {p.assets.map((a) => (
                <Check
                  key={a.id}
                  text={a.name}
                  value={files.includes(a.id)}
                  set={(v) =>
                    attach(
                      v
                        ? [...refs.map((x) => x.id), a.id].slice(0, 4)
                        : files.filter((id) => id !== a.id),
                    )
                  }
                />
              ))}
            </details>
          </>
        )}
        {(generate || provider !== 'manual') && (
          <>
            <textarea
              value={input}
              maxLength={4000}
              onChange={(e) => type(e.target.value)}
              placeholder={generate ? '생성할 이미지 설명' : '장면을 어떻게 바꿀까요?'}
            />
            <button
              className="primary wide"
              disabled={!input.trim() || (codex && (checking || !info?.ready)) || (source === 'codex' && (!info?.subscription || !info.feature)) || (generate && !!draft)}
              onClick={run}
            >
              <Send />
              {generate ? '이미지 생성' : provider === 'mock' ? '테스트 제안 요청' : 'Codex에 전송'}
            </button>
          </>
        )}
      </fieldset>
      {!job &&
        !change &&
        !generate &&
        provider === 'codex' &&
        s.records.at(-1)?.provider === 'codex' && <p>{s.records.at(-1)?.answer}</p>}
      {job && (
        <p>
          {job}
          {cancel.current && (
            <button onClick={() => cancel.current?.abort()}>
              <Square />
              중지
            </button>
          )}
        </p>
      )}
      {draft && (
        <div className="result">
          <h4>승인 대기 · 15분</h4>
          <img className="generated" src={'/draft/' + p.id + '/' + draft.generation!.job + '?v=' + draft.id} />
          <p>
            {draft.source} · {draft.category} · {draft.width} × {draft.height} ·{' '}
            {draft.transparent ? '투명 확인' : '불투명'}
          </p>
          {requestedAlpha && !draft.transparent && <p className="warn">투명 배경이 아닙니다. 단색 배경을 직접 제거하거나 불투명 원본으로 승인하세요.</p>}
          {(!draft.transparent || draft.derivedFrom) && <details open>
            <summary>단색 배경 제거 · 원본 보존</summary>
            <p>이미지 가장자리에 이어진 선택 색만 제거합니다. 배경색과 비슷한 캐릭터 부분은 미리보기로 확인하세요.</p>
            <label className="row">배경색<input type="color" value={matteColor} onChange={e=>setMatteColor(e.target.value)}/></label>
            <label className="row">허용 오차<input type="range" min={0} max={100} value={matteTolerance} onChange={e=>setMatteTolerance(+e.target.value)}/>{matteTolerance}</label>
            <button disabled={!!job} onClick={async ()=>{
              start('단색 배경 처리 중')
              try {stage(await api('draft/key',{...(await s.flush()),job:draft.generation!.job,color:matteColor,tolerance:matteTolerance}))}
              catch(e){report(e)} finally{start('')}
            }}>배경 제거 미리보기</button>
            {draft.derivedFrom && <button disabled={!!job} onClick={async ()=>{
              try{stage(await api('draft/reset',{...(await s.flush()),job:draft.generation!.job}))}catch(e){report(e)}
            }}>원본으로 복원</button>}
          </details>}
          {[true, false].map((accept) => (
            <button
              key={String(accept)}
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
                    attach([])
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
              {accept ? (requestedAlpha && !draft.transparent ? '불투명 원본으로 승인' : '승인 및 추가') : '거절'}
            </button>
          ))}
        </div>
      )}
      {change && (
        <>
          <h4>변경 제안</h4>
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
            <p>장면이 변경되었습니다. 다시 요청하세요.</p>
          ) : (
            <button
              className="primary"
              onClick={() => {
                s.commit(apply(p, change.id, change.q))
                set(undefined)
              }}
            >
              적용
            </button>
          )}
          <button onClick={() => set(undefined)}>거절</button>
        </>
      )}
    </div>
  )
}
