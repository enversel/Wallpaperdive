// CPU-only feature alignment and source-surface graft. Independent MIT implementation;
// no LangCore code, training weights or native dependencies.
import type {Box} from './decomposition.ts'
import type {Tile} from './parallel-dday.ts'
import {fitSimilarity,type Alignment,type Landmark} from './dday-sheet-alignment.ts'

export const AUTO_REPAIR_SHEETS=2, FALLBACK_REVIEW_SHEETS=2
type Feature={x:number;y:number;scale:number;score:number;d:Float32Array}
const maxSide=640
function grayImage(raw:Uint8Array,w:number,h:number,step:number){
 const ww=Math.max(1,Math.floor(w/step)),hh=Math.max(1,Math.floor(h/step)),g=new Float32Array(ww*hh),a=new Uint8Array(ww*hh)
 for(let y=0;y<hh;y++)for(let x=0;x<ww;x++){const xx=Math.min(w-1,Math.floor((x+.5)*step)),yy=Math.min(h-1,Math.floor((y+.5)*step)),i=(yy*w+xx)*4,j=y*ww+x;g[j]=.299*raw[i]+.587*raw[i+1]+.114*raw[i+2];a[j]=raw[i+3]}
 return {g,a,w:ww,h:hh}
}
function features(raw:Uint8Array,crop:Box,target:Box,source:boolean):Feature[]{
 const base=Math.max(1,Math.max(crop.width,crop.height)/maxSide),out:Feature[]=[]
 for(const factor of [1,1.5,2.25]){
  const step=base*factor,{g,a,w,h}=grayImage(raw,crop.width,crop.height,step)
  if(w<21||h<21)continue
  const gx=new Float32Array(g.length),gy=new Float32Array(g.length),score=new Float32Array(g.length)
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;if(a[i]<220||a[i-1]<220||a[i+1]<220||a[i-w]<220||a[i+w]<220)continue;gx[i]=(g[i+1]-g[i-1])*.5;gy[i]=(g[i+w]-g[i-w])*.5}
  for(let y=9;y<h-9;y++)for(let x=9;x<w-9;x++){const i=y*w+x,xx=crop.x+(x+.5)*step,yy=crop.y+(y+.5)*step
   if(a[i]<245||source&&(xx<target.x||yy<target.y||xx>=target.x+target.width||yy>=target.y+target.height))continue
   let xxsum=0,yySum=0,xy=0
   for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const j=i+dy*w+dx,u=gx[j],v=gy[j];xxsum+=u*u;yySum+=v*v;xy+=u*v}
   score[i]=Math.max(0,(xxsum+yySum-Math.hypot(xxsum-yySum,2*xy))*.5)
  }
  const peaks:{x:number;y:number;s:number}[]=[]
  for(let y=9;y<h-9;y++)for(let x=9;x<w-9;x++){const s=score[y*w+x];if(s<150)continue;let peak=true
   for(let dy=-2;dy<=2&&peak;dy++)for(let dx=-2;dx<=2;dx++){if(dx===0&&dy===0)continue;if(score[(y+dy)*w+x+dx]>s||(score[(y+dy)*w+x+dx]===s&&(dy<0||dy===0&&dx<0))){peak=false;break}}
   if(peak)peaks.push({x,y,s})
  }
  peaks.sort((a,b)=>b.s-a.s)
  const used=new Map<string,number>(),scaleStart=out.length
  for(const p of peaks){if(out.length-scaleStart>=160)break;const key=Math.floor(p.x/24)+':'+Math.floor(p.y/24);if((used.get(key)??0)>=5)continue
   // Rotation-normalized, 4x4 spatial gradient histogram with 8 orientations.
   // Reject patches crossing real alpha boundaries; their apparent features
   // cannot reliably distinguish an occlusion from an anatomical edge.
   let valid=0,ux=0,uy=0;for(let dy=-6;dy<=6;dy++)for(let dx=-6;dx<=6;dx++){const j=(p.y+dy)*w+p.x+dx;if(a[j]<230)continue;valid++;const weight=Math.exp(-(dx*dx+dy*dy)/40);ux+=gx[j]*weight;uy+=gy[j]*weight}
   if(valid<145)continue
   const theta=Math.atan2(uy,ux),c=Math.cos(theta),s=Math.sin(theta),d=new Float32Array(128)
   for(let v=-7;v<=7;v++)for(let u=-7;u<=7;u++){const x=Math.round(p.x+u*c-v*s),y=Math.round(p.y+u*s+v*c);if(x<1||y<1||x>=w-1||y>=h-1)continue;const j=y*w+x;if(a[j]<230)continue
    const ang=(Math.atan2(gy[j],gx[j])-theta+Math.PI*4)%(Math.PI*2),bin=Math.floor(ang*4/Math.PI)%8,k=(Math.floor((v+7)/4)*4+Math.floor((u+7)/4))*8+bin
    d[k]+=Math.hypot(gx[j],gy[j])*Math.exp(-(u*u+v*v)/65)
   }
   let norm=Math.hypot(...d);if(norm<1)continue;for(let k=0;k<d.length;k++)d[k]=Math.min(.25,d[k]/norm);norm=Math.hypot(...d);for(let k=0;k<d.length;k++)d[k]/=norm
   used.set(key,(used.get(key)??0)+1);out.push({x:crop.x+(p.x+.5)*step,y:crop.y+(p.y+.5)*step,score:p.s,scale:step,d})
  }
 }
 return out
}
function descriptorDistance(a:Float32Array,b:Float32Array){let d=0;for(let i=0;i<a.length;i++){const v=a[i]-b[i];d+=v*v}return d}
function paired(source:Feature[],candidate:Feature[],size:number):Landmark[]{
 const reverse=new Int32Array(candidate.length).fill(-1),reverseDist=new Float64Array(candidate.length).fill(Infinity),best=new Int32Array(source.length).fill(-1),d1=new Float64Array(source.length).fill(Infinity),d2=new Float64Array(source.length).fill(Infinity)
 for(let i=0;i<source.length;i++)for(let j=0;j<candidate.length;j++){
  const a=source[i],b=candidate[j];if(Math.hypot(a.x-b.x,a.y-b.y)>Math.max(20,size*.45)||a.scale/b.scale<.4||a.scale/b.scale>2.5)continue
  const d=descriptorDistance(a.d,b.d)
  if(d<reverseDist[j]){reverseDist[j]=d;reverse[j]=i}
  if(d<d1[i]){d2[i]=d1[i];d1[i]=d;best[i]=j}else if(d<d2[i])d2[i]=d
 }
 const matches:Landmark[]=[]
 for(let i=0;i<source.length;i++){const j=best[i];if(j<0||reverse[j]!==i||!Number.isFinite(d2[i])||d1[i]>=d2[i]*.75*.75||d1[i]>.65)continue
  const a=source[i],b=candidate[j]
  // A feature detected at multiple scales must not inflate support.
  if(matches.some(m=>Math.hypot(m.sourceX-a.x,m.sourceY-a.y)<3||Math.hypot(m.candidateX-b.x,m.candidateY-b.y)<3))continue
  matches.push({sourceX:a.x,sourceY:a.y,candidateX:b.x,candidateY:b.y})
 }
 return matches
}
function spatiallyDistributed(points:{x:number;y:number}[],size:number){
 if(points.length<3)return false
 const farthest=(p:{x:number;y:number})=>points.reduce((a,b)=>Math.hypot(b.x-p.x,b.y-p.y)>Math.hypot(a.x-p.x,a.y-p.y)?b:a,points[0])
 const a=farthest(points[0]),b=farthest(a),span=Math.hypot(b.x-a.x,b.y-a.y)
 return span>=Math.max(2,size*.30)&&points.some(c=>Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))>=span*Math.max(.65,size*.012))
}
export type CpuFit={alignment:Alignment;matches:number;inliers:number;points:Landmark[]}
export function robustSimilarity(matches:Landmark[],crop:Box,target:Box):CpuFit{
 const unclear=(reason:string,inliers=0):CpuFit=>({alignment:{status:'uncertain',reason},matches:matches.length,inliers,points:[]})
 if(matches.length<10)return unclear('CPU 특징점 10개 미만 · 추론 검수 또는 경고 필요')
 const size=Math.max(target.width,target.height),tolerance=Math.max(1.5,Math.min(4,size*.018)),n=matches.length
 let best:Landmark[]=[],bestError=Infinity,alternative=0
 // Deterministic bounded pair hypotheses; consensus, not one model-reported point.
 for(let k=0;k<Math.min(800,n*(n-1)/2);k++){
  const i=(k*37+Math.floor(k/n))%n,j=(i+1+Math.floor(k/n)+k*13%(n-1))%n;if(i===j)continue
  const p=matches[i],q=matches[j],dx=q.candidateX-p.candidateX,dy=q.candidateY-p.candidateY,u=q.sourceX-p.sourceX,v=q.sourceY-p.sourceY,den=dx*dx+dy*dy
  if(den<Math.max(16,size*size*.015))continue
  const a=(dx*u+dy*v)/den,b=(dx*v-dy*u)/den,scale=Math.hypot(a,b),angle=Math.atan2(b,a)
  if(scale<.78||scale>1.28||Math.abs(angle)>.3)continue
  const tx=p.sourceX-a*p.candidateX+b*p.candidateY,ty=p.sourceY-b*p.candidateX-a*p.candidateY
  let error=0;const inliers=matches.filter(m=>{const e=Math.hypot(a*m.candidateX-b*m.candidateY+tx-m.sourceX,b*m.candidateX+a*m.candidateY+ty-m.sourceY);if(e>tolerance)return false;error+=e*e;return true})
  if(inliers.length>best.length||inliers.length===best.length&&error<bestError){if(best.length&&best.filter(x=>inliers.includes(x)).length<best.length*.65)alternative=Math.max(alternative,best.length);best=inliers;bestError=error}
  else if(best.length&&best.filter(x=>inliers.includes(x)).length<best.length*.65)alternative=Math.max(alternative,inliers.length)
 }
 if(best.length<10||best.length<n*.55||alternative>=best.length*.9||!spatiallyDistributed(best.map(p=>({x:p.sourceX,y:p.sourceY})),size)||!spatiallyDistributed(best.map(p=>({x:p.candidateX,y:p.candidateY})),size))return unclear('CPU 대응점 합의 부족 또는 모호한 변환',best.length)
 const alignment=fitSimilarity(best,crop,target)
 if(alignment.status==='regenerate'||alignment.status==='uncertain')return {alignment,matches:n,inliers:best.length,points:best}
 if(!alignment.transform||alignment.transform.rmse>tolerance)return unclear('CPU 정합 잔차 초과',best.length)
 const t=alignment.transform,nearIdentity=Math.abs(t.scale-1)<=.006&&Math.abs(t.angle)<=.25&&Math.hypot(t.dx,t.dy)<=Math.max(.6,Math.min(2,size*.006))
 return {alignment:{...alignment,status:nearIdentity?'identity':alignment.status,reason:'CPU 특징점 매칭 + RANSAC 수치 정합'},matches:n,inliers:best.length,points:best}
}
export function registerFeatures(reference:Uint8Array,candidate:Uint8Array,t:Tile):CpuFit{
 if(reference.length!==candidate.length||reference.length!==t.crop.width*t.crop.height*4)throw Error('CPU 정합 크기 오류')
 const s=features(reference,t.crop,t.target,true),c=features(candidate,t.crop,t.target,false),size=Math.max(t.target.width,t.target.height)
 return robustSimilarity(paired(s,c,size),t.crop,t.target)
}

export type Surface={tile:Tile;rgba:Uint8Array;trusted:boolean}
const inBox=(x:number,y:number,b:Box)=>x>=b.x&&y>=b.y&&x<b.x+b.width&&y<b.y+b.height
/** Determine topmost artwork from actual alpha. Never cut generated alpha
 * support, use a color gate as a cutout, or copy an occluder's RGB into
 * a hidden surface. Ambiguous color regions keep the complete generated art. */
export function preserveSourceSurfaces(source:Uint8Array,w:number,h:number,surfaces:Surface[],missing:Tile[],selected:Set<number>){
 const top=new Uint8Array(w*h),overlap=new Uint8Array(w*h),unknown=new Uint8Array(w*h)
 for(const {tile:t,rgba} of [...surfaces].sort((a,b)=>a.tile.index-b.tile.index)){
  for(let y=0;y<t.crop.height;y++)for(let x=0;x<t.crop.width;x++){const i=(t.crop.y+y)*w+t.crop.x+x;if(rgba[(y*t.crop.width+x)*4+3]>0){if(!top[i])top[i]=t.index+1;else overlap[i]=1}}
 }
 for(const t of [...missing].sort((a,b)=>b.index-a.index))for(let y=t.target.y;y<t.target.y+t.target.height;y++)unknown.fill(t.index+1,y*w+t.target.x,y*w+t.target.x+t.target.width)
 const results=new Map<number,{rgba:Uint8Array;copied:number;eligible:number;edges:number}>()
 for(const {tile:t,rgba,trusted} of surfaces){
  if(!trusted||!selected.has(t.index))continue
  const b=t.crop,n=b.width*b.height,eligible=new Uint8Array(n),evidence=new Uint8Array(n)
  for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){
   const xx=b.x+x,yy=b.y+y,i=y*b.width+x,j=yy*w+xx,p=i*4,q=j*4
   if(top[j]!==t.index+1||rgba[p+3]!==255||source[q+3]!==255||!inBox(xx,yy,t.target)||(unknown[j]>0&&unknown[j]<t.index+1))continue
   eligible[i]=1
   const delta=Math.max(Math.abs(source[q]-rgba[p]),Math.abs(source[q+1]-rgba[p+1]),Math.abs(source[q+2]-rgba[p+2]))
   if(delta<=38)evidence[i]=1
  }
  // Local majority supports original texture/lettering without converting
  // mismatched pixels into holes. A patch crossing an occlusion is ineligible.
  const out=rgba.slice(),grafted=new Uint8Array(n);let copied=0,count=0,edges=0
  // Sliding horizontal/vertical sums: O(pixels), even for large native crops.
  const ew=new Uint8Array(n),ev=new Uint8Array(n)
  for(let y=0;y<b.height;y++){let nn=0,ss=0;for(let x=0;x<Math.min(4,b.width);x++){nn+=eligible[y*b.width+x];ss+=evidence[y*b.width+x]}
   for(let x=0;x<b.width;x++){const i=y*b.width+x;ew[i]=nn;ev[i]=ss;if(x>=3){nn-=eligible[i-3];ss-=evidence[i-3]}if(x+4<b.width){nn+=eligible[i+4];ss+=evidence[i+4]}}}
  const totals=new Uint8Array(b.width),sames=new Uint8Array(b.width)
  for(let y=0;y<Math.min(4,b.height);y++)for(let x=0;x<b.width;x++){totals[x]+=ew[y*b.width+x];sames[x]+=ev[y*b.width+x]}
  for(let y=0;y<b.height;y++){for(let x=0;x<b.width;x++){const i=y*b.width+x;if(!eligible[i])continue;count++
   const same=sames[x],total=totals[x]
   if(total<9||same<Math.ceil(total*.7))continue
   const q=((b.y+y)*w+b.x+x)*4,p=i*4;out.set(source.subarray(q,q+3),p);grafted[i]=1;copied++
  }for(let x=0;x<b.width;x++){if(y>=3){totals[x]-=ew[(y-3)*b.width+x];sames[x]-=ev[(y-3)*b.width+x]}if(y+4<b.height){totals[x]+=ew[(y+4)*b.width+x];sames[x]+=ev[(y+4)*b.width+x]}}}
  // On the exposed outer silhouette only, restore the original antialiasing
  // where both pixels already exist, alpha differs little, and an adjacent
  // interior patch was confidently copied. Never add/remove alpha support.
  for(let y=1;y<b.height-1;y++)for(let x=1;x<b.width-1;x++){
   const i=y*b.width+x,j=(b.y+y)*w+b.x+x,p=i*4,q=j*4,sa=source[q+3],ca=rgba[p+3]
   if(top[j]!==t.index+1||overlap[j]||!sa||!ca||sa===255||Math.abs(sa-ca)>32||!inBox(b.x+x,b.y+y,t.target)||unknown[j]>0)continue
   if(Math.max(Math.abs(source[q]-rgba[p]),Math.abs(source[q+1]-rgba[p+1]),Math.abs(source[q+2]-rgba[p+2]))>38)continue
   if(![-1,1,-b.width,b.width].some(d=>grafted[i+d]))continue
   out.set(source.subarray(q,q+4),p);edges++
  }
  results.set(t.index,{rgba:out,copied,eligible:count,edges})
 }
 return results
}
/** Only a completely isolated, unambiguous source-alpha island can bypass
 * generation. Reject touching/crossing target borders or any competing target.
 * Overlapping accessories must be generated normally, never box-cropped. */
export function isolatedOriginal(source:Uint8Array,w:number,h:number,t:Tile,others:Tile[]){
 const b=t.target,area=b.width*b.height;if(area<4)return
 let minX=w,minY=h,maxX=-1,maxY=-1,count=0,seed=-1
 for(let yy=b.y;yy<b.y+b.height;yy++)for(let xx=b.x;xx<b.x+b.width;xx++){if(!source[(yy*w+xx)*4+3])continue
  if(others.some(o=>inBox(xx,yy,o.target)))return
  if(xx===b.x||yy===b.y||xx===b.x+b.width-1||yy===b.y+b.height-1){for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=xx+dx,ny=yy+dy;if(nx>=0&&nx<w&&ny>=0&&ny<h&&!inBox(nx,ny,b)&&source[(ny*w+nx)*4+3])return}}
  minX=Math.min(minX,xx);minY=Math.min(minY,yy);maxX=Math.max(maxX,xx);maxY=Math.max(maxY,yy);count++;seed=(yy-b.y)*b.width+xx-b.x
 }
 if(count<4||maxX-minX+1<b.width*.45||maxY-minY+1<b.height*.45)return
 const seen=new Uint8Array(area),queue=new Int32Array(area);let head=0,tail=1;queue[0]=seed;seen[seed]=1
 while(head<tail){const i=queue[head++],x=i%b.width,y=Math.floor(i/b.width);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=b.width||ny>=b.height)continue;const j=ny*b.width+nx;if(seen[j]||!source[((b.y+ny)*w+b.x+nx)*4+3])continue;seen[j]=1;queue[tail++]=j}}
 if(tail!==count)return
 // Include exact native alpha and RGB, including antialiased boundaries.
 const out=new Uint8Array(t.crop.width*t.crop.height*4);for(let yy=b.y;yy<b.y+b.height;yy++)for(let xx=b.x;xx<b.x+b.width;xx++){const q=(yy*w+xx)*4;if(source[q+3])out.set(source.subarray(q,q+4),((yy-t.crop.y)*t.crop.width+xx-t.crop.x)*4)}
 return {rgba:out,count}
}
