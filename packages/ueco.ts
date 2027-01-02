import {z} from 'zod'
import {decompositionRoles,MAX_SOURCE_PIXELS,MAX_CROPPED_PIXELS,type Box,type DecomposedPart} from './decomposition.ts'
import {hash} from './schema.ts'
import {extent} from './dday.ts'
import {packSheets,type SheetGroup} from './dday-source-first.ts'
import type {Tile} from './parallel-dday.ts'
import {HALF_OCCLUSION_MAX_SOURCES,halfOcclusionReferencesValid} from './half-occlusion.ts'

export const UECO_MAX_POINTS=250_000
// The layer count itself is not capped. Bound total rasterization and stored pixels instead.
const MAX_MASK_WORK=1_200_000_000
const pt=z.tuple([z.number().min(0).max(4096),z.number().min(0).max(4096)])
const knifeCut=z.strictObject({points:z.array(pt).min(3).max(UECO_MAX_POINTS),inside:z.boolean(),through:z.int().min(0).max(512)})
const layer=z.strictObject({id:z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/),name:z.string().trim().min(1).max(80),strRepair:z.string().regex(/^[a-f0-9]{64}$/).optional(),strFullRepair:z.string().regex(/^[a-f0-9]{64}$/).optional(),strCandidate:z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/).nullable().optional(),halfOccludedBy:z.array(z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)).max(HALF_OCCLUSION_MAX_SOURCES).optional(),role:z.enum(decompositionRoles),side:z.enum(['left','right','center']),points:z.array(pt).max(UECO_MAX_POINTS),rings:z.array(z.array(pt).min(3).max(UECO_MAX_POINTS)).optional(),closed:z.boolean(),knifeCuts:z.array(knifeCut).max(512).optional(),strokes:z.array(z.strictObject({erase:z.boolean(),radius:z.number().min(.5).max(256),points:z.array(pt).min(1).max(4096)})).max(512)})
export const wpdlSchema=z.strictObject({format:z.literal('WPDL'),version:z.literal(1),asset:hash,width:z.int().min(2).max(4096),height:z.int().min(2).max(4096),layers:z.array(layer).min(1),boundaryPx:z.int().min(0).max(10).optional(),strJob:z.string().regex(/^[a-f0-9]{64}$/).optional(),strBrief:z.string().max(4000).optional(),excludeUnassigned:z.boolean().default(false),initialCap:z.int().min(1).max(30).default(11)}).superRefine((d,ctx)=>{
 if(d.width*d.height*(d.layers.length+d.layers.reduce((n,l)=>n+(l.knifeCuts?.length??0),0))>MAX_MASK_WORK)ctx.addIssue({code:'custom',message:'레이어 마스크 연산량 제한'})
 if(d.width*d.height>MAX_SOURCE_PIXELS)ctx.addIssue({code:'custom',message:'원본 픽셀 제한'})
 if(new Set(d.layers.map(l=>l.id)).size!==d.layers.length)ctx.addIssue({code:'custom',message:'중복 레이어 ID'})
 if(!halfOcclusionReferencesValid(d.layers))ctx.addIssue({code:'custom',message:'반만 가려짐 레이어 참조 오류'})
 let n=0,brushWork=0
 for(const l of d.layers){for(const p of [l.points,...l.rings??[],...l.strokes.map(s=>s.points),...(l.knifeCuts??[]).map(c=>c.points)]){n+=p.length;if(p.some(([x,y])=>x>d.width||y>d.height))ctx.addIssue({code:'custom',message:'원본 좌표 밖의 점'})}if(l.closed&&l.points.length<3)ctx.addIssue({code:'custom',message:'올가미 점 3개 필요'})}
 for(const l of d.layers)for(const s of l.strokes){let distance=0;for(let i=1;i<s.points.length;i++)distance+=Math.hypot(s.points[i][0]-s.points[i-1][0],s.points[i][1]-s.points[i-1][1]);brushWork+=(1+distance/Math.max(.5,s.radius*.5))*(2*s.radius+1)**2}
 if(brushWork>200_000_000)ctx.addIssue({code:'custom',message:'브러시 작업량 제한'})
 if(n>UECO_MAX_POINTS)ctx.addIssue({code:'custom',message:'편집 점 합계 제한'})
})
export type Wpdl=z.infer<typeof wpdlSchema>
export type ULayer=Wpdl['layers'][number]
export type UPoint=ULayer['points'][number]
export type UStroke=ULayer['strokes'][number]
type UKnifeCut=NonNullable<ULayer['knifeCuts']>[number]
// Remove nodes atomically, preserving contour order and even-odd fill. Closed
// contours with fewer than three vertices no longer describe an area.
export function eraseUecoNodes(layer:ULayer,shouldErase:(point:UPoint,ring:number,index:number)=>boolean){
 const rings=[layer.points,...layer.rings??[]];let removed=0,removedRings=0
 const kept=rings.map((r,ring)=>{const next=r.filter((p,i)=>!shouldErase(p,ring,i));removed+=r.length-next.length;return next})
 if(!removed)return undefined
 const valid=layer.closed?kept.filter(r=>r.length>=3):kept
 if(layer.closed)removedRings=rings.length-valid.length
 const patch:Partial<ULayer>={points:valid[0]??[],rings:valid.length>1?valid.slice(1):undefined,closed:layer.closed&&valid.length>0}
 // Once the entire closed area disappears, its historical brush/cut masks
 // cannot describe that area anymore; keep the layer and restoration link.
 if(layer.closed&&!valid.length){patch.strokes=[];patch.knifeCuts=undefined}
 return {patch,removed,removedRings}
}
export function pointInUecoRect(point:UPoint,start:UPoint,end:UPoint){
 return point[0]>=Math.min(start[0],end[0])&&point[0]<=Math.max(start[0],end[0])&&point[1]>=Math.min(start[1],end[1])&&point[1]<=Math.max(start[1],end[1])
}

const defs:[string,string,ULayer['role'],ULayer['side']][]=[
 ['bangs','앞머리','front_hair','center'],['side_hair_1','옆머리1','hair','left'],['side_hair_2','옆머리2','hair','right'],['left_eye','왼쪽눈','eye','left'],['right_eye','오른쪽눈','eye','right'],['face','얼굴','face','center'],['back_hair','뒷머리','back_hair','center'],['upper_torso','upper torso (목~갈비뼈)','torso','center'],['lower_torso','lower torso (배~골반)','hips','center'],['lua','LUA (왼쪽 상완)','upper_arm','left'],['lla','LLA (왼쪽 전완)','forearm','left'],['rua','RUA (오른쪽 상완)','upper_arm','right'],['rla','RLA (오른쪽 전완)','forearm','right'],['left_hand','왼쪽 손','hand','left'],['right_hand','오른쪽 손','hand','right'],['lul','LUL (왼쪽 허벅지)','thigh','left'],['lll','LLL (왼쪽 종아리)','shin','left'],['rul','RUL (오른쪽 허벅지)','thigh','right'],['rll','RLL (오른쪽 종아리)','shin','right'],['left_foot','왼쪽 발','foot','left'],['right_foot','오른쪽 발','foot','right']
]
export function newWpdl(asset:string,width:number,height:number):Wpdl{return{format:'WPDL',version:1,asset,width,height,excludeUnassigned:false,initialCap:11,layers:defs.map(([id,name,role,side])=>({id,name,role,side,points:[],closed:false,strokes:[]}))}}
// Native pixel centers and even-odd contour fill: untouched imported masks retain holes
// and disconnected islands exactly. The scanline buckets avoid O(rows * edges).
function ringsMask(w:number,h:number,rings:UPoint[][]){
 const mask=new Uint8Array(w*h),rows=Array.from({length:h},()=>[] as number[])
 for(const points of rings){
  if(points.length<3)continue
  for(let i=0,j=points.length-1;i<points.length;j=i++){
   const [ax,ay]=points[j],[bx,by]=points[i];if(ay===by)continue
   const lo=Math.max(0,Math.ceil(Math.min(ay,by)-.5)),hi=Math.min(h,Math.ceil(Math.max(ay,by)-.5))
   for(let y=lo;y<hi;y++)rows[y].push(ax+(y+.5-ay)*(bx-ax)/(by-ay))
  }
 }
 for(let y=0;y<h;y++){
  const row=rows[y];row.sort((a,b)=>a-b)
  for(let i=0;i+1<row.length;i+=2)mask.fill(1,y*w+Math.max(0,Math.ceil(row[i]-.5)),y*w+Math.min(w,Math.ceil(row[i+1]-.5)))
 }
 return mask
}
export function polygonMask(w:number,h:number,points:UPoint[]){return ringsMask(w,h,[points])}
export function layerMask(w:number,h:number,l:ULayer){return l.closed?ringsMask(w,h,[l.points,...l.rings??[]]):new Uint8Array(w*h)}
// Trace the directed unit edges of solid pixels. At ambiguous diagonal contact,
// a right turn keeps the two islands separate. Only direction changes are nodes.
export function maskContours(mask:Uint8Array,w:number,h:number):UPoint[][]{
 if(mask.length!==w*h)throw Error('마스크 크기 불일치')
 const stride=w+1,step=[1,stride,-1,-stride],edges=new Map<number,number>(),rings:UPoint[][]=[]
 function edge(v:number,d:number){edges.set(v,(edges.get(v)??0)|(1<<d))}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){
  const p=y*w+x,v=y*stride+x
  if(!y||!mask[p-w])edge(v,0)
  if(x===w-1||!mask[p+1])edge(v+1,1)
  if(y===h-1||!mask[p+w])edge(v+stride+1,2)
  if(!x||!mask[p-1])edge(v+stride,3)
 }
 while(edges.size){
  const [start,bits]=edges.entries().next().value!,ring:UPoint[]=[]
  let v=start,d=0,prev=-1
  while(!(bits&(1<<d)))d++
  const initial=d
  do{
   if(prev!==d)ring.push([v%stride,Math.floor(v/stride)])
   const rest=edges.get(v)!&~(1<<d);if(rest)edges.set(v,rest);else edges.delete(v)
   v+=step[d];prev=d;if(v===start)break
   const next=edges.get(v)??0
   let found=false;for(const nd of [(d+1)%4,d,(d+3)%4,(d+2)%4])if(next&(1<<nd)){d=nd;found=true;break}
   if(!found)throw Error('마스크 윤곽 연결 실패')
  }while(true)
  if(initial===prev)ring.shift()
  if(ring.length>=3)rings.push(ring)
 }
 // Larger outer contour first, then islands/holes. Even-odd fill is independent of order.
 const area=(r:UPoint[])=>Math.abs(r.reduce((n,[x,y],i)=>n+x*r[(i+1)%r.length][1]-y*r[(i+1)%r.length][0],0))
 return rings.map(r=>({r,a:area(r)})).sort((a,b)=>b.a-a.a).map(v=>v.r)
}
export function layerFromMask(mask:Uint8Array,w:number,h:number):Pick<ULayer,'points'|'rings'|'closed'>{
 const [points,...rings]=maskContours(mask,w,h);return {points:points??[],rings,closed:!!points}
}
// Both pieces are exact native-pixel Boolean masks. A cut does not create any
// new visible pixels, move coordinates, or detach either layer from its candidate.
export function splitUecoLayer(d:Wpdl,id:string,points:UPoint[],newId:string):Wpdl{
 const i=d.layers.findIndex(l=>l.id===id),l=d.layers[i]
 if(!l?.closed||points.length<3)throw Error('닫힌 레이어와 3점 이상의 칼 영역이 필요합니다.')
 const w=d.width,h=d.height,poly=layerMask(w,h,l),cut=polygonMask(w,h,points)
 const keep=new Uint8Array(poly.length),rest=new Uint8Array(poly.length)
 for(let j=0;j<poly.length;j++)if(poly[j])(cut[j]?keep:rest)[j]=1
 if(!keep.some(Boolean)||!rest.some(Boolean))throw Error('칼 영역 안팎에 원래 레이어 픽셀이 모두 있어야 합니다.')
 let number=1,name=''
 do{const suffix='*'+number++;name=l.name.slice(0,80-suffix.length)+suffix}while(d.layers.some(v=>v.name===name))
 const common={...l,strCandidate:l.strCandidate===undefined?l.id:l.strCandidate}
 const piece=(inside:boolean,mask:Uint8Array)=>({...common,...layerFromMask(mask,w,h),knifeCuts:[...(l.knifeCuts??[]),{points,inside,through:l.strokes.length}]})
 const layers=d.layers.slice()
 layers.splice(i,1,piece(true,keep),{...piece(false,rest),id:newId,name})
 // If the occluder was split, keep both resulting silhouettes as references.
 return wpdlSchema.parse({...d,layers:layers.map(v=>v.halfOccludedBy?.includes(id)?{...v,halfOccludedBy:[...v.halfOccludedBy,newId]}:v)})
}
// A cut also partitions pre-existing painted/erased regions (including legitimate
// paint outside the lasso), but does not restrict later user brush edits.
function intersectKnife(mask:Uint8Array,c:UKnifeCut,w:number,h:number){
 const cut=polygonMask(w,h,c.points)
 for(let j=0;j<mask.length;j++)if(mask[j]&&Boolean(cut[j])!==c.inside)mask[j]=0
}
// Square distance band in native pixels, implemented by two separable sliding sums.
// No generated pixels enter any visible ownership decision.
function dilate(mask:Uint8Array,w:number,h:number,r:number){
 if(!r)return mask.slice()
 const horizontal=new Uint8Array(mask.length),out=new Uint8Array(mask.length)
 for(let y=0;y<h;y++){let sum=0;for(let x=0;x<=Math.min(w-1,r);x++)sum+=mask[y*w+x]
  for(let x=0;x<w;x++){horizontal[y*w+x]=Number(sum>0);if(x>=r)sum-=mask[y*w+x-r];if(x+r+1<w)sum+=mask[y*w+x+r+1]}
 }
 for(let x=0;x<w;x++){let sum=0;for(let y=0;y<=Math.min(h-1,r);y++)sum+=horizontal[y*w+x]
  for(let y=0;y<h;y++){out[y*w+x]=Number(sum>0);if(y>=r)sum-=horizontal[(y-r)*w+x];if(y+r+1<h)sum+=horizontal[(y+r+1)*w+x]}
 }
 return out
}
export function boundaryTrimap(d:Wpdl,id:string,source?:Uint8Array){
 const w=d.width,h=d.height,l=d.layers.find(l=>l.id===id),r=d.boundaryPx??0
 if(!r||!l?.closed)return new Uint8Array(w*h)
 const m=layerMask(w,h,l),outer=dilate(m,w,h,r),inner=dilate(m.map(v=>1-v),w,h,r)
 for(let j=0;j<m.length;j++)outer[j]=Number(!!(outer[j]&&inner[j]&&(!source||source[j*4+3])))
 return outer
}
export function brushMask(w:number,h:number,strokes:UStroke[],initial?:Uint8Array,knifeCuts:UKnifeCut[]=[]){
 const mask=initial?initial.slice():new Uint8Array(w*h)
 if(mask.length!==w*h)throw Error("브러시 마스크 크기 불일치")
 // Last stroke wins. Traverse backward only when historical cuts exist;
 // the cumulative clip and write mask keep this linear in painted pixels.
 const reverse=knifeCuts.length>0,clip=reverse?new Uint8Array(w*h).fill(1):undefined,written=reverse?new Uint8Array(w*h):undefined
 const cuts=knifeCuts.slice().sort((a,b)=>b.through-a.through);let nextCut=0
 function stamp(x:number,y:number,r:number,value:number){for(let yy=Math.max(0,Math.ceil(y-r-.5));yy<Math.min(h,Math.floor(y+r-.5)+1);yy++){const spread=Math.sqrt(Math.max(0,r*r-(yy+.5-y)**2));const l=Math.max(0,Math.ceil(x-spread-.5)),rr=Math.min(w,Math.floor(x+spread-.5)+1);if(rr>l){
  if(!clip||!written)mask.fill(value,yy*w+l,yy*w+rr)
  else for(let j=yy*w+l;j<yy*w+rr;j++)if(clip[j]&&!written[j]){mask[j]=value;written[j]=1}
 }}}
 for(let n=0;n<strokes.length;n++){
  const index=reverse?strokes.length-1-n:n,s=strokes[index]
  if(clip)while(nextCut<cuts.length&&cuts[nextCut].through>index)intersectKnife(clip,cuts[nextCut++],w,h)
  const value=s.erase?0:1;let prev=s.points[0];stamp(...prev,s.radius,value)
  for(const p of s.points.slice(1)){const dx=p[0]-prev[0],dy=p[1]-prev[1],steps=Math.ceil(Math.hypot(dx,dy)/Math.max(.5,s.radius*.5));for(let i=1;i<=steps;i++)stamp(prev[0]+dx*i/steps,prev[1]+dy*i/steps,s.radius,value);prev=p}
 }
 return mask
}
// Re-evaluate automatic occlusion whenever a higher lasso or layer order changes.
type Ownership={owner:Uint32Array;second:Uint32Array;unfinished:string[]}
function ownership(d:Wpdl,source?:Uint8Array):Ownership{
 const {width:w,height:h}=d,n=w*h,r=d.boundaryPx??0
 const original=new Uint32Array(n),second=new Uint32Array(n),unfinished:string[]=[]
 for(const [i,l] of d.layers.entries()){
  if(!l.closed){if(l.points.length||l.strokes.length)unfinished.push(l.name);continue}
  const m=layerMask(w,h,l)
  for(let j=0;j<n;j++)if(m[j]&&(!source||source[j*4+3])){
   if(!original[j])original[j]=i+1
   // The visible original in a half-covered eye/hair intersection belongs
   // to the nominated occluder, even when the eye is ordered above it.
   // The eye's independently restored candidate supplies its hidden pixels.
   else if(d.layers[original[j]-1].halfOccludedBy?.includes(l.id)){
    if(r)second[j]=original[j]
    original[j]=i+1
   }else if(r&&!second[j])second[j]=i+1
  }
 }
 // Restricted edge snapping. Only a narrow band between two already assigned layers
 // may change hands, and only if overlap is confirmed and independent original RGB
 // core samples strongly support the neighbor. No background or generated-color votes.
 if(!r||!source)return {owner:original,second,unfinished}
 const distance=new Uint8Array(n);distance.fill(255)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const j=y*w+x,o=original[j];if(!o)continue
  if((x&&original[j-1]&&o!==original[j-1])||(x+1<w&&original[j+1]&&o!==original[j+1])||(y&&original[j-w]&&o!==original[j-w])||(y+1<h&&original[j+w]&&o!==original[j+w]))distance[j]=1
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const j=y*w+x;if(x)distance[j]=Math.min(distance[j],distance[j-1]+1);if(y)distance[j]=Math.min(distance[j],distance[j-w]+1)}
 for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){const j=y*w+x;if(x+1<w)distance[j]=Math.min(distance[j],distance[j+1]+1);if(y+1<h)distance[j]=Math.min(distance[j],distance[j+w]+1)}
 const owner=original.slice(),dirs=[[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]]
 const diff=(a:number,b:number)=>Math.max(Math.abs(source[a*4]-source[b*4]),Math.abs(source[a*4+1]-source[b*4+1]),Math.abs(source[a*4+2]-source[b*4+2]))
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const j=y*w+x,o=original[j]
  if(!o||distance[j]>r||source[j*4+3]<245)continue
  const alternatePart=second[j]&&d.layers[second[j]-1]
  if(alternatePart&&alternatePart.halfOccludedBy?.includes(d.layers[o-1].id))continue
  let same=256,alternate=256,other=0,tie=false
  for(const [dx,dy] of dirs)for(let k=1;k<=r*2+2;k++){
   const xx=x+dx*k,yy=y+dy*k;if(xx<0||xx>=w||yy<0||yy>=h)break
   const q=yy*w+xx,a=original[q];if(!a||source[q*4+3]<245||distance[q]<=r)continue
   const delta=diff(j,q)
   if(a===o)same=Math.min(same,delta)
   else if(a<o?second[q]===o:second[j]===a){
    if(delta<alternate){alternate=delta;other=a;tie=false}else if(delta===alternate&&a!==other)tie=true
   }
   break
  }
  if(other&&!tie&&same<256&&alternate<=18&&same-alternate>=35)owner[j]=other
 }
 return {owner,second,unfinished}
}
function canBeHidden(d:Wpdl,i:number,owner:number){
 return owner>0&&owner!==i+1&&(owner<i+1||!!d.layers[i].halfOccludedBy?.includes(d.layers[owner-1].id))
}
function hiddenFrom(d:Wpdl,i:number,poly:Uint8Array,owner:Uint32Array){
 // Padding behind a confirmed earlier owner only. Never expand into a visible core
 // or a pixel that has no owner (background). User eraser still wins.
 const expanded=(d.boundaryPx??0)?dilate(poly,d.width,d.height,d.boundaryPx!):poly
 const cuts=d.layers[i].knifeCuts??[]
 if(expanded!==poly)for(const cut of cuts)intersectKnife(expanded,cut,d.width,d.height)
 const initial=new Uint8Array(poly.length)
 for(let j=0;j<poly.length;j++)if((poly[j]||expanded[j])&&canBeHidden(d,i,owner[j]))initial[j]=1
 return initial
}
export function autoHiddenMask(d:Wpdl,id:string,source?:Uint8Array){
 const n=d.width*d.height,i=d.layers.findIndex(l=>l.id===id),l=d.layers[i]
 if(!l?.closed||i===0&&!l.halfOccludedBy?.length)return new Uint8Array(n)
 const {owner}=ownership(d,source)
 return hiddenFrom(d,i,layerMask(d.width,d.height,l),owner)
}
export type UMask={layer:ULayer;box:Box;visible:Uint8Array;hidden:Uint8Array;padding?:Uint8Array;visibleCount:number;hiddenCount:number;invalidHidden:number;partialHidden:number}
export type UPlan={owner:Uint32Array;parts:UMask[];unassigned:number;foreground:number;empty:string[];unfinished:string[];groups:SheetGroup[];tiles:Tile[]}
export function makeUecoPlan(d:Wpdl,source:Uint8Array,cap:number|null=11):UPlan{
 const {width:w,height:h}=d,n=w*h
 if(source.length!==n*4)throw Error('원본 RGBA 크기 불일치')
 const {owner,unfinished}=ownership(d,source),empty:string[]=[]
 let foreground=0,unassigned=0
 for(let j=0;j<n;j++)if(source[j*4+3]){foreground++;if(!owner[j])unassigned++}
 const parts:UMask[]=[],tiles:Tile[]=[];let totalArea=0
 for(const [i,l] of d.layers.entries()){
  if(!l.closed){empty.push(l.name);continue}
  const poly=layerMask(w,h,l),initial=hiddenFrom(d,i,poly,owner)
  const m=brushMask(w,h,l.strokes,initial,l.knifeCuts),all=new Uint8Array(n);let visibleCount=0,hiddenCount=0,invalidHidden=0,partialHidden=0
  for(let j=0;j<n;j++){if(owner[j]===i+1){all[j]=1;visibleCount++;m[j]=0}else if(m[j]){if(canBeHidden(d,i,owner[j])){all[j]=1;hiddenCount++;if(source[j*4+3]<255)partialHidden++}else{invalidHidden++;m[j]=0}}}
  const box=extent(all,w,h);if(!box){empty.push(l.name);continue}
  totalArea+=box.width*box.height;if(totalArea>MAX_CROPPED_PIXELS)throw Error('레이어 합계 픽셀 제한')
  const visible=new Uint8Array(box.width*box.height),hidden=new Uint8Array(visible.length),padding=d.boundaryPx?new Uint8Array(visible.length):undefined
  for(let y=0;y<box.height;y++)for(let x=0;x<box.width;x++){const j=(box.y+y)*w+box.x+x,k=y*box.width+x;visible[k]=Number(owner[j]===i+1);hidden[k]=m[j];if(padding)padding[k]=Number(initial[j]&&!poly[j]&&m[j])}
  const index=parts.length;parts.push({layer:l,box,visible,hidden,padding,visibleCount,hiddenCount,invalidHidden,partialHidden})
  if(hiddenCount&&cap!==null){const pad=Math.max(8,Math.round(Math.max(box.width,box.height)*.12)),x=Math.max(0,box.x-pad),y=Math.max(0,box.y-pad),crop={x,y,width:Math.min(w,box.x+box.width+pad)-x,height:Math.min(h,box.y+box.height+pad)-y}
   tiles.push({id:l.id,index,nativeMax:Math.max(w,h),crop,target:box,slot:crop,frame:crop})}
 }
 const groups=cap===null?[]:packSheets(tiles,parts.map(p=>p.layer.role),cap)
 return {owner,parts,unassigned,foreground,empty,unfinished,groups,tiles}
}
export function uecoRaster(source:Uint8Array,w:number,p:UMask,zOrder:number,candidate?:{rgba:Uint8Array;box:Box}):{part:DecomposedPart;missing:number}{
 const b=p.box,rgba=new Uint8Array(b.width*b.height*4),visibleMask=new Uint8Array(p.visible.length),repairMask=new Uint8Array(p.hidden.length);let missing=0,filled=0
 for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){const j=y*b.width+x,xx=x+b.x,yy=y+b.y,src=(yy*w+xx)*4
  if(p.visible[j]){rgba.set(source.subarray(src,src+4),j*4);visibleMask[j]=255}
  else if(p.hidden[j]){repairMask[j]=255;const c=candidate,cb=c?.box;if(c&&cb&&xx>=cb.x&&yy>=cb.y&&xx<cb.x+cb.width&&yy<cb.y+cb.height){const k=((yy-cb.y)*cb.width+xx-cb.x)*4;rgba.set(c.rgba.subarray(k,k+4),j*4)}if(rgba[j*4+3]<32)missing++;else filled++}
 }
 const {id,name,role,side}=p.layer,h=source.length/(w*4)
 return {part:{id,name,role,side,zOrder,parentId:null,halfOccludedBy:p.layer.halfOccludedBy,pivot:[(b.x+b.width/2)/w,(b.y+b.height/2)/h],box:b,rgba,visibleMask,repairMask,visiblePixels:p.visibleCount,repairPixels:p.hiddenCount,repairRequestedPixels:p.hiddenCount,repairFilledPixels:filled},missing}
}

// Coverage and possible copied-occluder diagnostics are independent of ownership.
// These checks never modify or remove candidate or source pixels.
export type HiddenQuality={missing:number;weak:number;copyEdges:number;matchedEdges:number;copied:boolean;ready:boolean}
export function hiddenQuality(source:Uint8Array,w:number,p:UMask,rgba?:Uint8Array):HiddenQuality{
 const b=p.box,n=b.width*b.height
 if(rgba&&rgba.length!==n*4)throw Error('저장 후보 크기 불일치')
 let missing=0,weak=0,copyEdges=0,matchedEdges=0
 const difference=(a:Uint8Array,i:number,c:Uint8Array,j:number)=>Math.max(Math.abs(a[i]-c[j]),Math.abs(a[i+1]-c[j+1]),Math.abs(a[i+2]-c[j+2]))
 for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){
  const k=y*b.width+x;if(!p.hidden[k])continue
  const alpha=rgba?.[k*4+3]??0
  if(alpha<32){missing++;continue}
  const interior=x>0&&x+1<b.width&&y>0&&y+1<b.height&&p.hidden[k-1]&&p.hidden[k+1]&&p.hidden[k-b.width]&&p.hidden[k+b.width]
  if(interior&&alpha<224)weak++
  if(!rgba||!interior||alpha<224)continue
  const a=((b.y+y)*w+b.x+x)*4
  if(source[a+3]<245)continue
  for(const step of [1,b.width]){
   const j=k+step,c=a+(step===1?4:w*4)
   if(!p.hidden[j]||source[c+3]<245||rgba[j*4+3]<224||difference(source,a,source,c)<25)continue
   copyEdges++
   if(difference(rgba,k*4,source,a)<=20&&difference(rgba,j*4,source,c)<=20&&difference(rgba,k*4,rgba,j*4)>=15)matchedEdges++
  }
 }
 // Texture/edge match with the *occluding* object, not generic same-color skin.
 // Review threshold deliberately conservative; reject no pixels automatically.
 const copied=copyEdges>=64&&matchedEdges/copyEdges>=.7
 return {missing,weak,copyEdges,matchedEdges,copied,ready:missing===0&&weak===0&&!copied}
}
export function hiddenQualityMessage(q:HiddenQuality){
 return [q.missing?'투명 또는 미복원 '+q.missing+'px':'',q.weak?'가림 내부 반투명 '+q.weak+'px':'',q.copied?'상위 레이어 그림 복제 의심 (일치 경계 '+q.matchedEdges+'/'+q.copyEdges+')':''].filter(Boolean).join(' · ')
}
