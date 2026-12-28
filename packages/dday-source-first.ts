// Source-first ECO. All ownership decisions are alpha/geometry/semantic-seed
// based. Generated RGB is never consulted by ownership.
import type {Box} from './decomposition.ts'
import {type Tile,GUTTER} from './parallel-dday.ts'
import {distributed,verifiedFit,type XY,type FixedAnchor} from './dday-quality.ts'
import {warpSimilarity,type Landmark} from './dday-sheet-alignment.ts'

export const ECO_INITIAL_DEFAULT=11,ECO_AUTO_REPAIRS=2,ECO_VISION_FALLBACK=2
export type Layout='single'|'vertical'|'horizontal'|'quad'
export type SheetGroup={indices:number[];layout:Layout}
export type SeedTier='strong'|'weak'|'unconfirmed'
export type SourcePart={tile:Tile;rgba?:Uint8Array;aligned:boolean;semantic:boolean;visibleBox:Box;fullBox:Box;visibleArea?:[number,number];hiddenFraction?:[number,number];occludedBy?:number[];anchors:XY[];localOriginal?:boolean}
export type SeedEvidence={tier:SeedTier;projected:number;inside:number;anchorHits:number;anchorCount:number;boundaryHits?:number;boundarySamples?:number;reason:string}
export type SourceMetrics={visible:number;locked:number;suppressed:number;uncertain:number;hidden:number;potentialHidden:number;preserved:number;rejectedHidden:number;outside:number;ratio:number;exposureGap:number;partial:number;issues:string[]}
export const inBox=(x:number,y:number,b:Box,pad=0)=>x>=b.x-pad&&y>=b.y-pad&&x<b.x+b.width+pad&&y<b.y+b.height+pad
const padding=(b:Box,f=.02)=>Math.max(2,Math.round(Math.max(b.width,b.height)*f))
function at(p:SourcePart,x:number,y:number){const b=p.tile.crop;return p.rgba&&inBox(x,y,b)?p.rgba[((y-b.y)*b.width+x-b.x)*4+3]:0}
const ordinal=(p:SourcePart)=>p.tile.index+1
export function coverage(source:Uint8Array,w:number,h:number,boxes:Box[]){
 const cover=new Uint8Array(w*h);let foreground=0,missing=0
 for(const b of boxes)for(let y=b.y;y<b.y+b.height;y++)cover.fill(1,y*w+b.x,y*w+b.x+b.width)
 for(let i=0;i<cover.length;i++)if(source[i*4+3]){foreground++;if(!cover[i]){missing++;cover[i]=2}}
 let largest=0;const comps:{pixels:number;x:number;y:number;width:number;height:number}[]=[]
 // flood-fill only uncovered components with a compact bounded queue
 const queue=new Int32Array(missing)
 for(let i=0;i<cover.length;i++)if(cover[i]===2){let begin=0,end=1,xmin=w,ymin=h,xmax=0,ymax=0;queue[0]=i;cover[i]=3
  while(begin<end){const j=queue[begin++],x=j%w,y=Math.floor(j/w);xmin=Math.min(xmin,x);ymin=Math.min(ymin,y);xmax=Math.max(xmax,x);ymax=Math.max(ymax,y)
   for(const d of [-1,1,-w,w]){const k=j+d;if(k<0||k>=cover.length||d===-1&&x===0||d===1&&x===w-1||cover[k]!==2)continue;cover[k]=3;queue[end++]=k}
  }
  largest=Math.max(largest,end);if(end>=4)comps.push({pixels:end,x:xmin,y:ymin,width:xmax-xmin+1,height:ymax-ymin+1})
 }
 return {foreground,missing,largest,coverage:foreground?1-missing/foreground:0,components:comps.sort((a,b)=>b.pixels-a.pixels).slice(0,12)}
}
export function layoutTile(t:Tile,layout:Layout,position:number):Tile{
 let slot:Box
 if(layout==='single')slot={x:0,y:0,width:1024,height:1024}
 else if(layout==='vertical')slot={x:position*512,y:0,width:512,height:1024}
 else if(layout==='horizontal')slot={x:0,y:position*512,width:1024,height:512}
 else slot={x:position%2*512,y:Math.floor(position/2)*512,width:512,height:512}
 const scale=Math.min((slot.width-2*GUTTER)/t.crop.width,(slot.height-2*GUTTER)/t.crop.height),width=Math.max(1,Math.round(t.crop.width*scale)),height=Math.max(1,Math.round(t.crop.height*scale))
 return {...t,slot,frame:{x:slot.x+Math.floor((slot.width-width)/2),y:slot.y+Math.floor((slot.height-height)/2),width,height}}
}
export function packSheets(tiles:Tile[],roles:string[],cap:number,repair=false):SheetGroup[]{
 const groups:SheetGroup[]=[],vertical:number[]=[],horizontal:number[]=[],small:number[]=[]
 // Allocate wide native frames to important faces/hands and large shapes.
 // Repair gets the best frame that remains within its already-reserved cap.
 for(const t of tiles){const role=roles[t.index],w=t.crop.width,h=t.crop.height,long=Math.max(w,h),short=Math.min(w,h),ratio=long/short
  if((['face','hand','tail'].includes(role)&&long>=230)||long>=720&&ratio<1.7||repair&&tiles.length<=cap){groups.push({indices:[t.index],layout:'single'});continue}
  if(long>430&&ratio>=1.7){(h>w?vertical:horizontal).push(t.index);continue}small.push(t.index)
 }
 for(const [ids,layout,n] of [[vertical,'vertical',2],[horizontal,'horizontal',2],[small,'quad',4]] as const)for(let i=0;i<ids.length;i+=n)groups.push({indices:ids.slice(i,i+n),layout:ids.length-i===1?'single':layout})
 if(groups.length<=cap)return groups
 // Reduce extra single/long slots only for noncritical surfaces. Never
 // silently degrade important face/hand/tail or large square crops.
 const keep=groups.filter(g=>g.layout==='single'&&g.indices.some(i=>{const t=tiles.find(t=>t.index===i)!;const long=Math.max(t.crop.width,t.crop.height);return (['face','hand','tail'].includes(roles[i])&&long>=230)||long>=720&&Math.max(t.crop.width,t.crop.height)/Math.min(t.crop.width,t.crop.height)<1.7}))
 const kept=new Set(keep.flatMap(x=>x.indices)),rest=tiles.filter(t=>!kept.has(t.index)).map(t=>t.index)
 const compact=[...keep];for(let i=0;i<rest.length;i+=4)compact.push({indices:rest.slice(i,i+4),layout:rest.length-i===1?'single':'quad'})
 return compact
}
export function originalBoundary(source:Uint8Array,w:number,h:number,x:number,y:number,r=2){
 for(let yy=Math.max(0,y-r);yy<=Math.min(h-1,y+r);yy++)for(let xx=Math.max(0,x-r);xx<=Math.min(w-1,x+r);xx++){
  const i=(yy*w+xx)*4
  for(const [dx,dy] of [[1,0],[0,1],[-1,0],[0,-1]]){
   const nx=xx+dx,ny=yy+dy;if(nx<0||nx>=w||ny<0||ny>=h){if(source[i+3]>=32)return true;continue}
   const j=(ny*w+nx)*4
   if(Math.abs(source[i+3]-source[j+3])>=32||source[i+3]>=128&&source[j+3]>=128&&Math.max(Math.abs(source[i]-source[j]),Math.abs(source[i+1]-source[j+1]),Math.abs(source[i+2]-source[j+2]))>=22)return true
  }
 }
 return false
}
/** A low-texture part (e.g. a restored blank face) rarely has enough
 * descriptor matches. Use independently observed original-line landmarks
 * for a small provisional contour correction only; never promote it to
 * semantic ownership proof. Return undefined on ambiguous/large moves. */
export function provisionalContourFit(source:Uint8Array,raw:Uint8Array,t:Tile,anchors:FixedAnchor[]){
 const b=t.crop,w=b.width,h=b.height,size=Math.max(t.target.width,t.target.height),radius=Math.max(3,Math.min(20,size*.08))
 const edges=anchors.filter(p=>p.kind==='edge'&&inBox(p.x,p.y,b)&&originalBoundary(source,w,h,Math.floor(p.x-b.x),Math.floor(p.y-b.y),2))
 if(!distributed(edges,size))return
 const points:Landmark[]=[]
 for(const p of edges){
  const x0=Math.floor(p.x-b.x),y0=Math.floor(p.y-b.y);let best=Infinity,q:XY|undefined
  for(let y=Math.max(0,Math.floor(y0-radius));y<=Math.min(h-1,Math.ceil(y0+radius));y++)for(let x=Math.max(0,Math.floor(x0-radius));x<=Math.min(w-1,Math.ceil(x0+radius));x++){
   if(raw[(y*w+x)*4+3]<96)continue
   if(![[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>x+dx<0||x+dx>=w||y+dy<0||y+dy>=h||raw[((y+dy)*w+x+dx)*4+3]<32))continue
   const d=Math.hypot(b.x+x+.5-p.x,b.y+y+.5-p.y);if(d<best){best=d;q={x:b.x+x+.5,y:b.y+y+.5}}
  }
  if(q&&best<=radius)points.push({sourceX:p.x,sourceY:p.y,candidateX:q.x,candidateY:q.y})
 }
 if(points.length!==edges.length)return
 const fit=verifiedFit(points,b,t.target),tr=fit.transform
 if(fit.status!=='adjusted'||!tr||tr.scale<.92||tr.scale>1.08||Math.abs(tr.angle)>6||Math.hypot(tr.dx,tr.dy)>radius||tr.rmse>1.5)return
 const initial=Math.sqrt(points.reduce((n,p)=>n+(p.sourceX-p.candidateX)**2+(p.sourceY-p.candidateY)**2,0)/points.length)
 if(initial<1.25||tr.rmse>initial*.45)return
 const warped=warpSimilarity(raw,b,tr);if(warped.clipped||warped.loss>0)return
 // A proposed fit cannot push more artwork outside the original foreground.
 const outside=(v:Uint8Array)=>{let n=0;for(let i=3;i<v.length;i+=4)if(v[i]>=32&&source[i]<32)n++;return n}
 if(outside(warped.rgba)>outside(raw)+Math.max(4,Math.round(w*h*.001)))return
 return {rgba:warped.rgba,transform:tr,points}
}
export function seedEvidence(p:SourcePart,top:Uint8Array,source:Uint8Array,w:number,h:number):SeedEvidence{
 if(!p.rgba)return {tier:'unconfirmed',projected:0,inside:0,anchorHits:0,anchorCount:p.anchors.length,reason:'missing-candidate'}
 const b=p.tile.crop,pad=padding(p.visibleBox),id=ordinal(p);let total=0,inside=0,xsum=0,ysum=0
 for(let y=b.y;y<b.y+b.height;y++)for(let x=b.x;x<b.x+b.width;x++){const j=y*w+x;if(top[j]!==id||!source[j*4+3]||at(p,x,y)<128)continue;total++;xsum+=x;ysum+=y;if(inBox(x,y,p.visibleBox,pad))inside++}
 const anchorHits=p.anchors.filter(v=>{for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const x=Math.floor(v.x)+dx,y=Math.floor(v.y)+dy;if(x>=0&&y>=0&&x<w&&y<h&&source[(y*w+x)*4+3]&&top[y*w+x]===id&&at(p,x,y)>=64)return true}return false}).length
 const cent=total>0&&inBox(xsum/total,ysum/total,p.visibleBox,pad),area=p.visibleBox.width*p.visibleBox.height
 const areaPass=!p.visibleArea||total>=p.visibleArea[0]*area*.5&&total<=p.visibleArea[1]*area*1.5
 const geom=total>0&&inside/total>=.95&&cent&&areaPass
 let boundaryHits=0,boundarySamples=0
 // Sample only exposed candidate contour (hidden edges cannot be checked
 // against original). Bound work for large high-resolution parts.
 const stride=Math.max(1,Math.floor(Math.max(b.width,b.height)/160))
 for(let y=b.y;y<b.y+b.height;y++)for(let x=b.x;x<b.x+b.width;x++){
  if((x+y)%stride)continue
  if(top[y*w+x]!==id||at(p,x,y)<128||!source[(y*w+x)*4+3])continue
  if(![[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>at(p,x+dx,y+dy)<32))continue
  boundarySamples++;if(originalBoundary(source,w,h,x,y,Math.max(2,stride)))boundaryHits++
 }
 const boundaryOK=boundarySamples>=3&&boundaryHits/boundarySamples>=.55
 const sem=p.localOriginal||p.semantic&&p.anchors.length>=3&&anchorHits>=Math.max(2,Math.ceil(p.anchors.length*.65))&&boundaryOK
 const tier:SeedTier=p.localOriginal&&geom||p.aligned&&geom&&sem?'strong':geom&&total>0?'weak':'unconfirmed'
 return {tier,projected:total,inside,anchorHits,anchorCount:p.anchors.length,boundaryHits,boundarySamples,reason:tier==='strong'?'validated-source-support':!geom?'plan-candidate-disagreement':!p.aligned?'alignment-unverified':!boundaryOK?'source-contour-evidence-insufficient':'semantic-support-insufficient'}
}
/** Candidate-first: the visible owner is a verified alpha projection, never
 * a rectangular fill. Unverified source ownership is explicitly unassigned.
 * A weak semantic hint must NEVER become a destructive source cut. */
type Projection={top:Uint8Array;overlap:Uint8Array;unknown:Uint8Array}
function project(w:number,h:number,parts:SourcePart[],eeco=false):Projection{
 const partsById=new Map(parts.map(p=>[ordinal(p),p]))
 const top=new Uint8Array(w*h),overlap=new Uint8Array(w*h),unknown=new Uint8Array(w*h)
 for(const p of [...parts].sort((a,b)=>a.tile.index-b.tile.index)){
  const id=ordinal(p),b=p.tile.crop
  if(!p.rgba){const v=p.visibleBox;for(let y=v.y;y<v.y+v.height;y++)for(let x=v.x;x<v.x+v.width;x++){const j=y*w+x;if(!unknown[j])unknown[j]=id}continue}
  for(let y=b.y;y<b.y+b.height;y++)for(let x=b.x;x<b.x+b.width;x++){const j=y*w+x;if(!at(p,x,y))continue;if(!top[j])top[j]=id
   else{
    overlap[j]=1
    // Tiny alpha fringes must not occlude a supported layer in the evidence map.
    if(eeco&&at(p,x,y)>=32&&at(partsById.get(top[j])!,x,y)<32)top[j]=id
   }}
 }
 return {top,overlap,unknown}
}
function opaqueInterior(source:Uint8Array,w:number,h:number,x:number,y:number){
 if(x<1||y<1||x>=w-1||y>=h-1)return false
 for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)
  if(source[((y+dy)*w+x+dx)*4+3]<250)return false
 return true
}
export function assignSourceOwnership(source:Uint8Array,w:number,h:number,parts:SourcePart[],previous?:Uint8Array,selected?:Set<number>,evidence?:Uint8Array){
 if(source.length!==w*h*4)throw Error('ECO source size')
 const n=w*h,{top,overlap,unknown}=project(w,h,parts,!!evidence),owner=new Uint8Array(n),uncertain=new Uint8Array(n),closed=new Uint8Array(n)
 if(evidence&&evidence.length!==n)throw Error('EECO source evidence size')
 const sorted=[...parts].sort((a,b)=>a.tile.index-b.tile.index),partById=new Map(sorted.map(p=>[ordinal(p),p]))
 // Seed the strictly projected alpha, not the full bounding box.
 const seeds=new Map(sorted.map(p=>[ordinal(p),seedEvidence(p,top,source,w,h)]))
 // Fill only demonstrably small *enclosed*, opaque source holes inside a
 // strongly verified silhouette. Never subtract candidate alpha or expand
 // from a weak/unconfirmed label. Competing anchored regions are excluded.
 for(const p of sorted){
  const id=ordinal(p);if(!p.rgba||p.localOriginal||seeds.get(id)?.tier!=='strong'||selected&&!selected.has(id-1))continue
  const b=p.tile.crop,bw=b.width,bh=b.height,seen=new Uint8Array(bw*bh),queue=new Int32Array(bw*bh)
  const cap=Math.min(256,Math.max(9,Math.floor(seeds.get(id)!.projected*.012)))
  for(let k=0;k<seen.length;k++){
   const x=k%bw,y=Math.floor(k/bw),j=(b.y+y)*w+b.x+x
   if(seen[k]||top[j]===id||at(p,b.x+x,b.y+y))continue
   let head=0,tail=1,enclosed=true;queue[0]=k;seen[k]=1
   while(head<tail){const i=queue[head++],xx=i%bw,yy=Math.floor(i/bw),g=(b.y+yy)*w+b.x+xx,label=top[g]
    if(xx===0||yy===0||xx===bw-1||yy===bh-1||(source[g*4+3]!==255&&(!evidence||!opaqueInterior(source,w,h,b.x+xx,b.y+yy)))||!inBox(b.x+xx,b.y+yy,p.visibleBox)||label>0&&label<id||unknown[g]>0&&unknown[g]<id)enclosed=false
    for(const d of [-1,1,-bw,bw]){const z=i+d;if(z<0||z>=seen.length||d===-1&&xx===0||d===1&&xx===bw-1||seen[z])continue
     const nz=(b.y+Math.floor(z/bw))*w+b.x+z%bw;if(top[nz]===id||at(p,b.x+z%bw,b.y+Math.floor(z/bw)))continue;seen[z]=1;queue[tail++]=z}
   }
   if(!enclosed||tail>cap)continue
   const indices=new Set(Array.from(queue.subarray(0,tail)))
   if(sorted.some(other=>ordinal(other)!==id&&other.anchors.some(v=>inBox(v.x,v.y,b)&&indices.has((Math.floor(v.y)-b.y)*bw+Math.floor(v.x)-b.x))))continue
   for(let j=0;j<tail;j++){const z=queue[j],g=(b.y+Math.floor(z/bw))*w+b.x+z%bw;top[g]=id;closed[g]=id}
  }
 }
 let assigned=0,unassigned=0,uncertainCount=0
 for(let j=0;j<n;j++){
  const sa=source[j*4+3];if(!sa)continue
  const old=previous?.[j]??0
  // A targeted repair must not repaint other layers' confirmed source pixels.
  if(selected&&old>0&&old<255&&!selected.has(old-1)){owner[j]=old;assigned++;continue}
  const id=top[j],p=partById.get(id),x=j%w,y=Math.floor(j/w),ca=p?at(p,x,y):0
  const lock=evidence?.[j]??0
  if(lock){
   const layer=partById.get(lock)
   // Missing art must still block approval. A repair can only write selected layers.
   if(layer?.rgba&&(!selected||selected.has(lock-1))&&inBox(x,y,layer.tile.crop)){
    owner[j]=lock;assigned++
   }else{owner[j]=255;unassigned++;uncertain[j]=1;uncertainCount++}
   continue
  }
  const alphaSafe=sa===ca&&(!overlap[j]||sa===255)||sa>=245&&ca>=245||!overlap[j]&&ca>0&&Math.abs(sa-ca)<=32
  const trusted=!!p&&seeds.get(id)?.tier==='strong'&&(!selected||selected.has(id-1))&&(!unknown[j]||unknown[j]>=id)&&inBox(x,y,p.visibleBox,padding(p.visibleBox))&&(alphaSafe||closed[j]===id)
  if(trusted){owner[j]=id;assigned++}
  else{owner[j]=255;unassigned++;if(id){uncertain[j]=1;uncertainCount++}}
 }
 return {owner,uncertain,seeds,assigned,unassigned,uncertainCount}
}
/** Preserve complete candidate RGBA in the PSD draft; only confirmed visible
 * original pixels replace the generated material. Hidden/outside uncertainty
 * is a warning, NOT a clipping operation. */
export function assembleSourceParts(source:Uint8Array,w:number,h:number,parts:SourcePart[],owner:Uint8Array,uncertain:Uint8Array,evidence?:Uint8Array){
 const result=new Map<number,{rgba:Uint8Array;metrics:SourceMetrics}>(),projection=project(w,h,parts,!!evidence)
 for(const p of parts){if(!p.rgba)continue
  const b=p.tile.crop,id=ordinal(p),out=p.rgba.slice(),m:SourceMetrics={visible:0,locked:0,suppressed:0,uncertain:0,hidden:0,potentialHidden:0,preserved:0,rejectedHidden:0,outside:0,ratio:0,exposureGap:0,partial:0,issues:[]}
  const pad=Math.max(3,Math.round(Math.max(p.fullBox.width,p.fullBox.height)*.05)),issue=(s:string)=>{if(!m.issues.includes(s))m.issues.push(s)}
  let shape=0
  for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){const i=y*b.width+x,j=(b.y+y)*w+b.x+x,q=j*4,k=i*4,o=owner[j],top=projection.top[j],ca=p.rgba[k+3],sa=source[q+3]
   if(ca>=32)shape++
   if(o===id&&sa&&!uncertain[j]){out.set(source.subarray(q,q+4),k);m.visible++;if(evidence?.[j]===id)m.locked++;if(sa<255)m.partial++;continue}
   if(!ca)continue
   // Only the derived layer may be corrected. Keep raw/aligned artwork
   // intact, including the occluded surface behind a confirmed owner.
   if(evidence&&o>id&&o<255&&(evidence[j]===o||ca<32)){
    out.fill(0,k,k+4);m.suppressed++;continue
   }
   m.preserved++
   if(ca<32)continue
   if(top===id&&sa&&o!==id)m.uncertain++
   const cover=evidence&&o>0&&o<255?o:top
   if(cover>0&&cover<id&&sa){
    m.potentialHidden++
    if(o===cover&&(sa===255||!!evidence&&opaqueInterior(source,w,h,b.x+x,b.y+y))&&inBox(b.x+x,b.y+y,p.fullBox,pad)&&(p.occludedBy===undefined||p.occludedBy.includes(cover-1))){m.hidden++}
    else{m.rejectedHidden++;issue('hidden-support-uncertain');if(sa<255)issue('partial-overlap-uncertain')}
   }else if(!sa){m.outside++;m.rejectedHidden++}
  }
  m.ratio=shape?Math.min(1,m.potentialHidden/shape):0
  if(m.rejectedHidden>Math.max(8,Math.round(shape*.005)))issue('hidden-outside-support')
  if(m.outside>Math.max(4,Math.round(shape*.002)))issue('outside-source-silhouette')
  if(p.hiddenFraction&&m.ratio>p.hiddenFraction[1]+.15)issue('hidden-area-excess')
  if(m.suppressed>Math.max(8,shape*.02))issue('front-overlap-corrected')
  if(m.uncertain||!m.visible&&!p.localOriginal)issue('ownership-uncertain')
  // Inspect the actual retained alpha under adjacent occluders; a weak
  // ownership label never removes these pixels or masks a missing seam.
  for(let y=1;y<b.height-1;y++)for(let x=1;x<b.width-1;x++){const i=y*b.width+x,j=(b.y+y)*w+b.x+x,o=projection.top[j];if(!(o>0&&o<id&&source[j*4+3]>=224&&p.occludedBy?.includes(o-1)&&inBox(b.x+x,b.y+y,p.fullBox)))continue
   if([-1,1,-b.width,b.width].some(d=>{const z=i+d,xx=z%b.width,yy=Math.floor(z/b.width);return projection.top[(b.y+yy)*w+b.x+xx]===id&&p.rgba![z*4+3]>=32})&&out[i*4+3]<32)m.exposureGap++
  }
  if(m.exposureGap>Math.max(3,Math.round(shape*.01)))issue('exposure-seam-gap')
  result.set(p.tile.index,{rgba:out,metrics:m})
 }
 return result
}
/** Compare opaque interiors separately from partially transparent pixels. */
export function sourceQuality(source:Uint8Array,restacked:Uint8Array){
 let opaque=0,exact=0,partial=0,partialExact=0,partialError=0,near=0,nearExact=0
 for(let i=0;i<source.length;i+=4){const a=source[i+3],b=restacked[i+3];if(a===255){opaque++;if(source[i]===restacked[i]&&source[i+1]===restacked[i+1]&&source[i+2]===restacked[i+2]&&b===255)exact++}else if(a>0||b>0){partial++;if(a>=250)near++;let error=Math.abs(a-b);for(let k=0;k<3;k++)error=Math.max(error,Math.abs(source[i+k]*a-restacked[i+k]*b)/255);partialError=Math.max(partialError,error);if(error===0){partialExact++;if(a>=250)nearExact++}}}
 return {opaque,exact,partial,partialExact,partialError,near,nearExact,opaqueMatch:opaque?exact/opaque:null}
}
