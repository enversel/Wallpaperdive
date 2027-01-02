import {pruneHalfOcclusionReferences} from './half-occlusion.ts'
/** Conservative See-through corner-island cleanup. Native masks only; raw
 * restoration/depth evidence is never modified. */
import {layerFromMask,layerMask,type Wpdl} from './ueco.ts'

type Corner={x:number,y:number,dx:1|-1,dy:1|-1}
type CornerGuard={size:number,maxArea:number,usable:Corner[]}
const corners=(w:number,h:number):Corner[]=>[{x:0,y:0,dx:1,dy:1},{x:w-1,y:0,dx:-1,dy:1},{x:0,y:h-1,dx:1,dy:-1},{x:w-1,y:h-1,dx:-1,dy:-1}]
const within=(c:Corner,x:number,y:number,size:number)=>Math.abs(c.x-x)<size&&Math.abs(c.y-y)<size
const cornerSize=(w:number,h:number)=>Math.max(2,Math.ceil(Math.min(w,h)*.045))

/** Reject any corner near meaningful foreground, including disconnected
 * accessories from other layers. Never infer an empty image's background. */
export function strCornerGuard(masks:Iterable<Uint8Array>,w:number,h:number):CornerGuard{
 const size=cornerSize(w,h),cs=corners(w,h),near=size+Math.ceil(Math.min(w,h)*.08),maxArea=Math.max(2,Math.floor(w*h*.001))
 if(Math.min(w,h)<64)return {size,maxArea,usable:[]}
 const support=new Uint8Array(w*h)
 for(const mask of masks){
  if(mask.length!==support.length)throw Error('마스크 크기 불일치')
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]&&!(Math.min(x,w-1-x)<size&&Math.min(y,h-1-y)<size))support[y*w+x]=1
 }
 let count=0;const protectedCorners=new Set<Corner>()
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(support[y*w+x]){
  count++
  for(const c of cs)if(within(c,x,y,near))protectedCorners.add(c)
 }
 return {size,maxArea,usable:count>=Math.max(16,Math.ceil(w*h*.001))?cs.filter(c=>!protectedCorners.has(c)):[]}
}

/** Delete only small 8-connected islands confined to a guarded corner,
 * reaching within one pixel of both edges. Connectivity checks outside the
 * local box ensure even a diagonal antialias connection survives. */
export function pruneStrCornerMask(mask:Uint8Array,w:number,h:number,guard:CornerGuard):number{
 if(mask.length!==w*h)throw Error('마스크 크기 불일치')
 let removed=0
 const {size,maxArea}=guard
 for(const c of guard.usable){
  const bw=Math.min(size,w),bh=Math.min(size,h),seen=new Uint8Array(bw*bh)
  for(let by=0;by<bh;by++)for(let bx=0;bx<bw;bx++){
   const start=by*bw+bx
   if(seen[start]||!mask[(c.y+c.dy*by)*w+c.x+c.dx*bx])continue
   const stack=[start],component:number[]=[];seen[start]=1
   let edgeX=false,edgeY=false,connectedOutside=false
   while(stack.length){
    const v=stack.pop()!,lx=v%bw,ly=Math.floor(v/bw),x=c.x+c.dx*lx,y=c.y+c.dy*ly,p=y*w+x
    component.push(p);edgeX||=lx<=1;edgeY||=ly<=1
    for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){
     if(!mask[yy*w+xx])continue
     if(!within(c,xx,yy,size)){connectedOutside=true;continue}
     const nv=Math.abs(yy-c.y)*bw+Math.abs(xx-c.x)
     if(!seen[nv]){seen[nv]=1;stack.push(nv)}
    }
   }
   if(!connectedOutside&&edgeX&&edgeY&&component.length<=maxArea){for(const p of component)mask[p]=0;removed+=component.length}
  }
 }
 return removed
}

/** Explicit CPU-only action for already-open STR WPDLs. Preserve manual-only
 * layers, brushed layers, and knife-split layers; unchanged layers retain their exact node geometry.
 * A layer consisting solely of corner residue can be removed, but never the
 * last remaining layer. No candidate or review files are rewritten. */
export function cleanStrCornerDocument(d:Wpdl):{document:Wpdl,removedPixels:number,removedLayers:number}{
 if(!d.strJob)return {document:d,removedPixels:0,removedLayers:0}
 const {width:w,height:h}=d
 const masks=function*(){for(const l of d.layers)if(l.closed)yield layerMask(w,h,l)}
 const guard=strCornerGuard(masks(),w,h)
 if(!guard.usable.length)return {document:d,removedPixels:0,removedLayers:0}
 let removedPixels=0,removedLayers=0
 const layers:Wpdl['layers']=[]
 for(const l of d.layers){
  if(!l.closed||!l.strCandidate||l.strokes.length||('knifeCuts' in l&&Array.isArray(l.knifeCuts)&&l.knifeCuts.length)){layers.push(l);continue}
  const mask=layerMask(w,h,l),removed=pruneStrCornerMask(mask,w,h,guard)
  if(!removed){layers.push(l);continue}
  const replacement=layerFromMask(mask,w,h)
  if(!replacement.closed){removedLayers++;removedPixels+=removed;continue}
  removedPixels+=removed;layers.push({...l,...replacement})
 }
 return removedPixels&&layers.length?{document:{...d,layers:pruneHalfOcclusionReferences(layers)},removedPixels,removedLayers}:{document:d,removedPixels:0,removedLayers:0}
}
