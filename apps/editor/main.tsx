import {ui} from './coreMessages'
import {LOCALES,localeNames,setLocale,useLocale,useLocaleSync} from './locale'
import {EditorErrorBoundary} from './EditorErrorBoundary'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Check,
  CloudCheck,
  Download,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Image as Picture,
  Images,
  Layers,
  Lock,
  LockOpen,
  MousePointerClick,
  Plus,
  PanelLeft,
  PanelRight,
  Redo2,
  Settings2,
  Sparkles,
  Terminal,
  Trash2,
  Undo2,
  Upload,
  WandSparkles,
  X,
  Play,
  HardDrive,
  Globe,
} from 'lucide-react'
import { categories, type Category, type Project } from '../../packages/schema'
import { assetUsage } from '../../packages/library'
import { useStudio, tabs, api, locationOf, type Studio, type RecordItem } from './studio'
import { Icon, download } from './controls'
import { Stage } from './Stage'
import { Inspector } from './Inspector'
import { Assistant } from './Assistant'
import { DiveAgent } from './DiveAgent'
import './styles.css'
import { Analyze } from './Analyze'
type SavedProject = { id: string; title: string; revision: number }
type State = {
  project: Project
  history: RecordItem[]
  projects: SavedProject[]
}
const phases = [Terminal, Images, Film, MousePointerClick, WandSparkles, Settings2]
function LayersPanel({ s }: { s: Studio }) {
  const { p } = s,
    file = useRef<HTMLInputElement>(null)
  function reorder(id: string, at: number) {
    const layers = p.layers.slice(),
      i = layers.findIndex((l) => l.id === id)
    if (i >= 0) {
      layers.splice(at, 0, ...layers.splice(i, 1))
      s.update({ layers })
    }
  }
  const index = p.layers.findIndex((l) => l.id === s.selected)
  return (
    <aside className="left">
      <div className="panel">
        <h3>
          <Layers />
          {ui("레이어")} <small>{p.layers.length}</small>
          <b />
          <Icon
            title={ui("위로")}
            i={ArrowUp}
            disabled={index < 0 || index === p.layers.length - 1}
            click={() => reorder(s.selected!, index + 1)}
          />
          <Icon
            title={ui("아래로")}
            i={ArrowDown}
            disabled={index <= 0}
            click={() => reorder(s.selected!, index - 1)}
          />
          <Icon title={ui("색상 레이어 추가")} i={Plus} click={() => s.add()} />
        </h3>
        {p.layers
          .slice()
          .reverse()
          .map((l, i) => (
            <div
              key={l.id}
              className={'layer ' + (s.selected === l.id ? 'current' : '')}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('layer', l.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => reorder(e.dataTransfer.getData('layer'), p.layers.length - i - 1)}
            >
              <button className="layername" onClick={() => s.select(l.id)}>
                <span className="thumb" style={{ backgroundColor: l.assetId ? '' : l.color }}>
                  {l.assetId && <img src={locationOf(p, l.assetId)} />}
                </span>
                <span>{l.name || ui('레이어')}</span>
              </button>
              <Icon
                title={l.locked ? ui("잠금 해제") : ui("잠금")}
                i={l.locked ? Lock : LockOpen}
                click={() => s.edit({ locked: !l.locked }, l.id)}
              />
              <Icon
                title={l.visible ? ui("숨기기") : ui("표시")}
                i={l.visible ? Eye : EyeOff}
                click={() => s.edit({ visible: !l.visible }, l.id)}
              />
            </div>
          ))}
        {!p.layers.length && <p>{ui("아래에서 에셋을 가져오세요.")}</p>}
      </div>
      <div className="panel library">
        <h3>
          <Picture />
          {ui("에셋 라이브러리")} <small>{p.assets.length}</small>
        </h3>
        <input
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          ref={file}
          hidden
          onChange={(e) => {
            if (e.target.files?.length) s.upload([...e.target.files]).catch(s.report)
            e.target.value = ''
          }}
        />
        <label className="row">
          {ui("가져올 분류")}
          <select
            aria-label={ui("가져올 분류")}
            value={s.category}
            onChange={(e) => s.categorize(e.target.value as Category)}
          >
            {categories.map((c) => (
              <option key={c} value={c}>{ui(c)}</option>
            ))}
          </select>
        </label>
        <button className="import" onClick={() => file.current?.click()}>
          <Upload />
          {ui("이미지 가져오기")}
        </button>
        <div className="assets">
          {p.assets.map((a) => (
            <div className="asset-card" key={a.id}>
              <button className="asset-add" title={ui('{name} · 레이어에 추가',{name:a.name})} onClick={() => s.add(a)}>
                <span className="thumb">
                  <img src={locationOf(p, a.id)} />
                </span>
                <span>
                  {a.category && <small>{ui(a.category)} · </small>}
                  {a.name}
                </span>
              </button>
              <button
                type="button"
                className="delete-item"
                aria-label={ui('{name} 에셋 삭제',{name:a.name})}
                title={assetUsage(p, a.id).length ? ui('사용 중 · 연결된 레이어/에셋을 먼저 정리하세요') : ui("에셋 삭제")}
                onClick={() => {
                  if (assetUsage(s.data.current, a.id).length) {
                    // Surface the dependency instead of deleting a live asset.
                    s.removeAsset(a.id).catch(s.report)
                    return
                  }
                  if (confirm(ui('"{name}" 에셋을 라이브러리에서 삭제할까요? 실행 취소와 이전 버전을 위해 파일은 보존됩니다.',{name:a.name})))
                    s.removeAsset(a.id).catch(s.report)
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
      </div>
    </aside>
  )
}
function StudioApp({ state, open }: { state: State; open: (id?: string, sampleOnEmpty?: boolean) => Promise<void> }) {
  const locale = useLocale()
  const s = useStudio(state.project, state.history)
  const { p, tab, setTab } = s
  const [menu, toggle] = useState(false),
    [title, rename] = useState(p.title),
    [left, L] = useState(true),
    [right, R] = useState(true)
  const [projects, list] = useState(state.projects)
  const [deleting, setDeleting] = useState<string>()
  const deletion = useRef(false)
  const [widths, width] = useState([0, 0])
  // A repair/AI request from any tab must be visible even if the right panel was closed.
  useEffect(() => { if (s.ai) R(true) }, [s.ai])
  function divider(i: number) {
    return (
      <div
        className="divider"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const w = i ? window.innerWidth - e.clientX : e.clientX
          width((old) =>
            old.map((v, k) =>
              i === k ? Math.max(i ? 260 : 210, Math.min(w, window.innerWidth * 0.3)) : v,
            ),
          )
        }}
        onDoubleClick={() => width([0, 0])}
      />
    )
  }
  async function action(path: string, data: object = {}) {
    const ref = await s.flush()
    const r = await api(path, { ...ref, title, ...data })
    if (path === 'backup') download(r, 'project.wallpaperdive')
    else await open(r.id)
  }
  async function deleteProject(d: SavedProject) {
    if (deletion.current || !confirm(ui('"{name}" 저장된 프로젝트를 삭제할까요? 데이터 폴더의 휴지통에 보관됩니다.',{name:d.title}))) return
    deletion.current = true
    setDeleting(d.id)
    try {
      const current = await s.flush()
      const { projects: remaining }: { projects: SavedProject[] } = await api('delete-project', {
        id: d.id,
        revision: d.id === current.id ? current.revision : d.revision,
        confirmed: true,
      })
      list(remaining)
      if (d.id === current.id) {
        await open(remaining[0]?.id, false)
        toggle(false)
      }
    } finally {
      deletion.current = false
      setDeleting(undefined)
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if(deletion.current || document.querySelector('.workshop'))return
      if (e.ctrlKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        s.flush().catch(s.report)
        return
      }
      if ((e.target as HTMLElement)?.matches('input,textarea,select')) return
      if (e.ctrlKey && ['z', 'y'].includes(e.key.toLowerCase())) {
        e.preventDefault()
        s.undo(e.shiftKey || e.key === 'y')
      }
      if (e.code === 'Space') {
        e.preventDefault()
        s.play((v) => !v)
      }
      if (e.key === 'Escape' && !deletion.current) toggle(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [s.selected])
  return (
    <div
      className="studio"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length) s.upload([...e.dataTransfer.files]).catch(s.report)
      }}
    >
      <header>
        <div className="brand">
          <svg width="31" height="28" viewBox="0 0 32 28" fill="none">
            <path
              d="M2 5L10 23L18 5M16 14L21 23L30 5"
              stroke="currentColor"
              strokeWidth="4.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Wallpaperdive
        </div>
        <i />
        <button
          className="project"
          onClick={() => {
            toggle(true)
            rename(p.title)
            api('list')
              .then((r) => list(r.projects))
              .catch(s.report)
          }}
        >
          <span>{p.title}</span>
          <ChevronDown />
        </button>
        <button className="saved" onClick={() => s.flush().catch(s.report)}>
          <CloudCheck />
          {ui(s.status)}
        </button>
        <i />
        <Icon i={Undo2} title={ui("실행 취소")} disabled={!s.data.before.length} click={() => s.undo()} />
        <Icon i={Redo2} title={ui("다시 실행")} disabled={!s.data.after.length} click={() => s.undo(true)} />
        <b />
        <button
          className="outline"
          onClick={() => {
            s.view(true)
            s.play(true)
          }}
        >
          <Play />
          {ui("미리보기")}
        </button>
        <button
          className="primary"
          onClick={() => {
            R(true)
            s.chat(false)
            setTab(5)
          }}
        >
          <Download />
          {ui("내보내기")}
        </button>
        <label className="editor-language" title={ui('언어')}>
          <Globe size={16} aria-hidden="true" />
          <select aria-label={ui('언어')} data-editor-language value={locale} onChange={e=>setLocale(e.target.value)}>
            {LOCALES.map(code=><option key={code} value={code}>{localeNames[code]}</option>)}
          </select>
        </label>
      </header>
      <nav>
        {tabs.map((label, i) => {
          const I = phases[i]
          return (
            <button
              key={label}
              className={tab === i ? 'active' : ''}
              onClick={() => {
                R(true)
                setTab(i)
                s.chat(false)
              }}
            >
              <I />
              {ui(label)}
            </button>
          )
        })}
      </nav>
      <div
        className="workspace"
        style={
          {
            '--left': widths[0] ? widths[0] + 'px' : undefined,
            '--right': widths[1] ? widths[1] + 'px' : undefined,
          } as React.CSSProperties
        }
      >
        {left && (
          <>
            <LayersPanel s={s} />
            {divider(0)}
          </>
        )}
        <Stage s={s} />
        {right && divider(1)}
        {right && (
          <aside className="right">
            <div className="panel" key={tab} hidden={!tab || s.ai}>
              <Inspector s={s} />
            </div>
            <Assistant s={s} />
            {!s.ai && tab !== 0 && (
              <button className="ask" onClick={() => s.chat(true)}>
                <Sparkles />
                {ui("AI 도우미")}
                <b />
                <ChevronDown />
              </button>
            )}
          </aside>
        )}
      </div>
      <footer>
        <Icon i={PanelLeft} title={ui("레이어 패널")} click={() => L(!left)} />
        <i />
        <HardDrive />
        {ui("로컬 프로젝트")} <span>·</span> <Layers />
        {p.layers.length} {ui("레이어")} <span>·</span> {ui("예상 텍스처")}{' '}
        {(p.assets.reduce((n, a) => n + a.width * a.height * 4, 0) / 1048576).toFixed(1)} MiB
        <b />
        <span className="live" />
        {ui("로컬 모드")}
        <i />
        <Icon i={PanelRight} title={ui("속성 패널")} click={() => R(!right)} />
      </footer>
      {menu && (
        <div className="shade" onMouseDown={() => !deletion.current && toggle(false)}>
          <div className="modal" inert={!!deleting} aria-busy={!!deleting} onMouseDown={(e) => e.stopPropagation()}>
            <h3>
              <FolderOpen />
              {ui("프로젝트")}
              <b />
              <Icon title={ui("닫기")} i={X} click={() => toggle(false)} />
            </h3>
            <input
              aria-label={ui("프로젝트 이름")}
              value={title}
              onChange={(e) => rename(e.target.value)}
              maxLength={128}
            />
            <div className="chips">
              <button
                className="primary"
                onClick={() => {
                  s.update({ title })
                  toggle(false)
                }}
              >
                {ui("이름 변경")}
              </button>
              <button onClick={() => action('create').catch(s.report)}>{ui("새 프로젝트")}</button>
              <button onClick={() => action('create', { sample: true }).catch(s.report)}>
                {ui("샘플 생성")}
              </button>
              <button onClick={() => action('duplicate').catch(s.report)}>{ui("복제")}</button>
            </div>
            <h4>{ui("저장된 프로젝트")}</h4>
            {projects.map((d) => (
              <div className="saved-project-row" key={d.id}>
                <button
                  className="wide"
                  title={d.title}
                  onClick={() =>
                    s
                      .flush()
                      .then(() => open(d.id))
                      .then(() => toggle(false))
                      .catch(s.report)
                  }
                >
                  <span>{d.title}</span> {p.id === d.id && <Check />}
                </button>
                <button
                  type="button"
                  className="delete-item"
                  aria-label={ui('{name} 프로젝트 삭제',{name:d.title})}
                  title={ui("프로젝트 삭제")}
                  onClick={() => deleteProject(d).catch(s.report)}
                ><Trash2 /></button>
              </div>
            ))}
            <h4>{ui("복원 및 백업")}</h4>
            <div className="chips">
              <button onClick={() => action('backup').catch(s.report)}>{ui("백업 다운로드")}</button>
              <label className="outline">
                {ui("백업 불러오기")}
                <input
                  hidden
                  type="file"
                  accept=".wallpaperdive"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (f)
                      try {
                        await s.flush()
                        await open((await api('import', f)).id)
                      } catch (e) {
                        s.report(e)
                      }
                  }}
                />
              </label>
              <button
                disabled={!s.data.rev}
                onClick={async () => {
                  const number = prompt(
                    ui('복원할 버전 번호 (0 ~ {max})',{max:s.data.rev-1}),
                    String(s.data.rev - 1),
                  )
                  if (number)
                    try {
                      const prev = await api('restore', { id: p.id, number: +number })
                      s.commit(prev)
                      s.select(prev.layers.at(-1)?.id)
                      toggle(false)
                    } catch (e) {
                      s.report(e)
                    }
                }}
              >
                {ui("이전 버전 복원")}
              </button>
            </div>
            <Analyze s={s} close={() => toggle(false)} />
          </div>
        </div>
      )}
      <DiveAgent s={s} showRight={()=>R(true)} restoredSheet={false}/>
      {s.error && (
        <button className="error" onClick={() => s.setError('')}>
          {ui(s.error)}
          <X />
        </button>
      )}
    </div>
  )
}
function App() {
  useLocaleSync()
  useLocale()
  const [state, show] = useState<State>(),
    [error, fail] = useState('')
  async function open(id?: string, sampleOnEmpty = true) {
    const { projects } = await api('list')
    const selected =
      id || projects[0]?.id || (await api('create', { title: sampleOnEmpty ? '노을빛 해안선' : '새 프로젝트', sample: sampleOnEmpty })).id
    show({ ...(await api('open', { id: selected })), projects: projects.length ? projects : (await api('list')).projects })
  }
  useEffect(() => {
    open().catch((e) => fail(e.message))
  }, [])
  return state ? (
    <StudioApp key={state.project.id} state={state} open={open} />
  ) : (
    <p>{error ? ui(error) : ui('프로젝트를 여는 중…')}</p>
  )
}
createRoot(document.getElementById('root')!).render(<EditorErrorBoundary scope="studio"><App /></EditorErrorBoundary>)
