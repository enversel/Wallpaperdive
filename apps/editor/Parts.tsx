import {ui} from './coreMessages'
import { useEffect, useRef, useState } from 'react'
import { WandSparkles, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { assemble, guides, plan, roles, trace, type Part, type Point } from '../../packages/parts'
import { type Asset, type Layer, type Project } from '../../packages/schema'
import { render } from '../../packages/renderer'
import { Check, Icon } from './controls'
import { api, locationOf, post, type Studio } from './studio'
type Draft = { job: string; assets: Asset[] }
const colors = ['#56e6c4', '#ffb979', '#ae98ff', '#72c9ff', '#ff88a6', '#e9ec85', '#e39fea', '#85ea81']
function MotionPreview({ scene, src }: { scene: Project; src: (key: string) => string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const player = render(canvas.current!, scene, src)
    return () => player.destroy()
  }, [scene])
  return <canvas width={960} height={540} ref={canvas} />
}
export function Parts({ s, a, l }: { s: Studio; a: Asset; l: Layer }) {
  const [open, show] = useState(false)
  if (l.rig || l.frames !== 1 || s.p.layers.some((v) => v.rig?.parent === l.id)) return null
  const character = a.category === '캐릭터'
  return (
    <>
      <button className="outline wide" onClick={() => show(true)}>
        <WandSparkles />
        {character ? ui("애니메이트") : ui("파트 분리")}
      </button>
      {open &&
        createPortal(
          <Workshop s={s} a={a} l={l} character={character} close={() => show(false)} />,
          document.body,
        )}
    </>
  )
}
function Workshop({
  s,
  a,
  l,
  character,
  close,
}: {
  s: Studio
  a: Asset
  l: Layer
  character: boolean
  close: () => void
}) {
  const [parts, change] = useState<Part[]>([]),
    [active, select] = useState(0),
    [label, title] = useState('가이드 준비 중')
  const [working, busy] = useState(''),
    [draft, stage] = useState<Draft>(),
    [idle, animate] = useState(character)
  const [view, display] = useState('합성'),
    [error, warn] = useState('')
  const cancel = useRef<AbortController | null>(null)
  const grid = useRef<ImageData | null>(null)
  const [tracing, tool] = useState(false),
    [tolerance, adjust] = useState(32)
  const drag = useRef<number | null>(null)
  const { p } = s,
    part = parts[active],
    url = locationOf(p, a.id)
  const [base] = useState(p)
  useEffect(() => {
    const image = new Image()
    let done = false
    image.src = url
    image
      .decode()
      .then(() => {
        if (done) return
        const canvas = document.createElement('canvas'),
          k = Math.min(1, 512 / Math.max(a.width, a.height))
        const w = (canvas.width = Math.max(1, Math.round(k * a.width))),
          h = (canvas.height = Math.max(1, Math.round(k * a.height)))
        const g = canvas.getContext('2d')!
        g.drawImage(image, 0, 0, w, h)
        grid.current = g.getImageData(0, 0, w, h)
        const pixels = grid.current.data
        let left = w,
          right = 0,
          top = h,
          bottom = 0
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++)
            if (pixels[(y * w + x) * 4 + 3] > 8) {
              left = Math.min(left, x)
              right = Math.max(right, x + 1)
              top = Math.min(top, y)
              bottom = Math.max(bottom, y + 1)
            }
        if (right <= left || bottom <= top) throw Error('보이는 이미지 영역이 없습니다')
        change(guides(character, [left / w, top / h, (right - left) / w, (bottom - top) / h]))
        title('로컬 가이드 · 실루엣 범위 기준')
      })
      .catch((e) => warn(e.message))
    return () => {
      done = true
      cancel.current?.abort()
    }
  }, [])
  function patch(fields: Partial<Part>) {
    change(parts.map((v, i) => (i === active ? { ...v, ...fields } : v)))
  }
  function move(step: number) {
    const next = parts.slice()
    next.splice(active + step, 0, ...next.splice(active, 1))
    change(next)
    select(active + step)
  }
  function decide(accept: boolean) {
    if (!draft) return
    return api('parts/decide', { id: p.id, revision: s.data.rev, job: draft.job, accept })
  }
  function back() {
    void decide(false)?.catch(() => {})
    stage(undefined)
    display('합성')
    warn('')
  }
  async function work(mode: 'suggest' | 'split' | 'apply') {
    if (working) return
    if (
      mode === 'suggest' &&
      !confirm(
        ui('{name} 한 장을 {provider}에 전송해 파트와 기준점을 분석할까요? 계정 한도를 사용하며 현재 가이드를 교체합니다.',{name:a.name,provider:s.provider}),
      )
    )
      return
    busy(mode)
    warn('')
    try {
      if (base !== s.data.current) throw Error('장면이 변경됐습니다. 창을 닫고 다시 시작하세요.')
      const ref = await s.flush()
      if (mode === 'suggest') {
        const c = (cancel.current = new AbortController())
        const result = await post(
          'suggest',
          { ...ref, asset: a.id, confirmed: true, provider:s.provider, model: s.model, effort: s.effort },
          c.signal,
        )
        const data = await result.json()
        if (!result.ok) throw Error(data.error)
        change(plan.parse(data))
        title(s.provider+' 분석 제안 · 경계 확인 필요')
        select(0)
      } else if (mode === 'split') {
        if (!plan.safeParse(parts).success) throw Error('파트 이름과 꼭짓점 3개 이상이 필요합니다.')
        if (p.layers.length + parts.length + 1 > 64) throw Error('최대 64개 레이어를 지원합니다.')
        const next: Draft = await api('split', { ...ref, asset: a.id, parts })
        assemble(p, l, parts, next.assets, idle)
        stage(next)
      } else if (draft) {
        const next = assemble(p, l, parts, draft.assets, idle)
        await decide(true)
        if (s.data.current !== base) throw Error('장면이 변경됐습니다. 다시 시작하세요.')
        s.commit(next)
        s.select(next.layers[next.layers.findIndex((v) => v.id === l.id) + 2].id)
        close()
        s.setTab(2)
        s.play(true)
      }
    } catch (e) {
      warn(cancel.current?.signal.aborted ? '분석을 중지했습니다' : (e as Error).message)
    } finally {
      busy('')
      cancel.current = null
    }
  }
  const src = (key: string) =>
    draft?.assets.some((a) => a.id === key)
      ? '/part/' + p.id + '/' + draft.job + '/' + key
      : locationOf(p, key)
  const ratio = a.width / a.height
  const dimension = { width: 'min(100%, ' + ratio * 62 + 'vh)', aspectRatio: String(ratio) }
  const fmt = ([x, y]: Point) => [x * 1000, (y * 1000) / ratio]
  return (
    <div
      className="shade"
      role="dialog"
      aria-label={ui("파트 작업실")}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
    >
      <div className="workshop">
        <h3>
          <WandSparkles />
          {character ? ui("캐릭터 리깅") : ui("의미 단위 분리")}{' '}
          <small>
            {a.width} × {a.height}
          </small>
          <b />
          <Icon
            i={X}
            title={ui("분리 닫기")}
            disabled={!!working}
            click={() => {
              back()
              close()
            }}
          />
        </h3>
        <div className="parts-grid">
          <section className="part-canvas">
            {draft ? (
              view === '합성' ? (
                <MotionPreview scene={assemble(p, l, parts, draft.assets, idle)} src={src} />
              ) : (
                <img style={dimension} src={view === '원본' ? url : src(view)} />
              )
            ) : (
              <svg
                onPointerDownCapture={(e) => {
                  if (!tracing || working || !grid.current) return
                  e.stopPropagation()
                  const rect = e.currentTarget.getBoundingClientRect()
                  const { data, width, height } = grid.current
                  try {
                    patch({
                      points: trace(
                        data,
                        width,
                        height,
                        [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height],
                        tolerance,
                      ),
                    })
                    tool(false)
                    warn('')
                  } catch (e) {
                    warn((e as Error).message)
                  }
                }}
                style={{ ...dimension, cursor: tracing ? 'crosshair' : '' }}
                viewBox={'0 0 1000 ' + 1000 / ratio}
                onPointerMove={(e) => {
                  const index = drag.current
                  if (index === null || working) return
                  const b = e.currentTarget.getBoundingClientRect(),
                    clamp = (n: number) => Math.max(0, Math.min(1, n))
                  const point: Point = [
                    clamp((e.clientX - b.x) / b.width),
                    clamp((e.clientY - b.y) / b.height),
                  ]
                  if (index === -1) patch({ pivot: point })
                  else patch({ points: part.points.map((pt, i) => (i === index ? point : pt)) })
                }}
                onPointerUp={() => (drag.current = null)}
                onLostPointerCapture={() => (drag.current = null)}
              >
                <image href={url} width="1000" height={1000 / ratio} />
                {!tracing &&
                  parts.map((v, i) => (
                    <polygon
                      key={i}
                      points={v.points.map((p) => fmt(p).join(',')).join(' ')}
                      stroke={colors[i]}
                      strokeWidth={active === i ? 4 : 2}
                      fill={colors[i]}
                      fillOpacity={active === i ? 0.34 : 0.11}
                      onPointerDown={() => select(i)}
                    />
                  ))}
                {!tracing &&
                  part &&
                  [part.pivot, ...part.points].map((pt, i) => {
                    const [x, y] = fmt(pt),
                      r = Math.min(17, 17 / ratio)
                    return (
                      <circle
                        key={i}
                        cx={x}
                        cy={y}
                        r={i ? r : r * 1.4}
                        fill={i ? colors[active] : '#fff'}
                        stroke="#101318"
                        strokeWidth="3"
                        onPointerDown={(e) => {
                          drag.current = i - 1
                          e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId)
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          if (i && part.points.length > 3 && !working)
                            patch({ points: part.points.filter((_, j) => j !== i - 1) })
                        }}
                      />
                    )
                  })}
              </svg>
            )}
          </section>
          <section className="part-tools">
            <fieldset disabled={!!working}>
              {draft ? (
                <>
                  <h4>{ui('02　합성 검토')}</h4>
                  <div className="chips">
                    {['합성', '원본'].map((v) => (
                      <button key={v} className={v === view ? 'on' : ''} onClick={() => display(v)}>
                        {ui(v)}
                      </button>
                    ))}
                  </div>
                  {draft.assets.map((v) => (
                    <button
                      key={v.id}
                      className={'wide ' + (v.id === view ? 'on' : '')}
                      onClick={() => display(v.id)}
                    >
                      <img width="36" height="36" style={{ objectFit: 'contain' }} src={src(v.id)} />
                      {v.name}
                    </button>
                  ))}
                  <Check text={ui("Idle · 호흡과 흔들림")} value={idle} set={animate} />
                  <p>
                    {ui("기본 레이어에 파트를 연결합니다. 움직일 때 틈이 보이면 경계를 수정하거나 승인 후 강도를 낮추세요. 원본은 숨긴 채 보관합니다.")}
                  </p>
                  <button className="outline" onClick={back}>
                    {ui("경계 수정")}
                  </button>
                  <button className="primary" onClick={() => work('apply')}>
                    {ui("승인 및 등록")}
                  </button>
                </>
              ) : (
                <>
                  <h4>{ui('01　분리 계획')}</h4>
                  <p>{ui(label)}</p>
                  {character && !a.transparent && (
                    <p className="warn">{ui("투명 배경 미확인 · 배경도 기본 레이어에 남습니다.")}</p>
                  )}
                  <button className="outline wide" disabled={!part||!s.activeProvider?.ready||s.activeProvider.capabilities.imageInput!=='ready'} onClick={() => work('suggest')}>
                    {s.provider==='codex'?ui("Codex로 파트 분석"):s.provider==='manual'?ui("비전 제공자 선택 필요"):s.provider+'로 파트 분석'}
                  </button>
                  <p>
                    {ui("흰 점은 회전 기준점입니다. 색 점을 끌어 윤곽을 맞추고 우클릭으로 삭제하세요. 뒤에서 앞으로 순서대로 분리합니다.")}
                  </p>
                  <div className="chips">
                    {parts.map((v, i) => (
                      <button
                        key={i}
                        style={{ color: colors[i] }}
                        className={active === i ? 'on' : ''}
                        onClick={() => select(i)}
                      >
                        {i + 1} {v.name}
                      </button>
                    ))}
                  </div>
                  {part && (
                    <>
                      <div className="row">
                        <input
                          aria-label={ui("파트 이름")}
                          maxLength={32}
                          value={part.name}
                          onChange={(e) => patch({ name: e.target.value })}
                        />
                        <select
                          aria-label={ui("동작 부위")}
                          value={part.kind}
                          onChange={(e) => patch({ kind: e.target.value as Part['kind'] })}
                        >
                          {Object.entries(roles).map(([id, v]) => (
                            <option key={id} value={id}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        className={tracing ? 'wide on' : 'wide outline'}
                        onClick={() => tool(!tracing)}
                      >
                        {tracing ? ui("색상 선택 취소") : ui("색으로 윤곽 선택")}
                      </button>
                      {tracing && (
                        <>
                          <label className="row">
                            {ui("오차")} {tolerance}
                            <input
                              type="range"
                              min={0}
                              max={120}
                              value={tolerance}
                              onChange={(e) => adjust(+e.target.value)}
                            />
                          </label>
                          <p>
                            {ui("원본에서 색을 클릭하면 연결된 영역의 바깥 윤곽으로 교체합니다. 내부 구멍은 포함됩니다.")}
                          </p>
                        </>
                      )}
                      {part.occlusion && <p>가림 · {part.occlusion}</p>}
                      <div className="chips">
                        <button disabled={!active} onClick={() => move(-1)}>
                          {ui("뒤로")}
                        </button>
                        <button disabled={active === parts.length - 1} onClick={() => move(1)}>
                          {ui("앞으로")}
                        </button>
                        <button
                          disabled={parts.length === 1}
                          onClick={() => {
                            change(parts.filter((v) => v !== part))
                            select(0)
                          }}
                        >
                          {ui("삭제")}
                        </button>
                        <button
                          disabled={parts.length === 8}
                          onClick={() => {
                            change([
                              ...parts,
                              {
                                kind: 'other',
                                name: '새 파트',
                                points: [
                                  [0.3, 0.3],
                                  [0.7, 0.3],
                                  [0.7, 0.7],
                                  [0.3, 0.7],
                                ],
                                pivot: [0.5, 0.5],
                                occlusion: '',
                              },
                            ])
                            select(parts.length)
                          }}
                        >
                          {ui("+ 파트")}
                        </button>
                        <button
                          disabled={part.points.length >= 96}
                          onClick={() => {
                            const pts = part.points.slice(),
                              lengths = pts.map(([x, y], i) => {
                                const [u, v] = pts[(i + 1) % pts.length]
                                return Math.hypot(x - u, (y - v) / ratio)
                              })
                            const j = lengths.indexOf(Math.max(...lengths)),
                              [x, y] = pts[j],
                              [u, v] = pts[(j + 1) % pts.length]
                            pts.splice(j + 1, 0, [(x + u) / 2, (y + v) / 2])
                            patch({ points: pts })
                          }}
                        >
                          {ui("+ 긴 변에 점")}
                        </button>
                      </div>
                      <p>{ui("가려진 픽셀은 자동 복원하지 않습니다. 겹치면 앞 파트에만 픽셀을 배정합니다.")}</p>
                  <button className="outline wide" onClick={()=>{
                    close()
                    s.prepareImage(a.id, '배경', '첨부한 원본의 구도와 카메라를 유지하고 움직일 대상 ('+parts.map(v=>v.name).join(', ')+')을 제외한 배경을 시각적으로 복원해 주세요. 가려진 부분은 추정 복원이며 새로운 이미지로 생성합니다.')
                  }}>{ui("AI로 가려진 배경 복원 초안 준비")}</button>
                      <button className="primary wide" onClick={() => work('split')}>
                        {ui("계획 확인 · PNG 분리")}
                      </button>
                    </>
                  )}
                </>
              )}
            </fieldset>
            {working && (
              <p>
                {ui("처리 중…")}{' '}
                {working === 'suggest' && (
                  <button onClick={() => cancel.current?.abort()}>{ui("분석 중지")}</button>
                )}
              </p>
            )}
            {error && (
              <p className="warn" role="alert">
                {error}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
