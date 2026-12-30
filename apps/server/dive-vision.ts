import {z} from 'zod'
import sharp from 'sharp'
import type {Project} from '../../packages/schema.ts'
import {inspect,Problem} from './storage.ts'
// Only the user's in-app scene canvas (not an OS screenshot or file path).
// The original is resolved from the selected layer in the current project.
export const agentVision=z.strictObject({confirmed:z.literal(true),scene:z.string().max(1_400_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).optional()})
export async function planningVision(p:Project,selected:string|undefined,vision:z.infer<typeof agentVision>|undefined){
 const attachments:string[]=[],transient=new Map<string,Buffer>(),assets=[...p.assets],labels:string[]=[]
 if(!vision)return {project:p,attachments,transient,labels}
 const layer=p.layers.find(l=>l.id===selected),source=p.assets.find(a=>a.id===layer?.assetId)
 if(source){attachments.push(source.id);labels.push('selected original asset '+source.id)}
 if(vision.scene){
  const raw=Buffer.from(vision.scene.slice('data:image/png;base64,'.length),'base64')
  try{
   const im=sharp(raw,{limitInputPixels:1024*1024,failOn:'warning'}),meta=await im.metadata()
   if(meta.format!=='png'||!meta.width||!meta.height||meta.width>1024||meta.height>1024||(meta.pages??1)!==1)throw Error('invalid canvas')
   const data=await im.png().toBuffer(),asset=await inspect(data,'dive-scene-preview.png','Dive canvas preview')
   if(!attachments.includes(asset.id)){
    attachments.push(asset.id);labels.push('current rendered scene canvas (preview, not desktop)');transient.set(asset.id,data)
    if(!assets.some(a=>a.id===asset.id))assets.push(asset)
   }
  }catch{throw new Problem('Dive 캔버스 미리보기 형식 또는 크기 오류')}
 }
 return {project:{...p,assets},attachments,transient,labels}
}
