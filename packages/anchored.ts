import {z} from 'zod'
import {semanticPlan,type SemanticPlan} from './decomposition.ts'
const point=z.tuple([z.number().min(0).max(1),z.number().min(0).max(1)])
const polygon=z.array(point).min(3).max(96),id=z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
export const anchoredOcclusion=z.strictObject({parts:z.array(z.strictObject({
 id,parentId:id.nullable(),zOrder:z.int().min(0).max(255),pivot:point,joint:point.optional(),
 occludedBy:z.array(id).max(16).optional(),repairPoints:polygon.optional(),repairHoles:z.array(polygon).max(8).optional()
})).min(1).max(32)})
export type AnchoredOcclusion=z.infer<typeof anchoredOcclusion>
/** First pass is strictly visible source geometry, no generated pixel or hidden mask. */
export function visibleOnly(input:unknown):SemanticPlan{
 const plan=semanticPlan.parse(input)
 return semanticPlan.parse({parts:plan.parts.map(({repairPoints,repairHoles,occludedBy,...visible})=>visible)})
}
/** The second stage can change only hierarchy, order, joints and hidden masks. */
export function mergeAnchoredOcclusion(first:SemanticPlan,input:unknown):SemanticPlan{
 const visible=visibleOnly(first),order=anchoredOcclusion.parse(input),byId=new Map(order.parts.map(p=>[p.id,p]))
 if(byId.size!==visible.parts.length||order.parts.length!==visible.parts.length||visible.parts.some(p=>!byId.has(p.id)))throw Error('가림 분석은 승인한 모든 기존 파트 ID를 정확히 한 번 포함해야 합니다.')
 const merged=semanticPlan.parse({parts:visible.parts.map(p=>({...p,...byId.get(p.id)!}))})
 const byParent=new Map(merged.parts.map(p=>[p.id,p]))
 const central=new Set(['neck','chest','torso','hips','face']),limb=new Set(['sleeve','upper_arm','forearm','hand','leg','boot','tail'])
 for(const p of merged.parts){
  let parent=p.parentId
  while(parent&&parent!=='base'){
   const a=byParent.get(parent)!
   if(central.has(p.role)&&limb.has(a.role))throw Error('몸통·얼굴·골반은 팔다리·꼬리의 자식일 수 없습니다.')
   if(limb.has(p.role)&&limb.has(a.role)&&p.side!=='center'&&a.side!=='center'&&p.side!==a.side)throw Error('좌우 관절 관계를 확인하세요.')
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
