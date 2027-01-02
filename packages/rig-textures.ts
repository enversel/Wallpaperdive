import type {Asset,BoneRig} from './schema.ts'
import {validateRigDocument} from './openbone-contract.ts'
/** Images are physical texture metadata. The artboard, parts' logical boxes,
 * region/mapped mesh vertices, normalized UVs, weights, bones, keys and slot
 * references must stay byte-identical. */
export function remapRigTextures(rig:BoneRig,byId:ReadonlyMap<string,Asset>,scale:1|2|4):BoneRig{
 const d=validateRigDocument(rig.document,rig.assetIds),from=rig.textureScale??1
 if(from===scale)throw Error('이미 적용된 텍스처 해상도입니다.')
 for(const image of d.images){
  const a=byId.get(image.src)
  if(!a||a.width!==image.width*scale/from||a.height!==image.height*scale/from)throw Error('텍스처 해상도 또는 원본 연결 오류')
  image.src=a.id;image.width=a.width;image.height=a.height
 }
 const assetIds=[...new Set(d.images.map(a=>a.src))]
 const parts=rig.parts.map(p=>({...p,assetId:byId.get(p.assetId)?.id??p.assetId}))
 validateRigDocument(d,assetIds)
 return {...rig,textureScale:scale===1?undefined:scale,document:d as unknown as Record<string,unknown>,assetIds,parts}
}
export function restoreRigTextures(rig:BoneRig,assets:readonly Asset[]):BoneRig{
 if(!rig.textureScale)throw Error('원본 해상도 리깅입니다.')
 const map=new Map<string,Asset>()
 for(const id of rig.assetIds){const a=assets.find(a=>a.id===id),original=assets.find(x=>x.id===a?.derivedFrom);if(!a||!original||a.width!==original.width*rig.textureScale||a.height!==original.height*rig.textureScale)throw Error('복구용 원본 파츠가 없습니다. 업스케일 전 저장본을 사용하세요.');map.set(id,original)}
 return remapRigTextures(rig,map,1)
}
