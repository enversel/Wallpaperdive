// Export an approved OpenBone rig, never an inferred Spine document or a remote asset.
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {z} from 'zod'
import {ProjectSession,exportFile} from '@openbone/mcp'
import {createZip,readZip,type ZipEntry} from '@openbone/export'
import {validateRigDocument} from '../../packages/openbone-contract'
import {rigHalfOcclusion} from '../../packages/half-occlusion-renderer'
import {exportRigHtml} from './openbone'
import {uid,type Project} from '../../packages/schema'
import {bytes,Problem} from './storage'

const MiB=1024*1024, LIMIT=256*MiB
const noScripts=async()=>{throw Error('스크립트 실행 금지')}

/** Native editable source with exact loose PNGs; native atlas/runtime data and web player
 * are separate derived products. A web preview works offline by double-clicking.
 * No source file or unpublished project data is copied into this pack. */
export async function createRigPack(document:unknown,pngs:ReadonlyMap<string,Buffer>,license:string):Promise<Buffer>{
 const doc=validateRigDocument(document,[...pngs.keys()]),entries:ZipEntry[]=[]
 let length=0,textureBytes=0
 function add(name:string,data:Uint8Array){
  if(!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(name)||name.split('/').some(s=>s==='.'||s==='..')||entries.some(e=>e.name===name))throw Error('OpenBone 파일 경로 오류')
  length+=data.byteLength
  if(length>LIMIT)throw new Problem('OpenBone 에셋 팩 256 MiB 제한')
  entries.push({name,data})
 }
 const source=structuredClone(doc),embedded=structuredClone(doc),sourceMap=new Map<string,string>()
 for(const a of source.images){
  const png=pngs.get(a.src)
  if(!png||createHash('sha256').update(png).digest('hex')+'.png'!==a.src)throw new Problem('OpenBone 원본 PNG 해시 오류')
  if(!sourceMap.has(a.src)){
   textureBytes+=png.length
   if(textureBytes>96*MiB)throw new Problem('OpenBone 텍스처 96 MiB 제한')
   sourceMap.set(a.src,'textures/'+a.src);add('textures/'+a.src,png)
  }
  a.src=sourceMap.get(a.src)!
 }
 for(const a of embedded.images)a.src='data:image/png;base64,'+pngs.get(a.src)!.toString('base64')
 const session=new ProjectSession();session.filePath='character.obone';session.store.load(source)
 const native=await exportFile(session,{format:'obone'},noScripts)
 if(native.ext!=='obone')throw Error('OpenBone 원본 형식 오류')
 add('character.obone',native.bytes)
 session.store.load(embedded)
 // The official packer retains native geometry and UV semantics. Do not shrink textures
 // or discard alpha; with enlarged source textures padding must not force downscaling.
 const atlas=await exportFile(session,{format:'atlas',binary:false,atlas:{maxSize:doc.images.some(a=>Math.max(a.width,a.height)>4096)?8192:4096,padding:0,scale:1,rotate:false,pageFormat:'png',premultipliedAlpha:false,alphaThreshold:0,stripWhitespace:true}},noScripts)
 if(atlas.ext!=='zip')throw Error('OpenBone 아틀라스 형식 오류')
 for(const e of await readZip(atlas.bytes))add('atlas/'+e.name,e.data)
 const filters=rigHalfOcclusion(doc)
 if(filters.length){
  // Official native player/atlas do not implement WD's renderer extension.
  // Provide the actual WD player instead of an incorrect web/preview render.
  const html=await exportRigHtml(doc,pngs)
  add('web/index.html',html);add('preview.html',html)
 }else{
  const web=await exportFile(session,{format:'web',singleFile:false,transparent:true,binary:false,minify:true,stateMachine:'Character'},noScripts)
  if(web.ext!=='zip')throw Error('OpenBone 웹 형식 오류')
  for(const e of await readZip(web.bytes))add('web/'+e.name,e.data)
  const preview=await exportFile(session,{format:'web',singleFile:true,transparent:true,binary:false,minify:true,stateMachine:'Character'},noScripts)
  if(preview.ext!=='html')throw Error('OpenBone HTML 형식 오류')
  add('preview.html',preview.bytes)
 }
 add('LICENSES.txt',Buffer.from(license))
 add('manifest.json',Buffer.from(JSON.stringify({format:'wallpaperdive-openbone-pack',version:1,source:'character.obone',stateMachine:'Character',width:doc.width,height:doc.height,atlas:entries.filter(e=>e.name.startsWith('atlas/')).map(e=>e.name),atlasNotes:atlas.note,web:entries.find(e=>e.name.startsWith('web/')&&e.name.endsWith('/index.html'))?.name,offlinePreview:'preview.html',...(filters.length?{wallpaperdiveHalfOcclusion:filters,webPlayer:'Wallpaperdive'}:{}),textures:[...sourceMap].map(([id,path])=>({id,path})),animations:doc.animations.map(a=>({id:a.id,name:a.name,duration:a.duration}))},null,2)))
 add('README.txt',Buffer.from('OpenBone native asset pack (MIT runtime)\n\nOpen preview.html directly for local preview. character.obone is editable native OpenBone source; keep textures/ with it. atlas/ holds the official packed OpenBone runtime JSON and PNG pages. web/ contains the native JavaScript player and example scene (serve locally over HTTP, as its README describes). No Spine binary, Spine runtime, or proprietary compatibility is claimed. Whole Wallpaper Engine projects and Wallpaperdive click regions use the normal project export instead.\n'+(filters.length?'\nThis rig includes Wallpaperdive half-occlusion slot filters. Its preview.html, web/index.html and Wallpaperdive export render them dynamically. Native OpenBone editors/players and atlas consumers may ignore this extension; the editable source keeps original unfiltered textures and slot metadata.\n':'')))
 return Buffer.from(createZip(entries))
}

let packing=false
export async function exportRigPack(p:Project,input:unknown){
 const q=z.strictObject({id:uid,revision:z.int().nonnegative(),layer:uid}).parse(input)
 if(q.id!==p.id||q.revision!==p.revision)throw new Problem('프로젝트가 변경되었습니다')
 const rig=p.layers.find(l=>l.id===q.layer)?.boneRig
 if(!rig)throw new Problem('리깅 레이어를 선택하세요')
 if(packing)throw new Problem('OpenBone 에셋 팩 생성 중 · 완료 후 다시 시도하세요')
 packing=true
 try{return await createRigPack(rig.document,new Map(rig.assetIds.map(id=>[id,bytes(p.id,id)])),fs.readFileSync('dist/openbone-licenses.txt','utf8'))}
 finally{packing=false}
}
