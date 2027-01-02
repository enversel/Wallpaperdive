// Non-destructive, alpha-aware half occlusion. The source silhouette is sampled
// independently of its current draw order; the target keeps its normal opacity
// everywhere else. Higher, unrelated opaque layers still cover the target.
export const HALF_OCCLUSION_MAX_SOURCES=16
export type HalfOcclusionRule={target:string;sources:string[]}
export type HalfRect={x:number;y:number;width:number;height:number}
type Blend='normal'|'additive'|'multiply'|'screen'
export type HalfRaster={id:string;box:HalfRect;rgba:ArrayLike<number>;blend?:Blend;halfOccludedBy?:readonly string[]}

export function pruneHalfOcclusionReferences<T extends {id:string;halfOccludedBy?:string[]}>(layers:T[]):T[]{
 const ids=new Set(layers.map(l=>l.id))
 return layers.map(l=>{
  if(!l.halfOccludedBy)return l
  const kept=l.halfOccludedBy.filter(id=>id!==l.id&&ids.has(id))
  return kept.length===l.halfOccludedBy.length?l:{...l,halfOccludedBy:kept.length?kept:undefined}
 })
}
export function halfOcclusionReferencesValid(layers:readonly {id:string;halfOccludedBy?:readonly string[]}[]){
 const ids=new Set(layers.map(l=>l.id))
 return layers.every(l=>!l.halfOccludedBy||l.halfOccludedBy.length<=HALF_OCCLUSION_MAX_SOURCES&&new Set(l.halfOccludedBy).size===l.halfOccludedBy.length&&l.halfOccludedBy.every(id=>ids.has(id)&&id!==l.id))
}
export function intersectRect(a:HalfRect,b:HalfRect):HalfRect|undefined{
 const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y),r=Math.min(a.x+a.width,b.x+b.width),bottom=Math.min(a.y+a.height,b.y+b.height)
 if(r>x&&bottom>y)return {x,y,width:r-x,height:bottom-y}
}
const merge=(a:HalfRect,b:HalfRect):HalfRect=>{
 const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y)
 return {x,y,width:Math.max(a.x+a.width,b.x+b.width)-x,height:Math.max(a.y+a.height,b.y+b.height)-y}
}
/** Find only intersections of target/source bounds, combining overlapping
 * regions so no pixel is processed twice. Transparent pixels are checked later. */
export function halfOcclusionRegions(layers:readonly {id:string;box:HalfRect;halfOccludedBy?:readonly string[]}[],w:number,h:number):HalfRect[]{
 const byId=new Map(layers.map(l=>[l.id,l])),regions:HalfRect[]=[]
 for(const l of layers)for(const id of l.halfOccludedBy??[]){
  const source=byId.get(id),common=source&&intersectRect(l.box,source.box)
  let rect=common&&intersectRect(common,{x:0,y:0,width:w,height:h})
  if(!rect)continue
  for(let i=0;i<regions.length;){
   if(intersectRect(rect,regions[i])){rect=merge(rect,regions.splice(i,1)[0]);i=0}else i++
  }
  regions.push(rect)
 }
 return regions
}

/** Recompose just the pixels with actual current target/source alpha overlap.
 * Works on original RGBA or per-frame rasterized OpenBone triangles. The input
 * list is back-to-front, and source masks are from unfiltered art, never from a
 * recursively altered framebuffer. Multiple filters are a union (not .5^n).
 * Draw order changes are local and do not affect non-overlapping pixels. */
export function applyHalfOcclusionRegion(region:HalfRect,layers:readonly HalfRaster[],dst:Uint8Array|Uint8ClampedArray,stride=region.width,dstX=0,dstY=0):number{
 const byId=new Map(layers.map((l,i)=>[l.id,i]))
 const rules=layers.flatMap((l,i)=>{const sources=(l.halfOccludedBy??[]).flatMap(id=>{const j=byId.get(id);return j===undefined||j===i?[]:[j]});return sources.length?[{i,sources,sourcesSet:new Set(sources)}]:[]})
 if(!rules.length)return 0
 const n=layers.length,alphas=new Float64Array(n),indices=new Int32Array(n),order=new Float64Array(n),factor=new Float64Array(n)
 const active:number[]=[],sorted:number[]=[]
 let changed=0
 for(let y=region.y;y<region.y+region.height;y++)for(let x=region.x;x<region.x+region.width;x++){
  // An inexpensive alpha test before scanning every other layer.
  let overlap=false
  for(const {i,sources} of rules){
   const t=layers[i],b=t.box
   if(x<b.x||x>=b.x+b.width||y<b.y||y>=b.y+b.height||!t.rgba[((y-b.y)*b.width+x-b.x)*4+3])continue
   if(sources.some(j=>{const a=layers[j],q=a.box;return x>=q.x&&x<q.x+q.width&&y>=q.y&&y<q.y+q.height&&a.rgba[((y-q.y)*q.width+x-q.x)*4+3]>0})){overlap=true;break}
  }
  if(!overlap)continue
  active.length=0;sorted.length=0
  for(let i=0;i<n;i++){
   const l=layers[i],b=l.box
   indices[i]=(x>=b.x&&y>=b.y&&x<b.x+b.width&&y<b.y+b.height)?((y-b.y)*b.width+x-b.x)*4:-1
   alphas[i]=indices[i]<0?0:l.rgba[indices[i]+3]/255
   factor[i]=1;order[i]=i
   if(alphas[i])active.push(i)
  }
  for(const {i,sources} of rules){
   if(!alphas[i])continue
   let uncovered=1,highest=i
   for(const j of sources)if(alphas[j]){uncovered*=1-alphas[j];highest=Math.max(highest,j)}
   if(uncovered<1){factor[i]=.5+.5*uncovered;order[i]=highest>i?highest+.5:i}
  }
  // Moving the overlap above its specifically nominated occluder must not
  // accidentally expose it through unrelated, intervening layers.
  for(const {i,sourcesSet} of rules)if(order[i]>i){
   for(const j of active)if(j>i&&j<order[i]&&!sourcesSet.has(j)&&order[j]!==order[i])factor[i]*=1-alphas[j]
  }
  for(const i of active)if(factor[i]>0){
   let position=sorted.length
   while(position&&order[sorted[position-1]]>order[i])position--
   sorted.splice(position,0,i)
  }
  // Straight-alpha source over; carry premultiplied destination channels during
  // blending. The strict OpenBone subset also allows these three blend modes.
  let a=0,r=0,g=0,b=0
  for(const i of sorted){
   const l=layers[i],k=indices[i],sa=alphas[i]*factor[i],sr=l.rgba[k]/255,sg=l.rgba[k+1]/255,sb=l.rgba[k+2]/255
   if(l.blend==='additive'){r=Math.min(1,r+sr*sa);g=Math.min(1,g+sg*sa);b=Math.min(1,b+sb*sa);a=Math.min(1,a+sa);continue}
   const f=(s:number,d:number)=>l.blend==='multiply'?s*d:l.blend==='screen'?1-(1-s)*(1-d):s
   r=r*(1-sa)+sa*(a?f(sr,r/a)*a+sr*(1-a):sr)
   g=g*(1-sa)+sa*(a?f(sg,g/a)*a+sg*(1-a):sg)
   b=b*(1-sa)+sa*(a?f(sb,b/a)*a+sb*(1-a):sb)
   a=sa+a*(1-sa)
  }
  const p=((y-region.y+dstY)*stride+x-region.x+dstX)*4
  dst[p]=a?Math.round(255*r/a):0;dst[p+1]=a?Math.round(255*g/a):0;dst[p+2]=a?Math.round(255*b/a):0;dst[p+3]=Math.round(255*a)
  changed++
 }
 return changed
}
