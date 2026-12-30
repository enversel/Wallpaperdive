import type {Box} from './decomposition.ts'
import type {DdayState} from './dday.ts'
import {extent} from './dday.ts'

/** This operation only selects the reference; no approved layer is transformed. */
export function ddayContext(s:DdayState):Box {
 const w=s.width,h=s.height,t=s.plan.parts[s.index]
 const [l,top,r,bottom]=t.region
 const target=s.phase==='fill'?extent(s.hole,w,h)!:{x:Math.floor(l*w),y:Math.floor(top*h),width:Math.max(1,Math.ceil(r*w)-Math.floor(l*w)),height:Math.max(1,Math.ceil(bottom*h)-Math.floor(top*h))}
 const base=Math.max(24,Math.round(Math.max(w,h)*.035),Math.round(Math.max(target.width,target.height)*.48))
 const hair=['front_hair','hair','brow','eye'].includes(t.role)
 const px=Math.max(base,Math.round(target.width*.5)),pt=Math.max(24,Math.round(base*.75)),pb=hair?Math.max(base,Math.round(target.height*1.4)):base
 let x=Math.max(0,target.x-px),y=Math.max(0,target.y-pt),right=Math.min(w,target.x+target.width+px),bottomY=Math.min(h,target.y+target.height+pb)
 // Optional human/AI hint must be reasonable relative to the target. An
 // entire character behind a tiny eyelash must not shrink the relevant crop.
 if(t.contextRegion){
  const [a,c,d,e]=t.contextRegion
  const cx=Math.floor(a*w),cy=Math.floor(c*h),cr=Math.ceil(d*w),cb=Math.ceil(e*h)
  const nx=Math.min(x,cx),ny=Math.min(y,cy),nr=Math.max(right,cr),nb=Math.max(bottomY,cb)
  if((nr-nx)*(nb-ny)<=Math.max((right-x)*(bottomY-y)*3,target.width*target.height*12)){x=nx;y=ny;right=nr;bottomY=nb}
 }
 // The broad restoration should see the complete next feature if local,
 // rather than only the current hole. Do not expand to a whole-character
 // remainder in a two-layer pilot.
 if(s.mode==='quality'&&s.phase==='fill'){
  const next=t.revealTarget??s.plan.parts[s.index+1]
  if(next){
   const [a,c,d,e]=next.region,cx=Math.floor(a*w),cy=Math.floor(c*h),cr=Math.ceil(d*w),cb=Math.ceil(e*h)
   const nx=Math.max(0,Math.min(x,cx-base)),ny=Math.max(0,Math.min(y,cy-base)),nr=Math.min(w,Math.max(right,cr+base)),nb=Math.min(h,Math.max(bottomY,cb+base))
   if((nr-nx)*(nb-ny)<=(right-x)*(bottomY-y)*2.5){x=nx;y=ny;right=nr;bottomY=nb}
  }
 }
 return {x,y,width:right-x,height:bottomY-y}
}
export interface Registration {status:'confident'|'identity'|'uncertain'|'insufficient';dx:number;dy:number;anchors:number;cells:number;before:number;after:number;overlap:number;separation:number;support:number;radius:number}
type Feature={x:number;y:number;gx:number;gy:number;r:number;g:number;b:number;cell:number}
type Score={error:number;overlap:number;cells:Map<number,{n:number;error:number}>}
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
const luma=(r:number,g:number,b:number)=>(77*r+150*g+29*b)>>8
function field(raw:Uint8Array,w:number,h:number,b:Box,hole?:Uint8Array) {
 const n=b.width*b.height,valid=new Uint8Array(n),gray=new Uint8Array(n),gx=new Int16Array(n),gy=new Int16Array(n)
 for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){
  const i=y*b.width+x,p=(b.y+y)*w+b.x+x
  gray[i]=luma(raw[p*4],raw[p*4+1],raw[p*4+2])
  if(raw[p*4+3]<224||hole?.[p])continue
  // Don't match alpha borders or the freshly generated hole boundary.
  const sx=b.x+x,sy=b.y+y
  if(sx<2||sy<2||sx>=w-2||sy>=h-2)continue
  let ok=true
  for(const d of [-2,-1,1,2,-2*w,-w,w,2*w])if(raw[(p+d)*4+3]<224||hole?.[p+d]){ok=false;break}
  if(ok)valid[i]=1
 }
 for(let y=1;y<b.height-1;y++)for(let x=1;x<b.width-1;x++){
  const i=y*b.width+x;if(!valid[i])continue
  gx[i]=gray[i+1]-gray[i-1];gy[i]=gray[i+b.width]-gray[i-b.width]
 }
 return {valid,gx,gy}
}
/** CPU translation only, robust bounded multi-cell evidence. Candidate-to-source
 * dx/dy are in native image pixels. No fitting of unrelated edges or automatic
 * PSD edits. Scores are errors [0..1], smaller is better. */
export function registerDday(s:Pick<DdayState,'width'|'height'|'work'|'phase'|'hole'>,candidate:Uint8Array,b:Box,nativeMax?:number):Registration{
 const {width:w,height:h}=s
 if(candidate.length!==s.work.length)throw Error('DDAY · 정합 후보 크기 오류')
 const radius=Math.max(2,Math.min(Math.round(24*(nativeMax??Math.max(w,h))/1448),Math.floor(Math.min(b.width,b.height)*.08),64))
 const hole=s.phase==='fill'?s.hole:undefined
 const reference=field(s.work,w,h,b,hole),generated=field(candidate,w,h,b,hole)
 const buckets=new Map<number,{feature:Feature;strength:number}[]>()
 // Up to 12x12 distributed cells; the strongest points in each local cell
 // are sampled with a minimum spatial separation (avoid one thick line).
 const stride=Math.max(1,Math.floor(Math.max(b.width,b.height)/260))
 for(let y=2;y<b.height-2;y+=stride)for(let x=2;x<b.width-2;x+=stride){
  const i=y*b.width+x
  if(!generated.valid[i])continue
  const gx=generated.gx[i],gy=generated.gy[i],strength=Math.abs(gx)+Math.abs(gy)
  if(strength<28)continue
  const cell=Math.min(11,Math.floor(x*12/b.width))+12*Math.min(11,Math.floor(y*12/b.height)),p=((b.y+y)*w+b.x+x)*4
  const list=buckets.get(cell)??[]
  const f={feature:{x,y,gx,gy,r:candidate[p],g:candidate[p+1],b:candidate[p+2],cell},strength}
  if(list.length<10){list.push(f);buckets.set(cell,list)}
  else{let weakest=0;for(let j=1;j<list.length;j++)if(list[j].strength<list[weakest].strength)weakest=j;if(strength>list[weakest].strength)list[weakest]=f}
 }
 const features=[...buckets.values()].flatMap(list=>list.sort((a,b)=>b.strength-a.strength).slice(0,6).map(v=>v.feature))
 const base={dx:0,dy:0,anchors:features.length,cells:buckets.size,before:1,after:1,overlap:0,separation:0,support:0,radius}
 const span=(key:'x'|'y')=>features.length?Math.max(...features.map(f=>f[key]))-Math.min(...features.map(f=>f[key])):0
 if(features.length<18||buckets.size<3||span('x')<Math.max(8,b.width*.12)||span('y')<Math.max(8,b.height*.12))return {...base,status:'insufficient'}
 const score=(dx:number,dy:number,detail=false):Score=>{
  let total=0,matched=0
  const cells=new Map<number,{n:number;error:number}>()
  for(const f of features){
   const x=f.x+dx,y=f.y+dy,i=y*b.width+x
   let err=1
   if(x>0&&y>0&&x<b.width-1&&y<b.height-1&&reference.valid[i]){
    const p=((b.y+y)*w+b.x+x)*4
    const gradient=clamp((Math.abs(f.gx-reference.gx[i])+Math.abs(f.gy-reference.gy[i]))/150,0,1)
    const color=(Math.abs(f.r-s.work[p])+Math.abs(f.g-s.work[p+1])+Math.abs(f.b-s.work[p+2]))/765
    err=.76*gradient+.24*color;matched++
   }
   total+=err
   if(detail){const v=cells.get(f.cell)??{n:0,error:0};v.n++;v.error+=err;cells.set(f.cell,v)}
  }
  return {error:total/features.length,overlap:matched/features.length,cells}
 }
 const before=score(0,0,true)
 let best={dx:0,dy:0,error:before.error,overlap:before.overlap}
 const all:{dx:number;dy:number;error:number;overlap:number}[]=[]
 // Integer native pixel search. For high-res inputs use coarse 2px search
 // then refine ±2; still compare an independent runner-up outside 2px.
 const step=radius>32?2:1
 for(let dy=-radius;dy<=radius;dy+=step)for(let dx=-radius;dx<=radius;dx+=step){
  const v=score(dx,dy),q={dx,dy,error:v.error,overlap:v.overlap}
  if(q.error<best.error-1e-10){best=q}all.push(q)
 }
 if(step>1){const seed=best;for(let dy=Math.max(-radius,seed.dy-2);dy<=Math.min(radius,seed.dy+2);dy++)for(let dx=Math.max(-radius,seed.dx-2);dx<=Math.min(radius,seed.dx+2);dx++){
  const v=score(dx,dy),q={dx,dy,error:v.error,overlap:v.overlap};if(q.error<best.error-1e-10)best=q;all.push(q)
 }}
 const after=score(best.dx,best.dy,true)
 let second=Infinity
 for(const q of all)if(Math.max(Math.abs(q.dx-best.dx),Math.abs(q.dy-best.dy))>2)second=Math.min(second,q.error)
 const separation=Number.isFinite(second)?second-best.error:0
 let improved=0
 for(const [id,c] of before.cells){const v=after.cells.get(id)!;if(v.error/v.n<=c.error/c.n+.02)improved++}
 const support=improved/before.cells.size,delta=before.error-after.error
 const good=after.overlap>=.78&&after.error<=.29&&separation>=.018&&support>=.7
 const status:Registration['status']=best.dx===0&&best.dy===0&&good?'identity':good&&delta>=.025&&delta>=before.error*.1?'confident':'uncertain'
 return {...base,status,dx:best.dx,dy:best.dy,before:before.error,after:after.error,overlap:after.overlap,separation,support}
}
export function shiftDday(raw:Uint8Array,w:number,h:number,dx:number,dy:number):Uint8Array{
 if(raw.length!==w*h*4||!Number.isInteger(dx)||!Number.isInteger(dy))throw Error('DDAY · 정합 변환 오류')
 if(dx===0&&dy===0)return raw
 const result=new Uint8Array(raw.length),x0=Math.max(0,-dx),x1=Math.min(w,w-dx),y0=Math.max(0,-dy),y1=Math.min(h,h-dy)
 if(x1<=x0||y1<=y0)return result
 for(let y=y0;y<y1;y++)result.set(raw.subarray((y*w+x0)*4,(y*w+x1)*4),((y+dy)*w+x0+dx)*4)
 return result
}
export function overlayDday(s:DdayState,aligned:Uint8Array,diff=false){
 const raw=s.work.slice()
 for(let i=0;i<s.width*s.height;i++){
  if(s.hole[i]||s.work[i*4+3]<224||aligned[i*4+3]<224)continue
  if(diff){
   const x=i%s.width,y=Math.floor(i/s.width),l=(data:Uint8Array,p:number)=>luma(data[p*4],data[p*4+1],data[p*4+2])
   const color=(Math.abs(s.work[i*4]-aligned[i*4])+Math.abs(s.work[i*4+1]-aligned[i*4+1])+Math.abs(s.work[i*4+2]-aligned[i*4+2]))/3
   let edge=0
   if(x>0&&x<s.width-1&&y>0&&y<s.height-1&&[-1,1,-s.width,s.width].every(d=>!s.hole[i+d]&&s.work[(i+d)*4+3]>=224&&aligned[(i+d)*4+3]>=224)){
    edge=(Math.abs((l(s.work,i+1)-l(s.work,i-1))-(l(aligned,i+1)-l(aligned,i-1)))+Math.abs((l(s.work,i+s.width)-l(s.work,i-s.width))-(l(aligned,i+s.width)-l(aligned,i-s.width))))/2
   }
   const d=Math.min(255,Math.round(color*1.4+edge*2));raw.set([d,Math.round((255-d)*.45),0,255],i*4)
  }
  else for(let c=0;c<3;c++)raw[i*4+c]=Math.round((s.work[i*4+c]+aligned[i*4+c])/2)
 }
 return raw
}
