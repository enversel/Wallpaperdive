import sharp from 'sharp'
import {createHash} from 'node:crypto'
import { hash, type Project } from '../../packages/schema.ts'
import { bytes, check, inspect, Problem } from './storage.ts'
import type { ImageProviderId } from './other-providers.ts'

export type Selection = {model:string;effort:string;attachments:string[];revision:number}
export type ImageSelection = Selection & {provider:ImageProviderId;resolution:string;transparent:boolean}
export const resolutions=['1536×1024','1024×1536','1024×1024','1920×1080'] as const
const openAIModel='gpt-image-1.5'
function geminiModel(){const m=process.env.WALLPAPERDIVE_GEMINI_IMAGE_MODEL||'';return /^gemini-[a-z0-9-]{1,80}$/i.test(m)?m:''}
/** The optional transient map is server-only. The caller must provide an
 * inspected content-addressed asset in its working project view. Unregistered
 * buffers are never accepted from a request or looked up by arbitrary paths. */
export function attachedAssets(p:Project,q:Selection,transient?:ReadonlyMap<string,Buffer>,maxAttachments:4|5=4) {
 if (q.revision!==p.revision)throw new Problem('프로젝트가 변경되었습니다')
 if(q.attachments.length>maxAttachments||new Set(q.attachments).size!==q.attachments.length)throw new Problem('첨부 이미지 개수 또는 중복 오류')
 if(transient&&[...transient.keys()].some(id=>!q.attachments.includes(id)))throw new Problem('임시 첨부 목록 불일치')
 let total=0
 return q.attachments.map(value=>{
  const id=hash.parse(value),asset=p.assets.find(a=>a.id===id);if(!asset)throw new Problem('첨부 누락')
  const data=transient?.has(id)?transient.get(id):bytes(p.id,id)
  if(!Buffer.isBuffer(data)||data.length!==asset.bytes)throw new Problem('첨부 이미지 데이터 불일치')
  if((total+=data.length)>20*1024**2)throw new Problem('참조 이미지 합계 20 MiB 초과')
  if(transient?.has(id)&&createHash('sha256').update(data).digest('hex')!==id.split('.')[0])throw new Problem('임시 첨부 이미지 무결성 오류')
  const mimeType=({'png':'image/png','jpg':'image/jpeg','jpeg':'image/jpeg','webp':'image/webp'} as Record<string,string>)[id.split('.').at(-1)||'']
  if(!mimeType)throw new Problem('지원하지 않는 참조 이미지 형식')
  return {data,mimeType}
 })
}
export function imageProviders(codexReady:boolean,codexStatus:string) {
 const ready=process.env.WALLPAPERDIVE_IMAGE_KEY?true:false,gemini=!!process.env.WALLPAPERDIVE_GEMINI_IMAGE_KEY&&!!geminiModel()
 const state=(b:boolean)=>b?'ready' as const:'unavailable' as const
 return [
  {id:'codex',ready:codexReady,status:codexStatus,resolutions:[...resolutions],capabilities:{generate:state(codexReady),referenceImageEdit:state(codexReady),transparentOutput:codexReady?'unknown':'unavailable'}},
  {id:'api',ready,status:ready?'별도 API 과금 · OpenAI Images':'WALLPAPERDIVE_IMAGE_KEY 설정 필요',model:openAIModel,resolutions:resolutions.slice(0,3),capabilities:{generate:state(ready),referenceImageEdit:state(ready),transparentOutput:state(ready)}},
  {id:'gemini-api',ready:gemini,status:gemini?'별도 API 과금 · Gemini 이미지':'WALLPAPERDIVE_GEMINI_IMAGE_KEY 및 WALLPAPERDIVE_GEMINI_IMAGE_MODEL 설정 필요',model:geminiModel(),resolutions:[...resolutions],capabilities:{generate:state(gemini),referenceImageEdit:state(gemini),transparentOutput:'unavailable'}},
  {id:'manual',ready:true,status:'파일 가져오기',resolutions:[],capabilities:{generate:'unavailable',referenceImageEdit:'unavailable',transparentOutput:'unavailable'}}
 ]
}
async function boundedJson(res:Response) {
 if(!res.ok)throw new Problem('이미지 API 요청 실패 · HTTP '+res.status)
 if(Number(res.headers.get('content-length'))>60*1024**2)throw new Problem('이미지 API 출력 크기 초과')
 const reader=res.body?.getReader();if(!reader)throw new Problem('이미지 API 응답 누락')
 const chunks:Uint8Array[]=[];let size=0
 try{for(;;){const {done,value}=await reader.read();if(done)break;if((size+=value.length)>60*1024**2)throw new Problem('이미지 API 출력 크기 초과');chunks.push(value)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
 catch(e){await reader.cancel().catch(()=>{});throw e instanceof Problem?e:new Problem('이미지 API 응답 형식 오류')}
}
export async function directImage(p:Project,q:ImageSelection,prompt:string,signal:AbortSignal,transient?:ReadonlyMap<string,Buffer>) {
 const refs=attachedAssets(p,q,transient)
 const info=imageProviders(false,'').find(x=>x.id===q.provider)
 if(!info?.ready||!(info.resolutions as readonly string[]).includes(q.resolution)||q.effort||(q.model&&q.model!==info.model))throw new Problem('선택한 이미지 API 또는 해상도와 모델을 확인하세요')
 const limited=AbortSignal.any([signal,AbortSignal.timeout(180000)])
 let data:string|undefined
 if(q.provider==='api') {
  const params={model:openAIModel,prompt,size:q.resolution.replace('×','x'),background:q.transparent?'transparent':'opaque',output_format:'png',n:1}
  const headers:Record<string,string>={Authorization:'Bearer '+process.env.WALLPAPERDIVE_IMAGE_KEY}
  let body:BodyInit,route='generations'
  if(refs.length){route='edits';const form=new FormData();for(const [key,value] of Object.entries(params))form.append(key,String(value));for(const [i,ref] of refs.entries())form.append('image[]',new Blob([new Uint8Array(ref.data)],{type:ref.mimeType}),'reference-'+i+'.'+ref.mimeType.split('/')[1]);body=form}
  else{headers['Content-Type']='application/json';body=JSON.stringify(params)}
  const v=await boundedJson(await fetch('https://api.openai.com/v1/images/'+route,{method:'POST',headers,body,signal:limited,redirect:'error'}))
  if(Array.isArray(v.data)&&v.data.length===1)data=v.data[0]?.b64_json
 }else if(q.provider==='gemini-api'){
  const model=geminiModel(),ratio=({'1536×1024':'3:2','1024×1536':'2:3','1024×1024':'1:1','1920×1080':'16:9'} as Record<string,string>)[q.resolution]
  const v=await boundedJson(await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',redirect:'error',signal:limited,headers:{'Content-Type':'application/json','x-goog-api-key':process.env.WALLPAPERDIVE_GEMINI_IMAGE_KEY!},body:JSON.stringify({contents:[{parts:[{text:prompt},...refs.map(r=>({inlineData:{mimeType:r.mimeType,data:r.data.toString('base64')}}))]}],generationConfig:{responseModalities:['TEXT','IMAGE'],imageConfig:{aspectRatio:ratio}}})}))
  const images=(v.candidates??[]).flatMap((c:any)=>(c.content?.parts??[]).filter((part:any)=>part.inlineData?.mimeType?.startsWith('image/')))
  if(images.length===1)data=images[0].inlineData.data
 }else throw new Problem('지원하지 않는 이미지 제공자')
 if(typeof data!=='string'||!data||data.length>56*1024**2||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))throw new Problem('단일 이미지 데이터 누락 또는 출력 오류')
 let output=Buffer.from(data,'base64')
 if(q.provider==='gemini-api')output=await sharp(output,{limitInputPixels:32_000_000}).png().toBuffer()
 await inspect(output,'generated.png')
 signal.throwIfAborted();check(p)
 return {output,model:info.model!,effort:''}
}
