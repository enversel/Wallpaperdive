import { z } from 'zod'
import {RIG_MAX_PARTS,RIG_MAX_IMAGES} from './rig-limits.ts'
import { semanticPlan } from './decomposition.ts'
import { assemblyPlan } from './assembly.ts'
import { clockStyles, clockFormats } from './clock.ts'
import { mediaStyles } from './media-widget.ts'
const num = (min: number, max: number) => z.number().min(min).max(max)
const unit = num(0, 1),
  flag = z.boolean(),
  color = z.string().regex(/^#[a-f0-9]{6}$/i)
export const uid = z.uuid(),
  hash = z.string().regex(/^[0-9a-f]{64}\.(png|jpeg|webp)$/)
export const categories = ['캐릭터', '모브', '소품', '배경', '전경', '이펙트'] as const
export const category = z.enum(categories)
export type Category = z.infer<typeof category>
export const provenance = z.strictObject({
  job: uid,
  provider: z.enum(['codex', 'api', 'gemini-api']),
  model: z.string().max(100),
  effort: z.string().max(40),
  references: z.array(hash).max(4),
  output: hash,
})
export const asset = z.strictObject({
  id: hash,
  name: z.string().max(150),
  source: z.string().max(240),
  width: z.int().positive().max(16384),
  height: z.int().positive().max(16384),
  bytes: z
    .int()
    .positive()
    .max(32 * 1024 ** 2),
  alpha: flag,
  transparent: flag.optional(),
  category: category.optional(),
  generation: provenance.optional(),
  derivedFrom: hash.optional(),
})
export const pose = z.strictObject({
  x: num(-1, 2),
  y: num(-1, 2),
  scale: num(0.01, 10),
  rotation: num(-360, 360),
  opacity: unit,
  frame: z.int().min(0).max(255),
})
export const key = pose.extend({ time: num(0, 120), ease: z.enum(['linear', 'smooth', 'step']) })
// OpenBone is a data-only extension. The server additionally runs the pinned
// OpenBone validator and enforces a closed subset before writes and export.
export const boneRig = z.strictObject({
  engine: z.literal('openbone'),
  engineVersion: z.literal('0.6.0'),
  width: z.int().min(1).max(4096),
  height: z.int().min(1).max(4096),
  assetIds: z.array(hash).min(1).max(RIG_MAX_IMAGES),
  textureScale: z.union([z.literal(2),z.literal(4)]).optional(),
  document: z.record(z.string(), z.unknown()),
  stateMachine: z.string().min(1).max(80),
  enabled: flag,
  plan: semanticPlan.optional(),
  assembly:z.strictObject({sheetAssetId:hash,plan:assemblyPlan}).optional(),
  parts: z.array(z.strictObject({
    id: z.string().min(1).max(64),
    name: z.string().min(1).max(80),
    role: z.string().min(1).max(40),
    assetId: hash,
    box: z.strictObject({ x: z.int().nonnegative(), y: z.int().nonnegative(), width: z.int().positive(), height: z.int().positive() }),
    restored: z.int().nonnegative(),
    repairSource: hash.optional(),
    generation:z.strictObject({provider:z.enum(['codex','api','gemini-api']),model:z.string().max(100),effort:z.string().max(40),source:hash,output:hash}).optional(),
  })).min(1).max(RIG_MAX_PARTS),
}).superRefine((r,c)=>{
  if(new Set(r.assetIds).size!==r.assetIds.length || new Set(r.parts.map(p=>p.id)).size!==r.parts.length || r.parts.some(p=>!r.assetIds.includes(p.assetId)||p.box.x+p.box.width>r.width||p.box.y+p.box.height>r.height))
    c.addIssue({code:'custom',message:'리깅 파트 참조 또는 원본 범위 오류'})
  if(r.assembly&&(r.assembly.plan.parts.length!==r.parts.length||r.assembly.plan.parts.some(x=>!r.parts.some(p=>p.id===x.id))))c.addIssue({code:'custom',message:'조립 계획 파트 참조 오류'})
  if(r.width*r.height>12_000_000 || r.document.format!=='openbone'||JSON.stringify(r.document).length>1_200_000)
    c.addIssue({code:'custom',message:'OpenBone 장면 형식 또는 크기 제한'})
})
export type BoneRig = z.infer<typeof boneRig>
export const rigClickRegion=z.strictObject({
  id:uid,name:z.string().trim().min(1).max(80),animation:z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  area:z.enum(['rect','circle']),hx:unit,hy:unit,hw:num(.01,1),hh:num(.01,1),cooldown:num(0,30),
})
export type RigClickRegion=z.infer<typeof rigClickRegion>
export const clickImage = z.strictObject({assetId:hash,size:num(.03,.6),duration:num(.2,10),motion:z.enum(['float','pop','still']),anchor:z.enum(['pointer','center']),opacity:unit,count:z.int().min(1).max(16).optional(),rise:num(.05,1).optional(),sway:num(0,.25).optional()})
export type ClickImage = z.infer<typeof clickImage>
export function defaultClickImage(assetId:string):ClickImage{return {assetId,size:.075,duration:1.65,motion:'float',anchor:'pointer',opacity:1,count:6,rise:.28,sway:.075}}
export const cameraTracking=z.strictObject({enabled:flag,x:num(0,.2),y:num(0,.2),smoothness:unit})
export type CameraTracking=z.infer<typeof cameraTracking>
export const gazeTracking=z.strictObject({enabled:flag,strength:unit,smoothness:unit})
export type GazeTracking=z.infer<typeof gazeTracking>
export const defaultCameraTracking=():CameraTracking=>({enabled:false,x:.04,y:.06,smoothness:.65})
export const defaultGazeTracking=():GazeTracking=>({enabled:false,strength:.75,smoothness:.35})
export const layer = z.strictObject({
  id: uid,
  name: z.string().max(80),
  assetId: hash.nullable(),
  rig: z
    .strictObject({
      parent: uid,
      px: unit,
      py: unit,
      kind: z.enum(['hair', 'cloth', 'chest', 'eye', 'tail', 'character', 'foreground', 'other']),
    })
    .optional(),
  color,
  boneRig: boneRig.optional(),
  rigClickRegions:z.array(rigClickRegion).max(16).optional(),
  gaze:gazeTracking.optional(),
  visible: flag,
  locked: flag,
  pose,
  ax: unit,
  ay: unit,
  blend: z.enum(['source-over', 'screen', 'multiply', 'overlay', 'lighter']),
  pixel: flag,
  motion: z.enum(['none', 'float', 'sway', 'blink', 'breathe', 'slide']),
  amplitude: unit,
  frames: z.int().min(1).max(256),
  columns: z.int().positive().max(256),
  gap: z.int().min(0).max(128),
  rate: num(1, 60),
  keys: z.array(key).max(300),
  follow: num(0, 0.3),
  trigger: z.enum(['click', 'enter', 'exit', 'off']),
  action: z.enum(['bounce', 'spin', 'burst', 'flash', 'image']),
  clickImage:clickImage.optional(),
  cooldown: num(0, 30),
  area: z.enum(['rect', 'circle']),
  hx: unit,
  hy: unit,
  hw: num(0.01, 1),
  hh: num(0.01, 1),
})
export const mediaSettings=z.strictObject({enabled:flag,style:z.enum(mediaStyles),size:num(.18,.8),x:unit,y:unit,color,hideWhenStopped:flag})
export const effects = z.strictObject({
  media:mediaSettings.optional(),
  weather: z.enum(['off', 'rain', 'snow', 'stars']),
  speed: num(0.1, 4),
  count: z.int().min(1).max(600),
  tint: color,
  clock: flag,
  clockStyle:z.enum(clockStyles).optional(),
  clockColor:color.optional(),
  clockSize:num(.03,.25).optional(),
  clockFormat:z.enum(clockFormats).optional(),
  cx: unit,
  cy: unit,
  parallax: num(0, 0.1),
  cameraTracking:cameraTracking.optional(),
  pulse: unit,
  audio: flag,
  strength: unit,
  caption: z.string().max(80),
})
export const project = z
  .strictObject({
    schemaVersion: z.union([z.literal(1),z.literal(2)]),
    id: uid,
    revision: z.int().nonnegative(),
    title: z.string().trim().min(1).max(128),
    fit: z.enum(['cover', 'contain', 'stretch']),
    background: color,
    duration: num(0.5, 120),
    loop: flag,
    assets: z.array(asset).max(128),
    layers: z.array(layer).max(64),
    effects,
    wallpaperPanel: flag.optional(),
    properties: z
      .array(
        z.enum([
          'wd_clock',
          'wd_color',
          'wd_amount',
          'wd_weather',
          'wd_caption',
          'wd_speed',
          'wd_background',
          'wd_folder',
          'wd_opacity',
          'wd_clock_style', 'wd_clock_color', 'wd_clock_size', 'wd_clock_format', 'wd_clock_x', 'wd_clock_y',
          'wd_subject_scale', 'wd_subject_x', 'wd_subject_y', 'wd_subject_rotation', 'wd_reactions', 'wd_motion_speed',
          'wd_fit', 'wd_scene_scale',
          'wd_media','wd_media_style','wd_media_size','wd_media_x','wd_media_y','wd_media_color','wd_media_hide',
        ]),
      )
      .max(30),
  })
  .superRefine((p, c) => {
    const error = (message: string) => c.addIssue({ code: 'custom', message })
    for (const ids of [p.layers.map((l) => l.id), p.assets.map((a) => a.id), p.properties])
      if (new Set(ids).size !== ids.length) error('중복 ID')
    if (p.properties.includes('wd_background') && p.properties.includes('wd_folder'))
      error('배경 파일과 폴더 중 하나만 활성화하세요.')
    if (p.assets.reduce((sum, a) => sum + a.width * a.height, 0) > 200_000_000)
      error('이미지 메모리 초과')
    for (const a of p.assets) {
      if (
        a.generation &&
        (a.generation.output !== a.id ||
          a.generation.references.some((id) => !p.assets.some((x) => x.id === id)))
      )
        error('생성 기록 불일치')
    }
    if(p.schemaVersion===1&&(p.layers.some(l=>l.boneRig)||p.assets.some(a=>a.generation?.provider==='gemini-api')))error('Dive 제작 데이터에는 스키마 v2가 필요합니다')
    if(p.layers.filter(l=>l.visible&&l.boneRig?.enabled).length>3)error('동시 OpenBone 캐릭터는 최대 3개까지 지원합니다')
    for (const l of p.layers) {
      const a = p.assets.find((a) => a.id === l.assetId)
      if (l.assetId && !a) error('연결된 이미지가 없습니다')
      if(l.clickImage&&!p.assets.some(a=>a.id===l.clickImage!.assetId))error('클릭 효과 이미지가 없습니다')
      if(l.rigClickRegions?.length){
        const clips=l.boneRig?.document.animations
        if(!l.boneRig||!Array.isArray(clips)||new Set(l.rigClickRegions.map(r=>r.id)).size!==l.rigClickRegions.length||
          l.rigClickRegions.some(r=>!clips.some(a=>a&&typeof a==='object'&&'id' in a&&a.id===r.animation)))error('OpenBone 클릭 영역 참조 오류')
      }
      if (l.boneRig) {
        if (!a || l.rig || l.frames !== 1 || l.boneRig.width !== a.width || l.boneRig.height !== a.height ||
            l.boneRig.parts.some(part=>!p.assets.some(x=>x.id===part.assetId && x.width===part.box.width*(l.boneRig!.textureScale??1) && x.height===part.box.height*(l.boneRig!.textureScale??1))))
          error('OpenBone 리깅 에셋 연결 오류')
        if(l.boneRig.assembly&&!p.assets.some(x=>x.id===l.boneRig!.assembly!.sheetAssetId))error('원본 복원 시트 누락')
        if (l.boneRig.assetIds.some(id=>!p.assets.some(x=>x.id===id))) error('OpenBone 이미지 누락')
      }
      if (l.rig) {
        const parent = p.layers.find((v) => v.id === l.rig!.parent)
        if (!parent || parent.rig || parent.frames !== 1 || l.frames !== 1 || !a)
          error('고정 이미지인 상위 레이어를 선택하세요')
      }
      const rows = Math.ceil(l.frames / l.columns)
      if (
        l.columns > l.frames ||
        l.pose.frame >= l.frames ||
        (!a && l.frames > 1) ||
        (a && (a.width - (l.columns - 1) * l.gap < l.columns || a.height - (rows - 1) * l.gap < rows))
      )
        error('스프라이트 크기를 확인하세요')
      if (
        l.keys.some(
          (k, i) => k.frame >= l.frames || k.time > p.duration || (i && k.time <= l.keys[i - 1].time),
        )
      )
        error('키프레임 범위를 확인하세요')
    }
  })
export type Project = z.infer<typeof project>
export type Layer = z.infer<typeof layer>
export type Pose = z.infer<typeof pose>
export type Asset = z.infer<typeof asset>
export type Effects = Project['effects']
export function newLayer(a?: Asset): Layer {
  return {
    id: crypto.randomUUID(),
    name: a?.name.slice(0, 80) ?? '색상 레이어',
    assetId: a?.id ?? null,
    color: '#34496a',
    visible: true,
    locked: false,
    pose: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, frame: 0 },
    ax: 0.5,
    ay: 0.5,
    blend: 'source-over',
    pixel: false,
    motion: 'none',
    amplitude: 0.3,
    frames: 1,
    columns: 1,
    gap: 0,
    rate: 12,
    keys: [],
    follow: 0,
    trigger: 'off',
    action: 'burst',
    cooldown: 0.4,
    area: 'rect',
    hx: 0.5,
    hy: 0.5,
    hw: 1,
    hh: 1,
  }
}
export function blank(title: string): Project {
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    revision: 0,
    title,
    fit: 'cover',
    background: '#142035',
    duration: 8,
    loop: true,
    assets: [],
    layers: [],
    effects: {
      weather: 'off',
      speed: 1,
      count: 80,
      tint: '#fff3d6',
      clock: false,
      cx: 0.5,
      cy: 0.2,
      parallax: 0,
      pulse: 0,
      audio: false,
      strength: 0.75,
      caption: '',
    },
    properties: ['wd_clock', 'wd_color', 'wd_weather', 'wd_amount','wd_clock_style','wd_clock_color','wd_clock_size','wd_clock_format','wd_clock_x','wd_clock_y','wd_speed','wd_subject_scale','wd_subject_x','wd_subject_y','wd_subject_rotation','wd_reactions','wd_motion_speed','wd_fit','wd_scene_scale'],
  }
}
export const proposal = z
  .strictObject({
    pose: pose.partial().optional(),
    motion: layer.shape.motion.optional(),
    effects: effects.partial().optional(),
    keys: layer.shape.keys.optional(),
    trigger: layer.shape.trigger.optional(),
    action: layer.shape.action.optional(),
  })
  .refine((q) => Object.keys(q).length > 0)
export type Change = z.infer<typeof proposal>
export function apply(p: Project, id: string | undefined, change: Change) {
  const { effects: fx, pose: move, ...rest } = change
  if ((move || Object.keys(rest).length) && !p.layers.some((l) => l.id === id && !l.locked))
    throw Error('레이어를 확인하세요')
  return project.parse({
    ...p,
    effects: { ...p.effects, ...fx },
    layers: p.layers.map((l) => (l.id === id ? { ...l, ...rest, pose: { ...l.pose, ...move } } : l)),
  })
}
