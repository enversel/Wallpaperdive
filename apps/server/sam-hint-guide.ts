import sharp from 'sharp'
import type {Asset} from '../../packages/schema.ts'
import type {SemanticPlan} from '../../packages/decomposition.ts'
import {MAX_SOURCE_PIXELS} from '../../packages/decomposition.ts'
import {anchorPartColor} from '../../packages/anchored.ts'
/** The temporary guide represents requested hints, never predicted pixels.
 * All SVG content is host-owned or validated numeric coordinates, no labels
 * or external references from the model. The source PNG is not modified. */
export async function samHintGuide(source:Asset,original:Buffer,plan:SemanticPlan){
 const w=source.width,h=source.height
 if(w*h>MAX_SOURCE_PIXELS)throw Error('SAM 원본 크기 제한')
 const line=Math.max(1,Math.max(w,h)/720),r=line*2
 const ring=(points:number[][])=>points.map(([x,y])=>`${x*w},${y*h}`).join(' ')
 const shapes=plan.parts.map((p,i)=>{
  const rgb=anchorPartColor(i+1).join(',')
  const rings=[p.points,...(p.holes??[])].map(points=>`<polygon points="${ring(points)}" fill="none" stroke="rgb(${rgb})" stroke-width="${line}"/>`).join('')
  const marks=(p.samPoints??[]).map(([x,y,label])=>`<circle cx="${x*w}" cy="${y*h}" r="${r}" fill="${label?'#00ff8a':'#ff314b'}" stroke="#151515" stroke-width="${line/2}"/>`).join('')
  return rings+marks
 }).join('')
 const overlay=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${shapes}</svg>`)
 const base=await sharp(original,{limitInputPixels:MAX_SOURCE_PIXELS}).autoOrient().ensureAlpha().png().toBuffer()
 const guide=await sharp(base).composite([{input:overlay}]).png().toBuffer()
 return {guide,legend:plan.parts.map((p,i)=>({id:p.id,name:p.name,rgb:anchorPartColor(i+1)}))}
}
