import {z} from 'zod'
import {compositeParts,decompositionRoles,measureDecomposition,semanticPlan,type Box,type SemanticPlan,type DecomposedPart} from './decomposition.ts'

export const DDAY_MAX_PARTS=64
export const DDAY_METADATA_MAX_LENGTH=1000
const unit=z.number().min(0).max(1)
const samHint=z.tuple([unit,unit,z.union([z.literal(0),z.literal(1)])])
const fractionRange=z.tuple([unit,unit]).refine(([a,b])=>a<=b,'Invalid fraction range')
export const ddayTarget=z.strictObject({
 id:z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/).refine(v=>!v.startsWith('dday_')&&v!=='base'),
 name:z.string().trim().min(1).max(80),role:z.enum(decompositionRoles),side:z.enum(['center','left','right']),
 // Bounding hint only, never a cutting polygon.
 region:z.tuple([unit,unit,unit,unit]).refine(([x,y,r,b])=>r>x&&b>y,'Invalid region'),
 // ECO: full region is separate from what the source actually shows.
 visibleRegion:z.tuple([unit,unit,unit,unit]).refine(([x,y,r,b])=>r>x&&b>y,'Invalid visible region').optional(),
 samPoints:z.array(samHint).max(16).optional(),needsRestore:z.boolean().optional(),description:z.string().max(DDAY_METADATA_MAX_LENGTH).optional(),excludes:z.string().max(DDAY_METADATA_MAX_LENGTH).optional(),
 occludedBy:z.array(z.string()).max(63).optional(),
 visibleArea:fractionRange.optional(),hiddenFraction:fractionRange.optional(),
 revealTarget:z.strictObject({name:z.string().trim().min(1).max(80),samPoints:z.array(samHint).max(16).optional(),region:z.tuple([unit,unit,unit,unit]).refine(([x,y,r,b])=>r>x&&b>y,'Invalid reveal region')}).optional(),
 contextRegion:z.tuple([unit,unit,unit,unit]).refine(([x,y,r,b])=>r>x&&b>y,'Invalid context region').optional(),
})
export const ddayMode=z.enum(['strict','quality'])
export type DdayMode=z.infer<typeof ddayMode>
// Structured model output uses null for missing optional hints. Accept the same
// representation for model responses, manually pasted plans and saved plans.
export const ddayPlan=z.preprocess(value=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return value
 const plan=value as Record<string,unknown>
 if(!Array.isArray(plan.parts))return value
 return {...plan,parts:plan.parts.map(v=>{
  if(!v||typeof v!=='object'||Array.isArray(v))return v
  const part={...v as Record<string,unknown>}
  for(const key of ['contextRegion','revealTarget','visibleRegion','visibleArea','hiddenFraction'])if(part[key]===null)delete part[key]
  return part
 })}
},z.strictObject({parts:z.array(ddayTarget).min(2).max(DDAY_MAX_PARTS)}).refine(v=>new Set(v.parts.map(p=>p.id)).size===v.parts.length,'Duplicate layer ID'))
/** Expose the exact field rather than asking users to guess which of dozens of
 * parts was rejected. Do not include arbitrary model text in error messages. */
export function ddayPlanErrorDetail(error:unknown){
 if(!(error instanceof z.ZodError))return 'JSON 구문 오류'
 const issue=error.issues[0]
 if(!issue)return 'JSON 형식 오류'
 const field=issue.path[0]==='parts'&&typeof issue.path[1]==='number'?'파트 '+(issue.path[1]+1)+'번 / '+issue.path.slice(2).join('.'):'파트 목록'
 return field+' · '+issue.message
}
export type DdayPlan=z.infer<typeof ddayPlan>
export type DdayTarget=z.infer<typeof ddayTarget>
export const DDAY_LIMIT=12_000_000
export interface DdayState {
 width:number;height:number;original:Uint8Array;work:Uint8Array;layers:DecomposedPart[];hole:Uint8Array;
 mode:DdayMode;draft:Uint8Array;plan:DdayPlan;index:number;phase:'cut'|'fill'|'done';version:number
}
const pixel=(raw:Uint8Array,i:number)=>raw.subarray(i*4,i*4+4)
export function makeDdayState(width:number,height:number,original:Uint8Array,plan:DdayPlan,mode:DdayMode='strict'):DdayState {
 if(width<2||height<2||width*height>DDAY_LIMIT||original.length!==width*height*4)throw Error('DDAY 원본은 1,200만 픽셀 이하여야 합니다.')
 if(!original.some((v,i)=>i%4===3&&v===0)||!original.some((v,i)=>i%4===3&&v>0))throw Error('DDAY · DDAY는 투명 배경의 전경 PNG로 시작하세요.')
 return {width,height,original:new Uint8Array(original),work:new Uint8Array(original),layers:[],hole:new Uint8Array(width*height),draft:new Uint8Array(width*height),mode,plan:ddayPlan.parse(plan),index:0,phase:'cut',version:0}
}
export function extent(mask:Uint8Array,width:number,height:number):Box|undefined{
 let x=width,y=height,r=0,b=0
 for(let i=0;i<mask.length;i++)if(mask[i]){const px=i%width,py=Math.floor(i/width);x=Math.min(x,px);y=Math.min(y,py);r=Math.max(r,px+1);b=Math.max(b,py+1)}
 return r>x&&b>y?{x,y,width:r-x,height:b-y}:undefined
}
export function alphaMask(raw:Uint8Array,threshold=1){const out=new Uint8Array(raw.length/4);for(let i=0;i<out.length;i++)if(raw[i*4+3]>=threshold)out[i]=255;return out}
export function cropPart(raw:Uint8Array,width:number,height:number,id:string,name:string,role:DecomposedPart['role'],side:DecomposedPart['side'],zOrder:number):DecomposedPart|undefined{
 const mask=alphaMask(raw),box=extent(mask,width,height)
 if(!box)return
 const rgba=new Uint8Array(box.width*box.height*4),visibleMask=new Uint8Array(box.width*box.height)
 let count=0
 for(let y=0;y<box.height;y++)for(let x=0;x<box.width;x++){const src=(box.y+y)*width+box.x+x,dst=y*box.width+x;rgba.set(pixel(raw,src),dst*4);if(mask[src]){visibleMask[dst]=255;count++}}
 return {id,name,role,side,parentId:null,zOrder,pivot:[(box.x+box.width/2)/width,(box.y+box.height/2)/height],box,rgba,visibleMask,repairMask:new Uint8Array(visibleMask.length),visiblePixels:count,repairPixels:0,repairFilledPixels:0,repairRequestedPixels:0}
}
export function fullPart(part:DecomposedPart,width:number,height:number){const raw=new Uint8Array(width*height*4),b=part.box
 if(b.x<0||b.y<0||b.x+b.width>width||b.y+b.height>height||part.rgba.length!==b.width*b.height*4)throw Error('DDAY 레이어 좌표 오류')
 for(let y=0;y<b.height;y++)raw.set(part.rgba.subarray(y*b.width*4,(y+1)*b.width*4),((b.y+y)*width+b.x)*4)
 return raw
}
export function ddayWorkPart(s:DdayState){return cropPart(s.work,s.width,s.height,'dday_work','작업 중 · 남은 그림','other','center',0)}
export function ddaySemanticPlan(s:DdayState):SemanticPlan{
 // Bounding rectangles here are metadata for PSD import, NOT extraction masks.
 return semanticPlan.parse({parts:s.layers.map(p=>({id:p.id,name:p.name,role:p.role,side:p.side,parentId:null,zOrder:p.zOrder,halfOccludedBy:p.halfOccludedBy?.filter(id=>s.layers.some(v=>v.id===id)),pivot:p.pivot,points:[[p.box.x/s.width,p.box.y/s.height],[(p.box.x+p.box.width)/s.width,p.box.y/s.height],[(p.box.x+p.box.width)/s.width,(p.box.y+p.box.height)/s.height],[p.box.x/s.width,(p.box.y+p.box.height)/s.height]]}))})
}
export function ddayQa(s:DdayState){
 const work=ddayWorkPart(s)
 const result=measureDecomposition(s.original,s.width,s.height,work?[...s.layers,work]:s.layers)
 if(s.mode==='strict'&&(result.maxChannelError!==0||result.rgbaMatchRate!==1||result.silhouetteIoU!==1))throw Error('DDAY 원본 픽셀 정합 실패 · 기존 작업을 보존합니다.')
 if(s.mode==='quality'){
  const rendered=ddayComposite(s)
  for(let i=0;i<s.hole.length;i++)if(rendered[i*4+3]>s.original[i*4+3])throw Error('DDAY · 원본 실루엣 밖 알파 증가 감지')
 }
 return result
}
/** Quality edits are restricted to the reviewed ownership mask. No transform
 * is ever applied to the PSD layer or to work outside that mask. */
export function cutDday(s:DdayState,mask:Uint8Array,final=false,generated?:Uint8Array):DdayState{
 if(s.phase!=='cut'||mask.length!==s.width*s.height||final!==(s.index===s.plan.parts.length-1))throw Error('DDAY · 현재 DDAY 단계 또는 마스크 오류')
 if(generated&&generated.length!==s.work.length)throw Error('DDAY · 생성 파츠 좌표 오류')
 const work=new Uint8Array(s.work),layer=new Uint8Array(work.length),hole=new Uint8Array(mask.length),draft=s.draft.slice(),target=s.plan.parts[s.index]
 for(let i=0;i<mask.length;i++){
  if(!mask[i]||!work[i*4+3])continue
  layer.set(pixel(work,i),i*4)
  if(s.mode==='quality'&&!final&&generated?.[i*4+3]){
   const x=i%s.width,y=Math.floor(i/s.width)
   const edge=x===0||y===0||x===s.width-1||y===s.height-1||[-1,1,-s.width,s.width].some(d=>!mask[i+d])
   // A previously approved coherent draft stays intact in the interior.
   // Clean cutout RGB and graded alpha remove contaminated boundary colors.
   if(!s.draft[i]||edge)layer.set(pixel(generated,i),i*4)
   layer[i*4+3]=Math.min(work[i*4+3],generated[i*4+3])
  }
  // Hidden estimates only behind completely opaque original AND current pixels.
  // The neutral pose can never change semi-transparent source edges.
  if(work[i*4+3]===255&&s.original[i*4+3]===255&&!final)hole[i]=255
  work.fill(0,i*4,i*4+4);draft[i]=0
 }
 const part=cropPart(layer,s.width,s.height,target.id,target.name,target.role,target.side,255-s.index)
 if(!part)throw Error('DDAY · 마스크에 남은 대상 픽셀이 없습니다.')
 const hasWork=work.some((v,i)=>i%4===3&&v>0)
 if(final&&hasWork)throw Error('DDAY · 마지막 레이어는 남은 픽셀 전체여야 합니다.')
 if(!final&&!hasWork)throw Error('DDAY · 아직 뒤쪽 레이어가 남아 있습니다. 현재 파츠 전체 선택을 확인하세요.')
 const next:DdayState={...s,work,layers:[...s.layers,part],hole,draft,index:s.index+(final||!hole.some(Boolean)?1:0),phase:final?'done':hole.some(Boolean)?'fill':'cut',version:s.version+1}
 ddayQa(next);return next
}
export function fillDday(s:DdayState,generated:Uint8Array,semantic?:Uint8Array):DdayState{
 if(s.phase!=='fill'||generated.length!==s.work.length)throw Error('DDAY · 현재 DDAY 복원 단계 오류')
 if(semantic&&semantic.length!==s.hole.length)throw Error('DDAY · 의미 마스크 좌표 오류')
 const work=new Uint8Array(s.work),draft=s.draft.slice()
 for(let i=0;i<s.hole.length;i++)if(s.hole[i]){
  if(s.original[i*4+3]!==255||work[i*4+3]!==0)throw Error('DDAY · 가림 복원 마스크 무결성 오류')
  // A genuinely empty area can remain transparent. No changes outside hole.
  if(generated[i*4+3]){work.set(pixel(generated,i),i*4);if(s.mode==='quality'&&semantic?.[i])draft[i]=255}
 }else if(s.mode==='quality'&&semantic?.[i]&&work[i*4+3]&&generated[i*4+3]>=Math.min(128,work[i*4+3])){
  // Visible pixels may change only inside the explicitly reviewed next-part
  // ownership mask. Keep source alpha to prevent new exterior holes.
  work.set(generated.subarray(i*4,i*4+3),i*4);draft[i]=255
 }
 const next:DdayState={...s,work,draft,hole:new Uint8Array(s.hole.length),index:s.index+1,phase:'cut',version:s.version+1}
 ddayQa(next);return next
}
export function ddayComposite(s:DdayState,hidden:string[]=[]){const work=ddayWorkPart(s);return compositeParts(s.width,s.height,[...s.layers.filter(p=>!hidden.includes(p.id)),...(work?[work]:[])])}
export function maskFromCandidate(state:DdayState,generated:Uint8Array,threshold=128,dx=0,dy=0){
 if(generated.length!==state.work.length)throw Error('DDAY · 후보 좌표 오류')
 const mask=new Uint8Array(state.width*state.height)
 for(let y=0;y<state.height;y++)for(let x=0;x<state.width;x++){
  const sx=x-dx,sy=y-dy,i=y*state.width+x
  if(sx>=0&&sy>=0&&sx<state.width&&sy<state.height&&state.work[i*4+3]&&generated[(sy*state.width+sx)*4+3]>=threshold)mask[i]=255
 }return mask
}
export function applyMaskStrokes(mask:Uint8Array,w:number,h:number,strokes:{x:number;y:number;radius:number;add:boolean}[]){
 const out=mask.slice()
 for(const {x,y,radius,add} of strokes)for(let py=Math.max(0,Math.floor(y-radius));py<=Math.min(h-1,Math.ceil(y+radius));py++)for(let px=Math.max(0,Math.floor(x-radius));px<=Math.min(w-1,Math.ceil(x+radius));px++)if((px-x)**2+(py-y)**2<=radius**2)out[py*w+px]=add?255:0
 return out
}

/** Scoped undo while the most recent cut is awaiting its hidden fill. The
 * already approved earlier layers never change; neutral pixels remain exact. */
export function undoLatestDdayCut(s:DdayState,previous?:DdayState):DdayState{
 if(s.phase!=='fill'||!s.layers.length||s.layers.at(-1)!.id!==s.plan.parts[s.index].id)throw Error('DDAY · 가림 복원 승인 전 현재 분리만 되돌릴 수 있습니다.')
 if(s.mode==='quality'){
  if(!previous||previous.mode!==s.mode||previous.phase!=='cut'||previous.index!==s.index||previous.version!==s.version-1||previous.layers.length!==s.layers.length-1||previous.layers.some((p,i)=>p.id!==s.layers[i].id))throw Error('DDAY · 재생성 이전 PSD 사본이 필요합니다.')
  const next:DdayState={...previous,version:s.version+1};ddayQa(next);return next
 }
 const work=new Uint8Array(s.work),raw=fullPart(s.layers.at(-1)!,s.width,s.height)
 for(let i=0;i<s.width*s.height;i++)if(raw[i*4+3]){if(work[i*4+3])throw Error('DDAY · 분리 복구 픽셀 충돌');work.set(pixel(raw,i),i*4)}
 const next:DdayState={...s,work,layers:s.layers.slice(0,-1),hole:new Uint8Array(s.hole.length),phase:'cut',version:s.version+1}
 ddayQa(next);return next
}

/** Apply the next semantic cutout only to occupied canvas pixels or the exact
 * newly exposed hole. A rough plan box is a hard safety fence in quality mode,
 * not a segmentation mask. The actual alpha/brush still decides ownership. */
export function qualityOwnership(s:DdayState,mask:Uint8Array,region:Box,target:Pick<DdayTarget,'region'>,fill=false){
 if(mask.length!==s.hole.length)throw Error('DDAY · 의미 마스크 크기 오류')
 const [l,t,r,b]=target.region,w=s.width,h=s.height
 const x0=Math.max(region.x,Math.floor(l*w)),y0=Math.max(region.y,Math.floor(t*h)),x1=Math.min(region.x+region.width,Math.ceil(r*w)),y1=Math.min(region.y+region.height,Math.ceil(b*h))
 const out=new Uint8Array(mask.length)
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
  const i=y*w+x
  if(mask[i]&&(s.work[i*4+3]||fill&&s.hole[i]))out[i]=255
 }
 return out
}

/** Discard disconnected automatic mask islands that do not touch the exposed
 * hole. Explicit native-coordinate brush edits can repair a missed island. */
export function connectedReveal(mask:Uint8Array,hole:Uint8Array,w:number,h:number){
 const out=new Uint8Array(mask.length),queue=new Int32Array(mask.length);let head=0,tail=0
 const push=(i:number)=>{if(mask[i]&&!out[i]){out[i]=255;queue[tail++]=i}}
 for(let i=0;i<hole.length;i++)if(hole[i]){
  push(i)
  if(i%w)push(i-1);if(i%w<w-1)push(i+1);if(i>=w)push(i-w);if(i+w<w*h)push(i+w)
 }
 while(head<tail){
  const i=queue[head++],x=i%w,y=Math.floor(i/w)
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&x+dx>=0&&x+dx<w&&y+dy>=0&&y+dy<h)push(i+dy*w+dx)
 }
 return out
}
