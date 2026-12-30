import type {Box} from './decomposition.ts'
import type {DdayTarget,DdayPlan,DdayState} from './dday.ts'
import {registerDday,shiftDday} from './dday-registration.ts'
export const SHEET_SIZE=1024,SLOT_SIZE=512,GUTTER=24,BATCH_SIZE=4,CONCURRENCY=2
export type Tile={id:string;index:number;nativeMax:number;crop:Box;target:Box;frame:Box;slot:Box}
export type PartRaster={tile:Tile;rgba:Uint8Array}
export function bounds(r:DdayTarget['region'],w:number,h:number):Box{
 const x=Math.floor(r[0]*w),y=Math.floor(r[1]*h),right=Math.ceil(r[2]*w),bottom=Math.ceil(r[3]*h)
 return {x,y,width:Math.max(1,right-x),height:Math.max(1,bottom-y)}
}
export function tileFor(t:DdayTarget,index:number,w:number,h:number,slotIndex:number,slotSize=SLOT_SIZE):Tile{
 const target=bounds(t.region,w,h),context=t.contextRegion?bounds(t.contextRegion,w,h):target
 const pad=Math.max(8,Math.round(Math.max(target.width,target.height)*.24))
 const x=Math.max(0,Math.min(context.x,target.x-pad)),y=Math.max(0,Math.min(context.y,target.y-pad)),r=Math.min(w,Math.max(context.x+context.width,target.x+target.width+pad)),b=Math.min(h,Math.max(context.y+context.height,target.y+target.height+pad))
 const crop={x,y,width:r-x,height:b-y},slot={x:slotIndex%2*slotSize,y:Math.floor(slotIndex/2)*slotSize,width:slotSize,height:slotSize}
 const ratio=(slotSize-2*GUTTER)/Math.max(crop.width,crop.height),width=Math.max(1,Math.round(crop.width*ratio)),height=Math.max(1,Math.round(crop.height*ratio))
 return {id:t.id,index,nativeMax:Math.max(w,h),crop,target,slot,frame:{x:slot.x+Math.floor((slotSize-width)/2),y:slot.y+Math.floor((slotSize-height)/2),width,height}}
}
/** Repack a previously recorded native crop into another sheet slot without
 * changing its origin, target bounds or native pixel dimensions. */
export function reframeTile(t:Tile,slotIndex:number,slotSize=SLOT_SIZE):Tile{
 const slot={x:slotIndex%2*slotSize,y:Math.floor(slotIndex/2)*slotSize,width:slotSize,height:slotSize}
 const ratio=(slotSize-2*GUTTER)/Math.max(t.crop.width,t.crop.height),width=Math.max(1,Math.round(t.crop.width*ratio)),height=Math.max(1,Math.round(t.crop.height*ratio))
 return {...t,slot,frame:{x:slot.x+Math.floor((slotSize-width)/2),y:slot.y+Math.floor((slotSize-height)/2),width,height}}
}
export function extractCrop(src:Uint8Array,w:number,b:Box){const out=new Uint8Array(b.width*b.height*4);for(let y=0;y<b.height;y++)out.set(src.subarray(((b.y+y)*w+b.x)*4,((b.y+y)*w+b.x+b.width)*4),y*b.width*4);return out}
const inside=(b:Box,x:number,y:number)=>x>=b.x&&x<b.x+b.width&&y>=b.y&&y<b.y+b.height
export function targetContains(t:Tile,x:number,y:number){return inside(t.target,x,y)}
export function alignTile(source:Uint8Array,candidate:Uint8Array,t:Tile,plan:DdayPlan,hole?:Uint8Array){
 const w=t.crop.width,h=t.crop.height
 const state:DdayState={width:w,height:h,original:source,work:source,layers:[],hole:hole??new Uint8Array(w*h),draft:new Uint8Array(0),mode:'quality',plan,index:t.index,phase:hole?'fill':'cut',version:0}
 const reg=registerDday(state,candidate,{x:0,y:0,width:w,height:h},t.nativeMax)
 return {rgba:reg.status==='confident'?shiftDday(candidate,w,h,reg.dx,reg.dy):candidate,reg}
}
/** One original pixel has at most one owner. Residual 255 is never silently assigned. */
export function ownership(source:Uint8Array,w:number,h:number,cuts:PartRaster[]){
 const owner=new Uint8Array(w*h),score=new Uint16Array(w*h);score.fill(65535)
 for(const {tile:t,rgba} of cuts){
  const b=t.crop
  for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){
   const k=(y*b.width+x)*4,i=(b.y+y)*w+b.x+x,p=i*4
   if(!source[p+3]||rgba[k+3]<24||!targetContains(t,b.x+x,b.y+y))continue
   // Use actual source color agreement and alpha, with stable front-order tie break.
   const delta=Math.abs(source[p]-rgba[k])+Math.abs(source[p+1]-rgba[k+1])+Math.abs(source[p+2]-rgba[k+2])
   if(delta>240)continue
   const v=delta+Math.floor((255-rgba[k+3])/3)
   if(v<score[i]||v===score[i]&&(owner[i]===0||t.index+1<owner[i])){score[i]=v;owner[i]=t.index+1}
  }
 }
 for(let i=0;i<owner.length;i++)if(source[i*4+3]&&!owner[i])owner[i]=255
 return owner
}
export function tileGuide(source:Uint8Array,w:number,t:Tile,owner:Uint8Array){
 const b=t.crop,guide=extractCrop(source,w,b),visible=new Uint8Array(guide.length),hole=new Uint8Array(b.width*b.height)
 let visibleCount=0,hiddenCount=0
 for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){
  const i=y*b.width+x,j=(b.y+y)*w+b.x+x,p=4*i
  if(owner[j]===t.index+1){visible.set(guide.subarray(p,p+4),p);guide.set([0,230,145,255],p);visibleCount++}
  else if(owner[j]>0&&owner[j]<t.index+1&&source[j*4+3]===255&&targetContains(t,b.x+x,b.y+y)){hole[i]=1;guide.set([255,0,255,255],p);hiddenCount++}
 }
 return {visible,guide,hole,visibleCount,hiddenCount}
}
export function renderTile(source:Uint8Array,w:number,t:Tile,owner:Uint8Array,candidate?:Uint8Array){
 const g=tileGuide(source,w,t,owner),out=g.visible.slice()
 let restored=0,covered=0
 for(let i=0;i<g.hole.length;i++){
  const p=i*4
  if(out[p+3]){
   if(candidate&&candidate[p+3]>=24){if(Math.max(Math.abs(out[p]-candidate[p]),Math.abs(out[p+1]-candidate[p+1]),Math.abs(out[p+2]-candidate[p+2]))>8)out.set(candidate.subarray(p,p+3),p);covered++}
  }else if(g.hole[i]&&candidate&&candidate[p+3]>=8){out.set(candidate.subarray(p,p+4),p);restored++}
 }
 // Only keep physically connected hidden extensions when any visible anchor exists.
 if(g.visibleCount&&restored){
  const seen=new Uint8Array(g.hole.length),queue=new Int32Array(seen.length);let head=0,tail=0
  for(let i=0;i<seen.length;i++)if(g.visible[i*4+3]){seen[i]=1;queue[tail++]=i}
  const b=t.crop
  while(head<tail){const i=queue[head++],x=i%b.width,y=Math.floor(i/b.width)
   for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]]){const nx=x+dx,ny=y+dy;if(nx<0||nx>=b.width||ny<0||ny>=b.height)continue;const j=ny*b.width+nx;if(!seen[j]&&out[j*4+3]){seen[j]=1;queue[tail++]=j}}
  }
  for(let i=0;i<seen.length;i++)if(!seen[i]&&g.hole[i]&&out[i*4+3]){out.fill(0,i*4,i*4+4);restored--}
 }
 return {rgba:out,restored,covered,visibleCount:g.visibleCount,hiddenCount:g.hiddenCount}
}
export function ownerMap(owner:Uint8Array,source:Uint8Array){
 const rgba=new Uint8Array(owner.length*4)
 for(let i=0;i<owner.length;i++){const n=owner[i];if(n)rgba.set(n===255?[125,125,125,source[i*4+3]]:[(n*89)%206+49,(n*137)%206+49,(n*173)%206+49,source[i*4+3]],i*4)}
 return rgba
}
