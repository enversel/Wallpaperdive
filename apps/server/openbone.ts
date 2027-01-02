// All operations execute in-process against approved, content-addressed PNGs only.
// Upstream MCP/CLI raw filesystem tools are deliberately never exposed to the model.
import { createHash } from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import sharp from 'sharp'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { createDocument, DocumentStore, planAutoRig, applyAutoRig, traceMesh, validate, type OpenBoneDocument, type AutoRigPlan, type PartMask, type TracedMesh } from '@openbone/core'
import { OpenBoneInstance } from '@openbone/runtime'
import { HalfOcclusionCanvasRenderer,rigHalfOcclusion } from '../../packages/half-occlusion-renderer.ts'
import {HALF_OCCLUSION_MAX_SOURCES,halfOcclusionReferencesValid} from '../../packages/half-occlusion.ts'
import { ProjectSession, exportFile } from '@openbone/mcp'
import { z } from 'zod'
import {legGuideSchema} from '../../packages/decomposition.ts'
import {validateLegGuide,legKneeId,legAnkleId} from '../../packages/leg-guide.ts'
import { validateRigDocument, OPENBONE_VERSION, RIG_MAX_DIMENSION, RIG_MAX_PARTS, RIG_MAX_PIXELS } from '../../packages/openbone-contract'
export { validateRigDocument } from '../../packages/openbone-contract'

const normalPoint=z.tuple([z.number().min(0).max(1),z.number().min(0).max(1)])
const dim=z.int().min(1).max(RIG_MAX_DIMENSION)
const partSchema=z.object({
  id:z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),name:z.string().min(1).max(100),role:z.enum(['base','hair','front_hair','back_hair','face','eye','brow','mouth','neck','chest','torso','sleeve','upper_arm','forearm','hand','hips','skirt','leg','thigh','shin','foot','boot','tail','accessory','cloth','foreground','other']),side:z.enum(['left','right','center']),
  parentId:z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).nullable(),zOrder:z.number().int().min(-1).max(100),pivot:normalPoint,joint:normalPoint.optional(),legGuide:legGuideSchema.optional(),halfOccludedBy:z.array(z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)).max(HALF_OCCLUSION_MAX_SOURCES).optional(),
  box:z.strictObject({x:z.int().min(0).max(RIG_MAX_DIMENSION),y:z.int().min(0).max(RIG_MAX_DIMENSION),width:dim,height:dim}),
  asset:z.object({id:z.string().regex(/^[a-f0-9]{64}\.png$/),width:dim,height:dim}),
  png:z.custom<Buffer>(v=>Buffer.isBuffer(v)&&v.length>0&&v.length<=32*1024*1024)
})
export const rigMotion=z.strictObject({
  idleDuration:z.number().min(4).max(8).optional(),
  sway:z.number().min(0).max(1).optional(),
  blink:z.boolean().optional(),
  reaction:z.boolean().optional()
})
export type RigMotion=z.infer<typeof rigMotion>
export type RigPartInput=z.input<typeof partSchema>
export interface CreateRigInput {width:number;height:number;name?:string;parts:RigPartInput[];motion?:RigMotion;pixel?:boolean}
export interface RigManifest {
  engineVersion:typeof OPENBONE_VERSION
  stateMachine:'Character'
  stats:{bones:number;slots:number;vertices:number;triangles:number;weightedMeshes:number}
  warnings:string[]
  roles:{part:string;role:string;slot:string;bone:string}[]
  clips:string[]
  meshAudit:{part:string;mode:'region'|'traced'|'grid';reason?:'rig-mesh-no-trace'|'rig-mesh-alpha-loss';alphaPixels:number}[]
}
function hashPng(b:Buffer){return createHash('sha256').update(b).digest('hex')+'.png'}
const flex=new Set(['hair','front_hair','back_hair','tail','skirt','cloth','sleeve'])
const roleName=(p:RigPartInput)=>p.role.replaceAll('_',' ')+(p.side==='center'?'':' '+p.side)
const hasEye=(role:string)=>role==='eye'
function graphOrder<T extends {id:string;parentId:string|null}>(parts:T[]){
 const by=new Map(parts.map(p=>[p.id,p]))
 if(by.size!==parts.length)throw Error('중복 파츠')
 const result:T[]=[], done=new Set<string>(), visiting=new Set<string>()
 function visit(p:T){
  if(done.has(p.id))return
  if(visiting.has(p.id))throw Error('파츠 계층 순환')
  visiting.add(p.id)
  if(p.parentId!==null){
   const parent=by.get(p.parentId)
   if(parent)visit(parent)
   else if(p.parentId!=='base')throw Error('부모 파츠 누락')
  }
  visiting.delete(p.id);done.add(p.id);result.push(p)
 }
 for(const p of parts)visit(p)
 return result
}

// Upstream trace may discard tiny detached pixels or simplify an outline inward.
 // Verify triangle coverage at original resolution and fall back to native grid mesh
 // whenever any source-visible pixel would be lost.
export function coversAlpha(mesh:Pick<TracedMesh,'uvs'|'triangles'>,alpha:Uint8Array,w:number,h:number){
 const surface=createCanvas(w,h),ctx=surface.getContext('2d')
 ctx.fillStyle='#ffffff';ctx.beginPath()
 for(let i=0;i<mesh.triangles.length;i+=3){
  const pts=mesh.triangles.slice(i,i+3).map(k=>[mesh.uvs[2*k]*w,mesh.uvs[2*k+1]*h])
  const [a,b,c]=pts
  if((b[0]-a[0])*(c[1]-a[1])<(b[1]-a[1])*(c[0]-a[0]))pts.reverse()
  ctx.moveTo(pts[0][0],pts[0][1]);ctx.lineTo(pts[1][0],pts[1][1]);ctx.lineTo(pts[2][0],pts[2][1]);ctx.closePath()
 }
 ctx.fill()
 const coverage=ctx.getImageData(0,0,w,h).data
 return alpha.every((a,i)=>a===0||coverage[4*i+3]>=254)
}
/** Uses actual OpenBone AutoRig dry plan, overrides measured pivots with user-approved part
 * geometry, applies native ops, then traces/weights flex meshes. No generated scripts. */
export async function createRig(input:CreateRigInput):Promise<{document:OpenBoneDocument;manifest:RigManifest;preview:Buffer}>{
 const {width,height,name,parts:raw,motion,pixel}=z.strictObject({width:dim,height:dim,name:z.string().min(1).max(100).optional(),parts:z.array(partSchema).min(1).max(RIG_MAX_PARTS),motion:rigMotion.optional(),pixel:z.boolean().optional()}).parse(input)
 if(width*height>12_000_000||raw.reduce((n,p)=>n+p.box.width*p.box.height,0)>RIG_MAX_PIXELS||raw.reduce((n,p)=>n+p.png.length,0)>64*1024*1024)throw Error('리깅 이미지 예산 초과')
 if(!halfOcclusionReferencesValid(raw))throw Error('반만 가려짐 파츠 참조 오류')
 const guides=new Map(raw.filter(p=>p.legGuide).map(p=>[p.id,validateLegGuide(p.legGuide!,p,raw,width,height)]))
 const footOwner=new Map<string,typeof raw[number]>()
 for(const p of raw.filter(p=>p.legGuide?.footPart)){if(footOwner.has(p.legGuide!.footPart!))throw Error('발 파츠 중복 연결');footOwner.set(p.legGuide!.footPart!,p)}
 const parts=raw.map(p=>{const owner=footOwner.get(p.id);return owner?{...p,parentId:owner.id,pivot:owner.legGuide!.ankle,joint:owner.legGuide!.ankle}:p.legGuide?{...p,pivot:p.legGuide.hip,joint:p.legGuide.hip}:p}).sort((a,b)=>a.zOrder-b.zOrder||a.id.localeCompare(b.id))
 const ordered=graphOrder(parts)
 // A torso/head/hip attached to a moving arm or tail can disappear from the
 // body during a pose change. Reject that new rig without invalidating old
 // saved projects or the original image; the semantic plan can be corrected.
 const central=new Set(['neck','chest','torso','hips','face'])
 const limb=new Set(['sleeve','upper_arm','forearm','hand','leg','thigh','shin','foot','boot','tail'])
 const partById=new Map(parts.map(p=>[p.id,p]))
 for(const part of parts){
  let parent=part.parentId?partById.get(part.parentId):undefined
  while(parent){
   if(central.has(part.role)&&(limb.has(parent.role)||!!parent.legGuide))throw Error(part.name+': 중심 부위의 부모를 팔·다리·꼬리가 아닌 몸통/중심 부위로 수정하세요.')
   parent=parent.parentId?partById.get(parent.parentId):undefined
  }
 }
 const store=new DocumentStore(createDocument(name??'Character',{width,height,originX:width/2,originY:height/2,fps:30,textureFilter:pixel?'nearest':'linear',background:null}))
 const root=store.doc.skeleton.bones[0].id
 const by=new Map<string,{p:RigPartInput;slot:string;image:string;attachment:string;alpha:Uint8Array}>()
 const masks=new Map<string,PartMask>()
 const pngs=new Map<string,Buffer>()
 const warnings:string[]=[],meshAudit:RigManifest['meshAudit']=[]
 for(let i=0;i<parts.length;i++){
  const p=parts[i],b=p.box
  if(b.x+b.width>width||b.y+b.height>height||p.asset.width!==b.width||p.asset.height!==b.height||hashPng(p.png)!==p.asset.id)throw Error('파츠 크기/해시 불일치')
  const meta=await sharp(p.png,{limitInputPixels:12_000_000}).metadata()
  if(meta.format!=='png'||meta.width!==b.width||meta.height!==b.height||(meta.pages??1)!==1)throw Error('PNG 파츠 형식 오류')
  const rgba=await sharp(p.png,{limitInputPixels:12_000_000}).toColourspace('srgb').ensureAlpha().raw().toBuffer()
  const alpha=new Uint8Array(b.width*b.height)
  let alphaPixels=0
  for(let k=0;k<alpha.length;k++){alpha[k]=rgba[4*k+3];if(alpha[k])alphaPixels++}
  if(!alpha.some(v=>v>0))throw Error('빈 파츠는 리깅할 수 없습니다')
  const slot='slot_part_'+i,image='img_part_'+i,attachment='part_'+i
  pngs.set(p.asset.id,p.png)
  masks.set(image,{width:b.width,height:b.height,alpha})
  by.set(p.id,{p,slot,image,attachment,alpha})
  store.apply('addImage',{id:image,name:p.name,src:p.asset.id,width:b.width,height:b.height})
  store.apply('addSlot',{id:slot,name:roleName(p)+' '+i,bone:root})
  const placement={x:b.x+b.width/2-width/2,y:height/2-b.y-b.height/2,width:b.width,height:b.height}
  // Use native traced geometry for the parts that need deformation, otherwise an exact quad.
  const traced=!p.legGuide&&flex.has(p.role)?traceMesh(alpha,b.width,b.height,placement,{threshold:0,padding:2,maxHull:48,interior:Math.max(4,Math.floor(Math.min(b.width,b.height)/5),Math.ceil(Math.max(b.width,b.height)/20))}):null
  if(traced&&coversAlpha(traced,alpha,b.width,b.height)){
   meshAudit.push({part:p.id,mode:'traced',alphaPixels})
   store.apply('addMesh',{slot,name:attachment,image,...traced,activate:true})
  }else if(p.legGuide){
   meshAudit.push({part:p.id,mode:'grid',alphaPixels})
   store.apply('addMesh',{slot,name:attachment,image,...placement,cols:10,rows:16,activate:true})
  }else if(flex.has(p.role)){
   meshAudit.push({part:p.id,mode:'grid',reason:traced?'rig-mesh-alpha-loss':'rig-mesh-no-trace',alphaPixels})
   warnings.push(p.name+': 원본 픽셀 보존을 위해 격자 메쉬 사용')
   store.apply('addMesh',{slot,name:attachment,image,...placement,cols:4,rows:6,activate:true})
  }else{
   meshAudit.push({part:p.id,mode:'region',alphaPixels})
   store.apply('addRegion',{slot,name:attachment,image,...placement,activate:true})
  }
 }
 // The actual upstream plan is used as a geometry suggestion; explicit approved joints and
 // hierarchy are authoritative. Native applyAutoRig rebases every attachment in setup pose.
 const nativePlan=planAutoRig(store.doc,{slots:[...by.values()].map(v=>v.slot),masks,details:'bones',ik:false,grid:Math.max(2,Math.ceil(Math.max(width,height)/384))})
 warnings.push(...nativePlan.warnings)
 const slotToPart=new Map([...by].map(([id,v])=>[v.slot,id]))
 const partBone=new Map(ordered.map((p,i)=>[p.id,'wd_bone_'+i]))
 const adjusted:AutoRigPlan={...nativePlan,bones:[],slots:[],ik:[],parts:nativePlan.parts}
 for(const p of ordered){
  const v=by.get(p.id)!
  const proposed=nativePlan.bones.find(b=>b.slot===v.slot)
  const pivot=p.joint??p.pivot
  const x=pivot[0]*width-width/2,y=height/2-pivot[1]*height
  const centerX=p.box.x+p.box.width/2-width/2,centerY=height/2-p.box.y-p.box.height/2
  const guide=guides.get(p.id)
  const length=guide?guide.upper:Math.max(1,Math.min(8192,Math.hypot(centerX-x,centerY-y)*1.8||Math.max(p.box.width,p.box.height)/2))
  const rotation=guide?guide.upperAngle:hasEye(p.role)||p.role==='base'||p.role==='torso'||p.role==='chest'?0:
   (Math.hypot(centerX-x,centerY-y)>1?Math.atan2(centerY-y,centerX-x)*180/Math.PI:proposed?.rotation??0)
  const bone=partBone.get(p.id)!
  const parent=p.parentId===null?root:partBone.get(p.parentId)??root
  adjusted.bones.push({name:bone,parent,x,y,rotation,length,slot:v.slot})
  adjusted.slots.push({slot:v.slot,bone})
  const np=adjusted.parts.find(a=>a.slot===v.slot)
  if(np){np.parent=p.parentId===null?null:by.get(p.parentId)?.slot??null;np.bone=bone;np.joint=[x,y];np.shared=false}
 }
 if(nativePlan.parts.some(p=>!slotToPart.has(p.slot)))throw Error('OpenBone AutoRig 결과가 파츠와 일치하지 않습니다')
 applyAutoRig(store,adjusted)
 // Manual three-point guides produce real native joints on existing
 // merged leg art. No new raster, no slot changes at setup. An independent
 // foot keeps its setup world transform when attached to the knee chain.
 for(const [i,p] of parts.entries()){
  const g=guides.get(p.id);if(!g)continue
  const v=by.get(p.id)!,slot=store.doc.skeleton.slots.find(s=>s.id===v.slot)!,main=slot.bone
  const knee=legKneeId(i),ankle=legAnkleId(i)
  store.apply('addBone',{id:knee,name:knee,parent:main,x:g.upper,y:0,rotation:g.lowerAngle-g.upperAngle,length:g.lower})
  const foot=p.legGuide!.footPart?by.get(p.legGuide!.footPart):undefined
  if(foot){
   const footSlot=store.doc.skeleton.slots.find(s=>s.id===foot.slot)!,rest=adjusted.bones.find(b=>b.slot===foot.slot)!
   store.apply('updateBone',{bone:footSlot.bone,parent:knee,x:g.lower,y:0,rotation:rest.rotation-g.lowerAngle})
  }else{
   store.apply('addBone',{id:ankle,name:ankle,parent:knee,x:g.lower,y:0,rotation:0,length:1})
   warnings.push(p.name+': 발목 끝점은 검증된 가이드입니다. 독립 발 텍스처 회전은 없으므로 별도 발 연출은 제한됩니다.')
  }
  store.apply('autoWeights',{slot:slot.id,attachment:v.attachment,bones:[main,knee],maxInfluences:2})
 }
 const roles:RigManifest['roles']=[]
 const flexible:{main:string;tip:string;rotation:number;tipRotation:number}[]=[]
 for(const p of parts){
  const v=by.get(p.id)!
  const slot=store.doc.skeleton.slots.find(s=>s.id===v.slot)!
  const b=store.doc.skeleton.bones.find(b=>b.id===slot.bone)!
  roles.push({part:p.id,role:p.role,slot:slot.id,bone:b.id})
  const a=store.doc.skeleton.skins[0].attachments[slot.id][v.attachment]
  if(a.type==='mesh'&&!p.legGuide){
   const tip=(store.apply('addBone',{name:partBone.get(p.id)+'_tip',parent:b.id,x:b.length*.55,y:0,rotation:0,length:Math.max(1,b.length*.5)}) as {id:string}).id
   store.apply('autoWeights',{slot:slot.id,attachment:a.name,bones:[b.id,tip],maxInfluences:2})
   flexible.push({main:b.id,tip,rotation:b.rotation,tipRotation:0})
  }
 }
 const idleDuration=motion?.idleDuration??6,sway=motion?.sway??.5
 const rootBone=store.doc.skeleton.bones[0]
 const anim=(name:string,duration:number)=>(store.apply('createAnimation',{name,duration}) as {id:string}).id
 const timeline=(animation:string,id:string,property:string,values:readonly [number,number][])=>store.apply('setKeys',{animation,target:'bone',id,property,keys:values.map(([time,value])=>({time,value,curve:'easeInOut'})),replace:true})
 const idle=anim('Idle',idleDuration),hover=anim('Hover',idleDuration),react=anim('React',.65),recover=anim('Recover',.2)
 // Root translation gives a subdued whole-character motion; torso gets a tiny breathing
 // scale change, flexible meshes use two actual bones with independent phased keys.
 for(const [a,boost] of [[idle,1],[hover,1.25]] as const){
  timeline(a,root,'y',[[0,rootBone.y],[idleDuration/2,rootBone.y+height*.006*boost],[idleDuration,rootBone.y]])
  const chest=roles.find(r=>r.role==='chest')??roles.find(r=>r.role==='torso')
  if(chest){
   const b=store.doc.skeleton.bones.find(b=>b.id===chest.bone)!
   timeline(a,b.id,'scaleY',[[0,b.scaleY],[idleDuration/2,b.scaleY*(1+.012*boost)],[idleDuration,b.scaleY]])
  }
  const head=roles.find(r=>r.role==='face')
  if(a===hover&&head){
   const b=store.doc.skeleton.bones.find(b=>b.id===head.bone)!
   timeline(a,b.id,'rotation',[[0,b.rotation],[idleDuration/2,b.rotation+2],[idleDuration,b.rotation]])
  }
  for(let i=0;i<flexible.length;i++){
   const f=flexible[i],amp=(2.5+(i%3)*.6)*sway*boost
   timeline(a,f.main,'rotation',[[0,f.rotation],[idleDuration*.25,f.rotation+amp],[idleDuration*.75,f.rotation-amp],[idleDuration,f.rotation]])
   timeline(a,f.tip,'rotation',[[0,0],[idleDuration*.35,amp*1.7],[idleDuration*.85,-amp*1.7],[idleDuration,0]])
  }
  if(motion?.blink!==false)for(const eye of roles.filter(r=>r.role==='eye')){
   const b=store.doc.skeleton.bones.find(b=>b.id===eye.bone)!
   const t=idleDuration*.73
   timeline(a,b.id,'scaleY',[[0,b.scaleY],[t,b.scaleY],[t+.10,b.scaleY*.08],[t+.20,b.scaleY],[idleDuration,b.scaleY]])
  }
 }
 timeline(react,root,'y',[[0,rootBone.y],[.23,rootBone.y+height*.019],[.65,rootBone.y]])
 timeline(recover,root,'y',[[0,rootBone.y],[.2,rootBone.y]])
 if(motion?.blink!==false&&!roles.some(r=>r.role==='eye'))warnings.push('눈 파츠가 없어 자동 깜빡임 미적용')
 if(motion?.blink!==false&&roles.some(r=>r.role==='eye'))warnings.push('깜빡임은 눈 파츠 축소 기반; 자연스러운 닫힌 눈 표현은 별도 파츠가 필요합니다')
 const sm='Character'
 store.apply('createStateMachine',{name:sm})
 store.apply('addInput',{stateMachine:sm,name:'hovered',type:'bool',default:false})
 store.apply('addInput',{stateMachine:sm,name:'interact',type:'trigger',default:false})
 for(const [name,animation,loop] of [['Idle',idle,true],['Hover',hover,true],['React',react,false],['Recover',recover,false]] as const)store.apply('addState',{stateMachine:sm,name,animation,loop})
 const transition=(from:string,to:string,input?:string,value=true,duration=.10,exitTime:number|null=null)=>store.apply('addTransition',{stateMachine:sm,from,to,conditions:input?[{input,op:'==',value}]:[],duration,exitTime})
 if(motion?.reaction!==false){transition('Idle','React','interact');transition('Hover','React','interact')}
 transition('Idle','Hover','hovered');transition('Hover','Idle','hovered',false)
 transition('React','Recover',undefined,true,.08,1)
 transition('Recover','Hover','hovered',true,.08,1);transition('Recover','Idle','hovered',false,.08,1)
 const target=roles.find(r=>r.role==='face')??roles.find(r=>r.role==='torso')??roles.find(r=>r.role==='base')??roles[0]
 store.apply('addListener',{stateMachine:sm,slot:target.slot,event:'enter',actions:[{type:'setInput',input:'hovered',value:true}]})
 store.apply('addListener',{stateMachine:sm,slot:target.slot,event:'exit',actions:[{type:'setInput',input:'hovered',value:false}]})
 if(motion?.reaction!==false)store.apply('addListener',{stateMachine:sm,slot:target.slot,event:'click',actions:[{type:'fireTrigger',input:'interact'}]})
 const filters=parts.filter(p=>p.halfOccludedBy?.length).map(p=>({target:by.get(p.id)!.slot,sources:p.halfOccludedBy!.map(id=>by.get(id)!.slot)}))
 const document=validateRigDocument({...JSON.parse(JSON.stringify(store.doc)),...(filters.length?{wdHalfOcclusion:filters}:{})},[...pngs.keys()])
 warnings.push(...validate(document).filter(i=>i.level==='warning').map(i=>i.message))
 const stats={bones:document.skeleton.bones.length,slots:document.skeleton.slots.length,vertices:0,triangles:0,weightedMeshes:0}
 for(const atts of Object.values(document.skeleton.skins[0].attachments))for(const a of Object.values(atts))if(a.type==='mesh'){
  stats.vertices+=a.vertices.length/2;stats.triangles+=a.triangles.length/3;if(a.weights)stats.weightedMeshes++
 }
 const preview=await renderRigPreview(document,pngs,0)
 return {document,manifest:{engineVersion:OPENBONE_VERSION,stateMachine:sm,stats,warnings:[...new Set(warnings)].slice(0,32),roles,clips:document.animations.map(a=>a.name),meshAudit},preview}
}
function checkedPngs(document:unknown,pngs:ReadonlyMap<string,Buffer>){
 const d=validateRigDocument(document,[...pngs.keys()])
 for(const a of d.images){
  const bytes=pngs.get(a.src)
  if(!bytes||hashPng(bytes)!==a.src)throw Error('리깅 원본 PNG 해시 오류')
 }
 return d
}
/** Headless native OpenBone frame preview using its official CanvasRenderer. No external paths. */
export async function renderRigPreview(document:unknown,pngs:ReadonlyMap<string,Buffer>,time=0,state:string='Idle',previewScale:1|2=1):Promise<Buffer>{
 const d=checkedPngs(document,pngs)
 const clip=d.animations.find(a=>a.id===state||a.name===state)
 if(!Number.isFinite(time)||time<0||time>12||!clip||time>clip.duration)throw Error('미리보기 시간 오류')
 const images=new Map(await Promise.all(d.images.map(async a=>[a.id,await loadImage(pngs.get(a.src)!)] as const)))
 const scale=Math.min(previewScale,(1024*previewScale)/Math.max(d.width,d.height))
 const canvas=createCanvas(Math.max(1,Math.round(d.width*scale)),Math.max(1,Math.round(d.height*scale)))
 const instance=new OpenBoneInstance(d)
 // Individual native clips for QA; interaction simulation separately uses the real state machine.
 instance.play(clip.id,['Idle','Hover'].includes(clip.name))
 let remaining=time
 while(remaining>1e-9){const dt=Math.min(1/30,remaining);instance.advance(dt);remaining-=dt}
 instance.advance(0)
 const renderer=new HalfOcclusionCanvasRenderer(canvas.getContext('2d') as unknown as CanvasRenderingContext2D,id=>images.get(id) as any,()=>createCanvas(1,1).getContext('2d') as unknown as CanvasRenderingContext2D)
 renderer.render(instance.skeleton,{view:{x:0,y:0,zoom:scale},background:null})
 renderer.dispose();instance.dispose()
 return canvas.toBuffer('image/png')
}
/** Optional standalone diagnostic HTML via official export implementation, not the production WE player. */
export async function exportRigHtml(document:unknown,pngs:ReadonlyMap<string,Buffer>):Promise<Buffer>{
 const d=checkedPngs(document,pngs)
 // Upstream OpenBone's standalone player does not implement WD-only alpha
 // filters. Use our own same validated offline runtime for those rigs, while
 // preserving the standard official output for ordinary rigs.
 if(rigHalfOcclusion(d).length){
  const bundle=await build({stdin:{contents:"import {loadRig} from './openbone-runtime.ts';window.wdLoadRig=loadRig",resolveDir:fileURLToPath(new URL('../../packages/',import.meta.url))},bundle:true,platform:'browser',target:'chrome100',minify:true,write:false})
  const packed=bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')
  const data=Object.fromEntries([...pngs].map(([id,png])=>[id,'data:image/png;base64,'+png.toString('base64')]))
  const json=(v:unknown)=>JSON.stringify(v).replaceAll('<','\\u003c')
  const html='<!doctype html><meta charset="utf-8"><title>Wallpaperdive OpenBone preview</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:transparent;overflow:hidden}canvas{display:block;max-width:100vw;max-height:100vh;object-fit:contain}</style><body><script>'+packed+'</script><script>window.wdLoadRig('+json(d)+',id=>('+json(data)+')[id]).then(r=>{window.wdRig=r;document.body.append(r.canvas);let last=performance.now();function frame(t){if(!r.ready)return;r.advance((t-last)/1000);last=t;r.draw();requestAnimationFrame(frame)}requestAnimationFrame(frame);function point(e){const b=r.canvas.getBoundingClientRect();return [(e.clientX-b.x)*r.document.width/b.width,(e.clientY-b.y)*r.document.height/b.height]}window.addEventListener("pointermove",e=>r.pointer("move",...point(e)));window.addEventListener("pointerdown",e=>r.pointer("down",...point(e)));window.addEventListener("pointerup",e=>r.pointer("up",...point(e)))},e=>{document.body.textContent=String(e)})</script>'
  const bytes=Buffer.from(html)
  if(bytes.length>96*1024*1024)throw Error('HTML 검수 출력 실패')
  return bytes
 }
 const embedded=structuredClone(d)
 for(const a of embedded.images)a.src='data:image/png;base64,'+pngs.get(a.src)!.toString('base64')
 const session=new ProjectSession()
 session.store.load(embedded)
 const result=await exportFile(session,{format:'web',singleFile:true,transparent:true,binary:false,minify:true,stateMachine:'Character'},async()=>{throw Error('스크립트 실행 금지')})
 if(result.ext!=='html'||result.bytes.length>96*1024*1024)throw Error('HTML 검수 출력 실패')
 return Buffer.from(result.bytes)
}
