import {ui} from './coreMessages'
import { useRef, useState } from 'react'
import { api, type Studio } from './studio'
import { applyImportedProperties, inspectAtlas, inspectProperties, type AtlasPage } from '../../packages/we-import'

type Candidate = { file: File; label: string; reason: string; width?: number; height?: number; frames?: number }
const relative = (f: File) => f.webkitRelativePath.split('/').slice(1).join('/') || f.name
const group = (f: File) => relative(f).match(/(?:^|\/)(2k|4k|8k)(?:\/|$)/i)?.[1].toUpperCase() || '기타'
/** Inspect selected folder only; no scripts or models are executed. */
export function Analyze({ s, close }: { s: Studio; close: () => void }) {
  const [report, set] = useState(''),
    [files, offer] = useState<Candidate[]>([]),
    [chosen, pick] = useState<File[]>([]),
    [source, manifest] = useState<unknown>(),
    [props, selectProps] = useState<string[]>([]),
    [atlas, setAtlas] = useState<{ file: string; pages: AtlasPage[] }[]>([]),
    [status, progress] = useState(''),
    [results, result] = useState<string[]>([]),
    [only, library] = useState(false),
    [working, busy] = useState(false)
  const serial = useRef(0)
  const properties = inspectProperties(s.p, source)
  async function scan(all: File[]) {
    const run = ++serial.current
    set(''); offer([]); pick([]); manifest(undefined); selectProps([]); setAtlas([]); result([])
    busy(true)
    try {
      if (all.length > 5000) throw Error('폴더는 최대 5,000개 파일까지 분석합니다.')
      const entryFile = all.find((f) => relative(f) === 'project.json')
      if (!entryFile || entryFile.size > 1e6) throw Error('루트에 1 MB 이하 project.json이 있는 폴더를 선택하세요.')
      const info = JSON.parse(await entryFile.text())
      if (!info || typeof info !== 'object' || (info.type !== 'web' && !String(info.file).endsWith('.html')))
        throw Error('Web 프로젝트를 확인하세요.')
      const entry = all.some((f) => relative(f) === info.file && /\.html$/i.test(f.name))
      const images = all.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name) && relative(f) !== info.preview)
      const scripts = all.filter((f) => /\.(js|mjs|skel|atlas)$/i.test(f.name))
      manifest(info)
      set('HTML ' + (entry ? '확인' : '누락') + ' · 총 ' + all.length + '개 · ' +
        (all.reduce((n, f) => n + f.size, 0) / 1024 ** 2).toFixed(1) + ' MiB\n사용자 속성 ' +
        inspectProperties(s.p, info).length + '개 · 코드 및 리깅 ' + scripts.length +
        '개 (실행/자동 변환 안 함)\n이미지 후보 ' + images.length + '개' +
        (images.length > 256 ? ' · 처음 256개 분석' : ''))
      const atlasFiles = all.filter((f) => /\.atlas$/i.test(f.name) && f.size <= 1e6).slice(0, 16)
      setAtlas(await Promise.all(atlasFiles.map(async f => ({file:relative(f),pages:inspectAtlas(await f.text())}))))
      const checked: Candidate[] = []
      for (const [i, file] of images.slice(0, 256).entries()) {
        if (run !== serial.current) return
        progress('이미지 메타데이터 확인 ' + (i + 1) + '/' + Math.min(256, images.length))
        let c: Candidate = { file, label: relative(file), reason: '' }
        try {
          if (file.size > 32 * 1024 ** 2) throw Error('32 MiB 초과')
          const meta = await api('inspect-image?name=' + encodeURIComponent(file.name), file)
          c = { ...c, width: meta.width, height: meta.height, frames: meta.frames, reason: meta.reason }
        } catch (e) { c.reason = (e as Error).message }
        checked.push(c)
      }
      if (run === serial.current) { offer(checked); progress('호환 ' + checked.filter(c => !c.reason).length + '개 · 제외 ' + checked.filter(c => c.reason).length + '개') }
    } finally { if (run === serial.current) busy(false) }
  }
  async function importChosen() {
    busy(true); result([])
    try {
      const imported = await s.uploadDetailed(chosen, false, undefined, only)
      result(['등록 ' + imported.assets.length + '개 · 실패 ' + imported.failed.length + '개', ...imported.failed])
      pick([])
      if (!imported.failed.length && imported.assets.length) progress('가져오기 완료 · 닫고 편집할 수 있습니다.')
    } catch (e) { s.report(e) } finally { busy(false) }
  }
  const supported = files.filter((f) => !f.reason)
  return (
    <details>
      <summary>{ui("Wallpaper Engine 폴더 분석")}</summary>
      <p>{ui("구조와 이미지 헤더만 검사합니다. HTML·JS는 실행하지 않습니다. 권한이 있는 파일만 복사하세요.")}</p>
      <input aria-label={ui("Wallpaper Engine 폴더")} type="file" multiple {...{ webkitdirectory: '' }}
        disabled={working} onChange={(e) => scan([...(e.target.files || [])]).catch(s.report)} />
      <p>{report}</p><p role="status">{status}</p>
      {properties.length > 0 && <details open>
        <summary>사용자 속성 분석 ({properties.length})</summary>
        {properties.map(v => <label key={v.key} className="row">
          <span>{v.key} · {v.type} · {v.value}<br/><small>{v.compatible ? ui("호환") : v.reason}</small></span>
          <input type="checkbox" disabled={!v.compatible || working} checked={props.includes(v.key)}
            onChange={e=>selectProps(e.target.checked ? [...props,v.key] : props.filter(k=>k!==v.key))}/>
        </label>)}
        <button className="wide" disabled={!props.length || working} onClick={()=> {
          s.update(applyImportedProperties(s.data.current, source, props))
          selectProps([]); progress('호환 속성 적용 완료 · 설정 탭에서 확인하세요.')
        }}>{ui("호환 속성 적용")}</button>
      </details>}
      {atlas.length > 0 && <details>
        <summary>Atlas 구조 ({atlas.length}개 · 읽기 전용)</summary>
        {atlas.map(a=><div key={a.file}><p>{a.file}</p>{a.pages.map((p,i)=><p key={i}><small>{p.name} · 영역 {p.regions.length}{ui("개")}<br/>{p.regions.slice(0, 6).join(', ')}</small></p>)}</div>)}
        <p>{ui("텍스처 조각을 보여주는 구조 정보입니다. Skeleton·애니메이션·런타임 변환은 하지 않습니다.")}</p>
      </details>}
      {files.length > 0 && <>
        <div className="chips">
          {['2K','4K','8K','기타'].filter(g=>files.some(f=>group(f.file)===g)).map(g=>
            <button key={g} disabled={working || !supported.some(f=>group(f.file)===g)} onClick={()=>pick(supported.filter(f=>group(f.file)===g).map(f=>f.file))}>{g} 호환 선택</button>)}
          <button disabled={working || !supported.length} onClick={()=>pick(supported.map(f=>f.file))}>{ui("호환 전체 선택")}</button>
          <button disabled={working} onClick={()=>pick([])}>{ui("선택 해제")}</button>
        </div>
        {files.map((f)=><label className="row" key={f.file.webkitRelativePath || f.file.name}>
          <span style={{overflowWrap:'anywhere'}}>{f.label}<br/><small>{f.width && f.height ? f.width+'×'+f.height+' · ' : ''}{(f.file.size/1024**2).toFixed(2)} MiB{f.reason ? ' · '+f.reason : ' · 호환'}</small></span>
          <input type="checkbox" disabled={working || !!f.reason} checked={chosen.includes(f.file)}
            onChange={e=>pick(e.target.checked ? [...chosen,f.file] : chosen.filter(x=>x!==f.file))}/>
        </label>)}
        <label className="row">{ui("라이브러리에만 등록")}<input type="checkbox" checked={only} onChange={e=>library(e.target.checked)}/></label>
        <button className="wide" disabled={working || !chosen.length} onClick={importChosen}>이미지 {chosen.length}개 가져오기</button>
        {results.map((r,i)=><p key={i}>{r}</p>)}
        <button className="wide" disabled={working} onClick={close}>{ui("닫기")}</button>
      </>}
    </details>
  )
}
