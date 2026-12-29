// Native render-based seam review. Geometry/semantic checks are authoritative;
// a painted overlap can be ambiguous, so this reports visual advisories only.
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {CanvasRenderer} from '@openbone/render-canvas'
import type {OpenBoneDocument} from '@openbone/core'
import type {MotionConstraints} from '../../packages/motion-anatomy.ts'
import {createHash} from 'node:crypto'

type Point={x:number;y:number}
export type JointSeamReport={joint:string;side:string;kind:string;restGap:number;maxGap:number;time:number;samples:number;missingSamples:number;warning?:string}
export type JointSeamSkip={joint:string;side:string;kind:string;reason:'motion-seam-parent-unknown'|'motion-seam-slot-missing'|'motion-seam-slot-multiple'|'motion-seam-rest-alpha-missing'|'motion-seam-rest-gap';restGap?:number}
export type JointSeamCoverage={total:number;eligible:number;checked:number;skips:JointSeamSkip[];reason?:'motion-seam-no-motion'|'motion-seam-no-chain'}
export type JointSeamReview={reports:JointSeamReport[];coverage:JointSeamCoverage}

/** 8-neighbour distance in a small joint-local alpha crop (not a global silhouette).
 * 0 means overlapping; 1 means touching. Undefined means either mask is absent.
 * No colour comparisons: skin colour and garment details are irrelevant. */
export function alphaGap(a:Uint8ClampedArray|Uint8Array,b:Uint8ClampedArray|Uint8Array,w:number,h:number){
 if(w*h===0||a.length!==w*h*4||b.length!==a.length)return undefined
 const dist=new Int16Array(w*h).fill(-1),queue=new Int32Array(w*h)
 let head=0,tail=0
 for(let i=0;i<dist.length;i++)if(a[i*4+3]>=32){dist[i]=0;queue[tail++]=i}
 if(!tail)return undefined
 while(head<tail){
  const k=queue[head++],x=k%w,y=Math.floor(k/w)
  if(b[k*4+3]>=32)return dist[k]
  for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){
   const j=yy*w+xx;if(dist[j]<0){dist[j]=dist[k]+1;queue[tail++]=j}
  }
 }
 return undefined
}

/** Only known direct anatomical chain seams. Compare setup-pose contact against
 * posed actual alpha in a local window around the child's bone, accounting for
 * source projection and already-disconnected art; no false inference of skin. */
export async function reviewJointSeams(d:OpenBoneDocument,pngs:ReadonlyMap<string,Buffer>,clipId:string,times:number[],constraints:MotionConstraints,active=true):Promise<JointSeamReview>{
 const clip=d.animations.find(a=>a.id===clipId)
 const total=constraints.chains.length*3,coverage:JointSeamCoverage={total,eligible:0,checked:0,skips:[]}
 if(!clip||!active||!total)return {reports:[],coverage:{...coverage,reason:total?'motion-seam-no-motion':'motion-seam-no-chain'}}
 const roles=new Map(constraints.bones.map(b=>[b.bone,b.role]))
 const candidates=constraints.chains.flatMap(c=>{
  const parent=d.skeleton.bones.find(b=>b.id===c.upper)?.parent
  const role=parent?roles.get(parent):undefined
  const verified=!!parent&&(c.kind==='arm'?['torso','chest','neck'].includes(role??''):['hips','torso'].includes(role??''))
  return [{parent:verified?parent!:null,child:c.upper,kind:c.kind,side:c.side,joint:c.kind==='arm'?'어깨':'골반'},
   {parent:c.upper,child:c.middle,kind:c.kind,side:c.side,joint:c.kind==='arm'?'팔꿈치':'무릎'},
   {parent:c.middle,child:c.end,kind:c.kind,side:c.side,joint:c.kind==='arm'?'손목':'발목'}]
 })
 const pairs=candidates.flatMap(q=>{
  if(!q.parent){coverage.skips.push({joint:q.joint,side:q.side,kind:q.kind,reason:'motion-seam-parent-unknown'});return []}
  const a=d.skeleton.slots.filter(s=>s.bone===q.parent),b=d.skeleton.slots.filter(s=>s.bone===q.child)
  if(a.length!==1||b.length!==1){coverage.skips.push({joint:q.joint,side:q.side,kind:q.kind,reason:!a.length||!b.length?'motion-seam-slot-missing':'motion-seam-slot-multiple'});return []}
  return [{...q,parent:q.parent,slotA:a[0].id,slotB:b[0].id}]
 })
 coverage.eligible=pairs.length
 if(!pairs.length)return {reports:[],coverage}
 const zoom=Math.min(1,384/Math.max(d.width,d.height)),w=Math.max(1,Math.round(d.width*zoom)),h=Math.max(1,Math.round(d.height*zoom))
 const canvas=createCanvas(w,h),ctx=canvas.getContext('2d')
 const images=new Map(await Promise.all(d.images.map(async a=>{const b=pngs.get(a.src);if(!b||createHash('sha256').update(b).digest('hex')+'.png'!==a.src)throw Error('관절 렌더 이미지 해시 오류');return [a.id,await loadImage(b)] as const})))
 const renderer=new CanvasRenderer(ctx as unknown as CanvasRenderingContext2D,id=>images.get(id) as any)
 const instance=new OpenBoneInstance(d),bones=new Map(instance.skeleton.bones.map(b=>[b.data.id,b]))
 const point=(id:string):Point=>{const b=bones.get(id)!;return {x:(b.worldX+d.originX)*zoom,y:(d.originY-b.worldY)*zoom}}
 function gap(q:typeof pairs[number]){
  const p=point(q.child),u=point(q.parent)
  // Joint-local ROI proportional to projected parent segment, limited for speed.
  const r=Math.max(4,Math.min(28,Math.ceil(Math.hypot(p.x-u.x,p.y-u.y)*.38)))
  const x=Math.max(0,Math.floor(p.x-r)),y=Math.max(0,Math.floor(p.y-r)),cw=Math.min(w,Math.ceil(p.x+r))-x,ch=Math.min(h,Math.ceil(p.y+r))-y
  if(cw<=0||ch<=0)return undefined
  const render=(id:string)=>{renderer.render(instance.skeleton,{view:{x:0,y:0,zoom},background:null,slotAlpha:s=>s===id?1:0});return ctx.getImageData(x,y,cw,ch).data}
  return alphaGap(render(q.slotA),render(q.slotB),cw,ch)
 }
 const setup={...clip,timelines:[]}
 const results:JointSeamReport[]=[]
 try{
  seekAnimation(instance.skeleton,setup,0)
  const base=pairs.map(gap)
  for(let i=0;i<pairs.length;i++){
   const q=pairs[i],g=base[i]
   if(g===undefined||g>3){coverage.skips.push({joint:q.joint,side:q.side,kind:q.kind,reason:g===undefined?'motion-seam-rest-alpha-missing':'motion-seam-rest-gap',restGap:g});continue}
   results.push({joint:q.joint,side:q.side,kind:q.kind,restGap:g,maxGap:g,time:0,samples:0,missingSamples:0})
  }
  const selected=pairs.map((q,i)=>({q,i})).filter(({i})=>base[i]!==undefined&&base[i]!<=3)
  for(const time of times){
   seekAnimation(instance.skeleton,clip,time)
   for(let j=0;j<selected.length;j++){
    const {q}=selected[j],g=gap(q),result=results[j]
    if(g===undefined){
     result.missingSamples++
     // Joint left the canvas or one part has no local alpha. A newly invisible
     // seam is noteworthy, but not hard anatomy since intentional swaps exist.
     if(!result.warning){result.warning=(q.side==='left'?'화면 왼쪽':q.side==='right'?'화면 오른쪽':'방향 미확정')+' '+q.joint+' '+time.toFixed(2)+'초: 연결부에서 한 파츠의 알파 확인 불가';result.time=time}
     continue
    }
    result.samples++
    if(g>result.maxGap){result.maxGap=g;result.time=time}
   }
  }
  for(const r of results)if(r.maxGap>Math.max(3,r.restGap+2))r.warning=(r.side==='left'?'화면 왼쪽':r.side==='right'?'화면 오른쪽':'방향 미확정')+' '+r.joint+' '+r.time.toFixed(2)+'초: 원본 연결부보다 파츠 간격 증가 ('+r.restGap+'→'+r.maxGap+' 검수 px)'
  coverage.checked=results.filter(r=>r.samples>0).length
  return {reports:results,coverage}
 }finally{instance.dispose()}
}
