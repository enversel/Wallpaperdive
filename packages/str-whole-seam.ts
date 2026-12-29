/** Bridge only narrow cracks separating the visible and occluded pieces of a
 * whole redraw. The upper layer must own a fully opaque pixel, so the bridge
 * remains invisible in the original composition. Never grow into background,
 * another lower owner, true finger gaps or an unbounded missing silhouette. */
import type {UMask} from './ueco.ts'

const offsets:{dx:number;dy:number;d2:number}[]=[]
for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
 const d2=dx*dx+dy*dy
 if(d2&&d2<=16)offsets.push({dx,dy,d2})
}
offsets.sort((a,b)=>a.d2-b.d2)
type Neighbor={dx:number;dy:number;d2:number;j:number}
function neighbors(part:UMask,x:number,y:number,support?:Uint8Array){
 const {width:w,height:h}=part.box
 let v:Neighbor|undefined,u:Neighbor|undefined
 for(const o of offsets){
  const xx=x+o.dx,yy=y+o.dy
  if(xx<0||xx>=w||yy<0||yy>=h)continue
  const j=yy*w+xx
  if(support&&support[j*4+3]<32)continue
  if(!v&&part.visible[j])v={...o,j}
  if(!u&&part.hidden[j])u={...o,j}
  if(v&&u)break
 }
 if(!v||!u||v.dx*u.dx+v.dy*u.dy>0||Math.sqrt(v.d2)+Math.sqrt(u.d2)>6)return
 return {v,u}
}
export function wholeSeamMask(part:UMask,owner:Uint32Array,source:Uint8Array,sourceWidth:number,order:number){
 const b=part.box,bridge=new Uint8Array(part.visible.length)
 if(!part.visibleCount||!part.hiddenCount||order<=1)return bridge
 for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){
  const i=y*b.width+x,j=(b.y+y)*sourceWidth+b.x+x
  if(part.visible[i]||part.hidden[i]||!owner[j]||owner[j]>=order||source[j*4+3]!==255)continue
  if(neighbors(part,x,y))bridge[i]=1
 }
 return bridge
}
export function extendWholeMask(part:UMask,bridge:Uint8Array):UMask{
 if(!bridge.some(Boolean))return part
 const hidden=new Uint8Array(part.hidden),padding=new Uint8Array(part.padding??new Uint8Array(hidden.length))
 let hiddenCount=part.hiddenCount
 for(let i=0;i<bridge.length;i++)if(bridge[i]&&!hidden[i]&&!part.visible[i]){
  hidden[i]=1;padding[i]=1;hiddenCount++
 }
 return {...part,hidden,padding,hiddenCount}
}
/** Existing saved candidates were clipped before the bridge existed. Blend
 * only from opaque generated pixels on both sides of the same part, with no
 * source graft, no expansion beyond the bridge, and no ImageGen call. */
export function fillWholeSeams(part:UMask,whole:Uint8Array,bridge:Uint8Array){
 let generated=0,filled=0
 const rgba=new Uint8Array(whole),w=part.box.width
 for(let i=0;i<bridge.length;i++)if(bridge[i]){
  const k=i*4
  if(whole[k+3]>=32){generated++;continue}
  const pair=neighbors(part,i%w,Math.floor(i/w),whole)
  if(!pair)continue
  const {v,u}=pair,t=Math.sqrt(v.d2)/(Math.sqrt(v.d2)+Math.sqrt(u.d2))
  for(let c=0;c<3;c++)rgba[k+c]=Math.round((1-t)*whole[v.j*4+c]+t*whole[u.j*4+c])
  rgba[k+3]=255;filled++
 }
 return {rgba,filled,generated}
}
