// Independent renderer-side gaze overlay. No LangCore source is used, and no
// native bone, clip, animation, document or user asset is edited at runtime.
import {triangulate,type OpenBoneDocument} from '@openbone/core'
import {Skeleton,type DrawItem,type ClipRegion} from '@openbone/runtime'
import {eyePartMorphology} from './facial-intent'
import {clamp,trackingEase} from './pointer-camera'
import type {GazeTracking} from './schema'
type Alpha={width:number;height:number;alpha:Uint8Array}
type Point=[number,number]
type Affine={a:number;b:number;c:number;d:number;x:number;y:number}
type Shape={center:Point;size:Point;polygon:number[];indices:Uint16Array}
type Feature={slot:string;image:string;kind:'white'|'iris'|'pupil'|'highlight';side:'left'|'right'|'unknown'|'both';components:Shape[];matrix:Affine}
type Member={slot:string;image:string;component:number}
type Group={white:Feature;shape:Shape;members:Member[];x:number;y:number}
export type GazeTarget={x:number;y:number;config:GazeTracking}
const transform=(m:Affine,u:number,v:number):Point=>[m.a*u+m.b*v+m.x,m.c*u+m.d*v+m.y]
function inverse(m:Affine,x:number,y:number):Point{
 const det=m.a*m.d-m.b*m.c
 return [(m.d*(x-m.x)-m.b*(y-m.y))/det,(-m.c*(x-m.x)+m.a*(y-m.y))/det]
}
/** A real texture-to-world map; reject a weighted/non-affine eye rather than
 * translate the wrong part or detach it from its animated pose. */
function textureMap(item:DrawItem):Affine|undefined{
 const {uvs:u,vertices:v}=item,n=u.length/2
 for(let j=1;j<n;j++)for(let k=j+1;k<n;k++){
  const x1=u[j*2]-u[0],y1=u[j*2+1]-u[1],x2=u[k*2]-u[0],y2=u[k*2+1]-u[1],det=x1*y2-x2*y1
  if(Math.abs(det)<1e-8)continue
  const vx1=v[j*2]-v[0],vy1=v[j*2+1]-v[1],vx2=v[k*2]-v[0],vy2=v[k*2+1]-v[1]
  const a=(vx1*y2-vx2*y1)/det,b=(vx2*x1-vx1*x2)/det,c=(vy1*y2-vy2*y1)/det,d=(vy2*x1-vy1*x2)/det
  const m={a,b,c,d,x:v[0]-a*u[0]-b*u[1],y:v[1]-c*u[0]-d*u[1]}
  if(Math.abs(a*d-b*c)<1e-6||!u.every((_,i)=>{const p=transform(m,u[i-i%2],u[i-i%2+1]);return Math.abs(p[i%2]-v[i])<.35}))return
  return m
 }
}
/** Find up to two real eye-component islands; tiny detached fringe pixels
 * are not gaze geometry. The column envelope is a bounded alpha-derived
 * aperture, not a rectangle estimated from an image's padded frame. */
export function gazeShapes({width:w,height:h,alpha}:Alpha):Shape[]{
 if(w<2||h<2||w*h!==alpha.length||w*h>1_100_000)return []
 const visited=new Uint8Array(alpha.length),queue=new Int32Array(alpha.length),components:{pixels:Int32Array;l:number;r:number;t:number;b:number;count:number}[]=[]
 for(let i=0;i<alpha.length;i++)if(alpha[i]>=24&&!visited[i]){
  let size=1,l=w,r=-1,t=h,b=-1;queue[0]=i;visited[i]=1
  for(let j=0;j<size;j++){
   const k=queue[j],x=k%w,y=Math.floor(k/w);l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
   for(const next of [x?k-1:-1,x+1<w?k+1:-1,y?k-w:-1,y+1<h?k+w:-1])if(next>=0&&!visited[next]&&alpha[next]>=24){visited[next]=1;queue[size++]=next}
  }
  if(size>=3){
   // Keep the largest few components bounded; detached noise never expands
   // the clip or changes the source texture.
   components.push({pixels:queue.slice(0,size),l,r,t,b,count:size})
   if(components.length>8){components.sort((a,b)=>b.count-a.count);components.length=8}
  }
 }
 components.sort((a,b)=>b.count-a.count)
 const major=components.filter(c=>c.count>=Math.max(3,(components[0]?.count??0)*.13))
 if(!major.length||major.length>2)return []
 const shapes:Shape[]=[]
 for(const c of major){
  const width=c.r-c.l+1,height=c.b-c.t+1
  if(width<2||height<1)return []
  const n=Math.min(32,width),bins=Array.from({length:n},()=>({top:h,bottom:-1}))
  for(const i of c.pixels){const x=i%w,y=Math.floor(i/w),k=Math.min(n-1,Math.floor((x-c.l)*n/width));bins[k].top=Math.min(bins[k].top,y);bins[k].bottom=Math.max(bins[k].bottom,y)}
  if(bins.some(v=>v.bottom<0))return []
  const polygon:number[]=[],lower:number[]=[]
  for(let i=0;i<n;i++){
   const x0=(c.l+i*width/n)/w,x1=(c.l+(i+1)*width/n)/w,top=bins[i].top/h,bottom=(bins[i].bottom+1)/h
   polygon.push(x0,top,x1,top);lower.unshift(x1,bottom,x0,bottom)
  }
  const raw=[...polygon,...lower],clean:number[]=[]
  for(let i=0;i<raw.length;i+=2)if(!clean.length||clean.at(-2)!==raw[i]||clean.at(-1)!==raw[i+1])clean.push(raw[i],raw[i+1])
  // Strip collinear staircase vertices and exact consecutive duplicates.
  let changed=true
  while(changed&&clean.length>6){changed=false;const m=clean.length/2;for(let i=0;i<m;i++){
   const a=(i+m-1)%m*2,b=i*2,c=(i+1)%m*2
   if(Math.abs((clean[b]-clean[a])*(clean[c+1]-clean[b+1])-(clean[b+1]-clean[a+1])*(clean[c]-clean[b]))<1e-12){clean.splice(b,2);changed=true;break}
  }}
  const indices=new Uint16Array(triangulate(clean));if(indices.length<3)return []
  shapes.push({center:[(c.l+c.r+1)/2/w,(c.t+c.b+1)/2/h],size:[width/w,height/h],polygon:clean,indices})
 }
 return shapes
}
export function readGazeAlpha(image:HTMLImageElement):Alpha|undefined{
 try{
  const scale=Math.min(1,1024/Math.max(image.naturalWidth,image.naturalHeight)),width=Math.max(1,Math.round(image.naturalWidth*scale)),height=Math.max(1,Math.round(image.naturalHeight*scale))
  const c=document.createElement('canvas');c.width=width;c.height=height;const g=c.getContext('2d',{willReadFrequently:true});if(!g)return
  g.drawImage(image,0,0,width,height);const raw=g.getImageData(0,0,width,height).data,alpha=new Uint8Array(width*height)
  for(let i=0;i<alpha.length;i++)alpha[i]=raw[i*4+3]
  c.width=c.height=1;return {width,height,alpha}
 }catch{return}
}
function namedFeatures(doc:OpenBoneDocument){
 const out:{slot:string;image:string;kind:Feature['kind'];side:Feature['side']}[]=[]
 for(const s of doc.skeleton.slots){
  if(!/^eye(?: |$)/i.test(s.name)||!s.attachment)continue
  const a=doc.skeleton.skins[0]?.attachments[s.id]?.[s.attachment];if(!a||(a.type!=='region'&&a.type!=='mesh'))continue
  const image=doc.images.find(i=>i.id===a.image);if(!image)continue
  const m=eyePartMorphology(image.name)
  if(!['white','iris','pupil','highlight'].includes(m.component??''))continue
  const side=m.side==='unknown'?(s.name.includes(' left ')?'left':s.name.includes(' right ')?'right':'unknown'):m.side
  out.push({slot:s.id,image:image.id,kind:m.component as Feature['kind'],side})
 }
 return out
}
export const hasNamedGazeParts=(doc:OpenBoneDocument)=>{const f=namedFeatures(doc);return f.some(v=>v.kind==='white')&&f.some(v=>v.kind==='iris'||v.kind==='pupil')}
function itemFor(items:DrawItem[],slot:string,image:string){
 const found=items.filter(i=>i.slot.data.id===slot)
 return found.length===1&&found[0].image?.id===image?found[0]:undefined
}
function compatible(a:Feature,b:Feature){return !(a.side==='left'&&b.side==='right'||a.side==='right'&&b.side==='left')}
function matchDistance(white:Feature,shape:Shape,member:Feature,component:Shape){
 if(!compatible(white,member))return Infinity
 const center=transform(member.matrix,...component.center),p=inverse(white.matrix,...center)
 const x=(p[0]-shape.center[0])/shape.size[0],y=(p[1]-shape.center[1])/shape.size[1]
 return Math.abs(x)<=.6&&Math.abs(y)<=.65?Math.hypot(x,y):Infinity
}
/** Read actual source alpha and native setup geometry once. Match white and
 * iris by screen-side evidence plus rendered overlap. A merged pair can be
 * rendered twice only when BOTH alpha islands have independent white clips. */
export function createGazeController(doc:OpenBoneDocument,alpha:(image:string)=>Alpha|undefined){
 const setup=new Skeleton(doc);setup.setToSetupPose();setup.updateWorldTransform()
 const items=setup.drawList(),features:Feature[]=[]
 for(const f of namedFeatures(doc)){
  const item=itemFor(items,f.slot,f.image),a=alpha(f.image),matrix=item&&textureMap(item)
  if(!a||!matrix)continue
  const components=gazeShapes(a);if(!components.length)continue
  features.push({...f,components,matrix})
 }
 const groups:Group[]=features.filter(v=>v.kind==='white').flatMap(white=>white.components.map(shape=>({white,shape,members:[],x:0,y:0})))
 // Require all islands of a moving texture to be mapped to different whites;
 // otherwise retaining the original is safer than deleting an unpaired eye.
 for(const member of features.filter(v=>v.kind!=='white')){
  const targets=member.components.map(component=>{
   const distances=groups.map((g,i)=>({i,d:matchDistance(g.white,g.shape,member,component)})).filter(v=>Number.isFinite(v.d)).sort((a,b)=>a.d-b.d)
   return distances.length&&(!distances[1]||distances[1].d-distances[0].d>.15)?distances[0].i:-1
  })
  if(targets.some(i=>i<0)||new Set(targets).size!==targets.length)continue
  for(const [component,i] of targets.entries())groups[i].members.push({slot:member.slot,image:member.image,component})
 }
 const activeGroups=groups.filter(g=>g.members.some(m=>features.some(f=>f.slot===m.slot&&(f.kind==='iris'||f.kind==='pupil'))))
 // Optional pupil/highlight are moved only where the primary eye is supported.
 const slotGroups=new Map<string,Group[]>()
 for(const g of activeGroups)for(const m of g.members)slotGroups.set(m.slot,[...slotGroups.get(m.slot)??[],g])
 for(const [slot,gs] of slotGroups)if(gs.length!==features.find(f=>f.slot===slot)!.components.length)slotGroups.delete(slot)
 const usable=activeGroups.filter(g=>g.members.some(m=>slotGroups.has(m.slot)&&features.some(f=>f.slot===m.slot&&(f.kind==='iris'||f.kind==='pupil'))))
 let lastSmoothness=.35,moving=false
 function decorate(items:DrawItem[],target:GazeTarget|null,seconds:number,allow:boolean):DrawItem[]{
  if(target)lastSmoothness=target.config.smoothness
  const dt=trackingEase(seconds*1000,lastSmoothness),valid=new Map<Group,{m:Affine;white:DrawItem;dx:number;dy:number}>()
  moving=false
  for(const g of usable){
   const white=itemFor(items,g.white.slot,g.white.image),m=white&&textureMap(white)
   const available=allow&&!!white&&!white.clip&&!!m&&g.members.some(member=>{const it=itemFor(items,member.slot,member.image),primary=features.some(f=>f.slot===member.slot&&(f.kind==='iris'||f.kind==='pupil'));return primary&&slotGroups.has(member.slot)&&it&&!it.clip})
   let x=0,y=0
   if(available&&target&&m){
    const [u,v]=inverse(m,target.x-doc.originX,doc.originY-target.y),strength=target.config.strength
    x=clamp((u-g.shape.center[0])/(g.shape.size[0]*3),-1,1)*strength
    y=clamp((v-g.shape.center[1])/(g.shape.size[1]*4),-1,1)*strength
    const length=Math.hypot(x,y);if(length>1){x/=length;y/=length}
   }
   if(!available){g.x=0;g.y=0;continue}
   g.x+=(x-g.x)*dt;g.y+=(y-g.y)*dt
   if(Math.abs(g.x-x)<.0001)g.x=x;else moving=true
   if(Math.abs(g.y-y)<.0001)g.y=y;else moving=true
   // Cursor offset is in the animated white frame, not the artboard center.
   if(white&&m){const dx=m.a*g.x*g.shape.size[0]*.16+m.b*g.y*g.shape.size[1]*.14,dy=m.c*g.x*g.shape.size[0]*.16+m.d*g.y*g.shape.size[1]*.14;valid.set(g,{white,m,dx,dy})}
  }
  const clips=new Map<Group,ClipRegion>()
  const decorated=items.flatMap(item=>{
   const gs=slotGroups.get(item.slot.data.id)
   if(!gs?.every(g=>valid.has(g)&&usable.includes(g))||item.clip||!gs.some(g=>{const v=valid.get(g)!;return Math.abs(v.dx)+Math.abs(v.dy)>.001}))return [item]
   if(!gs.every(g=>g.members.some(v=>v.slot===item.slot.data.id&&v.image===item.image?.id)))return [item]
   return gs.map(g=>{
    const {white,m,dx,dy}=valid.get(g)!
    let clip=clips.get(g)
    if(!clip){const poly:number[]=[];for(let i=0;i<g.shape.polygon.length;i+=2)poly.push(...transform(m,g.shape.polygon[i],g.shape.polygon[i+1]))
     clip={slot:white.slot,polygon:new Float32Array(poly),indices:g.shape.indices,inverse:false};clips.set(g,clip)}
    const vertices=new Float32Array(item.vertices);for(let i=0;i<vertices.length;i+=2){vertices[i]+=dx;vertices[i+1]+=dy}
    return {...item,vertices,clip}
   })
  })
  return decorated
 }
 return {count:usable.length,decorate,get moving(){return moving},reset(){for(const g of usable){g.x=0;g.y=0}moving=false}}
}
