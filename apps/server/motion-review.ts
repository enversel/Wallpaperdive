import sharp from 'sharp'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {HalfOcclusionCanvasRenderer} from '../../packages/half-occlusion-renderer.ts'
import type {OpenBoneDocument} from '@openbone/core'
import {validateRigDocument} from '../../packages/openbone-contract.ts'
import {createHash} from 'node:crypto'
import {motionAnatomy,type IKReport,type MotionExtras} from '../../packages/motion-plan.ts'
import type {MotionConstraints} from '../../packages/motion-anatomy.ts'
import type {FacialIntentQA} from '../../packages/facial-intent.ts'
import type {MotionIntentQA} from '../../packages/motion-intent.ts'
import type {JointSeamReport,JointSeamCoverage} from './motion-joint-review.ts'

import type {SoftQA} from './puppet-motion.ts'
export type MotionQA={soft?:SoftQA;times:number[];warnings:string[];maxChange:number;seam:number;ik:IKReport[];anatomy?:{warnings:string[];samples:number};intent?:MotionIntentQA;face?:FacialIntentQA;jointSeams?:JointSeamReport[];jointCoverage?:JointSeamCoverage;meshFolds?:{slot:string;time:number;flips:number}[];visual?:{status:'pass'|'warn'|'unavailable';findings:string[]}}
/** Same official native renderer as the live wallpaper. Seek exact times without loop wrapping. */
async function frames(d:OpenBoneDocument,pngs:ReadonlyMap<string,Buffer>,clipId:string,times:number[],size=384){
 const checked=validateRigDocument(d,[...pngs.keys()]),clip=checked.animations.find(a=>a.id===clipId)
 if(!clip)throw Error('렌더 검수 클립 누락')
 const images=new Map(await Promise.all(checked.images.map(async a=>{const b=pngs.get(a.src);if(!b||createHash('sha256').update(b).digest('hex')+'.png'!==a.src)throw Error('모션 이미지 해시 오류');return [a.id,await loadImage(b)] as const})))
 const zoom=Math.min(1,size/Math.max(d.width,d.height)),w=Math.max(1,Math.round(d.width*zoom)),h=Math.max(1,Math.round(d.height*zoom))
 const canvas=createCanvas(w,h),instance=new OpenBoneInstance(checked),renderer=new HalfOcclusionCanvasRenderer(canvas.getContext('2d') as unknown as CanvasRenderingContext2D,id=>images.get(id) as any,()=>createCanvas(1,1).getContext('2d') as unknown as CanvasRenderingContext2D)
 try{
  const out:Buffer[]=[]
  for(const time of times){seekAnimation(instance.skeleton,clip,time);renderer.render(instance.skeleton,{view:{x:0,y:0,zoom},background:null});out.push(canvas.toBuffer('image/png'))}
  return {imgs:out,w,h}
 }finally{renderer.dispose();instance.dispose()}
}

/** One optional initial visual reference: same setup pose as the numeric
 * rest-coordinate context, annotated with only verified joint chains.
 * This never generates an image and is sent only with explicit vision consent. */
export async function renderMotionReference(d:OpenBoneDocument,pngs:ReadonlyMap<string,Buffer>,clipId:string,constraints:MotionConstraints){
 const setup=structuredClone(d),clip=setup.animations.find(a=>a.id===clipId)
 if(!clip)throw Error('모션 참조 클립 없음')
 clip.timelines=[]
 const f=await frames(setup,pngs,clipId,[0],768)
 const canvas=createCanvas(Math.max(260,f.w),f.h+36),ctx=canvas.getContext('2d')
 ctx.fillStyle='#242a35';ctx.fillRect(0,0,canvas.width,canvas.height)
 const left=(canvas.width-f.w)/2,zoom=f.w/d.width
 ctx.drawImage(await loadImage(f.imgs[0]),left,36)
 ctx.font='12px sans-serif';ctx.fillStyle='white'
 ctx.fillText('Setup pose · SCREEN left/right · artboard y-down',6,15)
 ctx.fillText('Cyan L   Orange R   Yellow unknown',6,30)
 const points=new Map(motionAnatomy(setup).map(b=>[b.id,b.artboard]))
 const p=(id:string)=>{const v=points.get(id)!;return [left+v[0]*zoom,36+v[1]*zoom] as const}
 for(const c of constraints.chains){
  const color=c.side==='left'?'#43e4ff':c.side==='right'?'#ffab4c':'#efdd63'
  const a=p(c.upper),b=p(c.middle),e=p(c.end)
  ctx.strokeStyle='#101820';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.lineTo(...e);ctx.stroke()
  ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.lineTo(...e);ctx.stroke()
  for(const [i,v] of [a,b,e].entries()){ctx.beginPath();ctx.arc(v[0],v[1],3,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#101820';ctx.lineWidth=1;ctx.stroke();ctx.fillStyle=color;ctx.font='bold 11px sans-serif';const name=(c.side==='left'?'L':c.side==='right'?'R':'?')+' '+(c.kind==='arm'?['shoulder','elbow','wrist']:['hip','knee','ankle'])[i];ctx.strokeStyle='#101820';ctx.lineWidth=3;ctx.strokeText(name,v[0]+5,v[1]-5);ctx.fillText(name,v[0]+5,v[1]-5)}
 }
 return canvas.toBuffer('image/png')
}

/** Identify new partial triangle sign reversals against the same setup mesh.
 * Entire uniform mirror, zero-area rest triangles, and alternate attachments
 * are not classified as local folds. A fold is an advisory (artwork may differ). */
export function inspectMeshFolds(d:OpenBoneDocument,clipId:string){
 const clip=d.animations.find(a=>a.id===clipId)
 if(!clip)return []
 const inst=new OpenBoneInstance(d),base=new Map<string,number[]>(),reports=new Map<string,{slot:string;time:number;flips:number}>()
 function signs(v:Float32Array,indices:Uint16Array){
  const values:number[]=[]
  for(let i=0;i<indices.length;i+=3){const a=indices[i]*2,b=indices[i+1]*2,c=indices[i+2]*2;const area=(v[b]-v[a])*(v[c+1]-v[a+1])-(v[b+1]-v[a+1])*(v[c]-v[a]);values.push(Math.abs(area)<1e-4?0:Math.sign(area))}
  return values
 }
 try{
  seekAnimation(inst.skeleton,{...clip,timelines:[]},0)
  for(const item of inst.skeleton.drawList())if(item.attachment.type==='mesh')base.set(item.slot.data.id+'|'+item.attachment.name,signs(item.vertices,item.indices))
  if(!base.size)return []
  const count=Math.max(1,Math.ceil(clip.duration*30)),times=[...new Set([...Array.from({length:count+1},(_,i)=>clip.duration*i/count),...clip.timelines.filter(t=>t.target==='deform').flatMap(t=>t.keys.flatMap((k,i)=>i?[k.time,(t.keys[i-1].time+k.time)/2]:[k.time]))])].sort((a,b)=>a-b)
  for(const time of times){seekAnimation(inst.skeleton,clip,time)
   for(const item of inst.skeleton.drawList())if(item.attachment.type==='mesh'){
    const a=base.get(item.slot.data.id+'|'+item.attachment.name);if(!a)continue
    const b=signs(item.vertices,item.indices);if(a.length!==b.length)continue
    let flips=0,matched=0
    for(let j=0;j<a.length;j++)if(a[j]&&b[j]){if(a[j]!==b[j])flips++;else matched++}
    if(flips&&matched&&flips>(reports.get(item.slot.data.id)?.flips??0))reports.set(item.slot.data.id,{slot:item.slot.data.id,time,flips})
   }
  }
  return [...reports.values()]
 }finally{inst.dispose()}
}
function delta(a:Buffer,b:Buffer){
 let diff=0,union=0
 for(let i=0;i<a.length;i+=4){const x=a[i+3]/255,y=b[i+3]/255;if(Math.max(x,y)<.02)continue;union++
  diff+=Math.abs(a[i+3]-b[i+3]);for(let c=0;c<3;c++)diff+=Math.abs(a[i+c]*x-b[i+c]*y)}
 return diff/Math.max(1,union*4*255)
}
function alpha(raw:Buffer,w:number,h:number){let visible=0,edge=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){if(raw[(y*w+x)*4+3]<16)continue;visible++;if(x===0||y===0||x===w-1||y===h-1)edge++}return {visible,edge}}
async function contactSheet(fr:{imgs:Buffer[];w:number;h:number},times:number[]){
 const columns=3,cellW=Math.max(180,fr.w),cellH=fr.h+22,rows=Math.ceil(times.length/columns)
 const canvas=createCanvas(columns*cellW,rows*cellH),ctx=canvas.getContext('2d')
 ctx.fillStyle='#242a35';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='12px sans-serif';ctx.fillStyle='white'
 for(let i=0;i<fr.imgs.length;i++){const x=i%columns*cellW,y=Math.floor(i/columns)*cellH;ctx.fillText(times[i].toFixed(3)+' s',x+6,y+15);ctx.drawImage(await loadImage(fr.imgs[i]),x+(cellW-fr.w)/2,y+22)}
 return canvas.toBuffer('image/png')
}
export async function inspectMotion(before:OpenBoneDocument,after:OpenBoneDocument,pngs:ReadonlyMap<string,Buffer>,clipId:string,extras:MotionExtras,ik:IKReport[],controlTimes:number[]=[]){
 const clip=after.animations.find(a=>a.id===clipId)!,duration=clip.duration
 // Include evenly spaced motion and the most informative plan phases or discrete switches.
 const uniform=Array.from({length:9},(_,i)=>duration*i/8)
 const important=[...controlTimes,...extras.phases.map(p=>p.time),...extras.swaps.flatMap(s=>s.keys.map(k=>k.time)),...extras.drawOrder.map(k=>k.time)]
 const extra=[...new Set(important.filter(x=>x>0&&x<duration&&!uniform.some(t=>Math.abs(t-x)<.01)))].slice(0,controlTimes.length?10:6)
 const times=[...uniform,...extra].sort((a,b)=>a-b)
 const [a,b]=await Promise.all([frames(before,pngs,clipId,times),frames(after,pngs,clipId,times)])
 const raws=await Promise.all(b.imgs.map(p=>sharp(p).ensureAlpha().raw().toBuffer()))
 const prior=await Promise.all(a.imgs.map(p=>sharp(p).ensureAlpha().raw().toBuffer()))
 const changes=raws.map((r,i)=>delta(prior[i],r)),maxChange=Math.max(...changes),seam=delta(raws[0],raws.at(-1)!),warnings:string[]=[]
 const loop=after.stateMachines.some(m=>m.layers.some(l=>l.states.some(s=>s.animation===clipId&&s.loop)))
 const steps=raws.slice(1).map((x,i)=>delta(raws[i],x)),mean=steps.reduce((a,b)=>a+b,0)/Math.max(1,steps.length)
 if(loop&&seam>.004)warnings.push('루프 끝과 시작의 실제 렌더가 일치하지 않습니다.')
 if(!loop){
  const setup=structuredClone(after);setup.animations.find(a=>a.id===clipId)!.timelines=[]
  const neutral=await frames(setup,pngs,clipId,[0])
  const rest=await sharp(neutral.imgs[0]).ensureAlpha().raw().toBuffer()
  if(seam>.02||delta(rest,raws[0])>.02||delta(rest,raws.at(-1)!)>.02)warnings.push('단발 모션의 시작/끝이 기본 자세와 다릅니다. 복귀 전이를 확인하세요.')
 }
 if(maxChange<.0005)warnings.push('기존 모션과 시각적으로 거의 동일합니다.')
 for(let i=0;i<raws.length;i++){const now=alpha(raws[i],b.w,b.h),old=alpha(prior[i],a.w,a.h);if(!now.visible)throw Error('모션 렌더 결과가 비어 있습니다.');if(now.edge>old.edge+Math.max(3,Math.round(now.visible*.002)))warnings.push(times[i].toFixed(2)+'초: 기존보다 캔버스 경계에서 잘릴 가능성이 있습니다.')}
 if(mean>0&&Math.max(...steps)>Math.max(.10,mean*4))warnings.push('샘플 사이의 큰 시각적 변화: 급격한 동작 또는 가림 전환을 확인하세요.')
 for(const r of ik){if(r.clamped)warnings.push(r.end+': '+r.clamped+'개 목표가 관절 도달 범위를 벗어났습니다.');if(r.maxError>Math.max(2,Math.max(after.width,after.height)*.002))warnings.push(r.end+': 최대 IK 목표 오차 '+r.maxError.toFixed(2)+'px');if(r.maxPlantError>1)warnings.push(r.end+': 접지 오차 '+r.maxPlantError.toFixed(2)+'px');if(r.maxPlantAngleError>1)warnings.push(r.end+': 접지 말단 회전 오차 '+r.maxPlantAngleError.toFixed(2)+'°')}
 const qa:MotionQA={times,warnings,maxChange,seam,ik}
 const [beforeSheet,afterSheet]=await Promise.all([contactSheet(a,times),contactSheet(b,times)])
 const index=changes.indexOf(maxChange)
 return {qa,beforeSheet,afterSheet,time:times[index],original:a.imgs[index],preview:b.imgs[index]}
}

/** Native close-up proof at the actual eye-open transition times. The same
 * renderer and fixed source artboard is used for both rows. No ImageGen, no
 * extra provider call, and no project modifications. */
export async function renderEyeCloseup(before:OpenBoneDocument,after:OpenBoneDocument,pngs:ReadonlyMap<string,Buffer>,clipId:string,groups:readonly {geometry:{origin:[number,number];axis:[number,number];parentScale:number;polygon:number[]}}[],keys:readonly {time:number;openness:number}[]){
 if(!groups.length||keys.length<2)return undefined
 const closed=keys.reduce((best,k,i)=>k.openness<keys[best].openness?i:best,0),current=keys[closed],prior=keys[Math.max(0,closed-1)],next=keys[Math.min(keys.length-1,closed+1)]
 const times=[...new Set([keys[0].time,prior.openness>0&&prior.openness<1?prior.time:(prior.time+current.time)/2,current.time,next.openness>0&&next.openness<1?next.time:(current.time+next.time)/2,keys.at(-1)!.time])].sort((a,b)=>a-b)
 const [a,b]=await Promise.all([frames(before,pngs,clipId,times,1024),frames(after,pngs,clipId,times,1024)])
 const points=groups.flatMap(({geometry:g})=>Array.from({length:g.polygon.length/2},(_,i)=>{const x=g.polygon[i*2]*g.parentScale,y=g.polygon[i*2+1]*g.parentScale;return [after.originX+g.origin[0]+g.axis[0]*x-g.axis[1]*y,after.originY-g.origin[1]-g.axis[1]*x-g.axis[0]*y]}))
 const zoom=a.w/after.width,l=Math.min(...points.map(p=>p[0]))*zoom,r=Math.max(...points.map(p=>p[0]))*zoom,t=Math.min(...points.map(p=>p[1]))*zoom,bottom=Math.max(...points.map(p=>p[1]))*zoom,pad=Math.max(6,Math.max(r-l,bottom-t)*.20)
 const x=Math.max(0,Math.floor(l-pad)),y=Math.max(0,Math.floor(t-pad)),w=Math.min(a.w-x,Math.ceil(r+pad)-x),h=Math.min(a.h-y,Math.ceil(bottom+pad)-y)
 if(w<2||h<2)return undefined
 const scale=Math.min(3,240/w,160/h),cw=Math.max(64,Math.ceil(w*scale)),ch=Math.max(32,Math.ceil(h*scale)),header=22,canvas=createCanvas(cw*times.length,(ch+header)*2),ctx=canvas.getContext('2d')
 ctx.fillStyle='#242a35';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='12px sans-serif';ctx.fillStyle='white'
 for(const [row,f] of [a,b].entries())for(let i=0;i<times.length;i++){const ox=i*cw,oy=row*(ch+header);ctx.fillText((row?'New ':'Old ')+times[i].toFixed(3)+' s',ox+3,oy+15);ctx.drawImage(await loadImage(f.imgs[i]),x,y,w,h,ox+(cw-w*scale)/2,oy+header+(ch-h*scale)/2,w*scale,h*scale)}
 return canvas.toBuffer('image/png')
}
