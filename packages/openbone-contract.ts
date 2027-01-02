// Deliberately limited native OpenBone 0.6 document subset. Never load arbitrary upstream
// documents, code, paths or URLs. The host owns every content-hash image resolver.
import { validate, type OpenBoneDocument } from '@openbone/core'
import { z } from 'zod'
import {HALF_OCCLUSION_MAX_SOURCES,halfOcclusionReferencesValid} from './half-occlusion.ts'
import {AUTO_BLINK_ID,AUTO_BLINK_LAYER,AUTO_BLINK_STATE,eyeTrackIds,isBlinkTrack,mainRigLayer} from './auto-blink'
export const OPENBONE_VERSION = '0.6.0' as const
export const RIG_MAX_DIMENSION = 4096
export const RIG_MAX_TEXTURE_DIMENSION = 8192
export const RIG_MAX_PIXELS = 24_000_000
export const RIG_MAX_TEXTURE_PIXELS = RIG_MAX_PIXELS*4
import {RIG_MAX_PARTS,RIG_MAX_BONES,RIG_MAX_IMAGES,RIG_MAX_EYE_MASKS,RIG_MAX_NATIVE_SLOTS,RIG_MAX_NATIVE_BONES,RIG_MAX_DEFORM_CLIP,RIG_MAX_DEFORM_TOTAL} from './rig-limits.ts'
export {RIG_MAX_PARTS} from './rig-limits.ts'
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).refine(s => !['__proto__','prototype','constructor'].includes(s))
const name = z.string().min(1).max(100)
const hash = z.string().regex(/^[0-9a-f]{64}\.png$/)
const num = z.number().finite().min(-32768).max(32768)
const dim = z.number().int().min(1).max(RIG_MAX_DIMENSION)
const scale = z.number().finite().min(.01).max(4)
const unit = z.number().finite().min(0).max(1)
const color = z.string().regex(/^#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?$/)
const none = z.array(z.never()).max(0)
const vec = z.array(num).min(6).max(2048).refine(a=>a.length%2===0)
const bone = z.strictObject({id:identifier,name,parent:identifier.nullable(),x:num,y:num,length:z.number().min(0).max(8192),rotation:num,scaleX:scale,scaleY:scale,shearX:num,shearY:num,inherit:z.enum(['normal','onlyTranslation','noRotation','noScale']),color:color.optional()})
const slot = z.strictObject({id:identifier,name,bone:identifier,color,attachment:name.nullable(),blend:z.enum(['normal','additive','multiply','screen']),dark:color.optional()})
const region = z.strictObject({type:z.literal('region'),name,image:identifier,x:num,y:num,rotation:num,scaleX:scale,scaleY:scale,skewX:num.optional(),skewY:num.optional(),width:dim,height:dim,color})
const mesh = z.strictObject({type:z.literal('mesh'),name,image:identifier,vertices:vec,uvs:z.array(unit).min(6).max(2048),triangles:z.array(z.number().int().min(0).max(1023)).min(3).max(6144),hull:z.number().int().min(3).max(1024),weights:z.array(z.array(z.strictObject({bone:identifier,x:num,y:num,weight:unit})).min(1).max(4)).max(1024).optional(),color})
const bound = z.strictObject({type:z.literal('boundingBox'),name,vertices:vec})
const clipping=z.strictObject({type:z.literal('clipping'),name,vertices:z.array(num).min(6).max(128).refine(a=>a.length%2===0),end:identifier,inverse:z.literal(false).optional()})
const attachment = z.discriminatedUnion('type',[region,mesh,bound,clipping])
const skin = z.strictObject({id:identifier,name,attachments:z.record(identifier,z.record(identifier,attachment))})
const bezier = z.tuple([unit,num,unit,num])
const curve = z.union([z.enum(['linear','stepped']),bezier])
const key = z.strictObject({time:z.number().min(0).max(12),value:num,curve:curve.optional()})
const boneTimeline = z.strictObject({target:z.literal('bone'),id:identifier,property:z.enum(['x','y','rotation','scaleX','scaleY']),keys:z.array(key).min(1).max(128)})
const slotTimeline=z.strictObject({target:z.literal('slot'),id:identifier,property:z.literal('attachment'),keys:z.array(z.strictObject({time:z.number().min(0).max(12),value:identifier.nullable(),curve:z.literal('stepped')})).min(1).max(128)})
const deformTimeline=z.strictObject({target:z.literal('deform'),id:identifier,attachment:identifier,property:z.literal('offsets'),keys:z.array(z.strictObject({time:z.number().min(0).max(12),value:vec,curve:curve})).min(1).max(65)})
const orderTimeline=z.strictObject({target:z.literal('drawOrder'),id:z.literal('skeleton'),property:z.literal('order'),keys:z.array(z.strictObject({time:z.number().min(0).max(12),value:z.array(identifier).min(1).max(RIG_MAX_NATIVE_SLOTS),curve:z.literal('stepped')})).min(1).max(128)})
const timeline=z.discriminatedUnion('target',[boneTimeline,slotTimeline,deformTimeline,orderTimeline])
const animation = z.strictObject({id:identifier,name,duration:z.number().min(.1).max(12),events:none,timelines:z.array(timeline).max(256)})
const input = z.strictObject({id:identifier,name,type:z.enum(['bool','trigger']),default:z.boolean()})
const state = z.strictObject({id:identifier,name,type:z.literal('animation'),animation:identifier,loop:z.boolean(),speed:z.number().min(.1).max(2),x:num,y:num,onComplete:identifier.nullable().optional()})
const transition = z.strictObject({id:identifier,from:identifier,to:identifier,conditions:z.array(z.strictObject({input:identifier,op:z.literal('=='),value:z.boolean()})).max(1),duration:z.number().min(0).max(.5),curve:curve.optional(),exitTime:z.number().min(0).max(1).nullable()})
const machine = z.strictObject({id:identifier,name,inputs:z.array(input).min(2).max(10),bindings:none,layers:z.array(z.strictObject({id:identifier,name,entry:identifier,states:z.array(state).min(1).max(12),transitions:z.array(transition).max(32),blend:z.literal('add').optional()})).min(1).max(2),listeners:z.array(z.strictObject({id:identifier,name,slot:identifier,event:z.enum(['enter','exit','click']),actions:z.array(z.discriminatedUnion('type',[z.strictObject({type:z.literal('setInput'),input:identifier,value:z.boolean()}),z.strictObject({type:z.literal('fireTrigger'),input:identifier})])).length(1)})).max(3),scripts:none})
const documentSchema = z.strictObject({
  format:z.literal('openbone'),version:z.literal(1),name,width:dim,height:dim,originX:num,originY:num,background:z.null(),fps:z.literal(30),textureFilter:z.enum(['linear','nearest']).optional(),
  images:z.array(z.strictObject({id:identifier,name,src:hash,width:z.int().min(1).max(RIG_MAX_TEXTURE_DIMENSION),height:z.int().min(1).max(RIG_MAX_TEXTURE_DIMENSION)})).min(1).max(RIG_MAX_IMAGES),
  skeleton:z.strictObject({bones:z.array(bone).min(2).max(RIG_MAX_NATIVE_BONES),slots:z.array(slot).min(1).max(RIG_MAX_NATIVE_SLOTS),skins:z.array(skin).length(1),ik:none,transform:none,path:none,physics:none}),
  events:none,animations:z.array(animation).min(1).max(13),stateMachines:z.array(machine).length(1),scripts:none,
  // Wallpaperdive-specific data only: native slot IDs, no scripts or URLs.
  wdHalfOcclusion:z.array(z.strictObject({target:identifier,sources:z.array(identifier).min(1).max(HALF_OCCLUSION_MAX_SOURCES)})).max(RIG_MAX_PARTS).optional()
})
const unique = (list:readonly {id:string}[]) => new Set(list.map(o=>o.id)).size===list.length
const eyeMaskId=(id:string)=>id.startsWith('wd_eye_mask_')&&!id.startsWith('wd_eye_mask_bone_')
const eyeMaskBoneId=(id:string)=>id.startsWith('wd_eye_mask_bone_')
// A native clip starts after its own slot and ends inclusively. Accept only a
// simple bounded polygon, adjacent to exactly one original eye slot. This
// prevents masks accidentally clipping hair, face, or the rest of the model.
function simpleClip(v:number[]){
 const n=v.length/2,eps=1e-7,cross=(a:number,b:number,c:number)=>(v[b*2]-v[a*2])*(v[c*2+1]-v[a*2+1])-(v[b*2+1]-v[a*2+1])*(v[c*2]-v[a*2])
 const on=(a:number,b:number,c:number)=>Math.abs(cross(a,b,c))<eps&&v[c*2]>=Math.min(v[a*2],v[b*2])-eps&&v[c*2]<=Math.max(v[a*2],v[b*2])+eps&&v[c*2+1]>=Math.min(v[a*2+1],v[b*2+1])-eps&&v[c*2+1]<=Math.max(v[a*2+1],v[b*2+1])+eps
 let area=0
 for(let i=0;i<n;i++){const j=(i+1)%n;if(Math.hypot(v[i*2]-v[j*2],v[i*2+1]-v[j*2+1])<eps)return false;area+=v[i*2]*v[j*2+1]-v[j*2]*v[i*2+1]
  for(let k=i+2;k<n;k++){if(i===0&&k===n-1)continue;const l=(k+1)%n,a=cross(i,j,k),b=cross(i,j,l),c=cross(k,l,i),d=cross(k,l,j);if(a*b<-eps&&c*d<-eps||on(i,j,k)||on(i,j,l)||on(k,l,i)||on(k,l,j))return false}
 }return Math.abs(area)>1e-4
}
/** Parse, budget, and check all references; throws instead of sanitizing an invalid rig silently. */
export function validateRigDocument(document:unknown,assetIds:readonly string[]):OpenBoneDocument {
  const d=documentSchema.parse(document)
  if(d.width*d.height>12_000_000 || d.images.some(a=>a.width*a.height>40_000_000)||d.images.reduce((s,a)=>s+a.width*a.height,0)>RIG_MAX_TEXTURE_PIXELS ||
      d.originX<0||d.originX>d.width||d.originY<0||d.originY>d.height) throw Error('리깅 이미지 크기 제한')
  const assets=new Set(assetIds), images=new Set(d.images.map(a=>a.id)), bones=new Set(d.skeleton.bones.map(b=>b.id)), slots=new Set(d.skeleton.slots.map(s=>s.id))
  if(!unique(d.images)||!unique(d.skeleton.bones)||!unique(d.skeleton.slots)||!unique(d.animations)||d.images.some(a=>!assets.has(a.src))) throw Error('리깅 ID/이미지 참조 오류')
  const allIds=[...d.images,...d.skeleton.bones,...d.skeleton.slots,...d.animations,...d.stateMachines,...d.skeleton.skins]
  if(!unique(allIds)||d.skeleton.bones.filter(b=>b.parent===null).length!==1||d.skeleton.bones.some(b=>b.parent===b.id)) throw Error('리깅 ID/계층 오류')
  const skin=d.skeleton.skins[0]
  let vertices=0,triangles=0,variants=0,deformTotal=0
  const masks=new Map<string,string>(),maskBones=new Set(d.skeleton.bones.filter(b=>eyeMaskBoneId(b.id)).map(b=>b.id))
  if(maskBones.size>RIG_MAX_EYE_MASKS||d.skeleton.bones.length-maskBones.size>RIG_MAX_BONES||d.skeleton.bones.some(b=>maskBones.has(b.id)?!b.parent||maskBones.has(b.parent):!!b.parent&&maskBones.has(b.parent)))throw Error('눈 마스크 뼈대 범위 오류')
  for(const [sid,atts] of Object.entries(skin.attachments)){
    if(!slots.has(sid)||Object.keys(atts).length<1||Object.keys(atts).length>5)throw Error('리깅 슬롯 연결 오류')
    variants+=Object.keys(atts).length-1
    const setup=atts[d.skeleton.slots.find(s=>s.id===sid)!.attachment??'']
    for(const [key,a] of Object.entries(atts)){
      if(setup&&a!==setup){
        if(a.type==='boundingBox'||setup.type==='boundingBox'||a.type==='clipping'||setup.type==='clipping'||a.type!==setup.type)throw Error('파츠 교체 기하 형식 오류')
        const {name:_,image:__,...geometry}=a,{name:___,image:____,...original}=setup
        if(JSON.stringify(geometry)!==JSON.stringify(original))throw Error('파츠 교체는 승인된 원본 기하를 유지해야 합니다')
        const ia=d.images.find(i=>i.id===a.image),ib=d.images.find(i=>i.id===setup.image)
        if(!ia||!ib||ia.width!==ib.width||ia.height!==ib.height)throw Error('파츠 교체 해상도 오류')
      }
      if(a.name!==key) throw Error('리깅 attachment 이름 오류')
      if(a.type==='boundingBox')throw Error('리깅 입력 영역은 호스트에서 처리합니다')
      const s=d.skeleton.slots.find(s=>s.id===sid)!
      if(a.type==='clipping'){
        const end=d.skeleton.slots.find(v=>v.id===a.end)
        if(!eyeMaskId(sid)||!maskBones.has(s.bone)||Object.keys(atts).length!==1||s.attachment!==null||!end||eyeMaskId(end.id)||!/^eye(?: |$)/.test(end.name)||!simpleClip(a.vertices)||masks.has(sid)||[...masks.values()].includes(end.id))throw Error('눈 클리핑 마스크 형상/대상 오류')
        masks.set(sid,end.id);continue
      }
      if(eyeMaskId(sid)||maskBones.has(s.bone))throw Error('내부 눈 마스크는 실제 이미지 슬롯을 대체할 수 없습니다')
      if(!images.has(a.image))throw Error('리깅 이미지 누락')
      if(a.type==='mesh'){
        const n=a.vertices.length/2
        vertices+=n;triangles+=a.triangles.length/3
        if(a.uvs.length!==a.vertices.length||a.triangles.length%3||a.hull>n||a.triangles.some(v=>v>=n)||
          a.weights&&(a.weights.length!==n||a.weights.some(ws=>Math.abs(ws.reduce((s,w)=>s+w.weight,0)-1)>1e-4||ws.some(w=>!bones.has(w.bone))||new Set(ws.map(w=>w.bone)).size!==ws.length)))throw Error('메쉬 가중치/인덱스 오류')
      }
    }
  }
  const orderedMasks=(order:string[])=>[...masks].every(([m,end])=>order.indexOf(m)>=0&&order[order.indexOf(m)+1]===end)
  if(masks.size>RIG_MAX_EYE_MASKS||d.skeleton.slots.length-masks.size>RIG_MAX_PARTS||d.skeleton.slots.some(s=>eyeMaskId(s.id)!==masks.has(s.id))||!orderedMasks(d.skeleton.slots.map(s=>s.id))||[...maskBones].some(b=>!d.skeleton.slots.some(s=>s.bone===b&&masks.has(s.id))))throw Error('눈 클리핑 마스크 순서/예산 오류')
  const filters=d.wdHalfOcclusion??[]
  if(new Set(filters.map(v=>v.target)).size!==filters.length||filters.some(v=>!slots.has(v.target)||masks.has(v.target)||v.sources.some(id=>!slots.has(id)||masks.has(id)))||!halfOcclusionReferencesValid(d.skeleton.slots.map(s=>({id:s.id,halfOccludedBy:filters.find(v=>v.target===s.id)?.sources}))))throw Error('반만 가려짐 슬롯 참조 오류')
  if(variants>16||vertices>12000||triangles>20000||d.skeleton.slots.some(s=>!bones.has(s.bone)||(!masks.has(s.id)&&(!s.attachment||!skin.attachments[s.id]?.[s.attachment]))||(masks.has(s.id)&&s.attachment!==null)))throw Error('리깅 예산/슬롯 오류')
  for(const a of d.animations){
    const seen=new Set<string>();let deformClip=0
    for(const t of a.timelines){
      const k=t.target+':'+t.id+':'+t.property+(t.target==='deform'?':'+t.attachment:'')
      if(seen.has(k)||t.keys.some((k,i)=>k.time>a.duration||(i>0&&k.time<=t.keys[i-1].time)))throw Error('애니메이션 타임라인 오류')
      seen.add(k)
      if(t.target==='bone'&&(!bones.has(t.id)||t.keys.some(k=>(t.property==='scaleX'||t.property==='scaleY')&&(k.value<.01||k.value>4))))throw Error('뼈대 타임라인 오류')
      if(t.target==='slot'&&(!slots.has(t.id)||t.keys.some(k=>k.value!==null&&!skin.attachments[t.id]?.[k.value])))throw Error('파츠 교체 타임라인 오류')
      if(t.target==='deform'){const a=skin.attachments[t.id]?.[t.attachment];if(!a||a.type!=='mesh'||t.keys.some(k=>k.value.length!==a.vertices.length||k.value.some(v=>Math.abs(v)>Math.max(d.width,d.height)*2)))throw Error('메쉬 변형 정점 수/범위 오류');deformClip+=t.keys.reduce((sum,k)=>sum+k.value.length,0)}
      if(t.target==='drawOrder'&&t.keys.some(k=>k.value.length!==slots.size||new Set(k.value).size!==slots.size||k.value.some(s=>!slots.has(s))||!orderedMasks(k.value)))throw Error('가림 순서 타임라인 오류')
    }
    if(deformClip>RIG_MAX_DEFORM_CLIP)throw Error('클립 메쉬 변형 예산 초과');deformTotal+=deformClip
  }
  if(deformTotal>RIG_MAX_DEFORM_TOTAL)throw Error('전체 메쉬 변형 예산 초과')
  const sm=d.stateMachines[0]
  if(sm.name!=='Character'||!unique(sm.inputs)||sm.inputs.find(i=>i.name==='hovered')?.type!=='bool'||sm.inputs.find(i=>i.name==='interact')?.type!=='trigger')throw Error('상태 머신 입력 오류')
  if(!unique(sm.listeners)||sm.listeners.some(l=>!slots.has(l.slot)||l.actions.some(a=>!sm.inputs.some(i=>i.id===a.input&&i.type===(a.type==='setInput'?'bool':'trigger')))))throw Error('상태 머신 리스너 오류')
  const animIds=new Set(d.animations.map(a=>a.id))
  for(const l of sm.layers){
    const ids=new Set(l.states.map(s=>s.id))
    if(!unique(l.states)||!unique(l.transitions)||!ids.has(l.entry)||l.states.some(s=>!animIds.has(s.animation)||(s.onComplete&&!ids.has(s.onComplete)))||
      l.transitions.some(t=>!ids.has(t.from)||!ids.has(t.to)||t.conditions.some(c=>!sm.inputs.some(i=>i.id===c.input))))throw Error('상태 머신 연결 오류')
    if(l.states.some(s=>s.onComplete===s.id)||l.transitions.some(t=>t.from===t.to))throw Error('상태 머신 순환 전이 오류')
  }
  const blink=d.animations.find(a=>a.id===AUTO_BLINK_ID)
  const blinkLayer=sm.layers.find(l=>l.id===AUTO_BLINK_LAYER)
  if(blink||blinkLayer){
    const ids=eyeTrackIds(d as OpenBoneDocument)
    if(!blink||!blinkLayer||sm.layers.length!==2||sm.layers[0]!==blinkLayer||blink.name!=='AutoBlink'||blinkLayer.name!=='AutoBlink'||blinkLayer.entry!==AUTO_BLINK_STATE||blinkLayer.blend||blinkLayer.transitions.length||blinkLayer.states.length!==1||
       blinkLayer.states[0].id!==AUTO_BLINK_STATE||blinkLayer.states[0].name!=='Idle'||blinkLayer.states[0].animation!==AUTO_BLINK_ID||!blinkLayer.states[0].loop||blinkLayer.states[0].speed!==1||blinkLayer.states[0].onComplete||blink.timelines.some(t=>!isBlinkTrack(t as OpenBoneDocument['animations'][number]['timelines'][number],ids))||
       sm.layers.slice(1).some(l=>l.states.some(s=>s.animation===AUTO_BLINK_ID)))throw Error('독립 눈 깜빡임 레이어 오류')
  }else if(d.animations.length>12)throw Error('사용자 애니메이션 한도')
  const extras=d.animations.filter(a=>a.id.startsWith('wd_action_'))
  if(extras.length>8||new Set(d.animations.map(a=>a.name.toLowerCase())).size!==d.animations.length)throw Error('사용자 애니메이션 한도')
  if(extras.length||sm.inputs.length>2){
    if(sm.layers.length!==(blink?2:1)||sm.inputs.length!==extras.length+2)throw Error('사용자 애니메이션 상태 수 오류')
    const l=mainRigLayer(d as OpenBoneDocument),builtin=['Idle','Hover','React','Recover']
    if(l.states.length!==extras.length+4||builtin.some(n=>!l.states.some(s=>s.name===n)))throw Error('기본 상태 누락')
    const recovery=l.states.find(s=>s.name==='Recover')!
    for(const a of extras){
      const tag='wd_clip_'+a.id,input=sm.inputs.find(i=>i.name===tag&&i.type==='trigger')
      const st=l.states.find(s=>s.name===tag&&s.animation===a.id&&!s.loop&&s.onComplete===recovery.id)
      if(!input||!st||a.name.length>80||builtin.includes(a.name))throw Error('사용자 애니메이션 전이 오류')
      const entering=l.transitions.filter(t=>t.to===st.id)
      if(entering.length!==2||['Idle','Hover'].some(n=>!entering.some(t=>t.from===l.states.find(s=>s.name===n)?.id&&t.conditions.length===1&&t.conditions[0].input===input.id&&t.conditions[0].value&&t.exitTime===null)))throw Error('사용자 클릭 전이 오류')
      if(l.transitions.some(t=>t.from===st.id||t.conditions.some(c=>c.input===input.id)&&t.to!==st.id)||sm.listeners.some(v=>v.actions.some(act=>act.input===input.id)))throw Error('사용자 클릭 트리거 연결 오류')
    }
  }
  const parsed=d as OpenBoneDocument
  const errors=validate(parsed).filter(i=>i.level==='error')
  if(errors.length)throw Error('OpenBone 검증 실패: '+errors.slice(0,3).map(i=>i.message).join('; '))
  return parsed
}
