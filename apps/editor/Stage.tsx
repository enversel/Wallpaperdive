import {ui} from './coreMessages'
import {useLocale} from './locale'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import {
  MousePointer2,
  Hand,
  Minus,
  Plus,
  Monitor,
  Play,
  Pause,
  Repeat,
  SkipBack,
  SkipForward,
  Scan,
  Diamond,
  DiamondPlus,
  X,
} from 'lucide-react'
import { layout, render, sample, setRigLoader } from '../../packages/renderer'
import { loadRig } from '../../packages/openbone-runtime'
setRigLoader(loadRig)
import { locationOf, type Studio } from './studio'
import { Icon } from './controls'
const sizes = ['1920 × 1080', '2560 × 1080', '3840 × 2160', '1080 × 1920']
export function Stage({ s }: { s: Studio }) {
  const locale = useLocale()
  const { p, renderer, tool, playing, preview, tab, layer } = s
  const canvas = useRef<HTMLCanvasElement>(null),
    box = useRef<HTMLDivElement>(null),
    clock = useRef<HTMLSpanElement>(null),
    scrub = useRef<HTMLInputElement>(null)
  const [size, resize] = useState(sizes[0]),
    [w, h] = size.split(' × ').map(Number)
  const [zoom, setZoom] = useState(1),
    [offset, pan] = useState([0, 0]),
    [fit, setFit] = useState(1)
  const [fps, rate] = useState(0)
  const [rigState,showRigState]=useState({ready:0,loading:0,failed:0})
  const drag = useRef<((e: MouseEvent) => void) | null>(null)
  const edit = !preview && tab !== 3
  useEffect(() => {
    const frame = box.current!
    const observer = new ResizeObserver(() =>
      setFit(
        Math.min(
          (frame.clientWidth - (preview ? 0 : 52)) / w,
          (frame.clientHeight - (preview ? 0 : 54)) / h,
        ),
      ),
    )
    observer.observe(frame)
    return () => observer.disconnect()
  }, [w, h, preview])
  useEffect(() => {
    let count = 0,
      last = performance.now()
    const r = (renderer.current = render(
      canvas.current!,
      p,
      (id) => locationOf(p, id),
      (t) => {
        s.time.current = t
        if (!s.data.current.loop && t >= s.data.current.duration) s.play(false)
        if (clock.current) clock.current.textContent = t.toFixed(2)
        if (scrub.current) scrub.current.value = String(t)
        count++
        if (performance.now() - last >= 1000) {
          rate(Math.round((count * 1000) / (performance.now() - last)))
          showRigState(renderer.current?.rigStatus()||{ready:0,loading:0,failed:0})
          count = 0
          last = performance.now()
        }
      },
    ))
    return () => r.destroy()
  }, [])
  useEffect(()=>{renderer.current?.locale(locale)},[locale])
  useEffect(() => {
    renderer.current?.update(p)
  }, [p])
  useEffect(() => {
    renderer.current?.resize()
  }, [w, h])
  useEffect(() => {
    renderer.current?.play(playing)
  }, [playing])
  useEffect(() => {
    renderer.current?.limit(s.fps)
  }, [s.fps])
  useEffect(() => {
    renderer.current?.guide(tab === 3 && !preview ? s.selected || '' : '', edit)
  }, [tab, preview, s.selected])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') s.view(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  function point(e: MouseEvent) {
    const rect = canvas.current!.getBoundingClientRect()
    return [
      ((e.clientX - rect.left) * w) / rect.width,
      ((e.clientY - rect.top) * h) / rect.height,
    ] as const
  }
  function down(e: MouseEvent) {
    if (e.button || !edit || (tool !== 'hand' && e.target !== canvas.current)) return
    const x = e.clientX,
      y = e.clientY
    if (tool === 'hand') {
      drag.current = (ev) => pan([offset[0] + ev.clientX - x, offset[1] + ev.clientY - y])
      return
    }
    const l = renderer.current!.hit(...point(e), true)
    if (!l) return
    s.select(l.id)
    const design = layout(w, h, p.fit)
    drag.current = (ev) => {
      const dx = (ev.clientX - x) / (zoom * fit * design.w),
        dy = (ev.clientY - y) / (zoom * fit * design.h)
      if (dx || dy)
        s.edit(
          {
            pose: { ...l.pose, x: l.pose.x + dx, y: l.pose.y + dy },
            keys: l.keys.map((k) => ({ ...k, x: k.x + dx, y: k.y + dy })),
          },
          l.id,
          'drag',
        )
    }
  }
  const scale = fit * (preview ? 1 : zoom)
  function addKey() {
    if (!layer) return
    const t = +s.time.current.toFixed(2)
    const pose = sample(layer, t, { ...layer.pose })
    s.go(t)
    s.setTab(2)
    s.edit({
      keys: [
        ...layer.keys.filter((k) => k.time !== t),
        { ...pose, time: t, ease: 'smooth' as const },
      ].sort((a, b) => a.time - b.time),
    })
  }
  return (
    <main className={preview ? 'preview' : ''}>
      <div className="bar stagebar">
        <Icon
          i={MousePointer2}
          title={ui("선택 및 이동")}
          active={tool === 'move'}
          click={() => s.setTool('move')}
        />
        <Icon i={Hand} title={ui("화면 이동")} active={tool === 'hand'} click={() => s.setTool('hand')} />
        <i />
        <Monitor />
        <select aria-label={ui("미리보기 해상도")} value={size} onChange={(e) => resize(e.target.value)}>
          {sizes.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select aria-label={ui("미리보기 FPS 제한")} value={s.fps} onChange={(e) => s.limit(+e.target.value)}>
          {[15, 30, 60].map((x) => (
            <option key={x} value={x}>
              {x} FPS
            </option>
          ))}
        </select>
        <b />
        <Icon i={Minus} title={ui("축소")} click={() => setZoom(Math.max(0.25, zoom - 0.25))} />
        <button
          onClick={() => {
            setZoom(1)
            pan([0, 0])
          }}
        >
          {Math.round(zoom * 100)}%
        </button>
        <Icon i={Plus} title={ui("확대")} click={() => setZoom(Math.min(4, zoom + 0.25))} />
        <i />
        <Icon
          i={Scan}
          title={ui("화면에 맞추기")}
          click={() => {
            setZoom(1)
            pan([0, 0])
          }}
        />
      </div>
      <div
        className="stage"
        ref={box}
        onMouseDown={down}
        onMouseUp={() => (drag.current = null)}
        onMouseLeave={() => {drag.current=null;renderer.current?.pointerLeave()}}
        onMouseMove={(e) => {
          drag.current?.(e)
          if (!edit) renderer.current?.pointer(...point(e))
        }}
      >
        <canvas
          data-agent-scene
          width={w}
          height={h}
          ref={canvas}
          style={{
            width: w * scale,
            height: h * scale,
            transform: preview ? '' : `translate(${offset[0]}px,${offset[1]}px)`,
            cursor: edit ? (tool === 'hand' ? 'grab' : 'move') : 'pointer',
          }}
          onClick={(e) => {
            if (!edit && e.button===0) renderer.current?.pointer(...point(e), true)
          }}
        />
        {preview ? (
          <button className="leave" onClick={() => s.view(false)}>
            <X />
            {ui("닫기 · Esc")}
          </button>
        ) : (
          <div className="stageinfo">
            <span className="live" />
            {playing ? fps + ' FPS' : ui("일시정지")} <span>·</span> {w} × {h}{(rigState.ready+rigState.loading+rigState.failed)>0&&<span> · OpenBone {rigState.ready} 준비{rigState.loading?` / ${rigState.loading} 로딩`:''}{rigState.failed?` / ${rigState.failed} 원본 대체`:''}</span>}
          </div>
        )}
      </div>
      <section className="transport">
        <div className="bar">
          <Icon i={SkipBack} title={ui("시작")} click={() => s.go(0)} />
          <Icon
            i={playing ? Pause : Play}
            title={playing ? ui("일시정지") : ui("재생")}
            click={() => {
              if (!playing && s.time.current >= p.duration) s.go(0)
              s.play(!playing)
            }}
          />
          <Icon i={SkipForward} title={ui("끝")} click={() => s.go(p.duration)} />
          <Icon i={Repeat} title={ui("반복")} active={p.loop} click={() => s.update({ loop: !p.loop })} />
          <i />
          <span className="time" ref={clock}>
            0.00
          </span>
          <small>/</small>
          <span>{p.duration.toFixed(2)} s</span>
          <b />
          <Icon i={DiamondPlus} title={ui("키프레임 추가")} disabled={!layer || layer.locked} click={addKey}>
            {ui("키프레임 추가")}
          </Icon>
        </div>
        <div className="ruler">
          {Array.from({ length: 9 }, (_, i) => (
            <small key={i}>{+((i * p.duration) / 8).toFixed(2)}s</small>
          ))}
        </div>
        <div className="track">
          {layer?.keys.map((k) => (
            <button
              title={k.time + ui("초")}
              style={{ left: (k.time / p.duration) * 100 + '%' }}
              key={k.time}
              onClick={() => s.go(k.time)}
            >
              <Diamond />
            </button>
          ))}
          <input
            ref={scrub}
            aria-label={ui("타임라인")}
            type="range"
            min={0}
            max={p.duration}
            step=".01"
            defaultValue="0"
            onChange={(e) => s.go(+e.target.value)}
          />
        </div>
      </section>
    </main>
  )
}
