import type {Layer} from './schema'

// The scene's keyframes store absolute poses. Resize their scales together,
// not the OpenBone document or the relative size animation.
export function layerScaleRange(l:Layer){
 const scale=l.keys[0]?.scale??l.pose.scale
 const sizes=[l.pose.scale,...l.keys.map(k=>k.scale)]
 return {scale,min:scale*.01/Math.min(...sizes),max:scale*10/Math.max(...sizes)}
}
export function resizeLayer(l:Layer,requested:number):Pick<Layer,'pose'|'keys'>{
 const {scale,min,max}=layerScaleRange(l)
 if(!Number.isFinite(requested))return {pose:l.pose,keys:l.keys}
 const factor=Math.max(min,Math.min(max,requested))/scale
 // Only remove roundoff at the valid schema boundaries.
 const resized=(n:number)=>Math.max(.01,Math.min(10,n*factor))
 return {pose:{...l.pose,scale:resized(l.pose.scale)},keys:l.keys.map(k=>({...k,scale:resized(k.scale)}))}
}
