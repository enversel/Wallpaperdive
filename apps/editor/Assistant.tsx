import { useRef, useState, useEffect } from 'react'
import { Sparkles, RefreshCw, Send, Square, X } from 'lucide-react'
import { apply, type Change, type Project } from '../../packages/schema'
import { api, post, tabs, type Studio } from './studio'
import { Check, Icon } from './controls'
import type { detect } from '../server/providers'
type Info = Awaited<ReturnType<typeof detect>>
export function Assistant({ s, imageAPI }: { s: Studio; imageAPI: boolean }) {
  const { p, report } = s
  const [info, show] = useState<Info>(),
    [provider, choose] = useState('manual'),
    [model, pick] = useState(''),
    [effort, setEffort] = useState('')
  const [input, type] = useState(''),
    [job, start] = useState(''),
    [files, attach] = useState<string[]>([])
  const [change, set] = useState<{ base: Project; id?: string; q: Change }>()
  const [generate, image] = useState(false),
    [alpha, transparent] = useState(false),
    [blob, stage] = useState<Blob>()
  const cancel = useRef<AbortController | null>(null)
  useEffect(() => () => cancel.current?.abort(), [])
  const selected = info?.models.find((m) => m.model === model)
  async function run() {
    if (!input.trim() || job) return
    const base = p,
      id = s.selected
    if (
      generate &&
      !confirm(
        'https://api.openai.com/v1/images/generations 에 문구를 전송합니다. 1536 × 1024 이미지 한 장의 API 비용이 발생할 수 있습니다. 진행할까요?',
      )
    )
      return
    const controller = (cancel.current = new AbortController())
    start('응답 대기 중')
    set(undefined)
    try {
      const ref = await s.flush()
      if (generate) {
        const response = await post(
          'generate',
          { prompt: input, transparent: alpha, confirmed: true },
          controller.signal,
        )
        if (!response.ok) throw Error((await response.json()).error)
        stage(await response.blob())
        return
      }
      const response = await post(
        'chat',
        {
          ...ref,
          phase: tabs[s.tab],
          layer: id,
          provider,
          model,
          effort,
          attachments: files,
          prompt: input,
        },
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
          <Icon
            i={RefreshCw}
            title="CLI 탐지"
            click={async () => {
              start('설치 및 인증 확인 중')
              try {
                show(await api('detect'))
                pick('')
                setEffort('')
              } catch (e) {
                report(e)
              } finally {
                start('')
              }
            }}
          >
            CLI 탐지
          </Icon>
        </div>
        <select
          aria-label="대화 제공자"
          value={provider}
          onChange={(e) => {
            choose(e.target.value)
            pick('')
            setEffort('')
            attach([])
          }}
        >
          <option value="manual">수동 편집</option>
          <option disabled={!info?.ready} value="codex">
            Codex · {info?.status || '탐지 필요'}
          </option>
          <option value="mock">로컬 테스트 · 고정 제안</option>
        </select>
        {info && (
          <details>
            <summary>
              {info.version || 'Codex'} · {info.status}
            </summary>
            {info.other.map((v) => (
              <p key={v.id}>
                {v.id} · {v.found ? '경로 감지' : '경로 없음'} · 연결 미지원
              </p>
            ))}
          </details>
        )}
        {!info && (
          <p>Codex CLI가 설치되어 있다면 탐지를 실행하세요. 다른 CLI 5종은 경로만 확인합니다.</p>
        )}
        {provider === 'codex' && (
          <>
            {!info?.models.length && <p>모델 목록을 받지 못했습니다. CLI 기본 설정으로 요청합니다.</p>}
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
                <option key={m.model}>{m.model}</option>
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
        <select
          aria-label="이미지 제공자"
          value={generate ? 'api' : 'local'}
          onChange={(e) => image(e.target.value === 'api')}
        >
          <option value="local">파일 가져오기</option>
          <option value="api" disabled={!imageAPI}>
            OpenAI Images {imageAPI ? '' : '· 서버 키 필요'}
          </option>
        </select>
        {generate ? (
          <>
            <Check text="투명 배경" value={alpha} set={transparent} />
            <p>OpenAI API · gpt-image-1.5 · 1536 × 1024</p>
          </>
        ) : (
          <>
            {s.records.length > 0 && (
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
            {provider === 'codex' && (
              <>
                <p>
                  Codex에 현재 단계, 선택 레이어 설정과 효과, 요청 문구, 아래 첨부만 전송됩니다. 계정
                  한도가 소모될 수 있습니다.
                </p>
                <details>
                  <summary>첨부 {files.length}개</summary>
                  {p.assets.map((a) => (
                    <Check
                      key={a.id}
                      text={a.name}
                      value={files.includes(a.id)}
                      set={(v) =>
                        attach(v ? [...files, a.id].slice(0, 4) : files.filter((id) => id !== a.id))
                      }
                    />
                  ))}
                </details>
                {files.map((id) => (
                  <small key={id}>{p.assets.find((a) => a.id === id)?.name} </small>
                ))}
              </>
            )}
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
              disabled={!input.trim() || (!generate && provider === 'codex' && !info?.ready)}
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
      {blob && (
        <>
          <img
            className="generated"
            ref={(img) => {
              if (!img) return
              const url = URL.createObjectURL(blob)
              img.src = url
              return () => URL.revokeObjectURL(url)
            }}
          />
          <button
            onClick={() =>
              s
                .upload([new File([blob], 'generated.png')], true)
                .then(() => stage(undefined))
                .catch(report)
            }
          >
            승인 및 추가
          </button>
          <button onClick={() => stage(undefined)}>거절</button>
        </>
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
