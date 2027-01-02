import type {CameraTracking} from './schema'
export type CameraFrame={scale:number;x:number;y:number}
export const identityCamera:CameraFrame={scale:1,x:0,y:0}
export const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v))
/** Frame-rate independent smoothing; 0 is immediate, 1 is deliberately slow. */
export function trackingEase(dtMs:number,smoothness:number){
 if(smoothness<=0)return 1
 return 1-Math.exp(-Math.max(0,Math.min(250,dtMs))/(24+smoothness*420))
}
/** Pan the logical scene opposite the cursor. Fixed uniform overscan covers
 * the largest single-axis pan, preserving artwork aspect and letterboxes. */
export function cameraFrame(w:number,h:number,config:CameraTracking|undefined,x:number,y:number):CameraFrame{
 if(!config?.enabled||!w||!h)return identityCamera
 const scale=1+2*Math.max(config.x,config.y)
 return {scale,x:(1-scale)*w/2-clamp(x,-1,1)*config.x*w,y:(1-scale)*h/2-clamp(y,-1,1)*config.y*h}
}
export function invertCamera(frame:CameraFrame,x:number,y:number):[number,number]{
 return [(x-frame.x)/frame.scale,(y-frame.y)/frame.scale]
}
