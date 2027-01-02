import {ui} from './coreMessages'
import {useLocale} from './locale'
import { Parts } from './Parts'
import { DiveButton, BoneControls, RigMotions, RigClickRegions } from './Dive'
import { Cutout } from './Cutout'
import { Simulate } from './Simulate'
import { useState, useRef,useEffect } from 'react'
import {
  SlidersHorizontal,
  RotateCcw,
  Trash2,
  Copy,
  Download,
  CheckCircle2,
  Activity,
  MousePointerClick,
  Sun,
  Lock,
  Move,
  Blend,
  Clock3,
  WandSparkles,
} from 'lucide-react'
import {
  categories, project, defaultClickImage,defaultCameraTracking,defaultGazeTracking,
  type Asset, type ClickImage,
  type Category,
  newLayer,
  type Layer,
  type Project,
  type Effects,
  type Pose,
} from '../../packages/schema'
import {layerScaleRange,resizeLayer} from '../../packages/layer-scale'
import {localizedClockStyleLabels,localizedClockFormatLabels,localizedClockColors} from '../../packages/clock'
import {defaultMedia,localizedMediaStyleLabels,type MediaSettings} from '../../packages/media-widget'
import { definitions, propertyGuide, recommendedProperties, mediaProperties } from '../../packages/properties'
import { patchWeProject } from '../../packages/we-settings'
import { Icon, Field, Options, Check, download } from './controls'
import { api, locationOf, type Studio } from './studio'

function Transform({ v, set }: { v: Pose; set: (q: Partial<Pose>) => void }) {
  return (
    <>
      <div className="pair">
        <Field
          label="X"
          min={-100}
          max={200}
          n={v.x * 100}
          set={(x) => set({ x: x / 100 })}
          suffix="%"
        />
        <Field
          label="Y"
          min={-100}
          max={200}
          n={v.y * 100}
          set={(y) => set({ y: y / 100 })}
          suffix="%"
        />
      </div>
      <Field
        label={ui("크기")}
        min={1}
        max={1000}
        n={v.scale * 100}
        set={(scale) => set({ scale: scale / 100 })}
        suffix="%"
        slider
      />
      <Field
        label={ui("회전")}
        min={-360}
        max={360}
        n={v.rotation}
        set={(rotation) => set({ rotation })}
        suffix="°"
        slider
      />
      <Field
        label={ui("불투명도")}
        n={v.opacity * 100}
        set={(opacity) => set({ opacity: opacity / 100 })}
        suffix="%"
        slider
      />
    </>
  )
}
function Motion({ l, s }: { l: Layer; s: Studio }) {
  return (
    <>
      <Options
        label={ui("프리셋")}
        value={l.motion}
        choices={{
          none: '없음',
          float: '부유',
          sway: '흔들림',
          breathe: '호흡',
          blink: '눈 깜빡임',
          slide: '좌우 이동',
        }}
        set={(motion) => s.edit({ motion })}
      />
      {l.motion !== 'none' && (
        <Field
          label={ui("강도")}
          n={l.amplitude * 100}
          set={(n) => s.edit({ amplitude: n / 100 }, l.id, 'amplitude')}
          slider
        />
      )}
    </>
  )
}
// Library-only registration: one undoable project commit, no always-visible
// image layer. Validate the original project/target again after upload.
function ClickImageControl({l,s}:{l:Layer;s:Studio}){
 const file=useRef<HTMLInputElement>(null),[busy,setBusy]=useState(false)
 const config=l.clickImage,asset=s.p.assets.find(a=>a.id===config?.assetId)
 function set(q:Partial<ClickImage>){if(config)s.edit({clickImage:{...config,...q}},l.id,'click-image-'+Object.keys(q)[0])}
 function assign(id:string,uploaded?:Asset){
  const p=s.data.current
  if(p.id!==s.p.id)throw Error('프로젝트가 바뀌었습니다. 기존 프로젝트에서 다시 등록하세요.')
  const current=p.layers.find(x=>x.id===l.id)
  if(!current||current.locked)throw Error('편집할 레이어를 확인하세요.')
  const assets=uploaded&&!p.assets.some(a=>a.id===id)?[...p.assets,{...uploaded,category:'이펙트' as const}]:p.assets
  if(!assets.some(a=>a.id===id))throw Error('에셋을 찾을 수 없습니다.')
  const clickImage={...(current.clickImage??defaultClickImage(id)),assetId:id}
  s.commit(project.parse({...p,assets,layers:p.layers.map(x=>x.id===l.id?{...x,trigger:'click',action:'image',cooldown:x.trigger==='off' ? .1 : x.cooldown,clickImage}:x)}))
 }
 async function register(file:File){
  setBusy(true)
  try{
   if(file.size>32*1024**2)throw Error('이미지 한 장은 32 MiB 이하여야 합니다.')
   const id=s.data.current.id
   const uploaded:Asset=await api('upload?id='+id+'&name='+encodeURIComponent(file.name),file)
   if(s.data.current.id!==id)throw Error('프로젝트가 바뀌었습니다. 기존 프로젝트에서 다시 등록하세요.')
   assign(uploaded.id,uploaded)
  }catch(e){s.report(e)}finally{setBusy(false)}
 }
 return <>
  <h4>{ui("좌클릭 이미지 효과")}</h4>
  <label className="row">{ui("등록 에셋")}<select aria-label={ui("클릭 이미지 에셋")} value={config?.assetId??''} disabled={busy} onChange={e=>{if(e.target.value)try{assign(e.target.value)}catch(err){s.report(err)}}}>
   <option value="">{ui("에셋 선택")}</option>
   {s.p.assets.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
  </select></label>
  <input type="file" ref={file} hidden accept="image/png,image/jpeg,image/webp" aria-label={ui("클릭 이미지 파일")} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void register(f)}}/>
  <button type="button" className="outline wide" disabled={busy} onClick={()=>file.current?.click()}>{busy?ui("이미지 등록 중…"):ui("클릭 이미지 등록 (파일 선택)")}</button>
  {config&&asset&&<>
   <div className="row"><span className="thumb"><img src={locationOf(s.p,asset.id)} alt="등록 클릭 효과 이미지"/></span><span>{asset.name}</span></div>
   <Options label={ui("이미지 연출")} value={config.motion} choices={{float:'하트처럼 여러 개 떠오르기',pop:'톡 커지며 사라짐',still:'고정 후 사라짐'}} set={motion=>set({motion})}/>
   <Options label={ui("이미지 표시 위치")} value={config.anchor} choices={{pointer:'누른 위치',center:'반응 영역 중심'}} set={anchor=>set({anchor})}/>
   <Field label={ui("이미지 효과 크기")} min={3} max={60} n={config.size*100} slider suffix="%" set={n=>set({size:n/100})}/>
   <Field label={ui("이미지 효과 지속시간")} min={.2} max={10} n={config.duration} slider suffix={ui("초")} step={.1} set={duration=>set({duration})}/>
   {config.motion==='float'&&<>
    <Field label={ui("클릭당 이미지 개수")} min={1} max={16} n={config.count??6} slider suffix={ui("개")} set={count=>set({count})}/>
    <Field label={ui("이미지 상승 거리")} min={5} max={100} n={(config.rise??.28)*100} slider suffix="%" set={n=>set({rise:n/100})}/>
    <Field label={ui("이미지 좌우 흔들림")} min={0} max={25} n={(config.sway??.075)*100} step={.5} slider suffix="%" set={n=>set({sway:n/100})}/>
   </>}
   <Field label={ui("이미지 효과 불투명도")} min={0} max={100} n={config.opacity*100} slider suffix="%" set={n=>set({opacity:n/100})}/>
   <button type="button" className="outline wide" onClick={()=>s.edit({clickImage:undefined,...(l.action==='image'?{action:'burst' as const}:{})},l.id)}>{ui("클릭 이미지 연결 해제")}</button>
  </>}
  <p>{ui("등록하면 좌클릭으로 이미지가 표시됩니다. 평상시에는 숨겨지며 OpenBone 클릭 모션과 함께 실행할 수 있습니다. 에셋 등록만 하고 장면 레이어는 추가하지 않습니다.")}</p>
 </>
}
function PointerTracking({s,l}:{s:Studio;l?:Layer}){
 const c=s.p.effects.cameraTracking??defaultCameraTracking(),g=l?.gaze??defaultGazeTracking()
 const [status,setStatus]=useState<{checked:boolean;eyes:number}>()
 useEffect(()=>{setStatus(undefined);if(!g.enabled||!l?.boneRig?.enabled)return;const timer=window.setInterval(()=>setStatus(s.renderer.current?.gazeStatus(l.id)),500);return()=>window.clearInterval(timer)},[g.enabled,l?.id,l?.boneRig,s.renderer])

 const camera=(patch:Partial<typeof c>)=>s.update({effects:{...s.data.current.effects,cameraTracking:{...(s.data.current.effects.cameraTracking??defaultCameraTracking()),...patch}}},'camera-'+Object.keys(patch)[0])
 const gaze=(patch:Partial<typeof g>)=>{if(l&&!l.locked&&l.boneRig){const latest=s.data.current.layers.find(x=>x.id===l.id);if(latest)s.edit({gaze:{...(latest.gaze??defaultGazeTracking()),...patch}},l.id,'gaze-'+l.id+'-'+Object.keys(patch)[0])}}
 return <section aria-label={ui("마우스 추적")}>
  <h3><MousePointerClick/>{ui("마우스 추적")}</h3>
  <Check text={ui("카메라 추적")} value={c.enabled} set={enabled=>camera({enabled})}/>
  {c.enabled&&<>
   <Field label={ui("좌우 이동 범위")} min={0} max={20} n={c.x*100} suffix="%" slider step={.5} set={n=>camera({x:n/100})}/>
   <Field label={ui("상하 이동 범위")} min={0} max={20} n={c.y*100} suffix="%" slider step={.5} set={n=>camera({y:n/100})}/>
   <Field label={ui("카메라 부드러움")} n={c.smoothness*100} suffix="%" slider set={n=>camera({smoothness:n/100})}/>
   <p>{ui("장면 전체를 같은 비율로 확대해 빈 가장자리를 방지합니다. 시계는 고정됩니다. 마우스가 벗어나면 중앙으로 복귀합니다.")}</p>
  </>}
  <h4>{ui("커서 시선 눈동자 추적")}</h4>
  {l?.boneRig?.enabled&&!l.locked?<>
   <Check text={ui("커서 시선 눈동자 추적")} value={g.enabled} set={enabled=>gaze({enabled})}/>
   {g.enabled&&<>
    <Field label={ui("시선 이동 강도")} n={g.strength*100} slider suffix="%" set={n=>gaze({strength:n/100})}/>
    <Field label={ui("시선 부드러움")} n={g.smoothness*100} slider suffix="%" set={n=>gaze({smoothness:n/100})}/>
    {status?.checked?<p className={status.eyes?undefined:"warn"}>{status.eyes?ui('확인된 눈 {count}개 · 추적 가능',{count:status.eyes}):ui("추적 가능한 독립 홍채·흰자 조합을 찾지 못했습니다.")}</p>:<p>{ui("캔버스 위로 커서를 움직여 눈 파츠를 확인하세요.")}</p>}
   </>}
   <p>{ui("검증 가능한 독립 홍채·흰자만 움직이며 눈꺼풀, 기존 깜빡임과 Reaction은 유지합니다. 병합된 눈은 개별 분절이 필요할 수 있습니다.")}</p>
  </>:<p>{ui("편집 가능한 OpenBone 캐릭터 레이어를 선택하세요.")}</p>}
 </section>
}
function LayerEditor({ l, s }: { l: Layer; s: Studio }) {
  const { p, edit, tab } = s
  const a = p.assets.find((a) => a.id === l.assetId)
  const [key, setKey] = useState<number>()
  const selected = l.keys.find((k) => k.time === key)
  const overall=layerScaleRange(l)
  const setOverall=(percent:number)=>{
    const current=s.data.current.layers.find(v=>v.id===l.id)
    if(current&&!current.locked)s.edit(resizeLayer(current,percent/100),l.id,'overall-scale-'+l.id)
  }
  const [crop, setCrop] = useState([0, 0, 100, 100])
  async function derive() {
    if (!a) return
    const img = new Image()
    img.src = locationOf(p, a.id)
    await img.decode()
    const c = document.createElement('canvas')
    c.width = a.width
    c.height = a.height
    const g = c.getContext('2d')!
    g.beginPath()
    g.rect(
      (crop[0] * a.width) / 100,
      (crop[1] * a.height) / 100,
      (crop[2] * a.width) / 100,
      (crop[3] * a.height) / 100,
    )
    g.clip()
    g.drawImage(img, 0, 0)
    c.toBlob((b) => {
      if (b) s.upload([new File([b], 'mask.png')], true, l).catch(s.report)
    })
  }
  if (tab === 3)
    return (
      <>
        <h3>
          <MousePointerClick />
          {ui("마우스 반응")}
        </h3>
        {l.boneRig&&<><RigMotions s={s} l={l}/><RigClickRegions s={s} l={l}/><h4>{ui("기존 효과 (선택)")}</h4></>}
        <Options
          label={ui("트리거")}
          value={l.trigger}
          choices={{ off: '사용 안 함', click: '좌클릭', enter: '영역 진입', exit: '영역 이탈' }}
          set={(trigger) => edit({ trigger })}
        />
        {l.trigger !== 'off' && (
          <>
            <Options
              label={ui("동작")}
              value={l.action}
              choices={{ burst: '빛 입자 터짐', bounce: '점프', spin: '회전', flash: '깜빡임', image:'등록 이미지 표시' }}
              set={(action) => edit({ action })}
            />
            <Field
              label={ui("재실행 대기")}
              n={l.cooldown}
              max={30}
              step={0.1}
              set={(cooldown) => edit({ cooldown })}
              suffix={ui("초")}
            />
            <h4>{ui("반응 영역")}</h4>
            <Options
              label={ui("모양")}
              value={l.area}
              choices={{ rect: '사각형', circle: '타원' }}
              set={(area) => edit({ area })}
            />
            {(['hx', 'hy', 'hw', 'hh'] as const).map((n, i) => (
              <Field
                key={n}
                label={[ui("중심 X"), ui("중심 Y"), ui("너비"), ui("높이")][i]}
                min={i >= 2 ? 1 : 0}
                n={l[n] * 100}
                set={(v) => edit({ [n]: v / 100 }, l.id, n)}
                slider
              />
            ))}
          </>
        )}
        <ClickImageControl l={l} s={s}/>
        <Field
          label={ui("레이어 포인터 추적")}
          n={l.follow * 100}
          max={30}
          slider
          set={(v) => edit({ follow: v / 100 }, l.id, 'follow')}
        />
        <p>
          {ui("캔버스에서 직접 테스트하세요. 다른 창 위의 움직임도 전달될 수 있습니다. 겹치면 위쪽 반응 레이어가 우선합니다.")}
        </p>
      </>
    )
  if (tab === 2)
    return (
      <>
        <h3>
          <Activity />
          {ui("애니메이션")}
        </h3>
        {l.boneRig&&<RigMotions s={s} l={l}/>}
        <Field
          label={ui("장면 길이")}
          n={p.duration}
          min={0.5}
          max={120}
          step={0.5}
          suffix={ui("초")}
          set={(duration) => s.update({ duration })}
        />
        {a && !l.boneRig && <Parts a={a} s={s} l={l} />}
        {a && <DiveButton a={a} s={s} l={l} />}
        <BoneControls s={s} l={l} motions={false}/>
        {l.rig && (
          <>
            <h4>{ui("파트 연결")}</h4>
            <label className="row">
              {ui("부모")}
              <select
                aria-label={ui("부모")}
                value={l.rig.parent}
                onChange={(e) => s.edit({ rig: { ...l.rig!, parent: e.target.value } })}
              >
                {p.layers
                  .filter((v) => !v.rig && v.frames === 1)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </select>
            </label>
            <div className="pair">
              {(['px', 'py'] as const).map((key, i) => (
                <Field
                  key={key}
                  label={i ? ui("피벗 Y") : ui("피벗 X")}
                  n={l.rig![key] * 100}
                  suffix="%"
                  set={(v) => edit({ rig: { ...l.rig!, [key]: v / 100 } })}
                />
              ))}
            </div>
          </>
        )}
        <Motion l={l} s={s} />
        <h4>{ui('키프레임 · {count}',{count:l.keys.length})}</h4>
        <div className="chips">
          {l.keys.map((k) => (
            <button
              className={key === k.time ? 'on' : ''}
              key={k.time}
              onClick={() => {
                s.go(k.time)
                setKey(k.time)
              }}
            >
              {k.time}s
            </button>
          ))}
        </div>
        {selected ? (
          <>
            <div className="row">
              <strong>{ui('{time}초 키프레임',{time:key??0})}</strong>
              <Icon
                title={ui("키프레임 삭제")}
                i={Trash2}
                click={() => edit({ keys: l.keys.filter((k) => k.time !== key) })}
              />
            </div>
            <Transform
              v={selected}
              set={(v) =>
                edit(
                  { keys: l.keys.map((k) => (k.time === key ? { ...k, ...v } : k)) },
                  l.id,
                  'key' + key,
                )
              }
            />
            <Options
              label={ui("보간")}
              value={selected.ease}
              choices={{ linear: '선형', smooth: '부드럽게', step: '단계' }}
              set={(ease) => edit({ keys: l.keys.map((k) => (k.time === key ? { ...k, ease } : k)) })}
            />
            {l.frames > 1 && (
              <Field
                label={ui("셀")}
                max={l.frames - 1}
                n={selected.frame}
                set={(frame) =>
                  edit({ keys: l.keys.map((k) => (k.time === key ? { ...k, frame } : k)) })
                }
              />
            )}
          </>
        ) : (
          <p>
            {ui("아래 재생 막대를 원하는 위치로 옮겨 키프레임을 추가한 뒤, 여기에서 시간을 선택해 값을 바꾸세요.")}
          </p>
        )}
        {a && !l.boneRig && (
          <>
            <h4>{ui("스프라이트 시트")}</h4>
            <Field
              label={ui("프레임 수")}
              min={1}
              max={256}
              n={l.frames}
              set={(frames) => edit({ frames, columns: frames })}
            />
            <Field
              label={ui("열 수")}
              min={1}
              max={l.frames}
              n={l.columns}
              set={(columns) => edit({ columns })}
            />
            <Field label={ui("간격")} max={128} n={l.gap} set={(gap) => edit({ gap })} suffix="px" />
            <Field
              label={ui("재생 속도")}
              min={1}
              max={60}
              n={l.rate}
              set={(rate) => edit({ rate })}
              suffix="fps"
            />
            <Check text={ui("픽셀 선명하게")} value={l.pixel} set={(pixel) => edit({ pixel })} />
          </>
        )}
      </>
    )
  return (
    <>
      <h3>
        <SlidersHorizontal />
        {ui("레이어 속성")}
        <b />
        <Icon
          title={ui("레이어 복제")}
          i={Copy}
          click={() => {
            const next = { ...l, id: crypto.randomUUID(), name: (l.name + ' 복사').slice(0, 80) }
            s.update({ layers: [...p.layers, next] })
            s.select(next.id)
          }}
        />
        <Icon
          title={ui("레이어 삭제")}
          i={Trash2}
          click={() => {
            const children = p.layers.filter((v) => v.rig?.parent === l.id)
            if (children.length && !confirm(ui('연결된 파트 {count}개도 삭제할까요?',{count:children.length})))
              return
            const layers = p.layers.filter((x) => x !== l && !children.includes(x))
            s.update({ layers })
            s.select(layers.at(-1)?.id)
          }}
        />
      </h3>
      <label className="name">
        {ui("이름")}
        <input
          aria-label={ui("레이어 이름")}
          maxLength={80}
          value={l.name}
          onChange={(e) => edit({ name: e.target.value }, l.id, 'name')}
        />
      </label>
      {a && (
        <>
          <label className="row">
            {ui("에셋 분류")}
            <select
              aria-label={ui("에셋 분류")}
              value={a.category ?? ''}
              onChange={(e) =>
                s.update({
                  assets: p.assets.map((x) =>
                    x === a ? { ...x, category: e.target.value as Category } : x,
                  ),
                })
              }
            >
              <option disabled value="">
                {ui("미분류")}
              </option>
              {categories.map((c) => (
                <option key={c} value={c}>{ui(c)}</option>
              ))}
            </select>
          </label>
          <p>
            {a.width} × {a.height} ·{' '}
            {a.transparent
              ? ui("투명 픽셀 확인")
              : a.transparent === undefined
                ? ui("투명도 미검사")
                : ui("투명 배경 미확인")}{' '}
            · {a.source}
          </p>
          <Cutout a={a} s={s} l={l} />
          {!a.transparent && ['캐릭터','모브'].includes(a.category || '') &&
            <button className="outline wide" onClick={()=>s.prepareImage(a.id,a.category!, '첨부한 인물의 특징과 스타일, 비율을 유지하여 투명 배경의 독립 에셋으로 재생성해 주세요.')}>{ui("AI 투명 에셋 재생성")}</button>}
          {!l.boneRig && <Parts a={a} s={s} l={l} />}
          <DiveButton a={a} s={s} l={l} />
          <BoneControls s={s} l={l}/>
          {a.generation && (
            <details>
              <summary>{ui("생성 기록")}</summary>
              <code>{JSON.stringify(a.generation, null, 2)}</code>
            </details>
          )}
        </>
      )}
      {!a && (
        <label className="row">
          {ui("채우기")}
          <input type="color" value={l.color} onChange={(e) => edit({ color: e.target.value })} />
        </label>
      )}
      <h4>
        <Move />
        {ui("변형")}
        <b />
        <Icon
          i={RotateCcw}
          title={l.keys.length ? ui("전체 크기 초기화") : ui("변형 초기화")}
          click={() => l.keys.length ? setOverall(100) : edit({ pose: newLayer().pose, ax: 0.5, ay: 0.5 })}
        />
      </h4>
      {l.keys.length ? (
        <>
          <Field label={ui("전체 크기")} n={overall.scale*100} min={overall.min*100} max={overall.max*100} step={.1}
            suffix="%" slider set={setOverall}/>
          <p>{ui("첫 키프레임 기준 · 모든 장면 키의 크기를 같은 비율로 조절합니다. 기존 OpenBone 모션은 유지됩니다.")}</p>
          <button className="wide" onClick={() => s.setTab(2)}>
            {ui("애니메이션에서 키프레임 편집")}
          </button>
        </>
      ) : (
        <Transform
          v={l.pose}
          set={(v) => edit({ pose: { ...l.pose, ...v } }, l.id, 'pose' + Object.keys(v)[0])}
        />
      )}
      <details>
        <summary>{ui("기준점")}</summary>
        <div className="pair">
          <Field label="X" n={l.ax * 100} set={(v) => edit({ ax: v / 100 })} />
          <Field label="Y" n={l.ay * 100} set={(v) => edit({ ay: v / 100 })} />
        </div>
      </details>
      <h4>
        <Blend />
        {ui("합성")}
      </h4>
      <Options
        label={ui("혼합 모드")}
        value={l.blend}
        choices={{
          'source-over': '일반',
          screen: '스크린',
          multiply: '곱하기',
          overlay: '오버레이',
          lighter: '더하기',
        }}
        set={(blend) => edit({ blend })}
      />
      <Check text={ui("픽셀 선명하게")} value={l.pixel} set={(pixel) => edit({ pixel })} />
      <h4>
        <Activity />
        {ui("애니메이션")}
      </h4>
      <Motion l={l} s={s} />
      {a && (
        <details>
          <summary>{ui("원본 정보 및 마스크")}</summary>
          <p>
            {a.name} · {a.width} × {a.height} · {Math.ceil(a.bytes / 1024)} KB ·{' '}
            {a.alpha ? 'RGBA' : 'RGB'}
          </p>
          <label>
            {ui("출처 / 라이선스")}
            <input
              maxLength={240}
              value={a.source}
              onChange={(e) =>
                s.update(
                  { assets: p.assets.map((v) => (a === v ? { ...v, source: e.target.value } : v)) },
                  'source',
                )
              }
            />
          </label>
          <div className="mask">
            <img src={locationOf(p, a.id)} />
            <span
              style={{
                left: crop[0] + '%',
                top: crop[1] + '%',
                width: crop[2] + '%',
                height: crop[3] + '%',
              }}
            />
          </div>
          {crop.map((v, i) => (
            <Field
              key={i}
              label={[ui("왼쪽"), ui("상단"), ui("너비"), ui("높이")][i]}
              n={v}
              min={i > 1 ? 1 : 0}
              max={i > 1 ? 100 - crop[i - 2] : 99}
              slider
              set={(n) => {
                const a = crop.slice()
                a[i] = n
                if (i < 2) a[i + 2] = Math.min(100 - n, a[i + 2])
                setCrop(a)
              }}
            />
          ))}
          <button className="wide" onClick={() => derive().catch(s.report)}>
            {ui("영역만 남긴 PNG 추가")}
          </button>
        </details>
      )}
    </>
  )
}
function Fx({ s }: { s: Studio }) {
  const locale = useLocale()
  const v = s.p.effects
  const media=v.media??defaultMedia()
  const setMedia=(q:Partial<MediaSettings>)=>set({media:{...media,...q}})
  function set(q: Partial<Effects>) {
    s.update({ effects: { ...v, ...q } }, 'fx' + Object.keys(q)[0])
  }

  return (
    <>
      <h3>
        <WandSparkles />
        {ui("효과·이펙트")}
      </h3>
      <Options
        label={ui("파티클")}
        value={v.weather}
        choices={{ off: '없음', stars: '별빛', snow: '눈', rain: '비' }}
        set={(weather) => set({ weather })}
      />
      <label className="row">
        {ui("효과 색상")}
        <input type="color" value={v.tint} onChange={(e) => set({ tint: e.target.value })} />
      </label>
      {v.weather !== 'off' && (
        <>
          <Field label={ui("개수")} min={1} max={600} n={v.count} slider set={(count) => set({ count })} />
          <Field
            label={ui("속도")}
            min={0.1}
            max={4}
            step={0.1}
            n={v.speed}
            slider
            set={(speed) => set({ speed })}
          />
          <Field label={ui("강도")} n={v.strength * 100} slider set={(n) => set({ strength: n / 100 })} />
        </>
      )}
      <h4>
        <Sun />
        {ui("공간과 빛")}
      </h4>
      <Field
        label={ui("패럴랙스")}
        max={10}
        n={v.parallax * 100}
        slider
        set={(n) => set({ parallax: n / 100 })}
      />
      <Field label={ui("네온 맥동")} n={v.pulse * 100} slider set={(n) => set({ pulse: n / 100 })} />
      <Check text={ui("시스템 오디오 반응")} value={v.audio} set={(audio) => set({ audio })} />
      {v.audio && (
        <button className="wide" onClick={() => s.renderer.current?.audio(new Array(128).fill(0.6))}>
          {ui("테스트 신호 보내기")}
        </button>
      )}
      <h4>
        <Clock3 />
        {ui("시계와 문구")}
      </h4>
      <Check text={ui("시계 표시")} value={v.clock} set={(clock) => set({ clock })} />
      {v.clock&&<>
        <Options label={ui("시계 디자인")} value={v.clockStyle??'bold'} choices={localizedClockStyleLabels(locale)} set={clockStyle=>set({clockStyle})}/>
        <Options label={ui("시간 형식")} value={v.clockFormat??'24h'} choices={localizedClockFormatLabels(locale)} set={clockFormat=>set({clockFormat})}/>
        {(v.clockStyle==='analog'||v.clockStyle==='roman')&&<p>{ui("아날로그는 12시간 다이얼이며 초 표시를 선택하면 초침이 움직입니다.")}</p>}
        <Field label={ui("시계 크기")} n={(v.clockSize??.105)*100} min={3} max={25} step={.5} slider suffix="%" set={n=>set({clockSize:n/100})}/>
        <label className="row">{ui("시계 색상")}<input type="color" aria-label={ui("시계 커스텀 색상")} value={v.clockColor??v.tint} onChange={e=>set({clockColor:e.target.value})}/></label>
        <div style={{display:'flex',gap:6,flexWrap:'wrap'}} aria-label={ui("시계 색상 프리셋")}>{localizedClockColors(locale).map(([name,color])=>
         <button key={color} type="button" title={name+' '+color} aria-label={ui('시계 색상')+' '+name} aria-pressed={(v.clockColor??v.tint).toLowerCase()===color} onClick={()=>set({clockColor:color})} style={{width:26,height:26,padding:0,background:color,border:(v.clockColor??v.tint).toLowerCase()===color?'2px solid #40ffd4':'1px solid #596575',borderRadius:6}}/>
        )}</div>
        <button type="button" className="outline wide" onClick={()=>set({clockColor:undefined})}>{ui("효과 색상과 연동")}</button>
      </>}
      <input
        value={v.caption}
        placeholder={ui("화면에 표시할 문구")}
        maxLength={80}
        onChange={(e) => set({ caption: e.target.value })}
      />
      <Field label="X" n={v.cx * 100} slider set={(n) => set({ cx: n / 100 })} />
      <Field label="Y" n={v.cy * 100} slider set={(n) => set({ cy: n / 100 })} />
      <h4>{ui("미디어 위젯")}</h4>
      <Check text={ui("미디어 위젯 표시")} value={media.enabled} set={enabled=>s.update({effects:{...v,media:{...media,enabled}},properties:enabled?[...new Set([...s.p.properties,...mediaProperties])]:s.p.properties},'fxmedia')}/>
      {media.enabled&&<>
        <Options label={ui("디자인")} value={media.style} choices={localizedMediaStyleLabels(locale)} set={style=>setMedia({style})}/>
        <Field label={ui("크기")} min={18} max={80} n={media.size*100} suffix="%" slider set={n=>setMedia({size:n/100})}/>
        <Field label={ui("가로 위치")} n={media.x*100} slider set={n=>setMedia({x:n/100})}/>
        <Field label={ui("세로 위치")} n={media.y*100} slider set={n=>setMedia({y:n/100})}/>
        <label className="row">{ui("강조색")}<input type="color" value={media.color} onChange={e=>setMedia({color:e.target.value})}/></label>
        <Check text={ui("미재생 시 숨기기")} value={media.hideWhenStopped} set={hideWhenStopped=>setMedia({hideWhenStopped})}/>
        <p>{ui("편집기는 예시 제목·커버를 사용합니다. 실제 배경화면에는 Wallpaper Engine 미디어 통합으로 전달된 현재 미디어를 표시합니다. 진행률은 지원 플레이어에서만 표시합니다.")}</p>
        <button type="button" className="wide" onClick={()=>s.update({properties:[...new Set([...s.p.properties,...mediaProperties])]})}>{ui("다운로드 사용자의 미디어 설정 활성화")}</button>
      </>}
    </>
  )
}
function Export({ s }: { s: Studio }) {
  const locale = useLocale()
  const { p } = s
  const [result, show] = useState<{ dir: string; size: number; files: string[]; base: Project }>()
  const props = definitions(p,locale)
  const [wePatch,setWePatch]=useState<{base:Project;source:unknown;name:string;count:number}>()
  const [weError,setWeError]=useState('')
  return (
    <>
      <h3>
        <Download />
        {ui("설정·내보내기")}
      </h3>
      <Options
        label={ui("화면 맞춤")}
        choices={{ contain: '전체 보이기', cover: '채우기', stretch: '늘리기' }}
        value={p.fit}
        set={(fit) => s.update({ fit })}
      />
      <label className="row">
        {ui("배경색")}
        <input
          type="color"
          value={p.background}
          onChange={(e) => s.update({ background: e.target.value })}
        />
      </label>
      {p.assets.reduce((sum, a) => sum + a.width * a.height * 4, 0) > 256 * 1024 ** 2 && (
        <p>{ui("텍스처가 256 MiB를 넘습니다. 화면 크기에 맞춘 이미지를 권장합니다.")}</p>
      )}
      {p.layers.some(
        (l) =>
          l.frames > 1 &&
          l.assetId &&
          p.assets.some(
            (a) =>
              a.id === l.assetId &&
              ((a.width + l.gap) % l.columns || (a.height + l.gap) % Math.ceil(l.frames / l.columns)),
          ),
      ) && <p>{ui("시트 크기가 셀 수로 나누어지지 않습니다. 간격과 잘림을 확인하세요.")}</p>}
      <p>
        {ui('표시 레이어 {count}개 · 에셋',{count:p.layers.filter(l=>l.visible).length})}{' '}
        {(p.assets.reduce((n, a) => n + a.bytes, 0) / 1024 ** 2).toFixed(2)} MiB
      </p>
      {!p.layers.some((l) => l.visible) && <p>{ui("표시할 레이어가 없습니다. 배경색과 효과만 출력됩니다.")}</p>}
      {p.layers.some((l) => l.keys.length > 1) && p.loop && (
        <p>{ui("키프레임의 시작과 끝이 자연스럽게 이어지는지 확인하세요.")}</p>
      )}
      <button
        className="primary wide" data-agent-target="export"
        onClick={() =>
          s
            .flush()
            .then((v) => api('export', v))
            .then((r) => show({ ...r, base: p }))
            .catch(s.report)
        }
      >
        <Download />
        {ui("전용 폴더에 내보내기")}
      </button>
      {result && result.base === p && (
        <div className="result">
          <h3>
            <CheckCircle2 />
            <span data-agent-state="export-done">{ui("내보내기 완료")}</span>
          </h3>
          <p>
            {ui('{count}개 파일',{count:result.files.length})} · {Math.ceil(result.size / 1024)} KB
          </p>
          <code>{result.dir}</code>
          <button onClick={() => navigator.clipboard.writeText(result.dir).catch(s.report)}>
            {ui("경로 복사")}
          </button>
        </div>
      )}
      <p>
        {ui("전용 폴더의 index.html을 Wallpaper Editor → Create Wallpaper로 가져오세요. 가져올 파일 목록을 확인한 뒤 Apply Wallpaper로 테스트하세요.")}
      </p>
      <h4>{ui("사용자 속성")}</h4>
      <p>
        {ui("아래에서 다운로드한 배경화면 사용자가 바꿀 수 있는 항목을 골라주세요. 주 대상은 가장 앞의 리깅 캐릭터(없으면 맨 앞 일반 레이어)입니다.")}
      </p>
      <Check text={ui("배경화면 우측 상단 설정 버튼 표시")} value={p.wallpaperPanel!==false} set={wallpaperPanel=>s.update({wallpaperPanel})}/>
      <button className="wide" onClick={()=>s.update({properties:[...new Set([...p.properties,...recommendedProperties,...(p.effects.media?.enabled?mediaProperties:[])])]})}>{ui("추천 사용자 설정 일괄 활성화")}</button>
      <p>{ui('활성화된 속성 {count}개 · 내장 패널에서는 문구 입력·파일·폴더를 제외한 값이 바로 변경됩니다.',{count:p.properties.length})}</p>
      <Simulate s={s} />
      {Object.entries(props).map(([k, [ko, en, f]]) => {
        const key = k as Project['properties'][number]
        return (
          <details key={key}>
            <summary>
              {ko} · {key}
            </summary>
            <Check
              text={ui("속성 사용")}
              value={p.properties.includes(key)}
              set={(v) =>
                s.update({
                  properties: v ? [...p.properties.filter(x=>key==='wd_folder'?x!=='wd_background':key==='wd_background'?x!=='wd_folder':true), key] : p.properties.filter((x) => x !== key),
                })
              }
            />
            <code>
              {en} · {JSON.stringify(f)}
            </code>
          </details>
        )
      })}
      <h4>{ui("Wallpaper Engine 앱의 설정 옵션 등록")}</h4>
      <p>{ui("위 배경화면 파일을 전용 폴더로 내보내고 Wallpaper Engine에서 index.html을 가져오세요. 편집 → 탐색기에서 열기, 편집기 저장 후 완전히 종료하세요. 원본 project.json을 백업하고 아래에서 선택하면 속성만 추가한 새 사본을 만들어 줍니다. 기존 창작마당 ID·등급·미리보기·기존 속성은 그대로 보존합니다.")}</p>
      <label>{ui("Wallpaper Engine project.json 선택")}
        <input type="file" accept=".json,application/json" aria-label={ui("Wallpaper Engine project.json 선택")} onChange={async e=>{
          setWePatch(undefined);setWeError('');const file=e.target.files?.[0];e.target.value='';if(!file)return
          try{
            if(file.name!=='project.json'||file.size>1024*1024)throw Error('1 MiB 이하의 project.json 원본을 선택하세요.')
            const source=JSON.parse((await file.text()).replace(/^﻿/,''))
            const patched=patchWeProject(source,p)
            setWePatch({base:p,source:patched,name:String(patched.title??'웹 배경화면'),count:p.properties.length})
          }catch(err){setWeError(err instanceof Error?err.message:'프로젝트 JSON을 읽을 수 없습니다.')}
        }}/>
      </label>
      {weError&&<p className="warn">{ui(weError)}</p>}
      {wePatch&&wePatch.base===p&&<div className="result"><p>{wePatch.name} · 선택 속성 {wePatch.count}개 검토 완료. 기존 키는 유지하고 없는 키만 추가합니다.</p><button className="primary wide" onClick={()=>download(wePatch.source,'project.json')}>{ui("속성 추가된 project.json 사본 다운로드")}</button><p>{ui("원본을 백업한 뒤 닫힌 Wallpaper Engine 프로젝트 폴더에서 교체하고 다시 여세요. 백업·안내 파일은 게시 폴더 밖에 두세요.")}</p></div>}
      <button className="wide" onClick={() => download(propertyGuide(p), 'property-guide.json')}>
        {ui("한·영 속성 안내 저장")}
      </button>
      <p>
        {ui("권리와 연령 등급, 장르 한 개를 확인하세요. 게시와 업데이트는 공식 에디터의 Workshop 메뉴에서만 진행하세요.")}
      </p>
    </>
  )
}
export function Inspector({ s }: { s: Studio }) {
  const l = s.layer
  if(s.tab===3)return <><PointerTracking s={s} l={l}/>{l?(l.locked?<button onClick={()=>s.edit({locked:false})}><Lock/>{ui("잠금 해제")}</button>:<LayerEditor key={l.id} l={l} s={s}/>):null}</>
  return s.tab === 5 ? (
    <Export s={s} />
  ) : s.tab === 4 ? (
    <Fx s={s} />
  ) : !l ? (
    <p>{ui("이미지를 가져오거나 레이어를 선택하세요.")}</p>
  ) : l.locked ? (
    <button onClick={() => s.edit({ locked: false })}>
      <Lock />
      {ui("잠금 해제")}
    </button>
  ) : (
    <LayerEditor key={l.id} l={l} s={s} />
  )
}
