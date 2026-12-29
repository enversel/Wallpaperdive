// Deterministic native OpenBone eye aperture controls. Source alpha establishes
// actual visible geometry; no generated art, no scaling iris/white textures.
// Clipping is one mask per eye component slot; lash mesh offsets follow the
// same aperture axis. The original rig is never mutated.
import type {OpenBoneDocument,Timeline,MeshAttachment,RegionAttachment} from '@openbone/core'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {deriveFacialIntent,type FacialPartEvidence} from './facial-intent.ts'

export type EyeAlphaGeometry={slot:string;width:number;height:number;alpha:Uint8Array}
export type EyeControlKey={time:number;openness:number}
export type EyeControlRequest={group:string;keys:EyeControlKey[]}
type XY=[number,number]
type Matrix={a:number;b:number;c:number;d:number;x:number;y:number}
type Geometry={origin:XY;axis:XY;polygon:number[];parent:string;parentX:number;parentY:number;parentRotation:number;parentScale:number;lashWorld:Matrix;lashUV:[number,number,number,number];lashBand:[number,number,number,number];localWarp:boolean;sourceResidue:boolean}
export type EyeControlGroup={id:string;side:'left'|'right'|'both';driver:string;slots:string[];closedVariant?:string;geometry:Geometry}
export type EyeControlInventory={groups:EyeControlGroup[];warnings:string[]}
export type EyeControlQA={warnings:string[];blocking:string[];metrics:Record<string,number>}
const MASK='wd_eye_mask_',MASK_BONE='wd_eye_mask_bone_',MASK_ATT='wd_eye_aperture'
const finite=(n:number)=>Number.isFinite(n)
const inv=(m:Matrix,x:number,y:number):XY=>[(m.d*(x-m.x)-m.b*(y-m.y))/(m.a*m.d-m.b*m.c),(-m.c*(x-m.x)+m.a*(y-m.y))/(m.a*m.d-m.b*m.c)]
const transform=(m:Matrix,x:number,y:number):XY=>[m.a*x+m.b*y+m.x,m.c*x+m.d*y+m.y]
const shape=(d:OpenBoneDocument,slot:string)=>{
 const s=d.skeleton.slots.find(s=>s.id===slot)
 const a=s?.attachment?d.skeleton.skins[0]?.attachments[slot]?.[s.attachment]:undefined
 if(!s||!a||(a.type!=='region'&&a.type!=='mesh'))throw Error('눈 파츠 원본 텍스처/슬롯 누락')
 return {s,a}
}
function affineFromUV(uv:number[],v:number[]):Matrix|undefined{
 // All current facial source attachments are rect/affine. Reject pre-warped
 // or weighted mesh geometry rather than silently re-rig and lose artwork.
 const n=uv.length/2
 for(let j=1;j<n;j++)for(let k=j+1;k<n;k++){
  const u0=uv[0],v0=uv[1],u1=uv[j*2]-u0,v1=uv[j*2+1]-v0,u2=uv[k*2]-u0,v2=uv[k*2+1]-v0,det=u1*v2-u2*v1
  if(Math.abs(det)<1e-8)continue
  const x0=v[0],y0=v[1],x1=v[j*2]-x0,y1=v[j*2+1]-y0,x2=v[k*2]-x0,y2=v[k*2+1]-y0
  const a=(x1*v2-x2*v1)/det,b=(x2*u1-x1*u2)/det,c=(y1*v2-y2*v1)/det,d=(y2*u1-y1*u2)/det
  const m={a,b,c,d,x:x0-a*u0-b*v0,y:y0-c*u0-d*v0}
  if(Math.abs(a*d-b*c)<1e-8)return
  if(uv.every((_,i)=>{const p=transform(m,uv[i-i%2],uv[i-i%2+1]);return Math.abs(p[i%2]-v[i])<.35}))return m
  return
 }
}
const UV=[0,0,1,0,1,1,0,1]
function alphaPoints(src:EyeAlphaGeometry,m:Matrix){
 const {width:w,height:h,alpha}=src,out:XY[]=[],visited=new Uint8Array(alpha.length),components:{n:number;x1:number;y1:number;x2:number;y2:number}[]=[]
 // Geometry uses substantial connected support, never disconnected old STR
 // corner noise. This is an evidence filter only: source bytes are unchanged.
 for(let i=0;i<alpha.length;i++)if(alpha[i]>=16&&!visited[i]){
  const queue=[i];visited[i]=1;let x1=w,y1=h,x2=0,y2=0
  for(let j=0;j<queue.length;j++){
   const k=queue[j],x=k%w,y=Math.floor(k/w);x1=Math.min(x1,x);y1=Math.min(y1,y);x2=Math.max(x2,x);y2=Math.max(y2,y)
   if(queue.length>1_500_000)throw Error('눈 파츠 알파 영역이 과도하게 큽니다.')
   for(const v of [x?k-1:-1,x+1<w?k+1:-1,y?k-w:-1,y+1<h?k+w:-1])if(v>=0&&!visited[v]&&alpha[v]>=16){visited[v]=1;queue.push(v)}
  }
  if(queue.length>=2)components.push({n:queue.length,x1,y1,x2,y2})
 }
 const largest=components.reduce((n,c)=>Math.max(n,c.n),0)
 const main=components.filter(c=>c.n>=Math.max(2,largest*.035))
 if(!main.length)throw Error('눈 파츠 유효 알파 영역 없음')
 const x1=Math.min(...main.map(c=>c.x1)),y1=Math.min(...main.map(c=>c.y1)),x2=Math.max(...main.map(c=>c.x2)),y2=Math.max(...main.map(c=>c.y2))
 const pad=Math.max(2,Math.ceil(Math.max(x2-x1,y2-y1)*.08)),left=Math.max(0,x1-pad),right=Math.min(w-1,x2+pad),top=Math.max(0,y1-pad),bottom=Math.min(h-1,y2+pad)
 let residue=false
 // Visit every row and sample each foreground run at <= one world pixel.
 const stride=Math.max(1,Math.floor(w/Math.max(1,Math.hypot(m.a,m.c))))
 for(let y=0;y<h;y++)for(let x=0;x<w;){
  if(!alpha[y*w+x]){x++;continue}
  const start=x;while(x<w&&alpha[y*w+x])x++
  if(y<top||y>bottom||start<left||x-1>right)residue=true
  if(y<top||y>bottom||x<=left||start>right)continue
  const lo=Math.max(left,start),hi=Math.min(x,right+1)
  for(let t=lo;t<hi;t+=stride)out.push(transform(m,(t+.5)/w,(y+.5)/h))
  if((hi-1-lo)%stride)out.push(transform(m,(hi-.5)/w,(y+.5)/h))
  if(out.length>400000)throw Error('눈 파츠 유효 픽셀 샘플 한도 초과')
 }
 return {points:out,bounds:[left/w,top/h,(right+1)/w,(bottom+1)/h] as [number,number,number,number],residue}
}
const extent=(ps:XY[],axis:XY)=>{let lo=Infinity,hi=-Infinity;for(const p of ps){const v=p[0]*axis[0]+p[1]*axis[1];lo=Math.min(lo,v);hi=Math.max(hi,v)}return [lo,hi] as XY}
function mean(ps:XY[]):XY{let x=0,y=0;for(const p of ps){x+=p[0];y+=p[1]}return [x/ps.length,y/ps.length]}
function normalize(x:number,y:number):XY{const h=Math.hypot(x,y);if(h<1e-6)throw Error('눈 열림 축 미확정');return [x/h,y/h]}
function axisFor(white:XY[],paired:boolean):XY{
 const c=mean(white)
 if(paired){
  // Detect real separated bilateral support, not misleading centroid labels.
  const xs=white.map(p=>p[0]).sort((a,b)=>a-b),span=xs.at(-1)!-xs[0]
  let gap=0,mid=0
  for(let i=Math.floor(xs.length*.1);i<Math.ceil(xs.length*.9);i++)if(xs[i]-xs[i-1]>gap){gap=xs[i]-xs[i-1];mid=(xs[i]+xs[i-1])/2}
  if(gap<Math.max(1.5,span*.045))throw Error('병합 양쪽 눈에서 독립 흰자 경계/빈 간격 확인 불가')
  const left=white.filter(p=>p[0]<mid),right=white.filter(p=>p[0]>=mid),l=mean(left),r=mean(right),axis=normalize(r[0]-l[0],r[1]-l[1])
  if(axis[0]<.72||Math.abs(axis[1])>.68)throw Error('병합 양쪽 눈의 공통 닫힘 축 확인 불가')
  const up:XY=[-axis[1],axis[0]],a=extent(left,up),b=extent(right,up),ha=a[1]-a[0],hb=b[1]-b[0]
  if(Math.min(ha,hb)<2||Math.max(ha,hb)>Math.min(ha,hb)*2.1||Math.abs((a[0]+a[1]-b[0]-b[1])/2)>Math.min(ha,hb)*.45)throw Error('양쪽 눈의 투영 높이/닫힘선 차이가 커 각각 분리해야 합니다.')
  return axis
 }
 let xx=0,yy=0,xy=0
 for(const p of white){const x=p[0]-c[0],y=p[1]-c[1];xx+=x*x;yy+=y*y;xy+=x*y}
 const angle=.5*Math.atan2(2*xy,xx-yy)
 if(Math.abs(angle)>Math.PI/3)return [1,0]
 return [Math.cos(angle),Math.sin(angle)]
}
function polygonFrom(points:XY[],origin:XY,axis:XY,scale:number){
 const projected=points.map(p=>[(p[0]-origin[0])*axis[0]+(p[1]-origin[1])*axis[1],-(p[0]-origin[0])*axis[1]+(p[1]-origin[1])*axis[0]] as XY)
 const [left,right]=extent(projected,[1,0])
 const pad=2.25,n=Math.min(25,Math.max(3,Math.ceil((right-left)/4))),lo=left-pad,hi=right+pad,step=(hi-lo)/n
 const bins=Array.from({length:n},()=>({top:-Infinity,bottom:Infinity}))
 for(const [x,y] of projected){const b=bins[Math.max(0,Math.min(n-1,Math.floor((x-lo)/step)))];b.top=Math.max(b.top,y+pad);b.bottom=Math.min(b.bottom,y-pad)}
 // Empty bridge across two eyes is harmless because the actual component
 // has no pixels there. Fill only for a single non-self-intersecting outline.
 for(let i=0;i<n;i++)if(!finite(bins[i].top)){
  let l=i-1,r=i+1;while(l>=0&&!finite(bins[l].top))l--;while(r<n&&!finite(bins[r].top))r++
  const a=l>=0?bins[l]:bins[r],b=r<n?bins[r]:bins[l]
  bins[i]={top:Math.max(a.top,b.top),bottom:Math.min(a.bottom,b.bottom)}
 }
 const upper:number[]=[],lower:number[]=[]
 for(let i=0;i<=n;i++){
  const a=bins[Math.max(0,i-1)],b=bins[Math.min(n-1,i)],x=(lo+i*step)/scale
  upper.push(x,Math.max(a.top,b.top)/scale);lower.unshift(x,Math.min(a.bottom,b.bottom)/scale)
 }
 return [...upper,...lower]
}
function ancestors(d:OpenBoneDocument,id:string){const out:string[]=[];let p:string|null=id;while(p&&!out.includes(p)){out.push(p);p=d.skeleton.bones.find(b=>b.id===p)?.parent??null}return out}
function groupGeometry(d:OpenBoneDocument,inst:OpenBoneInstance,driver:string,slots:string[],side:EyeControlGroup['side'],whiteSlot:string,source:readonly EyeAlphaGeometry[]):Geometry{
 const sk=inst.skeleton,maps=new Map<string,{points:XY[];bone:string;world:Matrix;bounds:[number,number,number,number];residue:boolean}>()
 for(const slot of [driver,...slots]){
  const {a,s}=shape(d,slot),src=source.find(v=>v.slot===slot),img=d.images.find(i=>i.id===a.image)
  const runtime=sk.slotById_(slot)
  if(!runtime||!src||!img||src.width!==img.width||src.height!==img.height||src.alpha.length!==src.width*src.height||src.width<=0||src.height<=0)throw Error('눈 원본 알파/텍스처 크기 불일치')
  if(a.type==='mesh'&&a.weights)throw Error('가중 눈 메쉬는 현재 안전한 눈꺼풀 변형 대상이 아닙니다.')
  const uv=a.type==='mesh'?a.uvs:UV,world=Array.from(sk.attachmentWorldVertices(runtime,a)),m=affineFromUV(uv,world)
  if(!m)throw Error('눈 원본 UV와 위치가 정합되지 않습니다.')
  const {points,bounds,residue}=alphaPoints(src,m)
  if(points.length<5)throw Error('눈 구성 요소 알파 영역 부족')
  maps.set(slot,{points,bounds,residue,bone:s.bone,world:{...runtime.bone.world}})
 }
 const white=maps.get(whiteSlot)!.points,axis=axisFor(white,side==='both'),up:XY=[-axis[1],axis[0]],xRange=extent(white,axis),yRange=extent(white,up),height=yRange[1]-yRange[0]
 if(height<2||xRange[1]-xRange[0]<4||height>1200)throw Error('눈 열림 영역이 너무 작거나 비정상적으로 큽니다.')
 const x=(xRange[0]+xRange[1])/2,y=yRange[0]+height*.36,origin:XY=[axis[0]*x+up[0]*y,axis[1]*x+up[1]*y]
 const components=slots.flatMap(s=>maps.get(s)!.points),cx=extent(components,axis),cy=extent(components,up)
 if(cx[0]<xRange[0]-Math.max(3,(xRange[1]-xRange[0])*.2)||cx[1]>xRange[1]+Math.max(3,(xRange[1]-xRange[0])*.2)||cy[0]<yRange[0]-Math.max(3,height*.65)||cy[1]>yRange[1]+Math.max(3,height*.65))throw Error('눈 구성 요소 알파가 흰자 주변의 유효 범위를 벗어났습니다.')
 const lash=maps.get(driver)!.points,lx=extent(lash,axis),ly=extent(lash,up)
 if(lx[0]>xRange[1]||lx[1]<xRange[0]||ly[0]>yRange[1]+height*.6||ly[1]<yRange[0]-height*.5)throw Error('속눈썹과 흰자 위치가 맞지 않습니다.')
 const all=[driver,...slots].map(s=>ancestors(d,maps.get(s)!.bone)),parent=all[0].slice(1).find(p=>all.every(a=>a.includes(p)))
 if(!parent)throw Error('눈 구성 요소 공통 부모 뼈가 없습니다.')
 const pm=sk.boneById_(parent)?.world
 if(!pm)throw Error('눈 공통 부모의 월드 좌표 누락')
 const sx=Math.hypot(pm.a,pm.c),sy=Math.hypot(pm.b,pm.d)
 if(sx<.01||Math.abs(sx-sy)>sx*.005||Math.abs(pm.a*pm.b+pm.c*pm.d)>sx*sy*.005||pm.a*pm.d-pm.b*pm.c<=0)throw Error('눈 공통 부모가 비균일·반전·기울어진 좌표여서 안전한 클리핑을 할 수 없습니다.')
 const [parentX,parentY]=inv(pm,...origin),[dx,dy]=inv(pm,origin[0]+axis[0],origin[1]+axis[1])
 const parentRotation=Math.atan2(dy-parentY,dx-parentX)*180/Math.PI
 const lashUV=maps.get(driver)!.bounds,sourceResidue=[...maps.values()].some(m=>m.residue),localWarp=sourceResidue||(lashUV[2]-lashUV[0])*(lashUV[3]-lashUV[1])<.45
 const lashBand:[number,number,number,number]=[lx[0]-x,lx[1]-x,ly[0]-y,ly[1]-y]
 return {origin,axis,parent,parentX,parentY,parentRotation,parentScale:sx,polygon:polygonFrom(components,origin,axis,sx),lashWorld:maps.get(driver)!.world,lashUV,lashBand,localWarp,sourceResidue}
}
/** Only verified component groups with matching source pixels are eligible.
 * Whole-eye or merged asymmetric cases continue to use approved texture swaps. */
export function deriveEyeControls(d:OpenBoneDocument,anatomy:readonly FacialPartEvidence[],source:readonly EyeAlphaGeometry[]):EyeControlInventory{
 const intent=deriveFacialIntent('blink',1,anatomy,d,true,'free'),out:EyeControlInventory={groups:[],warnings:[]}
 const groups=intent.requirements.find(r=>r.role==='eye')?.groups??[]
 const inst=new OpenBoneInstance(d)
 try{
  seekAnimation(inst.skeleton,null,0)
  for(const group of groups){
   if(!group.hide.length||group.side==='unknown')continue
   try{
    const driver=intent.features.find(f=>f.slot===group.slot)!,white=intent.features.find(f=>group.hide.includes(f.slot)&&f.component==='white')
    if(!white||driver.component!=='lash')throw Error('흰자/속눈썹 검증된 별도 파츠 필요')
    const geometry=groupGeometry(d,inst,group.slot,group.hide,group.side,white.slot,source)
    if(geometry.sourceResidue)out.warnings.push('멀리 떨어진 소량의 알파 잔재는 눈 기하 계산에서 제외했습니다. 원본 텍스처는 변경하지 않았습니다.')
    out.groups.push({id:'eye_'+group.slot,side:group.side,driver:group.slot,slots:[...group.hide],closedVariant:driver.variants.find(v=>v.state==='closed')?.name,geometry})
   }catch(e){out.warnings.push(e instanceof Error?e.message:'눈 열림 기하 검증 실패')}
  }
 }finally{inst.dispose()}
 if(!out.groups.length&&!out.warnings.length)out.warnings.push('별도 홍채·흰자·속눈썹과 검증된 눈 그룹이 필요합니다.')
 return out
}
function regionMesh(a:RegionAttachment,g:Geometry):MeshAttachment{
 // Build exact UV quad. All region variations convert together so saved
 // closed-lash texture keeps the same approved geometry. Native triangle
 // rasterizer sees identical corners/UVs as the original region.
 const angle=a.rotation*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle),kx=Math.tan((a.skewX??0)*Math.PI/180),ky=Math.tan((a.skewY??0)*Math.PI/180)
 const hw=a.width*a.scaleX/2,hh=a.height*a.scaleY/2,vertices:number[]=[]
 for(const [x,y] of [[-hw,hh],[hw,hh],[hw,-hh],[-hw,-hh]]){
  const xx=x+kx*y,yy=y+ky*x;vertices.push(a.x+xx*cos-yy*sin,a.y+xx*sin+yy*cos)
 }
 if(!g.localWarp)return {type:'mesh',name:a.name,image:a.image,vertices,uvs:[...UV],triangles:[0,1,2,0,2,3],hull:4,color:a.color}
 // Keep the padded texture's untouched perimeter and sample densely only
 // around actual eye pixels. This avoids dragging stray corner alpha when
 // converting old full-canvas See-through parts.
 const knots=(lo:number,hi:number)=>[...new Set([0,1,Math.max(0,lo-(hi-lo)*.5),...Array.from({length:9},(_,i)=>lo+(hi-lo)*i/8),Math.min(1,hi+(hi-lo)*.5)])].sort((a,b)=>a-b)
 const us=knots(g.lashUV[0],g.lashUV[2]),vs=knots(g.lashUV[1],g.lashUV[3]),nc=us.length,nr=vs.length,index=(c:number,r:number)=>r*nc+c
 const hull:number[]=[],inside:number[]=[]
 for(let c=0;c<nc;c++)hull.push(index(c,0))
 for(let r=1;r<nr;r++)hull.push(index(nc-1,r))
 for(let c=nc-2;c>=0;c--)hull.push(index(c,nr-1))
 for(let r=nr-2;r>0;r--)hull.push(index(0,r))
 for(let r=1;r<nr-1;r++)for(let c=1;c<nc-1;c++)inside.push(index(c,r))
 const order=[...hull,...inside],remap=new Map(order.map((v,i)=>[v,i])),uvs:number[]=[],meshVerts:number[]=[],triangles:number[]=[]
 for(const i of order){
  const u=us[i%nc],v=vs[Math.floor(i/nc)],xx=(u*2-1)*hw,yy=(1-v*2)*hh,x=xx+kx*yy,y=yy+ky*xx
  uvs.push(u,v);meshVerts.push(a.x+x*cos-y*sin,a.y+x*sin+y*cos)
 }
 for(let r=0;r<nr-1;r++)for(let c=0;c<nc-1;c++){
  const a=remap.get(index(c,r))!,b=remap.get(index(c+1,r))!,cc=remap.get(index(c+1,r+1))!,dd=remap.get(index(c,r+1))!
  triangles.push(a,b,cc,a,cc,dd)
 }
 return {type:'mesh',name:a.name,image:a.image,vertices:meshVerts,uvs,triangles,hull:hull.length,color:a.color}
}
const maskId=(slot:string)=>MASK+slot
const maskBoneId=(slot:string)=>MASK_BONE+slot
const track=(clip:OpenBoneDocument['animations'][number],t:Timeline)=>{clip.timelines=clip.timelines.filter(x=>!(x.target===t.target&&x.id===t.id&&x.property===t.property&&(x.target!=='deform'||t.target!=='deform'||x.attachment===t.attachment)));clip.timelines.push(t)}
function extendOrder(d:OpenBoneDocument){
 const ids=new Set(d.skeleton.slots.filter(s=>s.id.startsWith(MASK)&&!s.id.startsWith(MASK_BONE)).map(s=>s.id))
 const expand=(order:string[])=>order.filter(id=>!ids.has(id)).flatMap(id=>ids.has(maskId(id))?[maskId(id),id]:[id])
 for(const clip of d.animations)for(const t of clip.timelines)if(t.target==='drawOrder'&&t.property==='order'&&t.id==='skeleton')for(const k of t.keys)k.value=expand(k.value)
}
function validateRequests(d:OpenBoneDocument,clipId:string,inventory:EyeControlInventory,requests:readonly EyeControlRequest[]){
 const clip=d.animations.find(a=>a.id===clipId)
 if(!clip)throw Error('눈 컨트롤 대상 모션 없음')
 if(requests.length<1||requests.length>2||new Set(requests.map(r=>r.group)).size!==requests.length)throw Error('눈 컨트롤 그룹 수/중복 오류')
 for(const r of requests){
  const g=inventory.groups.find(g=>g.id===r.group)
  if(!g||r.keys.length<2||r.keys.length>48||r.keys[0].time!==0||r.keys.at(-1)!.time!==clip.duration||r.keys.some((k,i)=>!finite(k.time)||!finite(k.openness)||k.openness<0||k.openness>1||i>0&&k.time<=r.keys[i-1].time||k.time<0||k.time>clip.duration))throw Error('눈 열림 키/그룹 오류 (0 닫힘, 1 열림)')
  if(!r.keys.some(k=>k.openness<.98))throw Error('눈 열림 상태 변화 없음')
  if(Math.abs(r.keys[0].openness-r.keys.at(-1)!.openness)>.001)throw Error('눈 컨트롤 시작/끝 상태가 달라 반복 또는 복귀가 불연속입니다.')
 }
 return clip
}
/** A zero-duration closure can be invisible to a 30 fps renderer if it
 * falls between ticks. Reserve one frame of genuine closed aperture whenever
 * the next authored key permits it; do not change the clip duration. */
export function eyeKeysWithClosedHold(keys:readonly EyeControlKey[]):EyeControlKey[]{
 const out:EyeControlKey[]=[],minimum=1/30+.0001;let firstZero:number|undefined
 for(let i=0;i<keys.length;i++){const k=keys[i],next=keys[i+1];out.push({...k})
  if(k.openness===0){firstZero??=k.time;if(next&&next.openness>0&&k.time-firstZero<minimum){const end=firstZero+minimum;if(end>=next.time-.001)throw Error('감은 눈 소재가 실제 30fps 프레임에 보이도록 닫힘/복귀 키 간격을 조금 늘리세요.');out.push({time:end,openness:0})}}
  else firstZero=undefined
 }return out
}
function switches(keys:EyeControlKey[],setup:string,closed:string|null):{time:number;value:string|null;curve:'stepped'}[]{
 const out:{time:number;value:string|null;curve:'stepped'}[]=[]
 const add=(time:number,value:string|null)=>{if(out.at(-1)?.value!==value)out.push({time,value,curve:'stepped'})}
 for(let i=0;i<keys.length;i++){
  const k=keys[i],value=k.openness===0?closed:setup
  // The saved closure is active only when aperture is exactly closed.
  // A zero-hold plateau reopens at its ending key; a single zero knot
  // is displayed at that instant, then opens on the following sample.
  if(i>0&&keys[i-1].openness===0&&k.openness>0)add(Math.min(k.time,keys[i-1].time+1e-6),setup)
  add(k.time,value)
 }
 return out
}
function apertureSwitches(keys:EyeControlKey[]){
 const out:{time:number;value:string|null;curve:'stepped'}[]=[]
 const add=(time:number,value:string|null)=>{if(out.at(-1)?.value!==value)out.push({time,value,curve:'stepped'})}
 for(let i=0;i<keys.length;i++){
  const k=keys[i];if(i&&keys[i-1].openness===1&&k.openness<1)add(Math.min(k.time,keys[i-1].time+1e-6),MASK_ATT)
  add(k.time,k.openness===1?null:MASK_ATT)
 }
 return out
}
function offsets(mesh:MeshAttachment,g:Geometry,openness:number){
 const {origin,axis,lashWorld}=g,up:XY=[-axis[1],axis[0]],factor=Math.max(.12,openness)
 const out:number[]=[]
 for(let i=0;i<mesh.vertices.length;i+=2){
  const p=transform(lashWorld,mesh.vertices[i],mesh.vertices[i+1]),y=(p[0]-origin[0])*up[0]+(p[1]-origin[1])*up[1],x=(p[0]-origin[0])*axis[0]+(p[1]-origin[1])*axis[1]
  let delta=y*(factor-1)
  if(g.localWarp){
   const [left,right,bottom,top]=g.lashBand,pad=Math.max(4,(top-bottom)*.75),xPad=Math.max(4,(right-left)*.12)
   if(y<bottom)delta=bottom*(factor-1)*Math.max(0,1-(bottom-y)/pad)
   if(y>top)delta=top*(factor-1)*Math.max(0,1-(y-top)/pad)
   delta*=Math.max(0,1-Math.max(left-x,x-right,0)/xPad)
  }
  const q=inv(lashWorld,p[0]+up[0]*delta,p[1]+up[1]*delta)
  out.push(Math.round((q[0]-mesh.vertices[i])*1e6)/1e6,Math.round((q[1]-mesh.vertices[i+1])*1e6)/1e6)
 }
 return out
}
/** Apply only host-derived controls to a copy. Caller must validate host
 * contract and present rendered preview before approval. */
export function applyEyeControls(input:OpenBoneDocument,clipId:string,inventory:EyeControlInventory,requests:readonly EyeControlRequest[]):OpenBoneDocument{
 validateRequests(input,clipId,inventory,requests)
 const d=structuredClone(input),clip=d.animations.find(a=>a.id===clipId)!,skin=d.skeleton.skins[0]
 for(const request of requests){
  const g=inventory.groups.find(v=>v.id===request.group)!,ge=g.geometry,keys=eyeKeysWithClosedHold(request.keys)
  const {s:driver,a:original}=shape(d,g.driver)
  // Legacy whole-eye stretch on these exact component bones would squash the
  // iris despite clipping. Replace this narrowly-scoped obsolete channel.
  const componentBones=new Set([g.driver,...g.slots].map(s=>shape(d,s).s.bone))
  clip.timelines=clip.timelines.filter(t=>!(t.target==='bone'&&componentBones.has(t.id)&&(t.property==='scaleX'||t.property==='scaleY')))
  const atts=skin.attachments[g.driver]
  if(original.type==='region')for(const [name,a] of Object.entries(atts)){
   if(a.type!=='region')throw Error('속눈썹 기존 교체 이미지 기하 형식 불일치')
   atts[name]=regionMesh(a,ge)
  }
  const mesh=atts[driver.attachment!]
  if(mesh.type!=='mesh'||mesh.weights)throw Error('속눈썹 변형 메쉬 오류')
  track(clip,{target:'deform',id:g.driver,attachment:mesh.name,property:'offsets',keys:keys.map(k=>({time:k.time,value:offsets(mesh,ge,k.openness),curve:'linear'}))})
  if(g.closedVariant&&!atts[g.closedVariant])throw Error('저장된 감은 눈 이미지 누락')
  // Restore setup lash at open states. With no saved closed variant the
  // continuous lash mesh remains visible at full closure (finite thickness).
  track(clip,{target:'slot',id:g.driver,property:'attachment',keys:switches(keys,mesh.name,g.closedVariant??mesh.name)})
  for(const target of g.slots){
   const {s}=shape(d,target),id=maskId(target),bone=maskBoneId(target)
   const nextBone={id:bone,name:bone,parent:ge.parent,x:ge.parentX,y:ge.parentY,rotation:ge.parentRotation,scaleX:1,scaleY:1,shearX:0,shearY:0,length:0,inherit:'normal' as const}
   const nextSlot={id,name:id,bone,color:'#ffffff',attachment:null,blend:'normal' as const}
   const mask={type:'clipping' as const,name:MASK_ATT,vertices:ge.polygon,end:target}
   const prior=d.skeleton.slots.find(s=>s.id===id)
   if(prior){
    const oldBone=d.skeleton.bones.find(b=>b.id===bone),oldMask=skin.attachments[id]?.[MASK_ATT]
    if(!oldBone||oldMask?.type!=='clipping'||oldMask.end!==target||JSON.stringify(oldMask.vertices)!==JSON.stringify(mask.vertices)||oldBone.parent!==nextBone.parent||Math.abs(oldBone.x-nextBone.x)>.001||Math.abs(oldBone.y-nextBone.y)>.001||Math.abs(oldBone.rotation-nextBone.rotation)>.001)throw Error('기존 눈 컨트롤 기하와 불일치; 원본 재리깅 없이 새 영역을 덮어쓰지 않습니다.')
   }else{
    d.skeleton.bones.push(nextBone)
    d.skeleton.slots.splice(d.skeleton.slots.findIndex(slot=>slot.id===target),0,nextSlot)
    skin.attachments[id]={[MASK_ATT]:mask}
   }
   track(clip,{target:'slot',id,property:'attachment',keys:apertureSwitches(keys)})
   track(clip,{target:'bone',id:bone,property:'scaleY',keys:keys.map(k=>({time:k.time,value:Math.max(.01,k.openness),curve:'linear'}))})
   track(clip,{target:'slot',id:target,property:'attachment',keys:switches(keys,s.attachment!,null)})
  }
 }
 if(d.skeleton.slots.filter(s=>s.id.startsWith(MASK)).length>16)throw Error('내부 눈 마스크 수 한도 초과')
 extendOrder(d)
 return d
}
/** Actual runtime evidence, not model-authored or promised movement. */
export function inspectEyeControls(d:OpenBoneDocument,clipId:string,inventory:EyeControlInventory,requests:readonly EyeControlRequest[]):EyeControlQA{
 const warnings:string[]=[],blocking:string[]=[],metrics:Record<string,number>={groups:requests.length,sampleCount:0}
 const clip=validateRequests(d,clipId,inventory,requests),inst=new OpenBoneInstance(d)
 try{
  for(const r of requests){
   const g=inventory.groups.find(g=>g.id===r.group)!
   const timed=eyeKeysWithClosedHold(r.keys),samples=timed.flatMap((k,i)=>i&&k.time-timed[i-1].time>.0001?[{time:(k.time+timed[i-1].time)/2,openness:(k.openness+timed[i-1].openness)/2},k]:[k])
   for(const k of samples){
    seekAnimation(inst.skeleton,clip,k.time);metrics.sampleCount++
    const lash=inst.skeleton.slotById_(g.driver)
    if(!lash){blocking.push('눈꺼풀 슬롯 누락');continue}
    if(k.openness===0&&g.closedVariant&&lash.attachmentName!==g.closedVariant)blocking.push('완전히 감은 눈에 저장된 속눈썹 이미지가 사용되지 않았습니다.')
    if(k.openness>0&&lash.attachmentName!==d.skeleton.slots.find(s=>s.id===g.driver)!.attachment)blocking.push('부분 열림 눈에서 감은 눈 이미지가 계속 활성화됐습니다.')
    if(k.openness>0&&k.openness<.98&&!lash.deform.get(lash.attachmentName??'')?.some(n=>Math.abs(n)>.02))blocking.push('부분 열림 중 속눈썹 native deform 변위 없음')
    for(const slot of g.slots){
     const mask=inst.skeleton.slotById_(maskId(slot)),component=inst.skeleton.slotById_(slot),scale=mask?.bone.scaleY??NaN
     // Native scale interpolation near closed clamps to .01; tolerance covers
     // at most .005 difference at midpoints, not a material discrepancy.
     if(mask?.attachmentName!==(k.openness===1?null:MASK_ATT)||!finite(scale)||Math.abs(scale-Math.max(.01,k.openness))>.011)blocking.push('눈 열림 마스크가 실제 키와 동기화되지 않았습니다.')
     if((k.openness===0)!==(component?.attachmentName===null))blocking.push('완전히 닫힌 눈의 구성 요소 가림/복귀 오류')
    }
   }
   if(!g.closedVariant)warnings.push('저장된 감은 눈 이미지 없이 속눈썹 기하를 연속 변형했습니다. 닫힘 외형은 렌더로 확인하세요.')
  }
 }finally{inst.dispose()}
 return {warnings:[...new Set(warnings)],blocking:[...new Set(blocking)],metrics}
}
