import {z} from 'zod'
import sharp from 'sharp'
import {uid,type Project} from '../../packages/schema.ts'
import {anchoredOcclusion,mergeAnchoredOcclusion,anchorPartColor} from '../../packages/anchored.ts'
import {withDecompositionDraft,getDecompositionDraft,decompositionBytes} from './decomposition.ts'
import {bytes,check,inspect,Problem} from './storage.ts'
import {analyzeVision,request} from './providers.ts'
import {logEvent} from './diagnostics.ts'
const query=z.strictObject({id:uid,revision:z.int().nonnegative(),job:uid,provider:request.shape.provider.exclude(['mock']),model:request.shape.model,effort:request.shape.effort,confirmed:z.literal(true),samReviewed:z.literal(true).optional(),brief:z.string().max(4000)})
// Every colored pixel is a pixel actually assigned to that part in first pass.
export async function anchoredOwnershipMap(id:string,job:string,d=getDecompositionDraft(id,job),signal?:AbortSignal){
 if(!d.anchored)throw new Problem('원본 좌표 고정 분절만 지원합니다.')
 const w=d.source.width,h=d.source.height,map=Buffer.alloc(w*h*4)
 for(let i=0;i<map.length;i+=4){map[i]=24;map[i+1]=30;map[i+2]=40;map[i+3]=255}
 const legend=[]
 for(const part of d.parts){
  signal?.throwIfAborted()
  if(part.id==='base')continue
  const rgb=anchorPartColor(d.anchored.visiblePlan.parts.findIndex(p=>p.id===part.id)+1),b=part.box
  const {data,info}=await sharp(decompositionBytes(id,job,part.id,'mask'),{limitInputPixels:12_000_000}).greyscale().raw().toBuffer({resolveWithObject:true})
  if(info.width!==b.width||info.height!==b.height||info.channels!==1)throw new Problem('승인된 분절 마스크 불일치')
  for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++)if(data[y*b.width+x]){
   const offset=4*((y+b.y)*w+x+b.x);map[offset]=rgb[0];map[offset+1]=rgb[1];map[offset+2]=rgb[2]
  }
  legend.push({id:part.id,name:part.name,role:part.role,side:part.side,box:b,visiblePixels:part.visiblePixels,rgb})
 }
 const guide=await sharp(map,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
 return {guide,legend}
}
export async function inferAnchoredOcclusion(p:Project,input:unknown,signal:AbortSignal){
 const q=query.parse(input)
 if(q.id!==p.id||q.revision!==p.revision)throw new Problem('프로젝트가 변경되었습니다.')
 return withDecompositionDraft(p.id,q.job,async d=>{
  if(d.anchored?.phase!=='cut')throw new Problem('먼저 원본 위치에서 보이는 파트를 분절하세요.')
  if(d.anchored.sam&&!q.samReviewed)throw new Problem('실제 SAM 마스크 검수가 필요합니다.')
  const source=p.assets.find(a=>a.id===d.source.id)
  if(!source)throw new Problem('원본 누락')
  const w=source.width,h=source.height,{guide,legend}=await anchoredOwnershipMap(p.id,q.job,d,signal)
  const guideAsset=await inspect(guide,'anchored-guide.png','원본 위치 분절 마스크')
  if(guideAsset.id===source.id)throw new Problem('분절 안내 이미지를 구분할 수 없습니다.')
  const context={...p,assets:[...p.assets.filter(a=>a.id!==guideAsset.id),guideAsset]}
  const instructions=[
   'You are a second-stage occlusion and joint planner. Attachment 1 is the source image. Attachment 2 is the actual first-pass visible ownership mask, on exactly the same canvas, with one RGB color per part and dark gray unassigned pixels. Use the legend to identify every part by its exact ID. The visible source pixels and outlines are already cut and LOCKED; do not move, resize, rotate, add or remove visible parts or change visible polygons. Do not generate images.',
   'Keep draw order independent of hierarchy; thighs, shins and feet can have different depth relative to props, even when connected anatomically. In SAM mode polygons are rough hints, rely on actual ownership mask. Determine true front-to-back drawing order and valid parent hierarchy/side/pivot and joint in normalized source coordinates [0,1]; never parent a central torso/face/hips/neck to a limb. Independent accessories/props must not be descendants of unrelated limbs. Source viewed from the front: use the character’s left/right, preserve the pose.',
   'For each visibly cut part with a genuinely occluded extension, propose repairPoints polygon and occludedBy existing IDs whose zOrder is greater than the hidden part. Only areas actually covered by those foreground pixels are eligible; do not replace visible art, claim empty background, invent new completely invisible parts, or include arbitrary unrelated regions. Use small anatomically appropriate overlaps at joints. Omit repairPoints/occludedBy if no recovery is needed.',
   'Return every existing semantic part ID exactly once. The second stage can modify only the fields in this schema: '+JSON.stringify(z.toJSONSchema(anchoredOcclusion)),
   JSON.stringify({sourceSize:[w,h],colorLegend:legend,visiblePlan:d.anchored.visiblePlan,brief:q.brief}),
  ].join('\n')
  logEvent('anchor-order',{outcome:'start',provider:q.provider,stats:{parts:legend.length}})
  const {answer}=await analyzeVision(context,{...q,attachments:[source.id,guideAsset.id]},instructions,signal,()=>{},new Map([[guideAsset.id,guide]]))
  signal.throwIfAborted();check(p)
  try{
   const order=anchoredOcclusion.parse(JSON.parse(answer.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i,'$1')))
   mergeAnchoredOcclusion(d.anchored.visiblePlan,order)
   logEvent('anchor-order',{outcome:'ok',provider:q.provider,stats:{parts:order.parts.length}})
   return {order}
  }catch{throw new Problem('가림·관절 계획 검증 실패. 기존 원본 위치 분절은 유지됩니다.')}
 })
}

import type {DecompositionView,DecompositionPartView} from './decomposition.ts'
export type AnchorFit={canvasWidth:number;canvasHeight:number;x:number;y:number;width:number;height:number;sourceWidth:number;sourceHeight:number}
export function anchorFit(sourceWidth:number,sourceHeight:number,resolution:string):AnchorFit{
 const [canvasWidth,canvasHeight]=resolution.split('×').map(Number)
 if(!canvasWidth||!canvasHeight||sourceWidth<1||sourceHeight<1)throw new Problem('복원 기준 캔버스 크기 오류')
 const ratio=Math.min(canvasWidth/sourceWidth,canvasHeight/sourceHeight)
 const width=Math.max(1,Math.round(sourceWidth*ratio)),height=Math.max(1,Math.round(sourceHeight*ratio))
 return {canvasWidth,canvasHeight,x:Math.floor((canvasWidth-width)/2),y:Math.floor((canvasHeight-height)/2),width,height,sourceWidth,sourceHeight}
}
async function fitImage(data:Buffer,fit:AnchorFit,nearest=false){
 // Always the same canvas transformation; no per-part crop/resize guesses.
 const sized=await sharp(data,{limitInputPixels:12_000_000}).autoOrient().ensureAlpha().resize(fit.width,fit.height,{fit:'fill',kernel:nearest?'nearest':'lanczos3'}).png().toBuffer()
 return sharp(sized).extend({left:fit.x,top:fit.y,right:fit.canvasWidth-fit.x-fit.width,bottom:fit.canvasHeight-fit.y-fit.height,background:'#00000000'}).png().toBuffer()
}
function overlayPart(part:DecompositionPartView,raw:Buffer,w:number,h:number){
 const target=Buffer.alloc(w*h*4),b=part.box
 for(let y=0;y<b.height;y++)raw.copy(target,4*((y+b.y)*w+b.x),4*y*b.width,4*(y+1)*b.width)
 return target
}
export async function buildAnchoredRepairGuide(p:Project,d:DecompositionView,part:DecompositionPartView,resolution:string){
 if(d.anchored?.phase!=='occlusion'||!part.repairPixels)throw new Problem('승인한 숨은 영역이 없습니다.')
 const source=d.source,w=source.width,h=source.height,fit=anchorFit(w,h,resolution)
 const cut=await sharp(decompositionBytes(p.id,d.job,part.id)).ensureAlpha().raw().toBuffer()
 const mask=await sharp(decompositionBytes(p.id,d.job,part.id,'repairMask')).greyscale().raw().toBuffer(),b=part.box
 const cutCanvas=overlayPart(part,cut,w,h)
 const marked=Buffer.from(cutCanvas)
 // The marked image is a reference, not the generated patch. Only the red
 // pixels are eligible. The visible part pixels stay in the other reference.
 for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++)if(mask[y*b.width+x]){
  const at=4*((y+b.y)*w+b.x+x);marked[at]=255;marked[at+1]=20;marked[at+2]=90;marked[at+3]=255
 }
 const fullPng=(raw:Buffer)=>sharp(raw,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
 const inputs=await Promise.all([
  fitImage(bytes(p.id,source.id),fit),fitImage(await fullPng(cutCanvas),fit),fitImage(await fullPng(marked),fit,true)
 ])
 const assets=await Promise.all(inputs.map((data,i)=>inspect(data,'anchor-repair-reference-'+(i+1)+'.png','임시 원본 좌표 복원 안내')))
 if(new Set(assets.map(a=>a.id)).size!==3)throw new Problem('복원 안내 이미지가 구분되지 않습니다.')
 return {fit,project:{...p,assets:[...p.assets.filter(a=>!assets.some(v=>v.id===a.id)),...assets]},ids:assets.map(a=>a.id),transient:new Map(assets.map((a,i)=>[a.id,inputs[i]]))}
}
/** Match the planned canvas exactly, or leave the candidate for explicit
 * manual placement instead of fabricating an alignment. */
export async function alignAnchoredOutput(output:Buffer,fit:AnchorFit):Promise<Buffer|undefined>{
 const meta=await sharp(output,{limitInputPixels:12_000_000,failOn:'warning'}).metadata()
 const ow=meta.width,oh=meta.height
 if(meta.format!=='png'||!ow||!oh||ow*fit.canvasHeight!==oh*fit.canvasWidth)return undefined
 const sx=ow/fit.canvasWidth,sy=oh/fit.canvasHeight,left=Math.round(fit.x*sx),top=Math.round(fit.y*sy)
 const width=Math.round((fit.x+fit.width)*sx)-left,height=Math.round((fit.y+fit.height)*sy)-top
 if(width<=0||height<=0||left+width>ow||top+height>oh)return undefined
 return sharp(output,{limitInputPixels:12_000_000}).ensureAlpha().extract({left,top,width,height}).resize(fit.sourceWidth,fit.sourceHeight,{fit:'fill'}).png().toBuffer()
}
