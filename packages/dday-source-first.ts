// Source-first ECO. All ownership decisions are alpha/geometry/semantic-seed
// based. Generated RGB is never consulted by ownership.
import type {Box} from './decomposition.ts'
import {type Tile,GUTTER} from './parallel-dday.ts'
import type {XY} from './dday-quality.ts'

export const ECO_INITIAL_DEFAULT=11,ECO_AUTO_REPAIRS=2,ECO_VISION_FALLBACK=2
export type Layout='single'|'vertical'|'horizontal'|'quad'
export type SheetGroup={indices:number[];layout:Layout}
export type SeedTier='strong'|'weak'|'unconfirmed'
export type SourcePart={tile:Tile;rgba?:Uint8Array;aligned:boolean;semantic:boolean;visibleBox:Box;fullBox:Box;visibleArea?:[number,number];hiddenFraction?:[number,number];occludedBy?:number[];anchors:XY[];localOriginal?:boolean}
export type SeedEvidence={tier:SeedTier;projected:number;inside:number;anchorHits:number;anchorCount:number;reason:string}
export type SourceMetrics={visible:number;uncertain:number;hidden:number;rejectedHidden:number;outside:number;ratio:number;exposureGap:number;partial:number;issues:string[]}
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
export function seedEvidence(p:SourcePart,top:Uint8Array,source:Uint8Array,w:number,h:number):SeedEvidence{
 if(!p.rgba)return {tier:'unconfirmed',projected:0,inside:0,anchorHits:0,anchorCount:p.anchors.length,reason:'missing-candidate'}
 const b=p.tile.crop,pad=padding(p.visibleBox),id=ordinal(p);let total=0,inside=0,xsum=0,ysum=0
 for(let y=b.y;y<b.y+b.height;y++)for(let x=b.x;x<b.x+b.width;x++){const j=y*w+x;if(top[j]!==id||!source[j*4+3]||at(p,x,y)<128)continue;total++;xsum+=x;ysum+=y;if(inBox(x,y,p.visibleBox,pad))inside++}
 const anchorHits=p.anchors.filter(v=>{for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const x=Math.floor(v.x)+dx,y=Math.floor(v.y)+dy;if(x>=0&&y>=0&&x<w&&y<h&&source[(y*w+x)*4+3]&&top[y*w+x]===id&&at(p,x,y)>=64)return true}return false}).length
 const cent=total>0&&inBox(xsum/total,ysum/total,p.visibleBox,pad),area=p.visibleBox.width*p.visibleBox.height
 const areaPass=!p.visibleArea||total>=p.visibleArea[0]*area*.5&&total<=p.visibleArea[1]*area*1.5
 const geom=total>0&&inside/total>=.95&&cent&&areaPass
 const sem=p.localOriginal||p.semantic&&p.anchors.length>=3&&anchorHits>=Math.max(2,Math.ceil(p.anchors.length*.65))
 const tier:SeedTier=p.localOriginal&&geom||p.aligned&&geom&&sem?'strong':geom&&total>0?'weak':'unconfirmed'
 return {tier,projected:total,inside,anchorHits,anchorCount:p.anchors.length,reason:tier==='strong'?'validated-source-support':!geom?'plan-candidate-disagreement':!p.aligned?'alignment-unverified':'semantic-support-insufficient'}
}
/** Multi-label edge-aware geodesic relaxation. Source gradient is a boundary
 * cost, not source/candidate color comparison. Weak hints have finite costs;
 * only validated interior seeds are locked. */
export function assignSourceOwnership(source:Uint8Array,w:number,h:number,parts:SourcePart[],previous?:Uint8Array,selected?:Set<number>){
 if(source.length!==w*h*4)throw Error('ECO source size')
 const n=w*h,top=new Uint8Array(n),unknown=new Uint8Array(n),labels=new Uint8Array(n),locked=new Uint8Array(n),uncertain=new Uint8Array(n),distance=new Float32Array(n);distance.fill(Infinity)
 const sorted=[...parts].sort((a,b)=>a.tile.index-b.tile.index)
 const partById=new Map(sorted.map(p=>[ordinal(p),p]))
 for(const p of sorted){const b=p.tile.crop,id=ordinal(p);if(!p.rgba){const v=p.visibleBox;for(let y=v.y;y<v.y+v.height;y++)for(let x=v.x;x<v.x+v.width;x++){const i=y*w+x;if(!unknown[i])unknown[i]=id}continue}
  for(let y=b.y;y<b.y+b.height;y++)for(let x=b.x;x<b.x+b.width;x++){const i=y*w+x;if(!top[i]&&at(p,x,y)>=32)top[i]=id}
 }
 // Close only small *enclosed* holes in the projected ownership hint when
 // no competing visible feature is anchored inside. Never change raw alpha.
 for(const p of sorted){
  if(!p.rgba||!p.aligned||!p.semantic||p.localOriginal)continue
  const id=ordinal(p),b=p.tile.crop,bw=b.width,bh=b.height,seen=new Uint8Array(bw*bh),queue=new Int32Array(bw*bh)
  let ownArea=0;for(let y=b.y;y<b.y+bh;y++)for(let x=b.x;x<b.x+bw;x++)if(top[y*w+x]===id)ownArea++
  const cap=Math.min(256,Math.max(9,Math.floor(ownArea*.012)))
  for(let k=0;k<seen.length;k++){
   const x=k%bw,y=Math.floor(k/bw),j=(b.y+y)*w+b.x+x
   if(seen[k]||top[j]===id)continue
   let head=0,tail=1,enclosed=true;queue[0]=k;seen[k]=1
   while(head<tail){const i=queue[head++],xx=i%bw,yy=Math.floor(i/bw),g=(b.y+yy)*w+b.x+xx,label=top[g]
    if(xx===0||yy===0||xx===bw-1||yy===bh-1||!source[g*4+3]||label>0&&label<id||unknown[g]>0&&unknown[g]<id)enclosed=false
    for(const d of [-1,1,-bw,bw]){const z=i+d;if(z<0||z>=seen.length||d===-1&&xx===0||d===1&&xx===bw-1||seen[z])continue
     const nz=(b.y+Math.floor(z/bw))*w+b.x+z%bw;if(top[nz]===id)continue;seen[z]=1;queue[tail++]=z}
   }
   if(!enclosed||tail>cap)continue
   const indices=new Set(Array.from(queue.subarray(0,tail)))
   if(sorted.some(other=>ordinal(other)!==id&&other.anchors.some(v=>inBox(v.x,v.y,b)&&indices.has((Math.floor(v.y)-b.y)*bw+Math.floor(v.x)-b.x))))continue
   for(let j=0;j<tail;j++){const z=queue[j];top[(b.y+Math.floor(z/bw))*w+b.x+z%bw]=id}
  }
 }
 const seeds=new Map(sorted.map(p=>[ordinal(p),seedEvidence(p,top,source,w,h)]))
 const can=(id:number,i:number)=>{const p=partById.get(id);if(!p||!p.rgba||!source[i*4+3]||unknown[i]>0&&unknown[i]<id)return false
  const x=i%w,y=Math.floor(i/w);return inBox(x,y,p.visibleBox,padding(p.visibleBox))&&inBox(x,y,p.tile.crop)}
 for(let i=0;i<n;i++){
  if(!source[i*4+3])continue
  if(previous&&selected&&previous[i]>0&&previous[i]<255&&!selected.has(previous[i]-1)){labels[i]=previous[i];locked[i]=1;distance[i]=0;continue}
  const id=top[i],p=partById.get(id);if(!p||!can(id,i)||selected&&!selected.has(id-1))continue
  const tier=seeds.get(id)!.tier,x=i%w,y=Math.floor(i/w)
  // Strong interior does not cross candidate alpha boundaries or another label.
  const interior=x>0&&x<w-1&&y>0&&y<h-1&&[-1,1,-w,w].every(d=>top[i+d]===id&&source[(i+d)*4+3]>0)&&at(p,x,y)>=192
  if(tier==='strong'&&interior){labels[i]=id;locked[i]=1;distance[i]=0}
  else if(tier!=='unconfirmed'||at(p,x,y)>=128){labels[i]=id;distance[i]=tier==='strong'?3:tier==='weak'?14:36}
 }
 // Original-only continuity cost; no generated RGB is read. A high contrast
 // line raises the cost to propagate a label across it.
 function edge(i:number,j:number){const a=i*4,b=j*4;return 1+6*Math.max(Math.abs(source[a]-source[b]),Math.abs(source[a+1]-source[b+1]),Math.abs(source[a+2]-source[b+2]),Math.abs(source[a+3]-source[b+3]))/255}
 function relax(i:number,j:number){const id=labels[j];if(!id||locked[i]||!can(id,i)||selected&&!selected.has(id-1))return
  const p=partById.get(id)!,x=i%w,y=Math.floor(i/w),support=at(p,x,y),step=edge(i,j)+(support>=32?0:2)+(top[i]&&top[i]!==id?8:0)
  const d=distance[j]+step;if(d<distance[i]-.001){labels[i]=id;distance[i]=d}
 }
 // bounded forward/backward sweeps approximate multi-source shortest path;
 // can-fill is constrained to the native visible box + margin, not whole art.
 for(let pass=0;pass<3;pass++){
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(x)relax(i,i-1);if(y)relax(i,i-w)}
  for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){const i=y*w+x;if(x<w-1)relax(i,i+1);if(y<h-1)relax(i,i+w)}
 }
 let assigned=0,unassigned=0,uncertainCount=0
 for(let i=0;i<n;i++)if(source[i*4+3]){if(!labels[i]){labels[i]=255;unassigned++;continue}assigned++
  const id=labels[i],tier=seeds.get(id)?.tier
  if(tier!=='strong'||distance[i]>Math.max(24,Math.min(70,Math.max(w,h)*.05))||top[i]&&top[i]!==id&&!locked[i]){uncertain[i]=1;uncertainCount++}
 }
 return {owner:labels,uncertain,seeds,assigned,unassigned,uncertainCount}
}
export function assembleSourceParts(source:Uint8Array,w:number,_h:number,parts:SourcePart[],owner:Uint8Array,uncertain:Uint8Array){
 const result=new Map<number,{rgba:Uint8Array;metrics:SourceMetrics}>()
 for(const p of parts){if(!p.rgba)continue
  const b=p.tile.crop,id=ordinal(p),out=new Uint8Array(p.rgba.length),hiddenMask=new Uint8Array(b.width*b.height),m:SourceMetrics={visible:0,uncertain:0,hidden:0,rejectedHidden:0,outside:0,ratio:0,exposureGap:0,partial:0,issues:[]}
  const pad=Math.max(3,Math.round(Math.max(p.fullBox.width,p.fullBox.height)*.05))
  for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){const i=y*b.width+x,j=(b.y+y)*w+b.x+x,q=j*4,k=i*4,o=owner[j],ca=p.rgba[k+3],sa=source[q+3]
   if(o===id&&sa){out.set(source.subarray(q,q+4),k);m.visible++;if(uncertain[j])m.uncertain++;if(sa<255)m.partial++;continue}
   if(!ca)continue
   // Hidden pixels must lie behind a real opaque forepart. Preserve *raw*
   // candidates separately; don't conceal excessive deformation by passing
   // the clipped assembled layer as a verified candidate.
   if(o>0&&o<id&&sa===255&&inBox(b.x+x,b.y+y,p.fullBox,pad)&&(p.occludedBy===undefined||p.occludedBy.includes(o-1))){
    out.set(p.rgba.subarray(k,k+4),k);hiddenMask[i]=1;m.hidden++;if(uncertain[j]&&!m.issues.includes('hidden-support-uncertain'))m.issues.push('hidden-support-uncertain');continue}
   if(o>0&&o<id&&sa>0&&sa<255&&!m.issues.includes('partial-overlap-uncertain'))m.issues.push('partial-overlap-uncertain')
   m.rejectedHidden++;if(!sa)m.outside++
  }
  const all=m.visible+m.hidden+m.rejectedHidden,rawHidden=m.hidden+m.rejectedHidden
  m.ratio=all?rawHidden/all:0
  if(m.rejectedHidden>Math.max(8,Math.round(rawHidden*.005)))m.issues.push('hidden-outside-support')
  if(m.outside>Math.max(4,Math.round(all*.002)))m.issues.push('outside-source-silhouette')
  if(p.hiddenFraction&&m.ratio>p.hiddenFraction[1]+.15||p.hiddenFraction&&p.hiddenFraction[1]<=2/3&&m.visible>16&&rawHidden/m.visible>2)m.issues.push('hidden-area-excess')
  if(m.uncertain)m.issues.push('ownership-uncertain')
  // Exposure probe: a foreground pixel next to source-visible i is a seam
  // candidate only when the aligned art itself continues behind it. Its
  // hidden alpha must survive the source-first assembly.
  for(let y=1;y<b.height-1;y++)for(let x=1;x<b.width-1;x++){const i=y*b.width+x,j=(b.y+y)*w+b.x+x,o=owner[j];if(!(o>0&&o<id&&source[j*4+3]===255&&(p.rgba[i*4+3]>=128||p.occludedBy?.includes(o-1))&&inBox(b.x+x,b.y+y,p.fullBox)))continue
   if([-1,1,-b.width,b.width].some(d=>{const k=i+d,xx=k%b.width,yy=Math.floor(k/b.width);return owner[(b.y+yy)*w+b.x+xx]===id})&&!hiddenMask[i])m.exposureGap++
  }
  if(m.exposureGap>Math.max(3,Math.round(m.visible*.01)))m.issues.push('exposure-seam-gap')
  result.set(p.tile.index,{rgba:out,metrics:m})
 }
 return result
}
/** Compare opaque interiors separately from partially transparent pixels. */
export function sourceQuality(source:Uint8Array,restacked:Uint8Array){
 let opaque=0,exact=0,partial=0,partialExact=0,partialError=0
 for(let i=0;i<source.length;i+=4){const a=source[i+3],b=restacked[i+3];if(a===255){opaque++;if(source[i]===restacked[i]&&source[i+1]===restacked[i+1]&&source[i+2]===restacked[i+2]&&b===255)exact++}else if(a>0||b>0){partial++;let error=Math.abs(a-b);for(let k=0;k<3;k++)error=Math.max(error,Math.abs(source[i+k]*a-restacked[i+k]*b)/255);partialError=Math.max(partialError,error);if(error===0)partialExact++}}
 return {opaque,exact,partial,partialExact,partialError,opaqueMatch:opaque?exact/opaque:1}
}
