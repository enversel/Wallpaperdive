import { randomUUID, createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import sharp from 'sharp'
import { assetUsage } from '../../packages/library.ts'
import { validateRigDocument,RIG_MAX_PIXELS } from '../../packages/openbone-contract.ts'
import {playableClips} from '../../packages/rig-clips.ts'
import {
  asset,
  hash,
  project,
  blank,
  newLayer,
  uid,
  type Project,
  type Asset,
} from '../../packages/schema.ts'

export class Problem extends Error {}

// Windows can supply an existing directory via its DOS 8.3 alias (e.g. USERNA~1).
// Resolve only the operator-selected root, one component at a time. Reject links
// before resolving them, and never allow an alias to redirect to another parent.
export function resolveStorageRoot(input: string) {
  const absolute = path.resolve(input)
  const { root: volume } = path.parse(absolute)
  let current = volume
  for (const part of absolute.slice(volume.length).split(path.sep).filter(Boolean)) {
    const candidate = path.join(current, part)
    const stat = fs.lstatSync(candidate, { throwIfNoEntry: false })
    if (!stat) {
      current = candidate
      continue
    }
    if (stat.isSymbolicLink() || !stat.isDirectory())
      throw new Problem('링크된 경로는 사용할 수 없습니다')
    const actual = fs.realpathSync.native(candidate)
    if (
      path.relative(candidate, actual) !== '' &&
      !(
        process.platform === 'win32' &&
        /^[^\\/:]+~[0-9]+(?:\.[^\\/:]+)?$/i.test(part) &&
        path.relative(current, path.dirname(actual)) === ''
      )
    )
      throw new Problem('링크된 경로는 사용할 수 없습니다')
    current = actual
  }
  return current
}
export const root = resolveStorageRoot(
  process.env.WALLPAPERDIVE_HOME || path.join(process.env.LOCALAPPDATA || os.homedir(), 'Wallpaperdive'),
)
// The release Setup owns the application directory and may replace its build
// caches. Do not let a custom project data root overlap it in either direction.
if (fs.existsSync(path.join(process.cwd(), '.wallpaperdive-release'))) {
  const appRoot = resolveStorageRoot(process.cwd())
  const isWithin = (parent: string, child: string) => {
    const rel = path.relative(parent, child)
    return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))
  }
  if (isWithin(appRoot, root) || isWithin(root, appRoot))
    throw new Problem('설치 폴더와 프로젝트 데이터 경로를 분리하세요. 프로젝트 데이터는 설치 폴더 밖에 저장해야 합니다.')
}
const max = 32 * 1024 ** 2

// The root is selected by the operator at startup. Never accept a path from the API.
export function local(...parts: string[]) {
  let file = root
  for (const part of ['', ...parts]) {
    if (part && (!/^[\w.-]+$/.test(part) || part === '..' || part === '.'))
      throw new Problem('잘못된 경로')
    file = path.join(file, part)
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (
      stat &&
      (stat.isSymbolicLink() ||
        (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1)) ||
        path.relative(file, fs.realpathSync.native(file)) !== '')
    )
      throw new Problem('링크된 경로는 사용할 수 없습니다')
  }
  return file
}
export function read(limit: number, ...parts: string[]) {
  const f = local(...parts)
  if (fs.statSync(f).size > limit) throw new Problem('파일 크기 제한 초과')
  return fs.readFileSync(f)
}
export function atomic(data: string, ...parts: string[]) {
  const dest = local(...parts),
    tmp = local(...parts.slice(0, -1), randomUUID() + '.tmp')
  fs.writeFileSync(tmp, data, { flag: 'wx', flush: true })
  fs.renameSync(tmp, dest)
}
export function validateProjectRigs(p:Project) {
  for(const layer of p.layers){
    if(!layer.boneRig)continue
    const rig=layer.boneRig
    try{
      const d=validateRigDocument(rig.document,rig.assetIds)
      if(d.width!==rig.width||d.height!==rig.height||!d.stateMachines.some(m=>m.name===rig.stateMachine))throw Error('rig artboard or state machine mismatch')
      if(layer.rigClickRegions?.some(r=>!playableClips(d).some(a=>a.id===r.animation)))throw Error('unplayable click animation')
      if(d.images.reduce((n,a)=>n+a.width*a.height,0)>RIG_MAX_PIXELS*(rig.textureScale??1)**2)throw Error('rig texture pixel budget')
      const ids=new Set(d.images.map(a=>a.src))
      if(ids.size!==rig.assetIds.length||rig.assetIds.some(id=>!ids.has(id))||d.images.some(a=>!p.assets.some(x=>x.id===a.src&&x.width===a.width&&x.height===a.height)))throw Error('rig texture metadata mismatch')
    }catch(error){throw new Problem('OpenBone 데이터 검증 실패 · '+(error as Error).message.slice(0,180))}
  }
  return p
}
export function load(id: string) {
  const p = project.parse(JSON.parse(read(2e6, uid.parse(id), 'wallpaperdive.json').toString()))
  if (p.id !== id) throw new Problem('프로젝트 ID 불일치')
  return validateProjectRigs(p)
}
export function list() {
  fs.mkdirSync(local(), { recursive: true })
  return fs
    .readdirSync(local())
    .flatMap((id) => {
      if (!uid.safeParse(id).success) return []
      try {
        const p = load(id)
        return [
          { id, title: p.title, revision: p.revision, modified: fs.statSync(local(id, 'wallpaperdive.json')).mtimeMs },
        ]
      } catch {
        return []
      }
    })
    .sort((a, b) => b.modified - a.modified)
}
// Remove a project from active storage atomically; retain all historical
// versions/assets/chats together in a recovery directory. Never recursively
// delete an API-supplied path or follow symlinks.
export function trashProject(id: string, revision: number) {
  const p = load(uid.parse(id))
  check({ ...p, revision })
  fs.mkdirSync(local('trash'), { recursive: true })
  const recovery = p.id + '-' + randomUUID()
  fs.renameSync(local(p.id), local('trash', recovery))
  return { projects: list() }
}
export function check(p: Project) {
  const current = load(p.id)
  if (current.revision !== p.revision)
    throw new Problem('다른 창에서 저장한 변경이 있습니다. 새로고침 후 다시 시도하세요.')
  return current
}
export function save(p: Project) {
  validateProjectRigs(p)
  const old = check(p)
  for (const a of old.assets) {
    if (!p.assets.some(x => x.id === a.id) && assetUsage(p, a.id).length)
      throw new Problem('사용 중인 에셋은 삭제할 수 없습니다.')
  }
  if (Buffer.byteLength(JSON.stringify(p)) > 1_950_000)
    throw new Problem('편집 데이터 크기 제한을 초과했습니다.')
  for (const a of p.assets) {
    const info = JSON.parse(read(4096, p.id, 'assets', a.id + '.json').toString())
    if (a.transparent !== undefined && a.transparent !== info.transparent)
      throw new Problem('투명도 정보 불일치')
    for (const key of ['width', 'height', 'bytes', 'alpha'] as const)
      if (info[key] !== a[key]) throw new Problem('에셋 정보 불일치')
  }
  atomic(JSON.stringify(old), p.id, 'revisions', old.revision + '.json')
  const next = { ...p, revision: p.revision + 1 }
  atomic(JSON.stringify(next), p.id, 'wallpaperdive.json')
  return next
}
function digest(data: Buffer) {
  return createHash('sha256').update(data).digest('hex')
}
export async function inspectMetadata(data: Buffer, name: string) {
  if (data.length > max) throw new Problem('이미지는 32 MiB까지 지원합니다')
  const ext = name.split('.').pop()?.toLowerCase().replace(/^jpg$/, 'jpeg')
  if (!ext || !['jpeg', 'webp', 'png'].includes(ext))
    throw new Problem('PNG, JPEG, WebP 이미지를 선택하세요')
  try {
    const signature =
      ext === 'png'
        ? data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
        : ext === 'jpeg'
          ? data[0] === 255 && data[1] === 216
          : data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP'
    if (!signature) throw Error()
    const m = await sharp(data, { limitInputPixels: false, failOn: 'warning' }).metadata()
    if (m.format !== ext) throw Error()
    const { width, height } = m.autoOrient
    const frames = m.pages ?? 1
    const reason = frames > 1
      ? width + '×' + height + ' · ' + frames + '프레임 · 정지 이미지만 지원합니다'
      : width > 16384 || height > 16384 || width * height > 40_000_000
        ? width + '×' + height + ' · 한 변 16384 또는 4천만 픽셀 초과'
        : ''
    return { ext, width, height, frames, alpha: m.hasAlpha, reason }
  } catch {
    throw new Problem('이미지 형식, 크기 또는 확장자를 확인하세요. 정지 이미지만 지원합니다.')
  }
}
export async function inspect(data: Buffer, name: string, source = '직접 가져오기'): Promise<Asset> {
  const m = await inspectMetadata(data, name)
  if (m.reason) throw new Problem(m.reason)
  try {
    const { ext, width, height } = m
    const pixels = sharp(data, { limitInputPixels: 40_000_000, failOn: 'warning' })
    let transparent = false
    if (m.alpha) {
      const channel = await pixels.ensureAlpha().extractChannel('alpha').raw().toBuffer()
      transparent = channel.includes(0) && channel.some((v) => v > 0)
    } else await pixels.resize(8, 8).raw().toBuffer()
    return asset.parse({
      id: digest(data) + '.' + ext,
      width,
      height,
      name: name.slice(0, 150),
      source,
      alpha: m.alpha,
      transparent,
      bytes: data.length,
    })
  } catch {
    throw new Problem('이미지 형식, 크기 또는 확장자를 확인하세요. 정지 이미지만 지원합니다.')
  }
}
export async function store(id: string, data: Buffer, name: string, source?: string) {
  load(id)
  return writeAsset(id, data, name, source)
}
async function writeAsset(id: string, data: Buffer, name: string, source?: string) {
  const a = await inspect(data, name, source)
  const f = local(id, 'assets', a.id)
  if (!fs.existsSync(f)) fs.writeFileSync(f, data, { flag: 'wx' })
  else if (!read(max, id, 'assets', a.id).equals(data)) throw new Problem('이미지 손상')
  atomic(JSON.stringify(a), id, 'assets', a.id + '.json')
  return a
}
export function bytes(id: string, key: string) {
  const b = read(max, uid.parse(id), 'assets', hash.parse(key))
  if (digest(b) !== key.split('.')[0]) throw new Problem('이미지 손상')
  return b
}
export async function create(
  title: string,
  sample = false,
  copy?: Project,
  files?: Record<string, string>,
) {
  const p = blank(title)
  const staging = 'staging-' + p.id
  // Populate a private staging directory. Only complete projects have UUID names.
  fs.mkdirSync(local(staging))
  try {
    const data = await populate(p, staging, sample, copy, files)
    const result = validateProjectRigs(project.parse(data))
    if (Buffer.byteLength(JSON.stringify(result)) > 1_950_000)
      throw new Problem('편집 데이터 크기 제한을 초과했습니다.')
    atomic(JSON.stringify(result), staging, 'wallpaperdive.json')
    fs.renameSync(local(staging), local(p.id))
    return result
  } catch (error) {
    fs.rmSync(local(staging), { recursive: true, force: true })
    throw error
  }
}
async function populate(
  p: Project,
  staging: string,
  sample: boolean,
  copy?: Project,
  files?: Record<string, string>,
) {
  const title = p.title
  for (const dir of ['assets', 'revisions', 'chats']) fs.mkdirSync(local(staging, dir))
  if (sample || copy) atomic(JSON.stringify(p), staging, 'revisions', '0.json')
  if (copy) {
    for (const a of copy.assets) {
      const data = files ? Buffer.from(files[a.id] || '', 'base64') : bytes(copy.id, a.id)
      const info = await writeAsset(staging, data, a.id)
      if (
        info.id !== a.id ||
        info.width !== a.width ||
        info.height !== a.height ||
        info.bytes !== a.bytes ||
        info.alpha !== a.alpha ||
        (a.transparent !== undefined && info.transparent !== a.transparent)
      )
        throw new Problem('이미지 불일치')
    }
    return { ...copy, id: p.id, title, revision: 1 }
  }
  if (!sample) return p
  for (const [key, label] of [
    ['sky', '노을 하늘'],
    ['sun', '해 질 녘'],
    ['cloud', '구름'],
    ['sea', '바다와 도시'],
    ['rail', '철길과 전봇대'],
  ]) {
    const a = await writeAsset(
      staging,
      fs.readFileSync('samples/' + key + '.png'),
      key + '.png',
      'Wallpaperdive · MIT',
    )
    const l = newLayer(a)
    l.name = label
    l.pixel = true
    if (key === 'cloud') {
      l.pose.scale = 1.04
      l.motion = 'slide'
      l.amplitude = 0.22
    }
    if (key === 'sun') {
      l.motion = 'float'
      l.amplitude = 0.1
    }
    if (key === 'rail') {
      l.trigger = 'click'
      l.pose.scale = 1.02
    }
    p.assets.push(a)
    p.layers.push(l)
  }
  p.effects.weather = 'stars'
  p.effects.count = 42
  return { ...p, revision: 1 }
}
export function exportScene(p: Project) {
  validateProjectRigs(p)
  const { layers, background, effects, properties, duration, loop, fit } = p
  const visible = layers.flatMap(({ name, locked, ...l }, i) =>
    l.visible && (!l.rig || layers.find((x) => x.id === l.rig!.parent)?.visible)
      ? [{ ...l, boneRig:l.boneRig?.enabled?{...l.boneRig,parts:[],plan:undefined,assembly:undefined}:undefined, rigClickRegions:l.boneRig?.enabled?l.rigClickRegions:undefined, follow: l.follow + (l.rig ? 0 : (effects.parallax * (i + 1)) / layers.length) }]
      : [],
  )
  const scene = {
    settingsKey: createHash('sha256').update(p.id).digest('hex').slice(0,24),
    layers: visible,
    background,
    effects: { ...effects, parallax: 0 },
    properties,
    wallpaperPanel: p.wallpaperPanel!==false,
    duration,
    loop,
    fit,
  }
  const files = new Map<string, Buffer>()
  const needed = new Set<string>()
  const hasRig=visible.some(l=>l.boneRig?.enabled)
  const html =
    '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#000;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style></head><body><canvas></canvas><script src="./scene.js"></script>'+(hasRig?'<script src="./rig-textures.js"></script>':'')+'<script src="./runtime.js"></script></body></html>'
  files.set('index.html', Buffer.from(html))
  files.set('runtime.js', fs.readFileSync(hasRig?'dist/runtime-bone.js':'dist/runtime.js'))
  if(hasRig) files.set('LICENSES.txt',fs.readFileSync('dist/openbone-licenses.txt'))
  files.set(
    'scene.js',
    Buffer.from('window.scene=' + JSON.stringify(scene).replaceAll('<', '\\u003c') + ';'),
  )
  // Chromium file:// can taint relative PNGs before WebGL uploads. Package
  // approved part textures as local data, not remote requests and not duplicate PNGs.
  // The source/static layers continue to use ordinary relative image files.
  const rigIds=new Set(visible.flatMap(l=>l.boneRig?.assetIds||[]))
  if(hasRig){
    let textureBytes=0
    const textures:Record<string,string>={}
    for(const id of rigIds){
      const buffer=bytes(p.id,id);textureBytes+=buffer.length
      if(textureBytes>96*1024*1024)throw new Problem('OpenBone 텍스처 내보내기 96 MiB 제한')
      textures[id]='data:image/png;base64,'+buffer.toString('base64')
    }
    files.set('rig-textures.js',Buffer.from('window.rigTextures='+JSON.stringify(textures)+';'))
  }
  let size = Array.from(files.values()).reduce((v, b) => v + b.length, 0)
  for (const l of visible) {
    const ids=[...(l.assetId?[l.assetId]:[]),...(l.boneRig?.assetIds||[]),...(l.action==='image'&&l.trigger!=='off'&&l.clickImage?[l.clickImage.assetId]:[])]
    for(const id of ids){
      if(needed.has(id)||rigIds.has(id)) continue
      size += fs.statSync(local(p.id, 'assets', id)).size
      if(size>=1024**3)throw new Problem('Workshop 용량 제한 초과')
      needed.add(id)
    }
  }
  if (!fs.existsSync(local('exports'))) fs.mkdirSync(local('exports'))
  const folder = randomUUID(),
    dir = local('exports', folder),
    staging = 'staging-' + folder
  fs.mkdirSync(local(staging))
  try {
    for (const [file, b] of files) fs.writeFileSync(local(staging, file), b, { flag: 'wx' })
    for (const id of needed) fs.writeFileSync(local(staging, id), bytes(p.id, id), { flag: 'wx' })
    fs.renameSync(local(staging), dir)
  } catch (err) {
    fs.rmSync(local(staging), { recursive: true, force: true })
    throw err
  }
  return { dir, size, files: [...files.keys(), ...needed] }
}
