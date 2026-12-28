import {decompositionRoles} from '../../packages/decomposition.ts'
import {MAX_SEMANTIC_PARTS,SAM_MAX_TOTAL_PIXELS} from '../../packages/rig-limits.ts'
// Codex app-server TurnStartParams.outputSchema constrains final assistant output.
// Use the supported homogeneous-array subset rather than tuple prefixItems:
// the more restrictive existing semantic schema still validates all values,
// unique IDs, actual geometry, hierarchy, and positive/negative labels.
function object(properties:Record<string,unknown>){
 return {type:'object',properties,required:Object.keys(properties),additionalProperties:false}
}
function array(items:unknown,minItems:number,maxItems:number){return {type:'array',items,minItems,maxItems}}
const number={type:'number',minimum:0,maximum:1}
const point=array(number,2,2),samPoint=array(number,3,3)
export function visibleOutputSchema(width:number,height:number,sam:boolean){
 const limit=sam?Math.min(MAX_SEMANTIC_PARTS,Math.floor(SAM_MAX_TOTAL_PIXELS/(width*height))):MAX_SEMANTIC_PARTS
 const polygon=array(point,3,96)
 return object({parts:array(object({
  id:{type:'string'},name:{type:'string'},role:{type:'string',enum:[...decompositionRoles]},
  side:{type:'string',enum:['left','right','center']},zOrder:{type:'integer',minimum:0,maximum:255},
  points:polygon,holes:array(polygon,0,8),samPoints:array(samPoint,0,16),
 }),1,limit)})
}
export function samCorrectionOutputSchema(width:number,height:number){
 return object({answer:{type:'string'},correction:{anyOf:[{type:'null'},object({kind:{type:'string',enum:['sam_plan']},plan:visibleOutputSchema(width,height,true)})]}})
}

// Exact IDs and count from the approved cut. Null represents an absent
// optional field; the shared parser removes that placeholder.
export function anchorOrderOutputSchema(ids:string[]){
 const id={type:'string',enum:ids},polygon=array(point,3,96)
 return object({parts:array(object({
  id,parentId:{anyOf:[{type:'null'},{type:'string',enum:['base',...ids]}]},
  zOrder:{type:'integer',minimum:0,maximum:255},pivot:point,
  joint:{anyOf:[{type:'null'},point]},occludedBy:array(id,0,16),
  repairPoints:{anyOf:[{type:'null'},polygon]},repairHoles:array(polygon,0,8)
 }),ids.length,ids.length)})
}

// DDAY order analysis is intentionally compact for full illustrations.
// Nullable optionals avoid unsupported tuple prefixItems / optional required keys.
export function ddayOrderOutputSchema(maxParts:number,sourceFirst=false,samday=false,eeco=false){
 const region=array(number,4,4)
 return object({parts:array(object({
  id:{type:'string'},name:{type:'string'},role:{type:'string',enum:[...decompositionRoles]},
  side:{type:'string',enum:['left','right','center']},region,
  contextRegion:{anyOf:[{type:'null'},region]},
  revealTarget:{anyOf:[{type:'null'},object({name:{type:'string'},region,...(samday?{samPoints:array(samPoint,0,16)}:{})})]},
  ...(eeco?{samPoints:array(samPoint,0,16)}:{}),
  ...(samday?{samPoints:array(samPoint,0,16),needsRestore:{type:'boolean'}}:{}),
  ...(sourceFirst?{visibleRegion:{anyOf:[{type:'null'},region]},description:{type:'string'},excludes:{type:'string'},occludedBy:array({type:'string'},0,63),visibleArea:{anyOf:[{type:'null'},array(number,2,2)]},hiddenFraction:{anyOf:[{type:'null'},array(number,2,2)]}}:{}),
 }),2,maxParts)})
}
