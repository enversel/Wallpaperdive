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
 })).min(1).max(32),
 ignored:z.array(componentId).max(512).default([])
})
export type AssemblyPlan=z.infer<typeof assemblyPlan>
export type Component={id:number;box:Box;pixels:number}
export type Inventory={width:number;height:number;labels:Uint16Array;components:Component[]}

/** Every nonzero-alpha pixel is assigned by 8-neighbour connectivity, no luminance/color guess. */
export function componentInventory(rgba:Uint8Array,width:number,height:number):Inventory {
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>12_000_000||rgba.length!==width*height*4)throw Error('파트 시트 픽셀 한도 초과')
 const n=width*height,labels=new Uint16Array(n),queue=new Uint32Array(n),components:Component[]=[]
 for(let i=0;i<n;i++){
  if(!rgba[4*i+3]||labels[i])continue
  if(components.length>=512)throw Error('파트 시트의 분리된 조각이 너무 많습니다. 여백이 있는 깨끗한 시트를 사용하세요.')
  const id=components.length+1;let head=0,tail=1,minX=width,minY=height,maxX=-1,maxY=-1
  queue[0]=i;labels[i]=id
  while(head<tail){
   const k=queue[head++],x=k%width,y=Math.floor(k/width)
   minX=Math.min(x,minX);minY=Math.min(y,minY);maxX=Math.max(x,maxX);maxY=Math.max(y,maxY)
   for(let yy=Math.max(0,y-1);yy<=Math.min(height-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(width-1,x+1);xx++){
    const j=yy*width+xx
    if(!labels[j]&&rgba[4*j+3]){labels[j]=id;queue[tail++]=j}
   }
  }
  components.push({id,box:{x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1},pixels:tail})
 }
 if(components.length<2)throw Error('서로 떨어져 있는 투명 파트 두 개 이상이 필요합니다. 연결된 시트는 다시 생성하거나 분리해 주세요.')
 return {width,height,labels,components}
}
function groupBox(items:Component[]):Box {
 const x=Math.min(...items.map(v=>v.box.x)),y=Math.min(...items.map(v=>v.box.y))
 return{x,y,width:Math.max(...items.map(v=>v.box.x+v.box.width))-x,height:Math.max(...items.map(v=>v.box.y+v.box.height))-y}
}
function targetBox(target:AssemblyPlan['parts'][number]['target'],w:number,h:number):Box {
 if(target.x+target.width>1+1e-9||target.y+target.height>1+1e-9)throw Error('파트 배치가 원본 캔버스 밖입니다.')
 const x=Math.min(w-1,Math.round(target.x*w)),y=Math.min(h-1,Math.round(target.y*h))
 return{x,y,width:Math.max(1,Math.min(w-x,Math.round((target.x+target.width)*w)-x)),height:Math.max(1,Math.min(h-y,Math.round((target.y+target.height)*h)-y))}
}
export function validateAssembly(input:unknown,inventory:Inventory,width:number,height:number){
 const plan=assemblyPlan.parse(input)
 const listed=[...plan.ignored,...plan.parts.flatMap(p=>p.components)]
 if(new Set(listed).size!==listed.length||listed.length!==inventory.components.length||listed.some(i=>!inventory.components.some(v=>v.id===i)))throw Error('모든 시트 조각은 정확히 한 파트 또는 제외 목록에 지정해야 합니다.')
 if(plan.parts.length<2)throw Error('조립 파트는 두 개 이상이어야 합니다.')
 const byId=new Map(plan.parts.map(p=>[p.id,p]))
 const limb=new Set(['sleeve','upper_arm','forearm','hand','leg','boot','tail'])
 const central=new Set(['neck','chest','torso','hips','face'])
 for(const p of plan.parts){
  let parent=p.parentId,seen=new Set([p.id])
  while(parent!==null){
   if(seen.has(parent))throw Error('파트 부모 순환')
   seen.add(parent);const entry=byId.get(parent)
   if(!entry)throw Error('파트 부모가 누락되었습니다.')
   if(central.has(p.role)&&limb.has(entry.role))throw Error('몸통·얼굴·골반 등 중심 파트는 팔·옷소매·다리·꼬리의 자식일 수 없습니다.')
   if(limb.has(p.role)&&limb.has(entry.role)&&p.side!=='center'&&entry.side!=='center'&&entry.side!==p.side)throw Error('좌우 팔다리 부모가 일치하지 않습니다.')
   parent=entry.parentId
  }
  targetBox(p.target,width,height)
 }
 const converted:SemanticPlan=semanticPlan.parse({parts:plan.parts.map(p=>{
  const {x,y,width:w,height:h}=p.target,r=Math.min(1,x+w),b=Math.min(1,y+h)
  return {id:p.id,name:p.name,role:p.role,side:p.side,parentId:p.parentId,zOrder:p.zOrder,points:[[x,y],[r,y],[r,b],[x,b]],pivot:p.pivot,joint:p.joint}
 })})
 const geometry=plan.parts.map(p=>({part:p,source:groupBox(p.components.map(i=>inventory.components.find(v=>v.id===i)!)),target:targetBox(p.target,width,height)}))
 if(geometry.reduce((n,v)=>n+v.source.width*v.source.height+v.target.width*v.target.height,0)>24_000_000)throw Error('조립 파트 픽셀 합계 한도 초과')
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
 if(rgba.length!==target.width*target.height*4)throw Error('파트 크기 오류')
 const visibleMask=new Uint8Array(target.width*target.height)
 let visible=0
 for(let i=0;i<visibleMask.length;i++)if(rgba[4*i+3]){visibleMask[i]=255;visible++}
 if(!visible)throw Error('배치 후 보이는 픽셀이 없는 파트입니다.')
 return {id:p.id,name:p.name,role:p.role,side:p.side,parentId:p.parentId,zOrder:p.zOrder,pivot:p.pivot,joint:p.joint,box:target,rgba,visibleMask,repairMask:new Uint8Array(visibleMask.length),visiblePixels:visible,repairPixels:0,repairRequestedPixels:0,repairFilledPixels:0}
}
