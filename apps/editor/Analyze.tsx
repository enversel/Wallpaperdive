import { useState } from 'react'
import type { Studio } from './studio'

/** Inspect a folder in the file picker. Do not serve the source or interpret its scripts. */
export function Analyze({ s, close }: { s: Studio; close: () => void }) {
  const [report, set] = useState(''),
    [files, offer] = useState<File[]>([]),
    [chosen, pick] = useState<File[]>([])
  async function scan(all: File[]) {
    set('')
    offer([])
    pick([])
    if (all.length > 5000) throw Error('폴더는 최대 5,000개 파일까지 분석합니다.')
    const relative = (f: File) => f.webkitRelativePath.split('/').slice(1).join('/')
    const manifest = all.find((f) => relative(f) === 'project.json')
    if (!manifest || manifest.size > 1e6)
      throw Error('루트에 1 MB 이하 project.json이 있는 폴더를 선택하세요.')
    const info = JSON.parse(await manifest.text())
    if (info?.type !== 'web' && !String(info?.file).endsWith('.html'))
      throw Error('Web 프로젝트를 확인하세요.')
    const entry = all.some((f) => relative(f) === info.file && /\.html$/i.test(f.name))
    const images = all.filter(
      (f) =>
        /\.(png|jpe?g|webp)$/i.test(f.name) && f.size <= 32 * 1024 ** 2 && relative(f) !== info.preview,
    )
    const scripts = all.filter((f) => /\.(js|mjs|skel|atlas)$/i.test(f.name))
    set(
      'HTML ' +
        (entry ? '확인' : '누락') +
        ' · 총 ' +
        all.length +
        '개 · ' +
        (all.reduce((n, f) => n + f.size, 0) / 1024 ** 2).toFixed(1) +
        ' MiB\n사용자 속성 ' +
        Object.keys(info.general?.properties ?? {}).length +
        '개 · 코드 및 리깅 ' +
        scripts.length +
        '개 (변환 불가)\n선택 가능한 이미지 ' +
        images.length +
        '개',
    )
    offer(images)
  }
  return (
    <details>
      <summary>Wallpaper Engine 폴더 분석</summary>
      <p>
        구조만 읽습니다. HTML과 코드는 실행하지 않습니다. 권한이 있는 이미지만 골라 현재 장면에
        복사하세요.
      </p>
      <input
        aria-label="Wallpaper Engine 폴더"
        type="file"
        multiple
        {...{ webkitdirectory: '' }}
        onChange={(e) => scan([...(e.target.files || [])]).catch(s.report)}
      />
      <p>{report}</p>
      {files.slice(0, 256).map((f) => (
        <label className="row" key={f.webkitRelativePath}>
          {f.webkitRelativePath}
          <input
            type="checkbox"
            checked={chosen.includes(f)}
            onChange={(e) => pick(e.target.checked ? [...chosen, f] : chosen.filter((x) => x !== f))}
          />
        </label>
      ))}
      {files.length > 256 && <p>처음 256개만 표시합니다.</p>}
      {files.length > 0 && (
        <button
          className="wide"
          disabled={!chosen.length || chosen.length + s.p.layers.length > 64}
          onClick={() => s.upload(chosen).then(close).catch(s.report)}
        >
          이미지 {chosen.length}개 가져오기
        </button>
      )}
    </details>
  )
}
