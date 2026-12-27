import {MAX_SEMANTIC_PARTS} from './rig-limits.ts'
import {z} from 'zod'
import {semanticPlan,partSchema,type SemanticPlan,type SemanticPoint} from './decomposition.ts'
const point=z.tuple([z.number().min(0).max(1),z.number().min(0).max(1)])
const polygon=z.array(point).min(3).max(96),id=z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
export const anchoredOcclusion=z.strictObject({parts:z.array(z.strictObject({
 id,parentId:id.nullable(),zOrder:z.int().min(0).max(255),pivot:point,joint:point.optional(),
 occludedBy:z.array(id).max(16).optional(),repairPoints:polygon.optional(),repairHoles:z.array(polygon).max(8).optional()
})).min(1).max(MAX_SEMANTIC_PARTS)})
export type AnchoredOcclusion=z.infer<typeof anchoredOcclusion>
// Phase one is only geometry. Hierarchy and hidden repair requirements belong
// exclusively to phase two. Keep zOrder provisional to resolve visible overlap.
export const anchoredVisibleInput=z.strictObject({parts:z.array(partSchema.omit({
 parentId:true,joint:true,repairPoints:true,repairHoles:true,occludedBy:true
}).extend({pivot:point.optional()})).min(1).max(MAX_SEMANTIC_PARTS)})
const same=(a:unknown,b:unknown)=>Array.isArray(a)&&Array.isArray(b)&&a.length===2&&b.length===2&&a[0]===b[0]&&a[1]===b[1]
// An explicitly repeated closing vertex or consecutive duplicate has exactly
// the same geometric boundary. Never simplify, rescale or guess a bad polygon.
function dedupeRing(raw:unknown):unknown{
 if(!Array.isArray(raw))return raw
 const out=raw.filter((v,i)=>!i||!same(v,raw[i-1]))
 if(out.length>1&&same(out[0],out[out.length-1]))out.pop()
 return out
}
/** Strictly normalize the two equivalent output representations used by
 * provider structured JSON: null optional fields and closed polygon rings.
 * No inferred coordinates, parent links, layer order or hidden geometry. */
export function parseAnchoredOcclusion(input:unknown):AnchoredOcclusion{
 const root=input as {parts?:unknown}
 const candidate=root&&typeof root==='object'&&!Array.isArray(root)&&Array.isArray(root.parts)
  ? {...root,parts:root.parts.map(v=>{
   if(!v||typeof v!=='object'||Array.isArray(v))return v
   const {joint,repairPoints,repairHoles,...rest}=v
   return {...rest,...(joint==null?{}:{joint}),...(repairPoints==null?{}:{repairPoints:dedupeRing(repairPoints)}),
    ...(repairHoles==null?{}:{repairHoles:Array.isArray(repairHoles)?repairHoles.map(dedupeRing):repairHoles})}
  })}:input
 return anchoredOcclusion.parse(candidate)
}
export function parseAnchoredVisible(input:unknown):SemanticPlan{
 const root=input as {parts?:unknown}
 const candidate=root&&typeof root==='object'&&!Array.isArray(root)&&Array.isArray(root.parts)
  ? {...root,parts:root.parts.map(v=>{
   if(!v||typeof v!=='object'||Array.isArray(v))return v
   const {parentId:_parent,joint:_joint,repairPoints:_repair,repairHoles:_holes,occludedBy:_occluded,...visible}=v
   return {...visible,points:dedupeRing(visible.points),...(Array.isArray(visible.holes)?{holes:visible.holes.map(dedupeRing)}:{})}
  })}:input
 const first=anchoredVisibleInput.parse(candidate)
 return semanticPlan.parse({parts:first.parts.map(v=>{
  const pivot:SemanticPoint=v.pivot??[v.points.reduce((sum,p)=>sum+p[0],0)/v.points.length,v.points.reduce((sum,p)=>sum+p[1],0)/v.points.length]
  return {...v,parentId:null,pivot}
 })})
}
/** First pass is strictly visible source geometry, no generated pixel or hidden mask. */
export function visibleOnly(input:unknown):SemanticPlan{
 const plan=semanticPlan.parse(input)
 return semanticPlan.parse({parts:plan.parts.map(({repairPoints,repairHoles,occludedBy,...visible})=>visible)})
}
/** The second stage can change only hierarchy, order, joints and hidden masks. */
export function mergeAnchoredOcclusion(first:SemanticPlan,input:unknown):SemanticPlan{
 const visible=visibleOnly(first),order=parseAnchoredOcclusion(input),byId=new Map(order.parts.map(p=>[p.id,p]))
 if(byId.size!==visible.parts.length||order.parts.length!==visible.parts.length||visible.parts.some(p=>!byId.has(p.id))){
  const missing=visible.parts.filter(p=>!byId.has(p.id)).map(p=>p.id),extra=order.parts.filter((p,i)=>!visible.parts.some(v=>v.id===p.id)||order.parts.findIndex(v=>v.id===p.id)!==i).map(p=>p.id)
  throw Error('가림 분석은 승인한 모든 기존 파트 ID를 정확히 한 번 포함해야 합니다.'+(missing.length?' 누락: '+missing.slice(0,6).join(', '):'')+(extra.length?' 중복·추가: '+extra.slice(0,6).join(', '):''))
 }
 const merged=semanticPlan.parse({parts:visible.parts.map(p=>({...p,...byId.get(p.id)!}))})
 const byParent=new Map(merged.parts.map(p=>[p.id,p]))
 const central=new Set(['neck','chest','torso','hips','face']),limb=new Set(['sleeve','upper_arm','forearm','hand','leg','thigh','shin','foot','boot','tail'])
 for(const p of merged.parts){
  let parent=p.parentId
  while(parent&&parent!=='base'){
   const a=byParent.get(parent)!
   if(central.has(p.role)&&limb.has(a.role))throw Error(p.id+' · parentId · 몸통·얼굴·골반은 팔다리·꼬리의 자식일 수 없습니다.')
   if(limb.has(p.role)&&limb.has(a.role)&&p.side!=='center'&&a.side!=='center'&&p.side!==a.side)throw Error(p.id+' · parentId · 좌우 관절 관계를 확인하세요.')
   parent=a.parentId
  }
 }
 return merged
}

// Deterministic legend shared by actual cut masks, the review UI and AI.
export function anchorPartColor(i:number):[number,number,number]{
 const h=(i*.618033988749895)%1*6,c=.83,x=c*(1-Math.abs(h%2-1)),m=.13
 const rgb=h<1?[c,x,0]:h<2?[x,c,0]:h<3?[0,c,x]:h<4?[0,x,c]:h<5?[x,0,c]:[c,0,x]
 return rgb.map(v=>Math.round((v+m)*255)) as [number,number,number]
}
