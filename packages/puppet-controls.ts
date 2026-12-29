/** Host-owned fine 2-D control points. Models choose approved semantic parts,
 * safe presets and normalized controls; never raw vertex offsets, new art,
 * arbitrary mesh topology, scripts, or edits to unrelated motion clips.
 */
import {z} from 'zod'
import type {MeshAttachment,RegionAttachment,OpenBoneDocument,Timeline} from '@openbone/core'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import type {BoneRig} from './schema.ts'

const id=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
const motions=['sway','breath'] as const
const regions=['all','left','right','root','mid','tip'] as const
export const PUPPET_MAX_CONTROLS=8
export const PUPPET_MAX_KEYS=33
export const PUPPET_MAX_CLIP_OFFSETS=60000
export const PUPPET_MAX_DOCUMENT_OFFSETS=200000
export const puppetControlSchema=z.strictObject({
 part:id,motion:z.enum(motions),region:z.enum(regions),strength:z.number().min(0).max(1),
 cycles:z.number().int().min(1).max(3),phase:z.number().min(0).max(1)
})
export type PuppetControlRequest=z.infer<typeof puppetControlSchema>
export type PuppetControl=PuppetControlRequest
/** Trusted host-derived nontransparent texture bounds, normalized UV
 * coordinates (v grows down). Keyed by rig part ID; never a model field. */
export type PuppetAlphaBounds={u0:number;v0:number;u1:number;v1:number}
type AlphaBoundsMap=Readonly<Record<string,PuppetAlphaBounds>>
/** Host helper for actual PNG alpha, independent of RGB/background color.
 * Trim at most 0.3% of alpha mass at each axis end to suppress isolated
 * model corner specks, retaining meaningful disconnected artwork. No alpha
 * pixels are deleted or changed; only the animation's control footprint. */
export function derivePuppetAlphaBounds(alpha:Uint8Array,width:number,height:number):PuppetAlphaBounds|undefined{
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height!==alpha.length||alpha.length>48_000_000)return
 const xs=new Float64Array(width),ys=new Float64Array(height)
 let mass=0
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const a=alpha[y*width+x]
  if(a>15){xs[x]+=a;ys[y]+=a;mass+=a}
 }
 if(!mass)return
 const limit=mass*.003
 const edges=(hist:Float64Array):[number,number]=>{
  let lo=0,hi=hist.length-1,tail=0
  while(lo<hi&&tail+hist[lo]<=limit){tail+=hist[lo];lo++}
  tail=0
  while(hi>lo&&tail+hist[hi]<=limit){tail+=hist[hi];hi--}
  return [lo,hi+1]
 }
 const [x0,x1]=edges(xs),[y0,y1]=edges(ys)
 return {u0:x0/width,v0:y0/height,u1:x1/width,v1:y1/height}
}
type XY=[number,number]
type Motion=PuppetControlRequest['motion']
type Region=PuppetControlRequest['region']
type AnchorName='root'|'mid'|'tip'|'left'|'right'
export type PuppetPart={
 part:string;role:string;slot:string;attachment:string;side:'left'|'right'|'unknown';
 motions:Motion[];regions:Region[];mesh:'weighted'|'mesh'|'region';
 /** Actual setup vertex positions in original artboard y-down pixels. */
 anchors?:Record<AnchorName,XY>
 garmentOnly?:boolean
}
export type PuppetReport={parts:string[];upgraded:string[];samples:number;maxDisplacement:number;keyCount:number;offsetCount:number;warnings:string[]}
type DeformTimeline=Extract<Timeline,{target:'deform'}>
type AffineVector={a:number;b:number;c:number;d:number}
type Geometry={points:XY[];t:number[];x:number[];y:number[];spanX:number;spanY:number;span:number;center:XY;basis:AffineVector[];anchorPoints:XY[];anchorT:number[];anchorX:number[]}
const swayRole=new Set(['hair','front_hair','back_hair','tail','cloth','sleeve','skirt'])
const breathRole=new Set(['torso','chest'])
const fail=(s:string):never=>{throw Error('PuppetControls · '+s)}
const clamp=(n:number,min=0,max=1)=>Math.max(min,Math.min(max,n))
const smooth=(n:number)=>{const x=clamp(n);return x*x*(3-2*x)}
const trim=(n:number)=>Math.round(n*1000)/1000
const sub=(a:XY,b:XY):XY=>[a[0]-b[0],a[1]-b[1]]
const dot=(a:XY,b:XY)=>a[0]*b[0]+a[1]*b[1]
const norm=(a:XY)=>Math.hypot(...a)
const DEG=Math.PI/180
const sum=(xs:number[])=>xs.reduce((a,b)=>a+b,0)

function available(role:string,garmentOnly=false):Motion[]{return garmentOnly?['breath','sway']:swayRole.has(role)?['sway']:breathRole.has(role)?['breath']:[]}
function validBounds(b:PuppetAlphaBounds|undefined):b is PuppetAlphaBounds{
 return !!b&&[b.u0,b.u1,b.v0,b.v1].every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&b.u1>b.u0&&b.v1>b.v0
}
/** UV clipping of each native triangle gives the actual world footprint even
 * with rotated, skewed and weighted meshes. Merely multiplying canvas extent
 * by UV fractions would misplace anchors on non-axis-aligned geometry. */
function footprint(points:XY[],a:MeshAttachment,b:PuppetAlphaBounds):XY[]{
 type V={u:number;v:number;p:XY}
 const out:XY[]=[]
 const cut=(poly:V[],axis:'u'|'v',edge:number,sign:number)=>{
  const result:V[]=[]
  if(!poly.length)return result
  for(let i=0;i<poly.length;i++){
   const cur=poly[i],pre=poly[(i+poly.length-1)%poly.length],inside=sign*(cur[axis]-edge)>=-1e-9,was=sign*(pre[axis]-edge)>=-1e-9
   if(inside!==was){
    const f=(edge-pre[axis])/(cur[axis]-pre[axis])
    if(Number.isFinite(f))result.push({u:pre.u+f*(cur.u-pre.u),v:pre.v+f*(cur.v-pre.v),p:[pre.p[0]+f*(cur.p[0]-pre.p[0]),pre.p[1]+f*(cur.p[1]-pre.p[1])]})
   }
   if(inside)result.push(cur)
  }
  return result
 }
 for(let i=0;i<a.triangles.length;i+=3){
  let poly=a.triangles.slice(i,i+3).map(j=>({u:a.uvs[2*j],v:a.uvs[2*j+1],p:points[j]}))
  poly=cut(poly,'u',b.u0,1);poly=cut(poly,'u',b.u1,-1)
  poly=cut(poly,'v',b.v0,1);poly=cut(poly,'v',b.v1,-1)
  out.push(...poly.map(v=>v.p))
 }
 if(out.length<3||out.some(p=>!p.every(Number.isFinite)))fail('검증된 알파 범위와 메쉬 UV가 겹치지 않습니다.')
 return out
}
function geometryEqual(a:RegionAttachment|MeshAttachment,b:RegionAttachment|MeshAttachment){
 const {name:_,image:__,...x}=a,{name:___,image:____,...y}=b
 return JSON.stringify(x)===JSON.stringify(y)
}
/** Preserve the exact native TL/TR/BR/BL transform (scale, simultaneous skew,
 * rotation and local translation). Native mesh UVs have top-left origin.
 * Boundary vertices are emitted first as required by OpenBone's hull count.
 */
function regionMesh(a:RegionAttachment):MeshAttachment{
 const columns=6,rows=8,vertices:number[]=[],uvs:number[]=[],triangles:number[]=[],index=new Map<number,number>()
 const cos=Math.cos(a.rotation*DEG),sin=Math.sin(a.rotation*DEG),kx=Math.tan((a.skewX??0)*DEG),ky=Math.tan((a.skewY??0)*DEG)
 function push(i:number,j:number){
  const u=i/columns,v=j/rows,x=(u-.5)*a.width*a.scaleX,y=(.5-v)*a.height*a.scaleY
  const sx=x+kx*y,sy=y+ky*x
  index.set(j*(columns+1)+i,vertices.length/2)
  vertices.push(a.x+sx*cos-sy*sin,a.y+sx*sin+sy*cos);uvs.push(u,v)
 }
 for(let i=0;i<=columns;i++)push(i,0)
 for(let j=1;j<=rows;j++)push(columns,j)
 for(let i=columns-1;i>=0;i--)push(i,rows)
 for(let j=rows-1;j>=1;j--)push(0,j)
 const hull=vertices.length/2
 for(let j=1;j<rows;j++)for(let i=1;i<columns;i++)push(i,j)
 for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
  const n=j*(columns+1)+i,tl=index.get(n)!,tr=index.get(n+1)!,bl=index.get(n+columns+1)!,br=index.get(n+columns+2)!
  triangles.push(tl,tr,br,tl,br,bl)
 }
 return {type:'mesh',name:a.name,image:a.image,color:a.color,vertices,uvs,triangles,hull}
}
function profileGeometry(d:OpenBoneDocument,inst:OpenBoneInstance,slotId:string,attachment:MeshAttachment|RegionAttachment,motion:Motion,role:string,bounds?:PuppetAlphaBounds):Geometry{
 const slot=inst.skeleton.slots.find(s=>s.data.id===slotId)
 if(!slot)return fail('검증된 슬롯 없음')
 const native=inst.skeleton.attachmentWorldVertices(slot,attachment),points:XY[]=[]
 for(let i=0;i<native.length;i+=2)points.push([native[i],native[i+1]])
 if(points.length<4||points.some(p=>!p.every(Number.isFinite)))fail('컨트롤 가능한 메쉬 기하가 아닙니다.')
 const measured=validBounds(bounds)&&attachment.type==='mesh'?footprint(points,attachment,bounds):points
 let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity
 for(const p of measured){minX=Math.min(minX,p[0]);maxX=Math.max(maxX,p[0]);minY=Math.min(minY,p[1]);maxY=Math.max(maxY,p[1])}
 const spanX=maxX-minX,spanY=maxY-minY,span=Math.max(spanX,spanY)
 if(Math.min(spanX,spanY)<Math.max(.5,Math.min(d.width,d.height)*.0005))fail('너무 가늘거나 접힌 메쉬: 컨트롤 미확정')
 const center:XY=[(minX+maxX)/2,(minY+maxY)/2],pivot:XY=[slot.bone.worldX,slot.bone.worldY]
 let direction=sub(center,pivot)
 // A nearly central anchor has no trustworthy outward axis. Hair/cloth then
 // use downward flow; a horizontal tail uses its longest visual extent.
 if(norm(direction)<span*.15)direction=role==='tail'&&spanX>spanY*1.5?[1,0]:[0,-1]
 const length=norm(direction),axis:XY=[direction[0]/length,direction[1]/length]
 let minProjection=Infinity,maxProjection=-Infinity
 for(const p of measured){const q=dot(sub(p,pivot),axis);minProjection=Math.min(minProjection,q);maxProjection=Math.max(maxProjection,q)}
 const base=validBounds(bounds)?minProjection:0
 const reach=Math.max(maxProjection-base,span*.1)
 const flow=(p:XY)=>clamp((dot(sub(p,pivot),axis)-base)/reach)
 const vertical=(p:XY)=>clamp((maxY-p[1])/spanY)
 const horizontal=(p:XY)=>clamp((p[0]-minX)/spanX)
 const t=points.map(flow),x=points.map(horizontal),y=points.map(vertical)
 const anchorT=measured.map(motion==='breath'?vertical:flow),anchorX=measured.map(horizontal)
 const boneById=new Map(inst.skeleton.bones.map(b=>[b.data.id,b]))
 const basis=points.map((_,i):AffineVector=>{
  if(attachment.type==='mesh'&&attachment.weights){
   const b={a:0,b:0,c:0,d:0}
   for(const influence of attachment.weights[i]){
    const world=boneById.get(influence.bone)?.world
    if(!world)fail('가중치 뼈대 참조 없음')
    b.a+=world!.a*influence.weight;b.b+=world!.b*influence.weight;b.c+=world!.c*influence.weight;b.d+=world!.d*influence.weight
   }
   return b
  }
  const w=slot.bone.world
  return {a:w.a,b:w.b,c:w.c,d:w.d}
 })
 if(basis.some(b=>Math.abs(b.a*b.d-b.b*b.c)<1e-6))fail('메쉬 가중치 변환이 특이점에 있어 안전하게 조정할 수 없습니다.')
 return {points,t,x,y,spanX,spanY,span,center,basis,anchorPoints:measured,anchorT,anchorX}
}
function anchors(g:Geometry,d:OpenBoneDocument):Record<AnchorName,XY>{
 const nearest=(penalty:(i:number)=>number):XY=>{
  let best=0
  for(let i=1;i<g.anchorPoints.length;i++)if(penalty(i)<penalty(best))best=i
  return [trim(g.anchorPoints[best][0]+d.originX),trim(d.originY-g.anchorPoints[best][1])]
 }
 return {
  root:nearest(i=>g.anchorT[i]**2+.03*(g.anchorX[i]-.5)**2),
  mid:nearest(i=>(g.anchorT[i]-.5)**2+.03*(g.anchorX[i]-.5)**2),
  tip:nearest(i=>(g.anchorT[i]-1)**2+.03*(g.anchorX[i]-.5)**2),
  left:nearest(i=>g.anchorX[i]**2+.1*(g.anchorT[i]-.6)**2),
  right:nearest(i=>(g.anchorX[i]-1)**2+.1*(g.anchorT[i]-.6)**2)
 }
}

/** Exact stored slot + base texture hash; no guessing from substring names or
 * arbitrary model-selected bone/vertex IDs. A hidden setup variant remains
 * available, but a mismatched/unknown binding never becomes controllable. */
export function listPuppetParts(rig:BoneRig,d:OpenBoneDocument,alphaBounds?:AlphaBoundsMap):PuppetPart[]{
 const out:PuppetPart[]=[],skin=d.skeleton.skins[0],plans=new Map(rig.plan?.parts.map(p=>[p.id,p])??[])
 const images=new Map(d.images.map(i=>[i.id,i])),inst=new OpenBoneInstance(d)
 try{
  inst.skeleton.setToSetupPose();inst.skeleton.updateWorldTransform()
  for(const [i,part] of rig.parts.entries()){
   const bounds=alphaBounds?.[part.id]
   // See-through's exact canonical topwear is a garment, not a newly
   // inferred anatomical chest. Require verified source alpha evidence.
   const garmentOnly=part.role==='cloth'&&part.name.trim().toLowerCase()==='topwear'&&validBounds(bounds)
   const ok=available(part.role,garmentOnly)
   if(!ok.length)continue
   const slot=d.skeleton.slots.find(s=>s.id==='slot_part_'+i),base=slot?skin?.attachments[slot.id]?.['part_'+i]:undefined
   if(!slot||!base||(base.type!=='region'&&base.type!=='mesh')||images.get(base.image)?.src!==part.assetId)continue
   const role=part.role.replaceAll('_',' '),side=slot.name===role+' left '+i?'left':slot.name===role+' right '+i?'right':'unknown'
   if(side==='unknown'&&slot.name!==role+' '+i)continue
   const plan=plans.get(part.id)
   if(plan&&(plan.role!==part.role||plan.side!=='center'&&side!=='unknown'&&plan.side!==side))continue
   const variants=Object.values(skin.attachments[slot.id])
   if(!variants.every(v=>(v.type==='mesh'||v.type==='region')&&geometryEqual(base,v)))continue
   try{
    const g=profileGeometry(d,inst,slot.id,base.type==='region'?regionMesh(base):base,ok[0],part.role,bounds)
    out.push({part:part.id,role:part.role,slot:slot.id,attachment:base.name,side,motions:ok,regions:[...regions],mesh:base.type==='region'?'region':base.weights?'weighted':'mesh',anchors:anchors(g,d),...(garmentOnly?{garmentOnly:true}:{})})
   }catch{/* Singular/tiny geometry is not advertised as a reliable target. */}
  }
 }finally{inst.dispose()}
 return out
}
function regionMask(r:Region,t:number,x:number){
 if(r==='all')return 1
 if(r==='left')return smooth((.5-x)/.20)
 if(r==='right')return smooth((x-.5)/.20)
 const center=r==='root'?.2:r==='mid'?.5:.9,half=r==='root'?.30:r==='mid'?.38:.50
 return smooth(1-Math.abs(t-center)/half)
}
function vectorInverse(b:AffineVector,dx:number,dy:number):XY{
 const det=b.a*b.d-b.b*b.c
 if(Math.abs(det)<1e-6)fail('메쉬 가중치 변환 역행렬 없음')
 const x=(b.d*dx-b.b*dy)/det,y=(-b.c*dx+b.a*dy)/det
 if(!Number.isFinite(x)||!Number.isFinite(y)||Math.max(Math.abs(x),Math.abs(y))>32768)fail('메쉬 변형 오프셋 한도')
 return [trim(x),trim(y)]
}
function frame(g:Geometry,controls:PuppetControlRequest[],progress:number,scale:number):{value:number[];max:number}{
 if(progress===0||progress===1)return {value:Array(g.points.length*2).fill(0),max:0}
 const value:number[]=[],tau=2*Math.PI
 let max=0
 for(let i=0;i<g.points.length;i++){
  const x=g.x[i],y=g.y[i]
  let dx=0,dy=0
  for(const c of controls){
   const t=c.motion==='breath'?y:g.t[i]
   const mask=regionMask(c.region,t,x),strength=c.strength*mask*scale
   if(c.motion==='sway'){
    // Root is a hard stationary patch, middle/tip follow progressively
    // delayed waves. Distinct side masks never cross the rest midline.
    const root=smooth((t-.05)/.95)
    const lag=.24*t+(x-.5)*.045
    const phase=tau*(c.phase-lag)
    const wave=.5*(Math.sin(tau*c.cycles*progress+phase)-Math.sin(phase))
    const amp=Math.min(35,g.span*.055)*strength*root
    dx+=amp*wave
    dy+=amp*.16*wave*Math.sin(Math.PI*t)
   }else{
    // A small lateral expansion localized to the rib/chest middle, with
    // upper neckline and lower hem both pinned. Body bone/child joints stay.
    const envelope=Math.sin(Math.PI*y)**2
    const phase=tau*c.phase
    const wave=.5*(Math.cos(phase)-Math.cos(tau*c.cycles*progress+phase))
    const amp=Math.min(16,g.spanX*.04)*strength*envelope
    dx+=amp*(x-.5)*2*wave
    dy+=amp*.55*(.5-y)*2*wave
   }
  }
  const size=Math.hypot(dx,dy)
  if(size>Math.max(2,g.span*.10))fail('겹친 컨트롤의 총 변위가 파츠 안전 한도를 넘습니다.')
  max=Math.max(max,size)
  value.push(...vectorInverse(g.basis[i],dx,dy))
 }
 return {value,max}
}
const timelineKey=(t:DeformTimeline)=>t.id+'|'+t.attachment
function totals(d:OpenBoneDocument,clipId:string){
 const count=(a:OpenBoneDocument['animations'][number])=>sum(a.timelines.flatMap(t=>t.target==='deform'?t.keys.map(k=>k.value.length):[]))
 const clip=d.animations.find(a=>a.id===clipId)!
 return {clip:count(clip),document:sum(d.animations.map(count))}
}
function areas(v:Float32Array,indices:number[]){
 const result:number[]=[]
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i]*2,b=indices[i+1]*2,c=indices[i+2]*2
  result.push((v[b]-v[a])*(v[c+1]-v[a+1])-(v[b+1]-v[a+1])*(v[c]-v[a]))
 }
 return result
}
/** Compare the exact same native grid at every sampled pose before/after
 * deformation. Existing folded art is reported, not silently rewritten. A
 * newly flipped or collapsed visible triangle cannot be approved by accident.
 */
function foldAudit(before:OpenBoneDocument,after:OpenBoneDocument,clipId:string,slots:Set<string>){
 const a=before.animations.find(c=>c.id===clipId)!,b=after.animations.find(c=>c.id===clipId)!
 const oldWorld=new OpenBoneInstance(before),newWorld=new OpenBoneInstance(after)
 const rest=new Map<string,number[]>()
 const times=[...new Set([...Array.from({length:Math.ceil(b.duration*60)+1},(_,i)=>Math.min(b.duration,i/60)),
  ...b.timelines.filter(t=>t.target==='deform'&&slots.has(t.id)).flatMap(t=>t.keys.flatMap((k,i)=>i?[k.time,(k.time+t.keys[i-1].time)/2]:[k.time]))])].sort((x,y)=>x-y)
 try{
  newWorld.skeleton.setToSetupPose();newWorld.skeleton.updateWorldTransform()
  for(const slot of newWorld.skeleton.slots.filter(s=>slots.has(s.data.id)))for(const att of Object.values(after.skeleton.skins[0].attachments[slot.data.id]))if(att.type==='mesh')
   rest.set(slot.data.id+'|'+att.name,areas(newWorld.skeleton.attachmentWorldVertices(slot,att),att.triangles))
  let priorFolds=false
  for(const time of times){
   seekAnimation(newWorld.skeleton,b,time);seekAnimation(oldWorld.skeleton,a,time)
   for(const slot of newWorld.skeleton.slots.filter(s=>slots.has(s.data.id))){
    const att=newWorld.skeleton.getAttachment(slot)
    const pastSlot=oldWorld.skeleton.slots.find(s=>s.data.id===slot.data.id)!
    const old=oldWorld.skeleton.getAttachment(pastSlot)
    if(!att||att.type!=='mesh')continue
    if(!old||old.type!=='mesh'||old.name!==att.name)return fail('기존 가림·파츠 교체 타임라인이 변경되었습니다.')
    const r=rest.get(slot.data.id+'|'+att.name)!
    const p=areas(oldWorld.skeleton.attachmentWorldVertices(pastSlot,old),old.triangles),n=areas(newWorld.skeleton.attachmentWorldVertices(slot,att),att.triangles)
    for(let j=0;j<r.length;j++){
     const base=r[j],prev=p[j],now=n[j]
     if(!Number.isFinite(now))return {samples:times.length,bad:slot.data.id+' '+time.toFixed(3)+'s 비정상 좌표',priorFolds}
     if(Math.abs(base)<1e-4)continue
     const prevFold=base*prev<0,nowFold=base*now<0
     if(prevFold)priorFolds=true
     if(nowFold&&!prevFold||Math.abs(prev)>1e-4&&Math.abs(now)<Math.abs(base)*.15&&Math.abs(now)<Math.abs(prev)*.20)
      return {samples:times.length,bad:slot.data.id+' '+time.toFixed(3)+'s 메쉬 삼각형 접힘/붕괴',priorFolds}
    }
   }
  }
  return {samples:times.length,bad:null,priorFolds}
 }finally{oldWorld.dispose();newWorld.dispose()}
}

/** Bakes host-owned, linearly interpolated native deform keys only. For an
 * explicitly requested region, upgrade every already approved variant to the
 * identical grid and leave the setup geometry, image, bone and other clips
 * untouched. Constraint audit reduces excessive strength with a warning;
 * if even the minimum tested deformation is unsafe, returns no proposal.
 */
export function compilePuppetControls(rig:BoneRig,input:OpenBoneDocument,clipId:string,requests:readonly PuppetControlRequest[],alphaBounds?:AlphaBoundsMap):{document:OpenBoneDocument;report:PuppetReport}{
 const controls=z.array(puppetControlSchema).max(PUPPET_MAX_CONTROLS).parse(requests)
 const report:PuppetReport={parts:[],upgraded:[],samples:0,maxDisplacement:0,keyCount:0,offsetCount:0,warnings:[]}
 if(!controls.length)return {document:input,report}
 const inventory=listPuppetParts(rig,input,alphaBounds),profiles=new Map(inventory.map(p=>[p.part,p])),d=structuredClone(input)
 const clip=d.animations.find(a=>a.id===clipId)
 if(!clip)fail('선택된 애니메이션이 없습니다.')
 const groups=new Map<string,PuppetControlRequest[]>(),seen=new Set<string>()
 for(const c of controls){
  const p=profiles.get(c.part)
  if(!p||!p.motions.includes(c.motion))fail('검증된 파츠/지원 동작이 아닙니다: '+c.part)
  const key=c.part+'|'+c.motion+'|'+c.region
  if(seen.has(key))fail('중복 컨트롤: '+c.part+' '+c.region)
  seen.add(key);groups.set(c.part,[...groups.get(c.part)??[],c])
 }
 const skins=d.skeleton.skins[0],affected=new Set<string>()
 for(const [part,cs] of groups){
  const p=profiles.get(part)!,atts=skins.attachments[p.slot],base=atts[p.attachment]
  if(sum(cs.map(c=>c.strength))>2.5)fail('한 파츠에 겹친 컨트롤의 강도 합계 한도')
  if(base.type==='region'){
   for(const [name,a] of Object.entries(atts)){
    if(a.type!=='region'||!geometryEqual(base,a))fail('등록된 파츠 교체의 기하가 달라 메쉬로 전환할 수 없습니다.')
    atts[name]=regionMesh(a as RegionAttachment)
   }
   report.upgraded.push(part)
  }
  affected.add(p.slot);report.parts.push(part)
 }
 // Validate topology/total vertex budget before baking. Region upgrades
 // increase vertices, but never alter unrequested slots/attachments.
 let verts=0,triangles=0
 for(const atts of Object.values(skins.attachments))for(const a of Object.values(atts))if(a.type==='mesh'){
  verts+=a.vertices.length/2;triangles+=a.triangles.length/3
 }
 if(verts>12000||triangles>20000)fail('전체 메쉬 예산 초과')
 const inst=new OpenBoneInstance(d),work:{slot:string;attachments:string[];g:Geometry;controls:PuppetControlRequest[];steps:number}[]=[]
 try{
  inst.skeleton.setToSetupPose();inst.skeleton.updateWorldTransform()
  for(const [part,cs] of groups){
   const p=profiles.get(part)!,atts=skins.attachments[p.slot],base=atts[p.attachment]
   if(base.type!=='mesh')return fail('메쉬 변환 실패')
   const geometry=profileGeometry(d,inst,p.slot,base,cs[0].motion,p.role,alphaBounds?.[part])
   if(p.garmentOnly&&cs.some(c=>c.motion==='breath'))report.warnings.push(part+': 상의 천만 국소 호흡 변형합니다. 독립적인 해부학적 흉곽 파츠는 확인되지 않았습니다.')
   const steps=Math.min(PUPPET_MAX_KEYS-1,Math.max(16,Math.max(...cs.map(c=>c.cycles))*12))
   for(const c of cs.filter(c=>c.strength>0)){
    let available=false
    for(let i=1;i<steps&&!available;i++)available=frame(geometry,[c],i/steps,1).value.some(x=>x!==0)
    if(!available)fail(part+' '+c.region+': 선택된 컨트롤 영역에 가동 가능한 정점이 없거나 변위가 너무 작습니다.')
   }
   work.push({slot:p.slot,attachments:Object.keys(atts),g:geometry,controls:cs,steps})
  }
 }finally{inst.dispose()}
 // Native v0.6 weighted deform uses one shared local vector per vertex;
 // all already-approved appearance variants share their exact same geometry.
 const before=structuredClone(d),timeline=clip!.timelines
 const original=timeline.filter(t=>!(t.target==='deform'&&affected.has(t.id)))
 const projected=work.reduce((n,v)=>n+v.attachments.length*(v.steps+1)*v.g.points.length*2,0)
 if(projected>PUPPET_MAX_CLIP_OFFSETS)fail('선택된 파츠 변형 키 예산 초과; 파츠 수/동작 주기를 줄이세요.')
 for(const scale of [1,.7,.45,.25]){
  const proposed:DeformTimeline[]=[]
  let max=0
  for(const w of work){
   const keys:DeformTimeline['keys']=[]
   let moved=false
   for(let n=0;n<=w.steps;n++){
    const progress=n/w.steps,v=frame(w.g,w.controls,progress,scale)
    if(v.value.some(x=>Math.abs(x)>0))moved=true
    max=Math.max(max,v.max)
    keys.push({time:n===w.steps?clip!.duration:clip!.duration*progress,value:v.value,curve:'linear'})
   }
   if(!moved&&w.controls.some(c=>c.strength>0))fail(w.slot+': 겹친 컨트롤이 상쇄되어 실제 변형이 없습니다.')
   for(const attachment of w.attachments)proposed.push({target:'deform',id:w.slot,attachment,property:'offsets',keys:structuredClone(keys)})
  }
  const keys=new Set(proposed.map(timelineKey))
  if(keys.size!==proposed.length)fail('중복 메쉬 변형 타임라인')
  // Preserve timeline order/objects for other targets. Only the explicitly
  // requested mesh's deform channels in this clip are replaced.
  clip!.timelines=[...original,...proposed]
  const n=totals(d,clipId)
  if(n.clip>PUPPET_MAX_CLIP_OFFSETS||n.document>PUPPET_MAX_DOCUMENT_OFFSETS||clip!.timelines.length>256||JSON.stringify(d).length>1_170_000)
   fail('메쉬 변형 문서 예산 초과')
  const qa=foldAudit(before,d,clipId,affected)
  report.samples=qa.samples
  if(qa.bad){
   if(scale===.25)fail('메쉬 접힘 검수 불합격: '+qa.bad)
   continue
  }
  if(scale<1)report.warnings.push('메쉬 접힘 방지를 위해 요청 강도의 '+Math.round(scale*100)+'%로 조정했습니다.')
  if(qa.priorFolds)report.warnings.push('기존 뼈대 동작의 메쉬 접힘이 남아 있습니다. 이번 적용은 새 접힘을 추가하지 않았습니다.')
  report.maxDisplacement=trim(max);report.keyCount=proposed.reduce((n,t)=>n+t.keys.length,0);report.offsetCount=projected
  report.warnings=[...new Set(report.warnings)]
  return {document:d,report}
 }
 return fail('메쉬 변형 검수 실패')
}
