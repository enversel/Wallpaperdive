import {z} from 'zod'
import {connectedReveal,fillDday,type DdayState,type DdayTarget} from './dday.ts'
import type {Box} from './decomposition.ts'

export const samHint=z.tuple([z.number().min(0).max(1),z.number().min(0).max(1),z.union([z.literal(0),z.literal(1)])])
export const samdayConfig=z.strictObject({engine:z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),budget:z.int().min(1).max(63),redrawVisible:z.boolean().default(true)})
export type SamdayConfig=z.infer<typeof samdayConfig>
export type SamdayMaskReport={score:number;pixels:number;closed:number;outside:number;positive:number;positiveHits:number;negativeHits:number;warnings:string[]}
export const bounds=(region:DdayTarget['region'],w:number,h:number):Box=>({x:Math.floor(region[0]*w),y:Math.floor(region[1]*h),width:Math.max(1,Math.ceil(region[2]*w)-Math.floor(region[0]*w)),height:Math.max(1,Math.ceil(region[3]*h)-Math.floor(region[1]*h))})
const inBox=(b:Box,x:number,y:number)=>x>=b.x&&y>=b.y&&x<b.x+b.width&&y<b.y+b.height
/** Native-coordinate binary SAM selection, never derived from RGB disagreement.
 * Only tiny enclosed occupied holes are filled, never true transparency,
 * negative prompt positions or another visible part's positive anchors. */
export function auditSamMask(raw:Uint8Array,rgba:Uint8Array,w:number,h:number,b:Box,points:z.infer<typeof samHint>[],protect:z.infer<typeof samHint>[],score:number){
 if(raw.length!==w*h||rgba.length!==raw.length*4)throw Error('SAMDAY mask frame')
 const mask=new Uint8Array(raw.length),warnings:string[]=[];let outside=0,pixels=0,closed=0
 for(let i=0;i<raw.length;i++)if(raw[i]&&rgba[i*4+3]){
  if(!inBox(b,i%w,Math.floor(i/w))){outside++;continue}
  mask[i]=255;pixels++
 }
 const ix=(p:z.infer<typeof samHint>)=>Math.min(h-1,Math.floor(p[1]*h))*w+Math.min(w-1,Math.floor(p[0]*w))
 const protectedPixels=new Set([...points.filter(p=>p[2]===0),...protect.filter(p=>p[2]===1)].map(ix))
 const blocked=(i:number)=>{for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(protectedPixels.has(i+dy*w+dx))return true;return false}
 const bw=b.width,bh=b.height,seen=new Uint8Array(bw*bh),queue=new Int32Array(bw*bh)
 const cap=Math.min(256,Math.max(4,Math.floor(pixels*.012)))
 for(let k=0;k<seen.length;k++){
  const i=(b.y+Math.floor(k/bw))*w+b.x+k%bw
  if(seen[k]||mask[i])continue
  let head=0,tail=1,enclosed=true;seen[k]=1;queue[0]=k
  while(head<tail){const q=queue[head++],x=q%bw,y=Math.floor(q/bw),j=(b.y+y)*w+b.x+x
   if(!x||x===bw-1||!y||y===bh-1||!rgba[j*4+3]||blocked(j))enclosed=false
   for(const d of [-1,1,-bw,bw]){const z=q+d;if(z<0||z>=seen.length||d===-1&&!x||d===1&&x===bw-1||seen[z])continue
    const g=(b.y+Math.floor(z/bw))*w+b.x+z%bw;if(mask[g])continue;seen[z]=1;queue[tail++]=z}
  }
  if(enclosed&&tail<=cap)for(let j=0;j<tail;j++){const z=queue[j];mask[(b.y+Math.floor(z/bw))*w+b.x+z%bw]=255;closed++;pixels++}
 }
 const pos=points.filter(p=>p[2]===1),positiveHits=pos.filter(p=>mask[ix(p)]).length,negativeHits=points.filter(p=>p[2]===0&&mask[ix(p)]).length
 if(score<.75)warnings.push('SAM 신뢰도 낮음')
 if(!pixels)warnings.push('선택 파츠 누락')
 if(outside>Math.max(8,pixels*.05))warnings.push('계획 위치 밖 SAM 픽셀')
 if(!pos.length||positiveHits<pos.length)warnings.push('양성 위치 기준 불충분')
 if(negativeHits)warnings.push('제외 위치 포함')
 if(protect.some(p=>p[2]===1&&mask[ix(p)]))warnings.push('다른 파츠의 보이는 기준점 침범')
 return {mask,report:{score,pixels,closed,outside,positive:pos.length,positiveHits,negativeHits,warnings} satisfies SamdayMaskReport}
}

/** The only automatic skip is a plan explicitly declaring no restoration,
 * corroborated by absence of intersection with any later part's full box. */
export function canSkipSamdayFill(s:DdayState){
 if(s.phase!=='fill')return false
 const part=s.plan.parts[s.index]
 if(part.needsRestore!==false||part.revealTarget)return false
 const future=s.plan.parts.slice(s.index+1).map(p=>bounds(p.region,s.width,s.height))
 for(let i=0;i<s.hole.length;i++)if(s.hole[i]&&future.some(b=>inBox(b,i%s.width,Math.floor(i/s.width))))return false
 return true
}
/** A saved restored surface is only meaningful SAM alpha. A transparent or
 * adjacent-object pixel in the generation cannot overwrite a hidden hole.
 * Preserve native visible alpha; only opted-in semantic RGB can change. */
export function samdayFill(s:DdayState,generated:Uint8Array,mask:Uint8Array,redrawVisible:boolean){
 if(mask.length!==s.hole.length||generated.length!==s.work.length)throw Error('SAMDAY restore frame')
 const aligned=generated.slice(),semantic=connectedReveal(mask,s.hole,s.width,s.height)
 for(let i=0;i<semantic.length;i++)if(s.hole[i]&&!semantic[i])aligned.fill(0,4*i,4*i+4)
 return fillDday(s,aligned,redrawVisible?semantic:undefined)
}
export function samdayPivotCoverage(s:DdayState,mask:Uint8Array){
 let revealed=0,expected=0
 const t=s.plan.parts[s.index].revealTarget??s.plan.parts[s.index+1]
 const b=t?bounds(t.region,s.width,s.height):undefined
 for(let i=0;i<s.hole.length;i++)if(s.hole[i]&&b&&inBox(b,i%s.width,Math.floor(i/s.width))){expected++;if(mask[i])revealed++}
 return {expected,revealed}
}

/** Detect repeated neutral alternating checker cells in generated hidden paint.
 * A genuine grayscale accessory can intentionally look like this, so it is
 * always a review warning, never a destructive chroma-key. */
export function checkerboardRisk(rgba:Uint8Array,mask:Uint8Array,hole:Uint8Array,w:number,h:number,b:Box){
 const sample=(x:number,y:number)=>{if(x<0||y<0||x>=w||y>=h)return -1;const i=y*w+x,q=i*4;if(!mask[i]||!hole[i]||rgba[q+3]<240)return -1;const r=rgba[q],g=rgba[q+1],bl=rgba[q+2];return Math.max(r,g,bl)-Math.min(r,g,bl)<=3?r:-1}
 for(const cell of [3,4,6,8,12,16,24,32]){
  let matches=0
  for(let y=b.y;y+2*cell<b.y+b.height;y+=Math.max(1,cell))for(let x=b.x;x+2*cell<b.x+b.width;x+=Math.max(1,cell)){
   const a=sample(x,y),c=sample(x+cell,y),d=sample(x,y+cell),e=sample(x+cell,y+cell)
   if(Math.min(a,c,d,e)<0||Math.abs(a-c)<18||Math.abs(a-e)>3||Math.abs(c-d)>3)continue
   const a2=sample(x+2*cell,y),c2=sample(x,y+2*cell)
   if(a2>=0&&c2>=0&&Math.abs(a-a2)<=3&&Math.abs(a-c2)<=3&&++matches>=6)return true
  }
 }
 return false
}
