// A generated pixel is never compared against source RGB for eligibility.
// Landmark coordinates are native source coordinates, in BOTH references.
import type {Box} from './decomposition.ts'
export type Landmark={sourceX:number;sourceY:number;candidateX:number;candidateY:number}
export type Similarity={a:number;b:number;tx:number;ty:number;scale:number;angle:number;dx:number;dy:number;rmse:number;points:number}
export type Alignment={status:'identity'|'adjusted'|'uncertain'|'regenerate';reason:string;transform?:Similarity}
const inBox=(x:number,y:number,b:Box)=>Number.isFinite(x)&&Number.isFinite(y)&&x>=b.x&&y>=b.y&&x<b.x+b.width&&y<b.y+b.height
export function fitSimilarity(points:Landmark[],crop:Box,target:Box):Alignment{
 if(points.length<2)return {status:'uncertain',reason:'비교 가능한 연결점 부족'}
 if(points.some(p=>!inBox(p.sourceX,p.sourceY,crop)||!inBox(p.candidateX,p.candidateY,crop)))return {status:'regenerate',reason:'연결점이 고정 참조 좌표를 벗어남'}
 const n=points.length,avg=(f:(p:Landmark)=>number)=>points.reduce((s,p)=>s+f(p),0)/n
 const qx=avg(p=>p.candidateX),qy=avg(p=>p.candidateY),px=avg(p=>p.sourceX),py=avg(p=>p.sourceY)
 let den=0, dot=0,cross=0,spread=0,sourceSpread=0
 for(const p of points){
  const x=p.candidateX-qx,y=p.candidateY-qy,u=p.sourceX-px,v=p.sourceY-py
  den+=x*x+y*y;dot+=x*u+y*v;cross+=x*v-y*u;spread=Math.max(spread,Math.hypot(x,y));sourceSpread=Math.max(sourceSpread,Math.hypot(u,v))
 }
 const minSpan=Math.max(2,Math.max(target.width,target.height)*.075)
 if(den<1e-6||spread<minSpan||sourceSpread<minSpan)return {status:'uncertain',reason:'연결점 간격 부족 · 임의 보정하지 않음'}
 const a=dot/den,b=cross/den,scale=Math.hypot(a,b),angle=Math.atan2(b,a)*180/Math.PI,tx=px-a*qx+b*qy,ty=py-b*qx-a*qy
 const cx=target.x+target.width/2,cy=target.y+target.height/2,dx=a*cx-b*cy+tx-cx,dy=b*cx+a*cy+ty-cy
 let rms=0,maxError=0
 for(const p of points){const error=Math.hypot(a*p.candidateX-b*p.candidateY+tx-p.sourceX,b*p.candidateX+a*p.candidateY+ty-p.sourceY);rms+=error*error;maxError=Math.max(maxError,error)}
 const rmse=Math.sqrt(rms/n),transform={a,b,tx,ty,scale,angle,dx,dy,rmse,points:n},size=Math.max(target.width,target.height)
 if(scale<.86||scale>1.16||Math.abs(angle)>12||Math.hypot(dx,dy)>Math.max(6,Math.min(48,size*.14))||rmse>Math.max(2,size*.035)||maxError>Math.max(4,size*.065))return {status:'regenerate',reason:'위치·회전·크기 또는 뒤틀림 안전 한도 초과',transform}
 if(Math.abs(scale-1)<.002&&Math.abs(angle)<.15&&Math.hypot(dx,dy)<.25)return {status:'identity',reason:'기록된 원본 위치와 일치',transform}
 return {status:'adjusted',reason:'수치 계산에 따른 유사 변환 보정',transform}
}
export function candidateLandmarksOnArt(raw:Uint8Array,crop:Box,points:Landmark[]){
 for(const p of points){const x=Math.round(p.candidateX-crop.x),y=Math.round(p.candidateY-crop.y),r=Math.max(2,Math.min(8,Math.round(Math.max(crop.width,crop.height)*.025)));let found=false
  for(let yy=Math.max(0,y-r);yy<=Math.min(crop.height-1,y+r)&&!found;yy++)for(let xx=Math.max(0,x-r);xx<=Math.min(crop.width-1,x+r);xx++)if(raw[(yy*crop.width+xx)*4+3]>=16){found=true;break}
  if(!found)return false
 }return true
}
/** Apply only one bounded similarity transform by inverse sampling.
 * Premultiplied AA avoids RGB fringes in transparent pixels.
 * The raster stays on the same native coordinate crop. Report clipping instead
 * of trimming any nontransparent generated surface. */
export function warpSimilarity(raw:Uint8Array,crop:Box,t:Similarity){
 const w=crop.width,h=crop.height
 if(raw.length!==w*h*4)throw Error('좌표 프레임 크기 오류')
 const out=new Uint8Array(raw.length),den=t.a*t.a+t.b*t.b
 if(!Number.isFinite(den)||den<=0)throw Error('변환 계수 오류')
 let total=0,lost=0
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const alpha=raw[(y*w+x)*4+3];if(!alpha)continue
  const gx=x+crop.x+.5,gy=y+crop.y+.5,px=t.a*gx-t.b*gy+t.tx-crop.x-.5,py=t.b*gx+t.a*gy+t.ty-crop.y-.5
  total+=alpha;if(px<-.5||py<-.5||px>w-.5||py>h-.5)lost+=alpha
 }
 if(total&&lost/total>.002)return {rgba:raw,clipped:true,loss:lost/total}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const qx=x+crop.x+.5-t.tx,qy=y+crop.y+.5-t.ty,sx=(t.a*qx+t.b*qy)/den-crop.x-.5,sy=(-t.b*qx+t.a*qy)/den-crop.y-.5
  const x0=Math.floor(sx),y0=Math.floor(sy),fx=sx-x0,fy=sy-y0
  let A=0,R=0,G=0,B=0
  for(let j=0;j<2;j++)for(let i=0;i<2;i++){const xx=x0+i,yy=y0+j;if(xx<0||yy<0||xx>=w||yy>=h)continue;const p=(yy*w+xx)*4,k=(i?fx:1-fx)*(j?fy:1-fy),a=raw[p+3]*k;A+=a;R+=raw[p]*a;G+=raw[p+1]*a;B+=raw[p+2]*a}
  const p=(y*w+x)*4;if(A>=.5){out[p]=Math.round(R/A);out[p+1]=Math.round(G/A);out[p+2]=Math.round(B/A);out[p+3]=Math.round(A)}
 }
 return {rgba:out,clipped:false,loss:total?lost/total:0}
}
