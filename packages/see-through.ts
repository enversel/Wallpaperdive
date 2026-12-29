import {semanticPlan,type SemanticPlan,type SemanticPart,type RasterOwnership} from './decomposition.ts'
export const SEE_THROUGH_ID='see-through-v3-nf4'
export const SEE_THROUGH_BF16_ID='see-through-v3-bf16'
export const isSeeThroughEngineId=(id:string):id is typeof SEE_THROUGH_ID|typeof SEE_THROUGH_BF16_ID=>id===SEE_THROUGH_ID||id===SEE_THROUGH_BF16_ID
/** The original See-through masks form immutable ownership zones. For a
 * user-selected zone allow only NEW SAM parts, preserve all old entries.
 * Remaining pixels in that zone stay in their existing owner (or residual). */
export function scopedSeeRefinement(first:SemanticPlan,proposal:SemanticPlan,scope:string):SemanticPlan{
 const current=semanticPlan.parse(first),candidate=semanticPlan.parse(proposal)
 if(scope!=='base'&&!current.parts.some(p=>p.id===scope))throw Error('세분화할 See-through 파트가 없습니다.')
 const ids=new Set(current.parts.map(p=>p.id))
 const added=candidate.parts.filter(p=>!ids.has(p.id)).sort((a,b)=>a.zOrder-b.zOrder)
 if(!added.length)throw Error('선택한 영역에 새 독립 파트가 제안되지 않았습니다.')
 const stable=current.parts.slice().sort((a,b)=>a.zOrder-b.zOrder)
 const index=scope==='base'?stable.length:stable.findIndex(p=>p.id===scope)+1
 stable.splice(index,0,...added)
 return semanticPlan.parse({parts:stable.map((p,i)=>({...p,zOrder:i+1,parentId:null,joint:undefined,repairPoints:undefined,repairHoles:undefined,occludedBy:undefined}))})
}
/** Reassign only pixels inside the selected coarse owner. SAM masks outside
 * that owner are ignored; no other owner can be displaced. */
export function refineSeeOwnership(first:SemanticPlan,raster:RasterOwnership,proposal:SemanticPlan,scope:string,sam:RasterOwnership,rgba:Uint8Array){
 const scoped=scopedSeeRefinement(first,proposal,scope)
 const oldIds=new Set(first.parts.map(p=>p.id)),added=scoped.parts.filter(p=>!oldIds.has(p.id))
 if(raster.owners.length!==sam.owners.length||rgba.length!==raster.owners.length*4||
    sam.ids.length!==added.length||new Set(sam.ids).size!==added.length||added.some(p=>!sam.ids.includes(p.id)))
  throw Error('SAM 세분화 마스크 좌표 또는 ID 불일치')
 const oldScope=scope==='base'?0:raster.ids.indexOf(scope)+1
 if(scope!=='base'&&oldScope<=0)throw Error('세분화 범위 불일치')
 const targetIds=scoped.parts.map(p=>p.id),oldMap=[0,...raster.ids.map(id=>targetIds.indexOf(id)+1)],newMap=[0,...sam.ids.map(id=>targetIds.indexOf(id)+1)]
 if(oldMap.slice(1).some(n=>n<1)||newMap.slice(1).some(n=>n<1))throw Error('기존 파트 ID 불일치')
 const counts=new Uint32Array(targetIds.length+1),owners=new Uint8Array(raster.owners.length)
 for(let i=0;i<owners.length;i++){
  if(!rgba[i*4+3])continue
  const original=raster.owners[i],extra=sam.owners[i]
  if(original>=oldMap.length||extra>=newMap.length)throw Error('픽셀 라벨 범위 오류')
  const label=original===oldScope&&extra?newMap[extra]:oldMap[original]
  owners[i]=label;counts[label]++
 }
 for(const p of added)if(!counts[targetIds.indexOf(p.id)+1])throw Error(p.name+': 선택 범위 안에 배정된 픽셀이 없습니다. 다른 파트는 그대로 유지됩니다.')
 // An exhausted coarse parent no longer owns pixels; skip it rather than
 // failing the whole approved split. Its children keep all original pixels.
 const parts:SemanticPart[]=scoped.parts.filter((_,i)=>counts[i+1]>0)
 const ids=parts.map(p=>p.id),translate=[0,...targetIds.map(id=>ids.indexOf(id)+1)]
 const compactCounts=new Uint32Array(ids.length+1)
 for(let i=0;i<owners.length;i++){owners[i]=translate[owners[i]];if(rgba[4*i+3])compactCounts[owners[i]]++}
 return {plan:semanticPlan.parse({parts}),raster:{ids,owners,overlapPixels:raster.overlapPixels},counts:compactCounts,added:added.map(p=>p.id)}
}
