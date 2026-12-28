import sharp from 'sharp'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {CanvasRenderer} from '@openbone/render-canvas'
import type {OpenBoneDocument} from '@openbone/core'
import {validateRigDocument} from '../../packages/openbone-contract.ts'
import {createHash} from 'node:crypto'
import type {IKReport,MotionExtras} from '../../packages/motion-plan.ts'

export type MotionQA={times:number[];warnings:string[];maxChange:number;seam:number;ik:IKReport[];visual?:{status:'pass'|'warn'|'unavailable';findings:string[]}}
/** Same official native renderer as the live wallpaper. Seek exact times without loop wrapping. */
async function frames(d:OpenBoneDocument,pngs:ReadonlyMap<string,Buffer>,clipId:string,times:number[],size=384){
 const checked=validateRigDocument(d,[...pngs.keys()]),clip=checked.animations.find(a=>a.id===clipId)
 if(!clip)throw Error('렌더 검수 클립 누락')
 const images=new Map(await Promise.all(checked.images.map(async a=>{const b=pngs.get(a.src);if(!b||createHash('sha256').update(b).digest('hex')+'.png'!==a.src)throw Error('모션 이미지 해시 오류');return [a.id,await loadImage(b)] as const})))
 const zoom=Math.min(1,size/Math.max(d.width,d.height)),w=Math.max(1,Math.round(d.width*zoom)),h=Math.max(1,Math.round(d.height*zoom))
 const canvas=createCanvas(w,h),instance=new OpenBoneInstance(checked),renderer=new CanvasRenderer(canvas.getContext('2d') as unknown as CanvasRenderingContext2D,id=>images.get(id) as any)
 try{
  const out:Buffer[]=[]
  for(const time of times){seekAnimation(instance.skeleton,clip,time);renderer.render(instance.skeleton,{view:{x:0,y:0,zoom},background:null});out.push(canvas.toBuffer('image/png'))}
  return {imgs:out,w,h}
 }finally{instance.dispose()}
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
export async function inspectMotion(before:OpenBoneDocument,after:OpenBoneDocument,pngs:ReadonlyMap<string,Buffer>,clipId:string,extras:MotionExtras,ik:IKReport[]){
 const clip=after.animations.find(a=>a.id===clipId)!,duration=clip.duration
 // Include evenly spaced motion and the most informative plan phases or discrete switches.
 const uniform=Array.from({length:9},(_,i)=>duration*i/8)
 const switches=[...extras.swaps.flatMap(s=>s.keys.map(k=>k.time)),...extras.drawOrder.map(k=>k.time)]
 const important=[...switches.flatMap(t=>[t,t-1/30]),...extras.phases.map(p=>p.time),...extras.ik.flatMap(c=>c.targets.map(t=>t.time))]
 const extra=[...new Set(important.filter(x=>x>0&&x<duration&&!uniform.some(t=>Math.abs(t-x)<.01)))].slice(0,6)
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
