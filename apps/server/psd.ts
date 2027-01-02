import {readPsd,writePsdBuffer,getLayerImageData,initializeCanvas,type Layer as PsdLayer,type Psd} from 'ag-psd'
import {MAX_CROPPED_PIXELS,MAX_SOURCE_PIXELS,compositeParts,semanticPlan,type DecomposedPart,type SemanticPart,type SemanticPlan} from '../../packages/decomposition.ts'
import {MAX_SEMANTIC_PARTS} from '../../packages/rig-limits.ts'
import {isPsdLash} from '../../packages/psd-eye-material.ts'
import {Problem} from './storage.ts'
import {createCanvas} from '@napi-rs/canvas'
initializeCanvas((w,h)=>createCanvas(w,h) as unknown as HTMLCanvasElement, (w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4),colorSpace:'srgb'}) as ImageData)

export const MAX_PSD_BYTES=64*1024**2
const XMP_START='<wd:layerPlan>',XMP_END='</wd:layerPlan>'
const marker=(id:string)=>'[WD:'+id+'] '
type PsdManifest={version:1;complete:boolean;source:string;parts:SemanticPart[];closedLashes?:string[]}
export type PsdClosedLash={partId:string;box:DecomposedPart['box'];rgba:Uint8Array}
const closedMarker=(id:string)=>'[WD-CLOSED-LASH:'+id+'] 감은 눈 소재'
function fail(message:string):never{throw new Problem('PSD · '+message)}
export function writeLayeredPsd(w:number,h:number,source:string,plan:SemanticPlan,parts:DecomposedPart[],complete=true,checkpoint?:{hiddenIds:string[];metadata:unknown},closedLashes:readonly PsdClosedLash[]=[]):Buffer{
 if(w<2||h<2||w>4096||h>4096||w*h>MAX_SOURCE_PIXELS||!parts.length||parts.length>MAX_SEMANTIC_PARTS+(checkpoint&&!complete?2:0))fail('캔버스 또는 파트 개수 제한')
 const sorted=parts.slice().sort((a,b)=>a.zOrder-b.zOrder)
 let area=0
 const children:PsdLayer[]=sorted.map(p=>{
  const b=p.box
  if(b.x<0||b.y<0||b.x+b.width>w||b.y+b.height>h||p.rgba.length!==4*b.width*b.height)fail('파트 원본 좌표 불일치')
  area+=b.width*b.height;if(area>MAX_CROPPED_PIXELS)fail('레이어 픽셀 합계 제한')
  return {name:marker(p.id)+p.name,left:b.x,top:b.y,right:b.x+b.width,bottom:b.y+b.height,blendMode:'normal',opacity:1,hidden:checkpoint?.hiddenIds.includes(p.id)||undefined,imageData:{width:b.width,height:b.height,data:new Uint8ClampedArray(p.rgba)}}
 })
 // User-approved alternate art remains a hidden, independent layer. It is
 // never flattened into the open-eye composite and consumes the PSD budget.
 if(closedLashes.length>4||new Set(closedLashes.map(v=>v.partId)).size!==closedLashes.length)fail('감은 눈 소재 개수 제한')
 for(const v of closedLashes){
  const p=sorted.find(p=>p.id===v.partId),b=v.box
  if(!complete||!p||!isPsdLash(p)||JSON.stringify(p.box)!==JSON.stringify(b)||v.rgba.length!==4*b.width*b.height)fail('감은 눈 소재 좌표 불일치')
  area+=b.width*b.height;if(area>MAX_CROPPED_PIXELS)fail('레이어 픽셀 합계 제한')
  children.push({name:closedMarker(v.partId),hidden:true,left:b.x,top:b.y,right:b.x+b.width,bottom:b.y+b.height,blendMode:'normal',opacity:1,imageData:{width:b.width,height:b.height,data:new Uint8ClampedArray(v.rgba)}})
 }
 const manifest={version:1,complete,source,parts:plan.parts,...(closedLashes.length?{closedLashes:closedLashes.map(v=>v.partId)}:{}),...(checkpoint?{dday:checkpoint.metadata}:{})}
 const encoded=Buffer.from(JSON.stringify(manifest)).toString('base64')
 if(encoded.length>500_000)fail('메타데이터 크기 제한')
 const document:Psd={width:w,height:h,bitsPerChannel:8,colorMode:3,children,
  imageData:{width:w,height:h,data:new Uint8ClampedArray(compositeParts(w,h,sorted.filter(p=>!checkpoint?.hiddenIds.includes(p.id))))},
  imageResources:{xmpMetadata:'<?xml version="1.0"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:wd="https://github.com/enversel/Wallpaperdive">'+XMP_START+encoded+XMP_END+'</rdf:Description></rdf:RDF></x:xmpmeta>'}}
 const data=writePsdBuffer(document,{noBackground:true,generateThumbnail:false,trimImageData:false})
 if(data.length>MAX_PSD_BYTES)fail('파일 크기 64 MiB 초과')
 return data
}
function manifestOf(psd:Psd,source:string):PsdManifest|undefined{
 const xmp=psd.imageResources?.xmpMetadata??'',start=xmp.indexOf(XMP_START),end=xmp.indexOf(XMP_END)
 if(start<0||end<0)return
 try{
  const encoded=xmp.slice(start+XMP_START.length,end)
  if(encoded.length>500_000||!/^[A-Za-z0-9+/=]+$/.test(encoded))fail('레이어 메타데이터 오류')
  const raw=JSON.parse(Buffer.from(encoded,'base64').toString())
  if(raw.version!==1||typeof raw.complete!=='boolean'||typeof raw.source!=='string')fail('레이어 메타데이터 형식 오류')
  if(!raw.complete)fail('작업 중인 PSD입니다. 모든 파트를 복원한 최종 PSD를 첨부하세요.')
  if(raw.source!==source)fail('PSD 원본 이미지가 선택한 캐릭터와 다릅니다.')
  if(raw.closedLashes!==undefined&&(!Array.isArray(raw.closedLashes)||raw.closedLashes.length>4||new Set(raw.closedLashes).size!==raw.closedLashes.length||raw.closedLashes.some((id:unknown)=>typeof id!=='string'||!/^[a-z][a-z0-9_-]{0,47}$/.test(id))))fail('감은 눈 소재 메타데이터 형식 오류')
  return {...raw,parts:semanticPlan.parse({parts:raw.parts}).parts}
 }catch(e){if(e instanceof Problem)throw e;fail('레이어 메타데이터를 읽지 못했습니다.')}
}
const knownRoles:[RegExp,SemanticPart['role']][]=[
 [/front.?hair|앞머리/i,'front_hair'],[/back.?hair|뒷머리/i,'back_hair'],[/hair|머리카락|옆머리/i,'hair'],
 [/eye.?lash|lashes|속눈썹/i,'eye'],[/eyebrow|brow|눈썹/i,'brow'],[/eye|irides|눈동자|눈/i,'eye'],[/face|얼굴/i,'face'],[/mouth|입술|입/i,'mouth'],[/neck|목/i,'neck'],
 [/upper.?arm|위팔|상완/i,'upper_arm'],[/forearm|아래팔|전완/i,'forearm'],[/hand|손/i,'hand'],[/sleeve|소매/i,'sleeve'],
 [/thigh|허벅지/i,'thigh'],[/shin|calf|종아리/i,'shin'],[/boot|shoe|구두|신발/i,'boot'],[/foot|발/i,'foot'],[/leg|다리/i,'leg'],
 [/chest|breast|가슴/i,'chest'],[/torso|body|몸통|상체/i,'torso'],[/hips|pelvis|골반/i,'hips'],[/skirt|치마/i,'skirt'],[/tail|꼬리/i,'tail'],
 [/cloth|wear|옷|의상/i,'cloth'],[/tv|shark|인형|소품|장식|accessor/i,'accessory'],
]
export function readLayeredPsd(data:Buffer,w:number,h:number,source:string){
 if(data.length<26||data.length>MAX_PSD_BYTES||data.toString('ascii',0,4)!=='8BPS'||data.readUInt16BE(4)!==1)fail('8비트 RGB PSD만 지원합니다. PSB는 지원하지 않습니다.')
 if(w<2||h<2||w>4096||h>4096||w*h>MAX_SOURCE_PIXELS||data.readUInt32BE(14)!==h||data.readUInt32BE(18)!==w||data.readUInt16BE(22)!==8||data.readUInt16BE(24)!==3)fail('원본 캔버스와 해상도가 같은 8비트 RGB PSD를 첨부하세요.')
 let psd:Psd
 try{psd=readPsd(data,{useRawData:true,useImageData:true,skipCompositeImageData:true,skipThumbnail:true,skipLinkedFilesData:true,totalMemoryLimit:128*1024**2,imageResourcesWhitelist:['xmpMetadata']})}catch{fail('PSD 구조를 읽을 수 없습니다.')}
 const meta=manifestOf(psd,source)
 const layers:PsdLayer[]=[],warnings:string[]=[],alternateLayers=new Map<string,PsdLayer>()
 let count=0,area=0,hidden=0
 function walk(children:PsdLayer[],depth:number){
  if(depth>16)fail('레이어 그룹 깊이 제한')
  for(const layer of children){
   if(++count>MAX_SEMANTIC_PARTS*4)fail('레이어 개수 제한')
   const alternate=meta?.closedLashes?.find(id=>closedMarker(id)===layer.name)
   if(alternate){
    if(!layer.hidden||layer.children||alternateLayers.has(alternate)||layer.clipping||layer.mask||layer.vectorMask||layer.effects||layer.adjustment||(layer.opacity??1)!==1||!['normal',undefined].includes(layer.blendMode))fail('감은 눈 소재는 효과 없는 숨김 픽셀 레이어여야 합니다.')
    const l=layer.left??0,t=layer.top??0,r=layer.right??l,b=layer.bottom??t
    if(![l,t,r,b].every(Number.isInteger)||l<0||t<0||r>w||b>h||r<=l||b<=t)fail('감은 눈 소재 위치가 원본 캔버스를 벗어났습니다.')
    area+=(r-l)*(b-t);if(area>MAX_CROPPED_PIXELS)fail('레이어 픽셀 합계 제한')
    alternateLayers.set(alternate,layer);continue
   }
   if(layer.hidden){hidden++;continue}
   if(layer.children){if((layer.opacity??1)!==1||layer.mask||layer.vectorMask||layer.effects||layer.clipping||!['pass through','normal',undefined].includes(layer.blendMode))fail('그룹 효과·마스크·혼합 모드는 먼저 래스터화하세요.');walk(layer.children,depth+1);continue}
   if(layer.clipping||layer.mask&&!layer.mask.disabled||layer.realMask||layer.vectorMask||layer.effects||layer.adjustment||!['normal',undefined].includes(layer.blendMode))fail('마스크·클리핑·레이어 효과·혼합 모드는 일반 픽셀 레이어로 래스터화하세요.')
   const l=layer.left??0,t=layer.top??0,r=layer.right??l,b=layer.bottom??t
   if(![l,t,r,b].every(Number.isInteger)||l<0||t<0||r>w||b>h||r<l||b<t)fail('레이어 위치가 원본 캔버스를 벗어났습니다.')
   if(r===l||b===t)continue
   area+=(r-l)*(b-t)
   if(area>MAX_CROPPED_PIXELS||layers.length>=MAX_SEMANTIC_PARTS)fail('레이어 픽셀 또는 파트 개수 한도 초과')
   layers.push(layer)
  }
 }
 walk(psd.children??[],0)
 if(hidden)warnings.push('숨겨진 레이어 또는 그룹 '+hidden+'개 제외됨')
 if(!layers.length)fail('보이는 독립 픽셀 레이어가 없습니다.')
 const used=new Set<string>(),parts:DecomposedPart[]=[],planned:SemanticPart[]=[]
 for(const layer of layers){
  const x=layer.left??0,y=layer.top??0,width=(layer.right??x)-x,height=(layer.bottom??y)-y
  let pixels:ReturnType<typeof getLayerImageData>
  try{pixels=getLayerImageData(layer)}catch{fail('레이어 픽셀 디코딩 실패')}
  if(!pixels||pixels.width!==width||pixels.height!==height||pixels.data.length!==4*width*height)fail('레이어 픽셀 크기 불일치')
  const rgba=new Uint8Array(pixels.data),visibleMask=new Uint8Array(width*height),opacity=layer.opacity??1
  if(!Number.isFinite(opacity)||opacity<0||opacity>1)fail('레이어 투명도 오류')
  let visiblePixels=0
  for(let i=0;i<visibleMask.length;i++){rgba[i*4+3]=Math.round(rgba[i*4+3]*opacity);if(rgba[i*4+3]){visibleMask[i]=255;visiblePixels++}}
  if(!visiblePixels)continue
  const match=/^\[WD:([a-z][a-z0-9_-]{0,47})\] (.*)$/s.exec(layer.name??'')
  const old=meta&&match?meta.parts.find(v=>v.id===match[1]):undefined
  let id=old?.id??(match?.[1]==='base'?'psd_base':'psd_'+(parts.length+1))
  if(used.has(id))fail('중복 레이어 ID')
  used.add(id)
  const name=((match?.[2]??layer.name??'Layer '+(parts.length+1)).trim()||'Layer '+(parts.length+1)).slice(0,80)
  const role=old?.role??(match?.[1]==='base'?'foreground':knownRoles.find(([re])=>re.test(name))?.[1]??'other')
  const side=old?.side??(/\b(left|l_)\b|왼쪽/i.test(name)?'left':/\b(right|r_)\b|오른쪽/i.test(name)?'right':'center')
  const box={x,y,width,height},pivot:SemanticPart['pivot']=old?.pivot??[(x+width/2)/w,(y+height/2)/h],zOrder=parts.length+1
  const q:SemanticPart={id,name,role,side,zOrder,parentId:old?.parentId??null,points:old?.points??[[x/w,y/h],[(x+width)/w,y/h],[(x+width)/w,(y+height)/h],[x/w,(y+height)/h]],holes:old?.holes,samPoints:old?.samPoints,pivot,joint:old?.joint,legGuide:old?.legGuide,halfOccludedBy:old?.halfOccludedBy}
  parts.push({id,name,role,side,halfOccludedBy:q.halfOccludedBy,parentId:q.parentId,zOrder,pivot,joint:q.joint,box,rgba,visibleMask,repairMask:new Uint8Array(visibleMask.length),visiblePixels,repairPixels:0,repairFilledPixels:0,repairRequestedPixels:0})
  planned.push(q)
 }
 for(const q of planned){if(q.parentId&&!used.has(q.parentId))q.parentId=null;if(q.legGuide?.footPart&&!used.has(q.legGuide.footPart)){q.legGuide={...q.legGuide,footPart:undefined};warnings.push(q.name+': 연결할 독립 발이 없어 발목 끝점만 유지합니다.')}}
 for(const q of planned)if(q.halfOccludedBy){const retained=q.halfOccludedBy.filter(id=>used.has(id)&&id!==q.id);if(retained.length!==q.halfOccludedBy.length)warnings.push(q.name+': 누락된 반만 가려짐 레이어는 제외했습니다.');q.halfOccludedBy=retained.length?retained:undefined}
 for(const part of parts){const q=planned.find(q=>q.id===part.id)!;part.parentId=q.parentId;part.halfOccludedBy=q.halfOccludedBy}
 if(!parts.length)fail('레이어가 모두 비어 있습니다.')
 if(!meta)warnings.push('외부 PSD: 레이어 이름으로 부위를 추정했습니다. 복원 품질과 관절은 직접 검수하세요.')
 const plan=semanticPlan.parse({parts:planned}),closedLashes:PsdClosedLash[]=[]
 for(const id of meta?.closedLashes??[]){
  const layer=alternateLayers.get(id),p=parts.find(p=>p.id===id)
  if(!layer||!p||!isPsdLash(p)){warnings.push('감은 눈 숨김 레이어 또는 독립 속눈썹 원본 없음 · 소재 재생성 필요');continue}
  const b=p.box
  if(layer.left!==b.x||layer.top!==b.y||layer.right!==b.x+b.width||layer.bottom!==b.y+b.height)fail('감은 눈 소재 원본 좌표 불일치')
  let pixels:ReturnType<typeof getLayerImageData>
  try{pixels=getLayerImageData(layer)}catch{fail('감은 눈 소재 픽셀 디코딩 실패')}
  if(!pixels||pixels.width!==b.width||pixels.height!==b.height||pixels.data.length!==p.rgba.length)fail('감은 눈 소재 픽셀 크기 불일치')
  const rgba=new Uint8Array(pixels.data)
  if(!rgba.some((v,i)=>i%4===3&&v>16)||rgba.every((v,i)=>v===p.rgba[i])){warnings.push('비어 있거나 동일한 감은 눈 소재 제외');continue}
  closedLashes.push({partId:id,box:b,rgba})
 }
 return {plan,parts,warnings,closedLashes}
}
