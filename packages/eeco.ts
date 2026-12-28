// Native-canvas evidence, produced before generating any part artwork.
// Ordinals are local to the sorted plan. 0 = no evidence, 255 = disputed.
import type {DdayPlan,DdayTarget} from './dday.ts'
import type {Box,SemanticPlan,SemanticPart} from './decomposition.ts'
import {bounds,tileFor} from './parallel-dday.ts'
import type {SourceAnchors,XY} from './dday-quality.ts'

export function orderByOcclusion(plan:DdayPlan):DdayPlan {
 const pending=new Map(plan.parts.map(p=>[p.id,new Set(p.occludedBy)]))
 for(const [id,refs] of pending)for(const ref of refs){
  if(id===ref)throw Error('자기 가림 참조: '+id)
  if(!pending.has(ref))throw Error('가림 대상 ID 누락: '+id+' → '+ref)
 }
 const parts:DdayTarget[]=[]
 while(pending.size){
  const next=plan.parts.find(p=>pending.has(p.id)&&!pending.get(p.id)!.size)
  if(!next)throw Error('가림 순환 · 앞/뒤 레이어를 분리하세요: '+[...pending].map(([k,v])=>k+'←'+[...v].join(',')).join(' / ').slice(0,300))
  parts.push({...next,...(next.occludedBy?{occludedBy:[...new Set(next.occludedBy)]}:{})})
  pending.delete(next.id)
  for(const deps of pending.values())deps.delete(next.id)
 }
 return {parts}
}

type Hints={box:Box;positive:Set<number>;negative:Set<number>;features:Set<number>}
const inside=(x:number,y:number,b:Box)=>x>=b.x&&y>=b.y&&x<b.x+b.width&&y<b.y+b.height
export function sourceHints(plan:DdayPlan,fixed:SourceAnchors,w:number,h:number):Hints[]{
 return plan.parts.map((p,i)=>{
  const box=bounds(p.visibleRegion??p.region,w,h),crop=tileFor(p,i,w,h,0).crop
  const positive=new Set<number>(),negative=new Set<number>(),features=new Set<number>()
  for(const [u,v,sign] of p.samPoints??[]){
   const x=Math.min(w-1,Math.floor(u*w)),y=Math.min(h-1,Math.floor(v*h))
   if(!sign)negative.add(y*w+x)
   else if(inside(x,y,box)&&inside(x,y,crop))positive.add(y*w+x)
  }
  for(const a of fixed.parts.find(q=>q.id===p.id)?.anchors??[]){
   const x=Math.floor(a.x),y=Math.floor(a.y)
   if(a.kind==='feature'&&inside(x,y,box)&&inside(x,y,crop))features.add(y*w+x)
  }
  return {box,positive,negative,features}
 })
}

// Flood only from actual original interior landmarks. If an entire connected
// surface leaks out of its predicted support, reject it rather than cutting
// it at the box. A second, looser edge threshold tests stability.
export function originalEvidence(src:Uint8Array,w:number,h:number,hints:Hints[]){
 const n=w*h
 if(src.length!==4*n||hints.length>63)throw Error('EECO 원본 크기 또는 파트 수 오류')
 const seeds=new Uint8Array(n),seen=new Uint8Array(n),queue=new Int32Array(n)
 const starts:number[]=[]
 for(const [i,a] of hints.entries())for(const j of new Set([...a.features,...a.positive])){
  if(src[4*j+3]<245)continue
  if(!seeds[j])starts.push(j)
  seeds[j]=seeds[j]&&seeds[j]!==i+1?255:i+1
 }
 function pass(limit:number){
  seen.fill(0)
  const out=new Uint8Array(n)
  for(const start of starts){
   if(seen[start])continue
   const id=seeds[start],hint=hints[id-1]
   let head=0,end=1,conflict=id===255,escaped=false,hits=0,anchors=0
   queue[0]=start;seen[start]=1
   while(head<end){
    const j=queue[head++],x=j%w,y=Math.floor(j/w),s=j*4
    if(seeds[j]){hits++;if(seeds[j]!==id)conflict=true}
    if(hint){
     if(hint.features.has(j))anchors++
     if(hint.negative.has(j))conflict=true
     if(!inside(x,y,hint.box))escaped=true
    }
    for(const d of [-1,1,-w,w]){
     const k=j+d,t=k*4
     if(k<0||k>=n||seen[k]||d===-1&&!x||d===1&&x===w-1||src[t+3]<245)continue
     if(Math.max(Math.abs(src[t]-src[s]),Math.abs(src[t+1]-src[s+1]),Math.abs(src[t+2]-src[s+2]))>limit)continue
     seen[k]=1;queue[end++]=k
    }
   }
   if(conflict||!escaped&&anchors&&hits>=2)
    for(let i=0;i<end;i++)out[queue[i]]=conflict?255:id
  }
  return out
 }
 const a=pass(14),b=pass(24)
 for(let j=0;j<n;j++)if(a[j]!==b[j])a[j]=b[j]===255?255:0
 return a
}

export function samHintPlan(plan:DdayPlan,hints:Hints[],w:number,h:number):SemanticPlan{
 return {parts:plan.parts.map((p,i)=>{
  const [l,t,r,b]=p.visibleRegion??p.region,a=hints[i]
  const points=(set:Set<number>,sign:0|1)=>[...set].map(k=>[(k%w+.5)/w,(Math.floor(k/w)+.5)/h,sign] as [number,number,0|1])
  return {id:p.id,name:p.name,role:p.role,side:p.side,zOrder:plan.parts.length-i,parentId:null,
   pivot:[(l+r)/2,(t+b)/2],points:[[l,t],[r,t],[r,b],[l,b]],
   samPoints:[...points(a.negative,0),...points(new Set([...a.positive,...a.features]),1)].slice(0,16)}
 })}
}

// Consume each binary prediction BEFORE the normal SAM path collapses
// competing labels by z-order. Never infer ownership just from a mask score.
export function addSamEvidence(map:Uint8Array,src:Uint8Array,w:number,hints:Hints[],i:number,mask:Uint8Array,score:number){
 const a=hints[i]
 if(!a||score<.8||mask.length!==map.length||!a.features.size||!a.positive.size)return
 if([...a.positive,...a.features].some(j=>!mask[j])||[...a.negative].some(j=>mask[j]))return
 if(hints.some((p,k)=>k!==i&&[...p.features,...p.positive].some(j=>mask[j])))return
 let area=0,outside=0
 for(let j=0;j<mask.length;j++)if(mask[j]&&src[j*4+3]){
  area++
  if(!inside(j%w,Math.floor(j/w),a.box))outside++
 }
 if(!area||outside>Math.max(2,area*.02))return
 for(let j=0;j<mask.length;j++)if(mask[j]&&src[j*4+3]>=245&&inside(j%w,Math.floor(j/w),a.box)){
  map[j]=map[j]&&map[j]!==i+1?255:i+1
 }
}

// Actual supported pixels, never a fabricated copy of the reference joint.
export function observeJoint(rgba:Uint8Array,b:Box,p:XY,r:number){
 let x=0,y=0,n=0
 for(let v=Math.max(b.y,Math.floor(p.y-r));v<Math.min(b.y+b.height,p.y+r);v++)
  for(let u=Math.max(b.x,Math.floor(p.x-r));u<Math.min(b.x+b.width,p.x+r);u++){
   if(Math.hypot(u+.5-p.x,v+.5-p.y)>r||rgba[((v-b.y)*b.width+u-b.x)*4+3]<128)continue
   x+=u+.5;y+=v+.5;n++
  }
 return n>=3?{x:x/n,y:y/n}:undefined
}

const parents:Partial<Record<SemanticPart['role'],string[]>>={
 chest:['torso'],neck:['chest','torso'],face:['neck','chest','torso'],hips:['torso'],
 eye:['face'],mouth:['face'],brow:['face'],hair:['face'],front_hair:['face'],back_hair:['face'],
 upper_arm:['chest','torso'],forearm:['upper_arm'],hand:['forearm','sleeve'],
 sleeve:['upper_arm','forearm','chest','torso'],skirt:['hips','torso'],tail:['hips','torso'],
 leg:['hips','torso'],thigh:['hips','torso'],shin:['thigh'],foot:['shin','leg'],boot:['foot','shin','leg']
}
// Parent direction follows role anatomy, never front-to-back drawing order.
// Only bind unambiguous shared joints that both output layers support.
export function bindJoints(plan:SemanticPlan,fixed:SourceAnchors,w:number,h:number,
 layers:{id:string;box:Box;rgba:Uint8Array}[]){
 const byId=new Map(layers.map(l=>[l.id,l]))
 const parts=plan.parts.map(p=>{
  for(const role of parents[p.role]??[]){
   const pairs=fixed.joints.flatMap(j=>{
    if(!j.parts.includes(p.id))return []
    const parent=plan.parts.find(q=>q.id!==p.id&&j.parts.includes(q.id)&&q.role===role)
    if(!parent||p.side!=='center'&&parent.side!=='center'&&parent.side!==p.side)return []
    if(!j.parts.every(id=>{const l=byId.get(id);return l&&observeJoint(l.rgba,l.box,j,5)}))return []
    return [{parent,j}]
   })
   if(pairs.length>1)break
   if(pairs.length){
    const {parent,j}=pairs[0],joint:SemanticPart['pivot']=[j.x/w,j.y/h]
    return {...p,parentId:parent.id,pivot:joint,joint}
   }
  }
  return p
 })
 return {parts}
}

// A pair of long, opposed straight edges with torso visible between them
// can make a seam even when the composite has no transparent holes.
// Use the observed alpha edges, never the declared box or anatomical side.
type RasterPart=Pick<import('./decomposition.ts').DecomposedPart,'id'|'role'|'box'|'rgba'|'zOrder'>
export function sleeveSeam(parts:RasterPart[]){
 const bodies=parts.filter(p=>p.role==='torso'||p.role==='chest')
 const sleeves=parts.filter(p=>p.role==='sleeve')
 if(!bodies.length||sleeves.length<2)return
 const alpha=(p:RasterPart,x:number,y:number)=>inside(x,y,p.box)?p.rgba[((y-p.box.y)*p.box.width+x-p.box.x)*4+3]:0
 const edges=sleeves.map(p=>{
  const {x,y,width,height}=p.box
  const rows=new Map<number,[number,number]>()
  for(let v=y;v<y+height;v++){
   let l=x,r=x+width-1
   while(l<=r&&alpha(p,l,v)<128)l++
   while(r>=l&&alpha(p,r,v)<128)r--
   if(r-l>=2)rows.set(v,[l,r])
  }
  return {p,rows}
 })
 let best:{ids:string[];x0:number;x1:number;y:number;length:number;message:string}|undefined
 for(const a of edges)for(const b of edges){
  if(a===b)continue
  let prev=-2,length=0,left=-1,right=-1
  for(const [y,[,x0]] of a.rows){
   const x1=b.rows.get(y)?.[0]
   if(x1===undefined||x1-x0<2||x1-x0>Math.max(4,Math.min(a.p.box.width,b.p.box.width)*.12))continue
   if(!bodies.some(p=>p.zOrder<Math.min(a.p.zOrder,b.p.zOrder)&&alpha(p,Math.floor((x0+x1)/2),y)>=128))continue
   length=y===prev+1&&x0===left&&x1===right?length+1:1
   left=x0;right=x1;prev=y
   if(length<Math.max(12,.1*Math.min(a.rows.size,b.rows.size))||length<=(best?.length??0))continue
   const start=y-length+1
   best={ids:[a.p.id,b.p.id],x0,x1,y:start,length,
    message:'소매 사이 몸판에 수직 절단선 의심 (x='+x0+' / '+x1+', y='+start+'~'+y+'). 양 소매를 각각 숨겨 중앙 의상선이 따라가는지 확인하세요.'}
  }
 }
 return best
}
