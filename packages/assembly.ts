import {MAX_SEMANTIC_PARTS} from './rig-limits.ts'
import { z } from 'zod'
import { decompositionRoles, semanticPlan, type Box, type DecomposedPart, type SemanticPlan } from './decomposition.ts'

const unit=z.number().min(0).max(1)
const point=z.tuple([unit,unit])
const id=z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
const componentId=z.int().min(1).max(512)
export const assemblyPlan=z.strictObject({
 parts:z.array(z.strictObject({
  id,name:z.string().trim().min(1).max(80),role:z.enum(decompositionRoles),
  side:z.enum(['left','right','center']).default('center'),parentId:id.nullable().default(null),
  zOrder:z.int().min(0).max(100),components:z.array(componentId).min(1).max(128),
  target:z.strictObject({x:unit,y:unit,width:z.number().positive().max(1),height:z.number().positive().max(1)}),
  pivot:point,joint:point.optional(),rotation:z.number().min(-180).max(180).default(0)
 })).min(1).max(MAX_SEMANTIC_PARTS),
 ignored:z.array(componentId).max(512).default([])
})
export type AssemblyPlan=z.infer<typeof assemblyPlan>
export type ComponentAssignmentAudit={missing:number[];duplicates:{id:number;owners:string[]}[];unknown:number[];emptyParts:string[];owners:Map<number,string[]>}
export function auditComponentAssignments(plan:AssemblyPlan,componentIds:readonly number[]):ComponentAssignmentAudit{
 const valid=new Set(componentIds),owners=new Map<number,string[]>()
 const add=(id:number,name:string)=>owners.set(id,[...(owners.get(id)??[]),name])
 for(const part of plan.parts)for(const id of part.components)add(id,part.name)
 for(const id of plan.ignored)add(id,'제외 목록')
 return {missing:[...valid].filter(id=>!owners.has(id)).sort((a,b)=>a-b),
  duplicates:[...owners].filter(([,values])=>values.length>1).map(([id,values])=>({id,owners:values})).sort((a,b)=>a.id-b.id),
  unknown:[...owners.keys()].filter(id=>!valid.has(id)).sort((a,b)=>a-b),emptyParts:plan.parts.filter(p=>!p.components.length).map(p=>p.name),owners}
}
export function assignmentProblems(audit:ComponentAssignmentAudit){
 const list=(values:number[])=>values.slice(0,32).join(', ')+(values.length>32?' 외 '+(values.length-32)+'개':'')
 return [audit.duplicates.length?'중복 배정: '+list(audit.duplicates.map(v=>v.id)):null,
  audit.missing.length?'미배정: '+list(audit.missing):null,audit.unknown.length?'존재하지 않는 번호: '+list(audit.unknown):null,
  audit.emptyParts.length?'조각 없는 파트: '+audit.emptyParts.slice(0,8).join(', '):null].filter((s):s is string=>!!s)
}
/** Transfer ownership, never silently duplicate a sprite or delete a part.
 * Clicking an already selected owner explicitly unassigns that component.
 * Empty owners are left for the user to refill or remove. */
export function toggleComponentOwner(plan:AssemblyPlan,id:number,owner:string|null){
 const selected=owner===null?plan.ignored.includes(id):plan.parts.find(p=>p.id===owner)?.components.includes(id)
 if(owner!==null&&!plan.parts.some(p=>p.id===owner))return plan
 if(selected)return {...plan,ignored:owner===null?plan.ignored.filter(i=>i!==id):plan.ignored,
  parts:plan.parts.map(p=>p.id===owner?{...p,components:p.components.filter(i=>i!==id)}:p)}
 return {...plan,ignored:owner===null?[...plan.ignored.filter(i=>i!==id),id]:plan.ignored.filter(i=>i!==id),
 parts:plan.parts.map(p=>({...p,components:p.id===owner?[...p.components.filter(i=>i!==id),id]:p.components.filter(i=>i!==id)}))}
}
export function excludeAssemblyPart(plan:AssemblyPlan,partId:string):AssemblyPlan{
 const removed=plan.parts.find(p=>p.id===partId);if(!removed)return plan
 const parts=plan.parts.filter(p=>p.id!==partId).map(p=>p.parentId===partId?{...p,parentId:null}:p)
 const used=new Set(parts.flatMap(p=>p.components))
 return {...plan,parts,ignored:[...new Set([...plan.ignored.filter(id=>!used.has(id)),...removed.components.filter(id=>!used.has(id))])]}
}

export type Component={id:number;box:Box;pixels:number}
export type AlphaCleanup={reason?:'component-count'|'sheet-connected';threshold:number;omittedPixels:number;omittedAlphaSum:number;fringePixels:number}
export type Inventory={width:number;height:number;labels:Uint16Array;components:Component[];cleanup?:AlphaCleanup}
export class AssemblyInputError extends Error {
 constructor(message:string,readonly code='ASSEMBLY_INVALID_PLAN'){super(message);this.name='AssemblyInputError'}
}
class ComponentCountError extends AssemblyInputError {}

/** Identify 8-connected alpha cores. Exact mode retains every nonzero-alpha
 * pixel. Noise fallback uses a small threshold to divide weak alpha bridges,
 * then gives adjacent antialias pixels back to unambiguous neighbouring parts.
 * Never blur, recolor, modify or merge the original PNG. */
export function componentInventory(rgba:Uint8Array,width:number,height:number,threshold=1,minimumPixels=1):Inventory {
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>12_000_000||rgba.length!==width*height*4)throw new AssemblyInputError('파트 시트 픽셀 한도 초과','ASSEMBLY_PIXEL_LIMIT')
 const n=width*height,labels=new Uint16Array(n),queue=new Uint32Array(n),components:Component[]=[]
 const visit=65535
 for(let i=0;i<n;i++){
  if(rgba[4*i+3]<threshold||labels[i])continue
  let head=0,tail=1,minX=width,minY=height,maxX=-1,maxY=-1
  queue[0]=i;labels[i]=visit
  while(head<tail){
   const k=queue[head++],x=k%width,y=Math.floor(k/width)
   minX=Math.min(x,minX);minY=Math.min(y,minY);maxX=Math.max(x,maxX);maxY=Math.max(y,maxY)
   for(let yy=Math.max(0,y-1);yy<=Math.min(height-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(width-1,x+1);xx++){
    const j=yy*width+xx
    if(!labels[j]&&rgba[4*j+3]>=threshold){labels[j]=visit;queue[tail++]=j}
   }
  }
  if(tail<minimumPixels)continue
  if(components.length>=512)throw new ComponentCountError('파트 시트의 분리된 조각이 512개를 초과했습니다. 여백이 있는 깨끗한 시트가 필요합니다.','ASSEMBLY_COMPONENT_LIMIT')
  const id=components.length+1
  for(let j=0;j<tail;j++)labels[queue[j]]=id
  components.push({id,box:{x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1},pixels:tail})
 }
 if(components.length<2)throw new ComponentCountError('서로 떨어져 있는 투명 파트 두 개 이상이 필요합니다. 연결된 시트는 다시 생성하거나 분리해 주세요.','ASSEMBLY_ALPHA_EMPTY')
 if(threshold===1&&minimumPixels===1)return {width,height,labels,components}
 // Restore only a one-pixel fringe bordering exactly one retained core. A
 // faint bridge can never grow across the canvas or connect two labelled parts.
 let fringePixels=0,omittedPixels=0,omittedAlphaSum=0,tail=0
 const candidates=new Uint16Array(n)
 for(let i=0;i<n;i++){
  const alpha=rgba[4*i+3]
  if(!alpha||labels[i]||alpha>=threshold)continue
  const x=i%width,y=Math.floor(i/width);let chosen=0,ambiguous=false
  for(let yy=Math.max(0,y-1);yy<=Math.min(height-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(width-1,x+1);xx++){
   const near=labels[yy*width+xx]
   if(!near||near===visit)continue
   if(chosen&&chosen!==near)ambiguous=true
   else chosen=near
  }
  if(chosen&&!ambiguous){candidates[i]=chosen;queue[tail++]=i}
 }
 for(let j=0;j<tail;j++){
  const i=queue[j],id=candidates[i],c=components[id-1],x=i%width,y=Math.floor(i/width),b=c.box
  const rx=Math.max(b.x+b.width,x+1),by=Math.max(b.y+b.height,y+1)
  b.x=Math.min(b.x,x);b.y=Math.min(b.y,y);b.width=rx-b.x;b.height=by-b.y
  labels[i]=id;c.pixels++;fringePixels++
 }
 for(let i=0;i<n;i++){
  if(labels[i]===visit)labels[i]=0
  if(!labels[i]&&rgba[4*i+3]){omittedPixels++;omittedAlphaSum+=rgba[4*i+3]}
 }
 return {width,height,labels,components,cleanup:{threshold,omittedPixels,omittedAlphaSum,fringePixels}}
}
/** Backward compatible: clean sheets keep exactly the old component IDs.
 * Only retry count failures, never arbitrary input or actual I/O failures. */
export function recognizeSheetComponents(rgba:Uint8Array,width:number,height:number):Inventory {
 let reason:'component-count'|'sheet-connected'='component-count',lastCode='ASSEMBLY_COMPONENT_LIMIT'
 try{return componentInventory(rgba,width,height)}catch(e){if(!(e instanceof ComponentCountError))throw e;reason=e.code==='ASSEMBLY_ALPHA_EMPTY'?'sheet-connected':'component-count';lastCode=e.code}
 for(const [threshold,minPixels] of [[16,1],[16,3],[32,3]]){
  try{const r=componentInventory(rgba,width,height,threshold,minPixels);if(r.cleanup)r.cleanup.reason=reason;return r}catch(e){if(!(e instanceof ComponentCountError))throw e;lastCode=e.code}
 }
 throw new AssemblyInputError('파트 조각을 안전하게 인식할 수 없습니다. 서로 떨어진 투명 파트를 준비해 주세요. 원본 후보는 PNG로 다운로드할 수 있습니다.',lastCode)
}
function groupBox(items:Component[]):Box {
 const x=Math.min(...items.map(v=>v.box.x)),y=Math.min(...items.map(v=>v.box.y))
 return{x,y,width:Math.max(...items.map(v=>v.box.x+v.box.width))-x,height:Math.max(...items.map(v=>v.box.y+v.box.height))-y}
}
function targetBox(target:AssemblyPlan['parts'][number]['target'],w:number,h:number):Box {
 if(target.x+target.width>1+1e-9||target.y+target.height>1+1e-9)throw new AssemblyInputError('파트 배치가 원본 캔버스 밖입니다.')
 const x=Math.min(w-1,Math.round(target.x*w)),y=Math.min(h-1,Math.round(target.y*h))
 return{x,y,width:Math.max(1,Math.min(w-x,Math.round((target.x+target.width)*w)-x)),height:Math.max(1,Math.min(h-y,Math.round((target.y+target.height)*h)-y))}
}
export function validateAssembly(input:unknown,inventory:Inventory,width:number,height:number){
 const plan=assemblyPlan.parse(input)
 const problems=assignmentProblems(auditComponentAssignments(plan,inventory.components.map(c=>c.id)))
 if(problems.length)throw new AssemblyInputError('모든 시트 조각은 정확히 한 파트 또는 제외 목록에 지정해야 합니다. · '+problems.join(' / '))
 if(plan.parts.length<2)throw new AssemblyInputError('조립 파트는 두 개 이상이어야 합니다.')
 const byId=new Map(plan.parts.map(p=>[p.id,p]))
 const limb=new Set(['sleeve','upper_arm','forearm','hand','leg','thigh','shin','foot','boot','tail'])
 const central=new Set(['neck','chest','torso','hips','face'])
 for(const p of plan.parts){
  let parent=p.parentId,seen=new Set([p.id])
  while(parent!==null){
   if(seen.has(parent))throw new AssemblyInputError('파트 부모 순환')
   seen.add(parent);const entry=byId.get(parent)
   if(!entry)throw new AssemblyInputError('파트 부모가 누락되었습니다.')
   if(central.has(p.role)&&limb.has(entry.role))throw new AssemblyInputError('몸통·얼굴·골반 등 중심 파트는 팔·옷소매·다리·꼬리의 자식일 수 없습니다.')
   if(limb.has(p.role)&&limb.has(entry.role)&&p.side!=='center'&&entry.side!=='center'&&entry.side!==p.side)throw new AssemblyInputError('좌우 팔다리 부모가 일치하지 않습니다.')
   parent=entry.parentId
  }
  targetBox(p.target,width,height)
 }
 const converted:SemanticPlan=semanticPlan.parse({parts:plan.parts.map(p=>{
  const {x,y,width:w,height:h}=p.target,r=Math.min(1,x+w),b=Math.min(1,y+h)
  return {id:p.id,name:p.name,role:p.role,side:p.side,parentId:p.parentId,zOrder:p.zOrder,points:[[x,y],[r,y],[r,b],[x,b]],pivot:p.pivot,joint:p.joint}
 })})
 const geometry=plan.parts.map(p=>({part:p,source:groupBox(p.components.map(i=>inventory.components.find(v=>v.id===i)!)),target:targetBox(p.target,width,height)}))
 if(geometry.reduce((n,v)=>n+v.source.width*v.source.height+v.target.width*v.target.height,0)>24_000_000)throw new AssemblyInputError('조립 파트 픽셀 합계 한도 초과')
 return {plan,converted,geometry}
}
/** Extract only the selected component labels, including antialiased edge pixels. */
export function extractComponents(rgba:Uint8Array,inventory:Inventory,ids:number[],box:Box){
 const chosen=new Set(ids),out=new Uint8Array(box.width*box.height*4)
 for(let y=0;y<box.height;y++)for(let x=0;x<box.width;x++){
  const k=(y+box.y)*inventory.width+x+box.x
  if(chosen.has(inventory.labels[k]))out.set(rgba.subarray(4*k,4*k+4),4*(y*box.width+x))
 }
 return out
}
export function placedPart(p:AssemblyPlan['parts'][number],target:Box,rgba:Uint8Array):DecomposedPart{
 if(rgba.length!==target.width*target.height*4)throw new AssemblyInputError('파트 크기 오류')
 const visibleMask=new Uint8Array(target.width*target.height)
 let visible=0
 for(let i=0;i<visibleMask.length;i++)if(rgba[4*i+3]){visibleMask[i]=255;visible++}
 if(!visible)throw new AssemblyInputError('배치 후 보이는 픽셀이 없는 파트입니다.')
 return {id:p.id,name:p.name,role:p.role,side:p.side,parentId:p.parentId,zOrder:p.zOrder,pivot:p.pivot,joint:p.joint,box:target,rgba,visibleMask,repairMask:new Uint8Array(visibleMask.length),visiblePixels:visible,repairPixels:0,repairRequestedPixels:0,repairFilledPixels:0}
}
