import {isPsdLash} from '../../packages/psd-eye-material.ts'
import {isPsdBrow} from '../../packages/brow-material.ts'
import {randomUUID,createHash} from 'node:crypto'
import sharp from 'sharp'
import {z} from 'zod'
import {uid,type Project,type Asset} from '../../packages/schema.ts'
import {foregroundFrame} from '../../packages/dday-foreground.ts'
import {decodeVariant} from './motion-variants.ts'
import {decompositionBytes,decompositionCompositeBytes,getDecompositionDraft,withDecompositionDraft,applyPsdBrowTextures,applyPsdClosedLashes,type DecompositionView} from './decomposition.ts'
import {check,inspect,Problem} from './storage.ts'
import {produceImage,request} from './providers.ts'
import {logEvent} from './diagnostics.ts'

const partId=z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
const identity=z.strictObject({id:uid,revision:z.int().nonnegative(),job:uid})
const materialKind=z.enum(['brow','closed-lash'])
type MaterialKind=z.infer<typeof materialKind>
const prepareRequest=identity.extend({kind:materialKind.default('brow'),parts:z.array(partId).min(1).max(4),provider:z.enum(['codex','api']),model:request.shape.model,effort:request.shape.effort,confirmed:z.literal(true)})
const fingerprint=(d:DecompositionView,kind:MaterialKind)=>createHash('sha256').update(JSON.stringify({plan:d.plan,parts:d.parts.filter(kind==='brow'?isPsdBrow:isPsdLash).map(p=>[p.id,p.asset.id]),closedLashes:kind==='closed-lash'?d.closedLashes:undefined})).digest('hex')
type Replacement={id:string;original:string;png:Buffer}
type Pending={project:string;revision:number;job:string;fingerprint:string;kind:MaterialKind;replacements:Replacement[];expires:number}
const pending=new Map<string,Pending>()
function prune(){for(const [token,v] of pending)if(v.expires<Date.now())pending.delete(token)}
function checkIdentity(p:Project,q:{id:string;revision:number}){if(q.id!==p.id||q.revision!==p.revision)throw new Problem('프로젝트가 변경되었습니다.');check(p)}
function bounds(raw:Uint8Array,w:number,h:number){
 let l=w,r=-1,t=h,b=-1,count=0
 for(let i=0;i<w*h;i++)if(raw[i*4+3]>=16){const x=i%w,y=Math.floor(i/w);l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);count++}
 return {l,r,t,b,count,width:r-l+1,height:b-t+1}
}
/** Validate the same native fixed-frame contract as closed lashes, then
 * prevent a blank, solid rectangle or substantially displaced brow. */
export async function decodePsdBrow(output:Buffer,original:Buffer,w:number,h:number){
 const png=await decodeVariant(output,w,h)
 const [old,raw]=await Promise.all([sharp(original).ensureAlpha().raw().toBuffer(),sharp(png).ensureAlpha().raw().toBuffer()])
 if(old.length!==w*h*4||raw.length!==old.length)throw new Problem('눈썹 텍스처 원본 좌표 오류')
 const a=bounds(old,w,h),b=bounds(raw,w,h)
 if(a.count<3||b.count<Math.max(3,a.count*.12)||b.count>Math.min(w*h*.88,a.count*2.5)||b.width<a.width*.5||Math.abs((a.l+a.r-b.l-b.r)/2)>Math.max(2,w*.18)||Math.abs((a.t+a.b-b.t-b.b)/2)>Math.max(2,h*.3))throw new Problem('눈썹 선의 크기·위치·투명도가 크게 달라졌습니다.')
 if(old.equals(raw))throw new Problem('원본 눈썹이 그대로 반환되었습니다.')
 return png
}
/** The alternate must be different, transparent, and preserve independent lash geometry. */
export async function decodePsdClosedLash(output:Buffer,original:Buffer,w:number,h:number){
 const png=await decodeVariant(output,w,h)
 const [old,raw]=await Promise.all([sharp(original).ensureAlpha().raw().toBuffer(),sharp(png).ensureAlpha().raw().toBuffer()])
 if(old.length!==w*h*4||raw.length!==old.length)throw new Problem('속눈썹 텍스처 원본 좌표 오류')
 const a=bounds(old,w,h),b=bounds(raw,w,h)
 if(a.count<3||b.count<3||b.count>w*h*.9||b.width<a.width*.45||Math.abs((a.l+a.r-b.l-b.r)/2)>Math.max(2,w*.22)||old.equals(raw))throw new Problem('감은 눈 소재의 크기·위치·투명도 또는 독립 그림을 확인하세요.')
 return png
}
function contextBox(d:DecompositionView,ids:string[]){
 const boxes=d.parts.filter(p=>ids.includes(p.id)).map(p=>p.box),l=Math.min(...boxes.map(b=>b.x)),r=Math.max(...boxes.map(b=>b.x+b.width)),t=Math.min(...boxes.map(b=>b.y)),b=Math.max(...boxes.map(b=>b.y+b.height))
 const pad=Math.max(32,Math.ceil((r-l)*.6)),x=Math.max(0,l-pad),y=Math.max(0,t-pad)
 return {left:x,top:y,width:Math.min(d.source.width,r+pad)-x,height:Math.min(d.source.height,b+pad)-y}
}
/** Request only selected independent brow or closed-lash textures, no planner or auto-retry.
 * The draft remains byte-identical until a separate explicit approval. */
export async function preparePsdBrows(p:Project,input:unknown,signal:AbortSignal){
 const q=prepareRequest.parse(input);checkIdentity(p,q);prune()
 if(new Set(q.parts).size!==q.parts.length)throw new Problem('중복 표정 파츠 선택')
 const isBrow=q.kind==='brow',eligible=isBrow?isPsdBrow:isPsdLash
 return withDecompositionDraft(p.id,q.job,async d=>{
  if(!d.psd)throw new Problem('PSD 첨부 초안에서만 독립 표정 소재를 만들 수 있습니다.')
  const selected=q.parts.map(id=>d.parts.find(x=>x.id===id))
  if(selected.some(v=>!v||!eligible(v)||v.box.width<3||v.box.height<2||v.box.width*v.box.height>250_000))throw new Problem(isBrow?'독립 눈썹 파츠만 선택하세요. 속눈썹·눈·앞머리는 변경하지 않습니다.':'독립 속눈썹 파츠만 선택하세요. 흰자·홍채·얼굴은 변경하지 않습니다.')
  const context=await sharp(decompositionCompositeBytes(p.id,q.job)).extract(contextBox(d,d.parts.filter(eligible).map(v=>v.id))).png().toBuffer()
  const replacements:Replacement[]=[],previews:{id:string;name:string;original:string;preview:string}[]=[]
  for(const part of selected){
   signal.throwIfAborted();check(p)
   const v=part!,{width,height}=v.box,src=decompositionBytes(p.id,q.job,v.id),f=foregroundFrame(width,height,1024,48)
   const resized=await sharp(src).resize(f.width,f.height,{fit:'fill',kernel:'linear'}).png().toBuffer()
   const frame=await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).composite([{input:resized,left:f.x,top:f.y}]).png().toBuffer()
   const refs:Asset[]=[],trans=new Map<string,Buffer>()
   for(const [data,name] of [[frame,'brow-fixed-slot.png'],[context,'brow-face-reference.png']] as const){
    const a=await inspect(data,name);if(!trans.has(a.id)){refs.push(a);trans.set(a.id,data)}
   }
   const instruction=isBrow?'WALLPAPERDIVE PSD EYEBROW REDRAW. Reference 1 is a physically fixed 1024x1024 transparent canvas with the original eyebrow slot. Reference 2 is the face context for style ONLY. Draw ONLY the complete clean eyebrow line(s) in the same position, angle, length, color, thickness, curvature and number as the original eyebrow(s). Ignore all contaminating hair strands, skin-colored patches, highlights from the hair, eyelash, eyelid, iris and whites visible in the original slot. Never draw the face, hair, eyes, skin, makeup or other parts. No opaque background, no guides, no checkerboard. Keep the original coordinate system and every feature within the exact frame; do not recenter or extend beyond it. True transparent PNG with transparent gutters. The final drawing replaces ONLY this existing PSD eyebrow slot before upscaling.': 'WALLPAPERDIVE PSD CLOSED LASH. Reference 1 is a physically fixed 1024x1024 transparent canvas with an approved independent open lash texture. Reference 2 is the face context for style ONLY. Draw ONLY the corresponding closed eyelid/lash line(s), matching the number of eyes, original horizontal spacing, size, direction, identity, style, thickness and native coordinates of the original slot. Do not draw iris, pupils, whites, eyebrows, skin, hair or other parts. True transparent PNG with transparent gutters and no checkerboard, background, guides or recentering. Keep the features inside the exact same fixed frame. This is an alternate attachment, not a replacement for the open eye.'
   const prompt=instruction+' Target: '+JSON.stringify({part:v.id,side:v.side,frame:f,originalPartBox:v.box,sourcePixelSize:[width,height]})
   const result=await produceImage({...p,assets:[...p.assets.filter(a=>!trans.has(a.id)),...refs]},{provider:q.provider,model:q.model,effort:q.effort,revision:p.revision,attachments:refs.map(a=>a.id),resolution:'1024×1024',transparent:true},prompt,signal,()=>{},trans)
   signal.throwIfAborted();check(p)
   if(!result.output)throw new Problem('표정 소재 출력 없음 · 기존 PSD 유지')
   const png=await (isBrow?decodePsdBrow:decodePsdClosedLash)(result.output,src,width,height)
   replacements.push({id:v.id,original:v.asset.id,png});previews.push({id:v.id,name:v.name,original:src.toString('base64'),preview:png.toString('base64')})
  }
  const token=randomUUID();if(pending.size>=4)pending.delete(pending.keys().next().value!)
  pending.set(token,{project:p.id,revision:p.revision,job:q.job,fingerprint:fingerprint(d,q.kind),kind:q.kind,replacements,expires:Date.now()+15*60*1000})
  logEvent(isBrow?'psd-brow-redraw':'psd-closed-lash',{provider:q.provider,outcome:'ok',stats:{parts:replacements.length}})
  return {token,previews,kind:q.kind}
 })
}
export async function decidePsdBrows(p:Project,input:unknown){
 const q=identity.extend({token:uid,accept:z.boolean(),confirmed:z.literal(true)}).parse(input);checkIdentity(p,q);prune()
 const v=pending.get(q.token)
 if(!v||v.project!==p.id||v.revision!==p.revision||v.job!==q.job)throw new Problem('표정 소재 후보가 만료되었거나 다른 PSD입니다.')
 if(!q.accept){pending.delete(q.token);logEvent(v.kind==='brow'?'psd-brow-approve':'psd-closed-lash-approve',{outcome:'rejected',stats:{parts:v.replacements.length}});return getDecompositionDraft(p.id,q.job)}
 if(v.fingerprint!==fingerprint(getDecompositionDraft(p.id,q.job),v.kind))throw new Problem('PSD가 변경되었습니다. 표정 소재 후보를 다시 검수하세요.')
 const result=await (v.kind==='brow'?applyPsdBrowTextures:applyPsdClosedLashes)(p,q.job,v.replacements)
 pending.delete(q.token);logEvent(v.kind==='brow'?'psd-brow-approve':'psd-closed-lash-approve',{outcome:'ok',stats:{parts:v.replacements.length}})
 return result
}
