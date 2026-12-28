import type {Box,DecomposedPart} from './decomposition.ts'
import {fitSimilarity,type Landmark,type Alignment,type Similarity} from './dday-sheet-alignment.ts'

export type XY={x:number;y:number}
export type FixedAnchor=XY&{id:string;label:string;kind:'feature'|'edge'}
export type SharedJoint=XY&{id:string;label:string;parts:[string,string];visible:boolean}
export type SourceAnchors={parts:{id:string;anchors:FixedAnchor[]}[];joints:SharedJoint[]}
export const GLOBAL_SILHOUETTE_MIN=.94, LOCAL_SILHOUETTE_MIN=.88
const inside=(p:XY,b:Box)=>p.x>=b.x&&p.y>=b.y&&p.x<b.x+b.width&&p.y<b.y+b.height
export function support(raw:Uint8Array,b:Box,p:XY,r:number){
 if(!inside(p,b))return false
 for(let y=Math.max(0,Math.floor(p.y-b.y-r));y<Math.min(b.height,Math.ceil(p.y-b.y+r+1));y++)for(let x=Math.max(0,Math.floor(p.x-b.x-r));x<Math.min(b.width,Math.ceil(p.x-b.x+r+1));x++)
  if(Math.hypot(x+b.x+.5-p.x,y+b.y+.5-p.y)<=r&&raw[(y*b.width+x)*4+3]>=32)return true
 return false
}
/** Source coordinates are immutable. Discard geometrically unsupported hints,
 * never move them to unrelated opaque pixels. Structural IDs are checked by the caller. */
export function filterSourceGeometry(fixed:SourceAnchors,raw:Uint8Array,frame:Box,crops:Map<string,Box>){
 const issues=new Map<string,{anchors:number;joints:number}>()
 const note=(id:string,key:'anchors'|'joints')=>{const v=issues.get(id)??{anchors:0,joints:0};v[key]++;issues.set(id,v)}
 const parts=fixed.parts.map(row=>{
  const crop=crops.get(row.id)
  const anchors=row.anchors.filter(pt=>{const ok=!!crop&&inside(pt,crop)&&support(raw,frame,pt,3);if(!ok)note(row.id,'anchors');return ok})
  return {...row,anchors}
 })
 const joints=fixed.joints.filter(j=>{
  const ok=j.parts.every(id=>{const crop=crops.get(id);return !!crop&&inside(j,crop)})&&(!j.visible||support(raw,frame,j,3))
  if(!ok)for(const id of j.parts)note(id,'joints')
  return ok
 })
 return {fixed:{parts,joints},issues}
}
export function distributed(points:XY[],size:number){
 if(points.length<3)return false
 let span=0,area=0
 for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)for(let k=j+1;k<points.length;k++){
  const a=points[i],b=points[j],c=points[k]
  span=Math.max(span,Math.hypot(a.x-b.x,a.y-b.y),Math.hypot(a.x-c.x,a.y-c.y),Math.hypot(b.x-c.x,b.y-c.y))
  area=Math.max(area,Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)))
 }
 return span>=Math.max(2,size*.30)&&area>=span*Math.max(.65,size*.012)
}
export function verifiedFit(points:Landmark[],crop:Box,target:Box):Alignment{
 const size=Math.max(target.width,target.height)
 if(!distributed(points.map(p=>({x:p.sourceX,y:p.sourceY})),size)||!distributed(points.map(p=>({x:p.candidateX,y:p.candidateY})),size))return {status:'uncertain',reason:'독립된 비공선 기준점 3개 이상 필요'}
 const result=fitSimilarity(points,crop,target)
 if(result.transform&&result.transform.rmse>Math.max(.9,Math.min(4,size*.018)))return {...result,status:'regenerate',reason:'고정 기준점 잔차 초과'}
 return result
}
export const transformed=(p:XY,t?:Similarity):XY=>t?{x:t.a*p.x-t.b*p.y+t.tx,y:t.b*p.x+t.a*p.y+t.ty}:p
export function jointTolerance(size:number){return Math.max(2,Math.min(6,size*.025))}
export function checkJoint(actual:XY,expected:XY,raw:Uint8Array,crop:Box,target:Box){
 const tolerance=jointTolerance(Math.max(target.width,target.height))
 return Math.hypot(actual.x-expected.x,actual.y-expected.y)<=tolerance&&support(raw,crop,actual,tolerance)
}
/** Compare alpha footprints, never use the mask to cut generated art. */
export function silhouetteScore(source:Uint8Array,candidate:Uint8Array,w:number,h:number,box:Box={x:0,y:0,width:w,height:h}){
 let union=0,intersect=0,missing=0,extra=0
 for(let y=Math.max(0,box.y);y<Math.min(h,box.y+box.height);y++)for(let x=Math.max(0,box.x);x<Math.min(w,box.x+box.width);x++){
  const i=(y*w+x)*4+3,a=source[i]>=32,b=candidate[i]>=32
  if(a||b)union++;if(a&&b)intersect++;if(a&&!b)missing++;if(b&&!a)extra++
 }
 return {iou:union?intersect/union:1,union,missing,extra}
}

/** A declared natural contour landmark must lie near both opaque and
 * transparent samples. Interior/occlusion landmarks use feature instead. */
export function edgeSupport(raw:Uint8Array,b:Box,p:XY,r:number){
 if(!support(raw,b,p,r))return false
 for(let y=Math.floor(p.y-b.y-r);y<=Math.ceil(p.y-b.y+r);y++)for(let x=Math.floor(p.x-b.x-r);x<=Math.ceil(p.x-b.x+r);x++){
  if(Math.hypot(x+b.x+.5-p.x,y+b.y+.5-p.y)>r)continue
  if(x<0||y<0||x>=b.width||y>=b.height||raw[(y*b.width+x)*4+3]<32)return true
 }
 return false
}
/** Long opaque cuts at artificial crop edges are not a valid complete part.
 * Actual image borders may be the original intentional crop. */
export function hitArtificialBorder(raw:Uint8Array,b:Box,w:number,h:number){
 const count=(n:number,at:(i:number)=>number)=>{let run=0;for(let i=0;i<n;i++){run=raw[at(i)]>=32?run+1:0;if(run>=Math.max(3,Math.ceil(n*.025)))return true}return false}
 return (b.x>0&&count(b.height,y=>(y*b.width)*4+3))||(b.y>0&&count(b.width,x=>x*4+3))||
  (b.x+b.width<w&&count(b.height,y=>(y*b.width+b.width-1)*4+3))||(b.y+b.height<h&&count(b.width,x=>((b.height-1)*b.width+x)*4+3))
}

/** Source-visible anchors must remain visible in the actual PSD layer stack.
 * This is read-only compositing evidence, not a pixel ownership/cutting mask. */
export function anchorVisibility(parts:DecomposedPart[],id:string,p:XY,r:number){
 const own=parts.find(v=>v.id===id);if(!own)return {visible:false,occluder:undefined}
 const front=parts.filter(v=>v.zOrder>own.zOrder).sort((a,b)=>b.zOrder-a.zOrder)
 const alpha=(layer:DecomposedPart,x:number,y:number)=>inside({x,y},layer.box)?layer.rgba[((y-layer.box.y)*layer.box.width+x-layer.box.x)*4+3]/255:0
 const misses=new Map<string,number>();let supported=0,visible=0
 for(let y=Math.floor(p.y-r);y<=Math.ceil(p.y+r);y++)for(let x=Math.floor(p.x-r);x<=Math.ceil(p.x+r);x++){
  if(Math.hypot(x+.5-p.x,y+.5-p.y)>r)continue
  const a=alpha(own,x,y);if(a<32/255)continue
  supported++;let transmission=1,strongest='',amount=0
  for(const layer of front){const opacity=alpha(layer,x,y),loss=transmission*opacity;if(loss>amount){amount=loss;strongest=layer.id}transmission*=1-opacity;if(transmission<.01)break}
  if(a*transmission>=32/255)visible++
  else if(strongest)misses.set(strongest,(misses.get(strongest)??0)+1)
 }
 return {visible:supported>0&&visible>=Math.max(1,supported*.35),occluder:[...misses].sort((a,b)=>b[1]-a[1])[0]?.[0]}
}
