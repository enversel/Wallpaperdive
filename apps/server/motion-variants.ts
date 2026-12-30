import sharp from 'sharp'
import {createHash,randomUUID} from 'node:crypto'
import type {OpenBoneDocument} from '@openbone/core'
import type {Asset,Project,BoneRig} from '../../packages/schema.ts'
import {motionAnatomy,type MotionExtras} from '../../packages/motion-plan.ts'
import {foregroundFrame} from '../../packages/dday-foreground.ts'
import type {Box} from '../../packages/decomposition.ts'
import {RIG_MAX_IMAGES} from '../../packages/rig-limits.ts'
import {validateRigDocument} from '../../packages/openbone-contract.ts'
import {inspect,store,check,Problem} from './storage.ts'
import {produceImage} from './providers.ts'
import type {ImageProviderId} from './other-providers.ts'
import {renderRigPreview,coversAlpha} from './openbone.ts'
export type MotionImageOptions={provider:ImageProviderId;model:string;effort:string}
function slotBase(d:OpenBoneDocument,slotId:string){
 const slot=d.skeleton.slots.find(s=>s.id===slotId),atts=d.skeleton.skins[0].attachments[slotId],base=slot?.attachment?atts?.[slot.attachment]:undefined
 if(!slot||!base||(base.type!=='region'&&base.type!=='mesh'))throw new Problem('ImageGen 교체 대상 슬롯이 없습니다.')
 const img=d.images.find(i=>i.id===base.image)
 if(!img)throw new Problem('ImageGen 교체 대상 원본이 없습니다.')
 return {slot,atts,base,img}
}
/** Variants clone the exact approved geometry. A new texture cannot change anchors, UVs or transform. */
export function addMotionVariant(document:OpenBoneDocument,slotId:string,name:string,asset:Pick<Asset,'id'|'width'|'height'>){
 const d=structuredClone(document),{atts,base,img}=slotBase(d,slotId)
 if(!/^[A-Za-z0-9_-]{1,80}$/.test(name)||['__proto__','constructor','prototype'].includes(name)||Object.hasOwn(atts,name)||Object.keys(atts).length>=5||asset.width!==img.width||asset.height!==img.height)throw new Problem('교체 파츠 이름·개수·원본 크기를 확인하세요.')
 let image=d.images.find(i=>i.src===asset.id&&i.width===asset.width&&i.height===asset.height)
 if(!image){if(d.images.length>=RIG_MAX_IMAGES)throw new Problem('모션 이미지 한도 초과');image={id:'wd_variant_'+asset.id.slice(0,24),name:'motion '+name,src:asset.id,width:asset.width,height:asset.height};d.images.push(image)}
 atts[name]={...structuredClone(base),name,image:image.id}
 return validateRigDocument(d,[...new Set(d.images.map(i=>i.src))])
}
export async function decodeVariant(output:Buffer,width:number,height:number){
 const f=foregroundFrame(width,height,1024,48),meta=await sharp(output,{limitInputPixels:12_000_000}).metadata()
 if(meta.format!=='png'||!meta.hasAlpha||!meta.width||meta.width!==meta.height||meta.width<512||(meta.pages??1)!==1)throw new Problem('ImageGen 모션 파츠는 정사각형 실제 투명 PNG여야 합니다.')
 const raw=await sharp(output,{limitInputPixels:12_000_000}).ensureAlpha().resize(1024,1024,{fit:'fill',kernel:'linear'}).raw().toBuffer()
 let visible=0,outside=0,empty=0,l=1024,r=-1,t=1024,b=-1
 for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){
  const v=raw[(y*1024+x)*4+3],inside=x>=f.x&&x<f.x+f.width&&y>=f.y&&y<f.y+f.height
  if(v===0)empty++
  if(v<16)continue
  if(!inside)outside++;else{visible++;l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)}
 }
 if(visible<Math.max(3,f.width*f.height*.006)||empty<1024||outside>Math.max(5,f.width*f.height*.002))throw new Problem('ImageGen 파츠가 투명 여백을 침범했거나 비어 있습니다.')
 // Broad center guard: variants can legitimately change silhouettes (e.g. a closed eye).
 if(Math.abs((l+r)/2-(f.x+(f.width-1)/2))>f.width*.36||Math.abs((t+b)/2-(f.y+(f.height-1)/2))>f.height*.36)throw new Problem('ImageGen 파츠 중심이 크게 어긋났습니다.')
 return await sharp(raw,{raw:{width:1024,height:1024,channels:4}}).extract({left:f.x,top:f.y,width:f.width,height:f.height}).resize(width,height,{fit:'fill',kernel:'linear'}).png().toBuffer()
}
/** Focus a facial replacement on its real alpha footprint, never move the
 * slot or enlarge the texture. Tiny guarded corner remnants do not determine
 * the zoom. The original pixels outside this rectangle remain byte-identical. */
export function facialVariantBox(rgba:Uint8Array,w:number,h:number):Box{
 const full={x:0,y:0,width:w,height:h};if(rgba.length!==w*h*4)return full
 const mask=new Uint8Array(w*h);for(let i=0;i<mask.length;i++)mask[i]=rgba[i*4+3]>=16?1:0
 // The corner rule here affects only the focus rectangle, not the actual
 // texture. Preserve even ignored islands exactly outside the patch.
 if(Math.min(w,h)>=64){
  const size=Math.ceil(Math.min(w,h)*.045),near=size+Math.ceil(Math.min(w,h)*.08),cs=[[0,0],[w-1,0],[0,h-1],[w-1,h-1]],counts=[0,0,0,0],protectedCorners=new Set<number>();let core=0
  for(let i=0;i<mask.length;i++)if(mask[i]){const x=i%w,y=Math.floor(i/w),c=cs.findIndex(([a,b])=>Math.abs(x-a)<size&&Math.abs(y-b)<size);if(c>=0){counts[c]++;continue}core++;cs.forEach(([a,b],j)=>{if(Math.abs(x-a)<near&&Math.abs(y-b)<near)protectedCorners.add(j)})}
  if(core>=16&&counts.reduce((a,b)=>a+b,0)<=Math.max(2,Math.floor(core*.1)))for(let i=0;i<mask.length;i++)if(mask[i]){const x=i%w,y=Math.floor(i/w),j=cs.findIndex(([a,b])=>Math.abs(x-a)<size&&Math.abs(y-b)<size);if(j>=0&&!protectedCorners.has(j)&&counts[j]<=Math.max(2,Math.floor(w*h*.001)))mask[i]=0}
 }
 let l=w,r=-1,t=h,b=-1
 for(let i=0;i<mask.length;i++)if(mask[i]){const x=i%w,y=Math.floor(i/w);l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)}
 if(r<l||b<t)return full
 const pad=Math.max(3,Math.ceil(Math.max(r-l+1,b-t+1)*.15));l=Math.max(0,l-pad);r=Math.min(w-1,r+pad);t=Math.max(0,t-pad);b=Math.min(h-1,b+pad)
 const box={x:l,y:t,width:r-l+1,height:b-t+1};return box.width>=2&&box.height>=2&&box.width*box.height<w*h*.75?box:full
}
export async function insertFacialVariant(source:Buffer,patch:Buffer,box:Box,w:number,h:number){
 const [base,next]=await Promise.all([sharp(source).ensureAlpha().raw().toBuffer(),sharp(patch).ensureAlpha().raw().toBuffer()])
 if(base.length!==w*h*4||next.length!==box.width*box.height*4||box.x<0||box.y<0||box.x+box.width>w||box.y+box.height>h)throw new Problem('표정 파츠 원본 좌표 오류')
 for(let y=0;y<box.height;y++)next.copy(base,((box.y+y)*w+box.x)*4,y*box.width*4,(y+1)*box.width*4)
 return sharp(base,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
}
export async function generateMotionVariants(p:Project,d:OpenBoneDocument,pngs:Map<string,Buffer>,extras:MotionExtras,options:MotionImageOptions|undefined,signal:AbortSignal,parts:BoneRig['parts']=[]){
 if(!extras.variants.length)return {document:d,assets:[] as Asset[]}
 if(!options)throw new Problem('새 파츠 그림이 필요한 동작입니다. ImageGen 혼합 제작을 켜고 다시 요청하세요.')
 if(options.provider==='gemini-api')throw new Problem('현재 실제 투명 출력 지원 이미지 제공자가 필요합니다.')
 const names=new Set<string>()
 // Validate all requests before any generation.
 for(const v of extras.variants){
  const {atts,img}=slotBase(d,v.slot),key=v.slot+':'+v.name
  if(names.has(key)||Object.hasOwn(atts,v.name)||['__proto__','prototype','constructor'].includes(v.name)||img.width<2||img.height<2||!extras.swaps.some(s=>s.slot===v.slot&&s.keys.some(k=>k.attachment===v.name)))throw new Problem('교체 파츠 이름 또는 교체 타임라인 오류')
  names.add(key)
 }
 if(p.assets.length+extras.variants.length>128||d.images.length+extras.variants.length>RIG_MAX_IMAGES)throw new Problem('모션 교체 이미지 예산 초과')
 const context=await renderRigPreview(d,pngs,0,d.animations.find(x=>x.name==='Idle')!.id),assets:Asset[]=[]
 let document=d
 for(const v of extras.variants){
  signal.throwIfAborted();check(p)
  const {img,base,slot}=slotBase(d,v.slot),src=pngs.get(img.src)!
  const part=parts[Number(v.slot.replace('slot_part_',''))],role=part?.role,box=role==='eye'||role==='mouth'||role==='brow'?facialVariantBox(await sharp(src).ensureAlpha().raw().toBuffer(),img.width,img.height):{x:0,y:0,width:img.width,height:img.height}
  const focused=box.width!==img.width||box.height!==img.height,f=foregroundFrame(box.width,box.height,1024,48)
  const resized=await sharp(src).extract({left:box.x,top:box.y,width:box.width,height:box.height}).resize(f.width,f.height,{fit:'fill',kernel:'linear'}).png().toBuffer()
  const frame=await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).composite([{input:resized,left:f.x,top:f.y}]).png().toBuffer()
  const refs:Asset[]=[],trans=new Map<string,Buffer>()
  for(const [data,label] of [[frame,'motion-fixed-slot.png'],[context,'motion-character-reference.png']] as const){const a=await inspect(data,label);if(!trans.has(a.id)){refs.push(a);trans.set(a.id,data)}}
  const prompt='WALLPAPERDIVE MOTION VARIANT. Reference 1 is a physically fixed 1024x1024 transparent canvas with the approved original part texture. Reference 2 is the character context ONLY; never draw surrounding parts. Create ONLY one alternate complete RGBA drawing of the exact same slot for the requested motion, same anchor, orientation, identity, texture scale, material and lighting. Keep it inside the given frame on the original coordinate system; do not recenter, free-resize, add guides, labels, checkerboard or unrelated pixels. True transparent PNG with transparent gutters. No background. The candidate is swapped into the exact existing rig geometry, so never change placement. The reference may zoom an exact source texture crop; generate only within that crop, without shifting or scaling the features relative to reference 1. For closed eyes draw closed eyelid/lash lines, not open pupils or whites. Target: '+JSON.stringify({slot:v.slot,variant:v.name,description:v.description,sourcePixelSize:[img.width,img.height],originalArtboard:[d.width,d.height],originalPartBox:parts[Number(v.slot.replace('slot_part_',''))]?.box??null,originalJoint:motionAnatomy(d).find(b=>b.id===slot.bone)?.artboard??null,frame:f,sourceTextureCrop:box,sourcePixelToFrame:{x:f.x-box.x*f.width/box.width,y:f.y-box.y*f.height/box.height,scaleX:f.width/box.width,scaleY:f.height/box.height}})
  const generate=(suffix:string)=>produceImage({...p,assets:[...p.assets.filter(a=>!trans.has(a.id)),...refs]},{...options,revision:p.revision,attachments:refs.map(a=>a.id),resolution:'1024×1024',transparent:true},prompt+suffix,signal,()=>{},trans)
  let result=await generate(''),png:Buffer
  const decode=async()=>{
   if(!result.output)throw new Problem('ImageGen 모션 파츠 출력 없음')
   signal.throwIfAborted();check(p)
   const patch=await decodeVariant(result.output,box.width,box.height)
   const data=focused?await insertFacialVariant(src,patch,box,img.width,img.height):patch
   const [rgba,original]=await Promise.all([sharp(data).ensureAlpha().raw().toBuffer(),sharp(src).ensureAlpha().raw().toBuffer()])
   const n=img.width*img.height,alpha=new Uint8Array(n),area=box.width*box.height;let oldVisible=0,newVisible=0
   for(let i=0;i<n;i++){alpha[i]=rgba[i*4+3];const x=i%img.width,y=Math.floor(i/img.width);if(x>=box.x&&x<box.x+box.width&&y>=box.y&&y<box.y+box.height){if(original[i*4+3]>16)oldVisible++;if(alpha[i]>16)newVisible++}}
   if(oldVisible/area<.8&&newVisible/area>.98)throw new Problem('ImageGen 교체 파츠 안쪽의 배경이 불투명합니다.')
   if(base.type==='mesh'&&!coversAlpha(base,alpha,img.width,img.height))throw new Problem('새 그림이 기존 메쉬의 UV 범위를 넘었습니다. 파츠 자체의 재리깅이 필요합니다.')
   if(createHash('sha256').update(data).digest('hex')+'.png'===img.src)throw new Problem('ImageGen이 원본 파츠를 그대로 반환했습니다.')
   return data
  }
  try{png=await decode()}catch(err){
   signal.throwIfAborted();check(p)
   if(role==='eye'||role==='mouth'||role==='brow')throw new Problem('표정 파츠 '+v.name+' 검증 실패 · '+(err instanceof Error?err.message:'프레임 오류')+' · 자동 재생성 없이 기존 모션 유지')
   // Only retry this texture once, never the previously accepted variants.
   result=await generate(' Prior attempt did not pass true-alpha/fixed-frame/alternate-art validation. Correct only this slot, with transparent gutters and a visible requested variant. ')
   png=await decode().catch(()=>{throw new Problem('ImageGen 교체 파츠 '+v.name+' 검증 실패 · '+(err instanceof Error?err.message:'프레임 오류')+' · 기존 모션 유지')})
  }
  const a=await store(p.id,png,'motion-'+v.name+'.png','모션 교체 후보')
  const asset:Asset={...a,generation:{job:randomUUID(),provider:options.provider,model:result.model,effort:result.effort,references:[img.src],output:a.id}}
  document=addMotionVariant(document,v.slot,v.name,asset)
  pngs.set(asset.id,png)
  if(!p.assets.some(a=>a.id===asset.id)&&!assets.some(a=>a.id===asset.id))assets.push(asset)
 }
 return {document,assets}
}
