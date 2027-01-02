// Browser-only rendering functions are initialized explicitly by the host. No own RAF/timers,
// network APIs, scripts or input listeners (the Wallpaper Engine host owns input and clock).
import type { OpenBoneDocument } from '@openbone/core'
import { OpenBoneInstance } from '@openbone/runtime'
import { HalfOcclusionCanvasRenderer,rigHalfOcclusion } from './half-occlusion-renderer'
import { WebGLRenderer } from '@openbone/render-webgl'
import {RIG_MAX_IMAGES} from './rig-limits.ts'
import { validateRigDocument } from './openbone-contract'
import {clipTrigger,playableClips} from './rig-clips'
import {autoBlinkClip} from './auto-blink'
import {createGazeController,hasNamedGazeParts,readGazeAlpha,type GazeTarget} from './cursor-gaze'
export {validateRigDocument,OPENBONE_VERSION} from './openbone-contract'

type PointerType='move'|'down'|'up'
type InputEvent={type:PointerType;x:number;y:number}
type View={x:number;y:number;zoom:number}
export function instantiateRig(document:unknown,assetIds:readonly string[]){
 const doc=validateRigDocument(document,assetIds)
 const instance=new OpenBoneInstance(doc)
 instance.useStateMachine('Character')
 instance.advance(0)
 return instance
}

export interface RigPlayer{
 readonly document:OpenBoneDocument
 readonly canvas:HTMLCanvasElement
 readonly ready:boolean
 readonly states:Record<string,string|null>
 readonly backend:'webgl2'|'canvas2d'
 advance(seconds:number):void
 draw():HTMLCanvasElement
 pointer(type:PointerType,x:number,y:number):void
 gaze(target:GazeTarget|null,seconds:number):boolean
 gazeStatus():{checked:boolean;eyes:number}
 setHover(value:boolean):void
 click():void
 playClip(animation:string):boolean
 resize(width:number,height:number):void
 pause():void
 resume():void
 reset():void
 seek(seconds:number):void
 dispose():void
}
/** Host supplies only previously approved/content-addressed asset IDs' URLs (local/data/blob).
 * Document src is never fetched directly, no raw OpenBone player loop. */
export async function loadRig(document:unknown,resolveImage:(assetId:string)=>string,onReady?:()=>void):Promise<RigPlayer>{
 // Asset allowlist is also validated by storage; here use reference hashes in the verified
 // document, then ask host resolver for those only. Validation before any image decode.
 const candidate=document as {images?:unknown}
 if(!candidate||!Array.isArray(candidate.images)||candidate.images.length>RIG_MAX_IMAGES)throw Error('리깅 문서 오류')
 const assetIds=candidate.images.map(v=>(v as {src?:string})?.src??'')
 const doc=validateRigDocument(document,assetIds)
 const entries=await Promise.all(doc.images.map(async a=>{
   const url=resolveImage(a.src)
   if(typeof url!=='string'||!url)throw Error('리깅 이미지 경로 거부')
   const resolved=new URL(url,location.href),localFolder=new URL('./',location.href)
   if(!(resolved.protocol==='data:'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(url))&&
      !(resolved.protocol==='blob:'&&resolved.origin===location.origin)&&
      !(resolved.protocol==='file:'&&location.protocol==='file:'&&resolved.href.startsWith(localFolder.href))&&
      !(['http:','https:'].includes(resolved.protocol)&&resolved.origin===location.origin))throw Error('리깅 이미지 경로 거부')
   const img=new Image()
   img.src=url
   await img.decode()
   if(img.naturalWidth!==a.width||img.naturalHeight!==a.height)throw Error('리깅 이미지 해상도 불일치')
   return [a.id,img] as const
 }))
 const images=new Map(entries), resolver=(id:string)=>images.get(id)
 let canvas=documentElement(), ctx:HalfOcclusionCanvasRenderer|undefined, gl:WebGLRenderer|undefined
 let backend:RigPlayer['backend']='webgl2'
 let disposed=false,paused=false,dirty=true,elapsed=0,lastClick=-Infinity,acceptedDown=false
 let move:InputEvent|null=null
 let queued:InputEvent[]=[]
 let instance=instantiateRig(doc,assetIds)
 let view:View={x:0,y:0,zoom:1}
 let gazeTarget:GazeTarget|null=null,gazeSeconds=0,gazeAttempted=false
 let gazeController:ReturnType<typeof createGazeController>|undefined
 function renderSkeleton(){
  const sk=instance.skeleton
  if(!gazeController?.count)return sk
  // Both native renderers consume drawList. This facade supplies only a
  // render-time vertex/mask overlay; animations and pointer hit data remain
  // the original native skeleton. No mutation or per-frame pose accumulation.
  const allowed=Object.values(player.states).every(s=>s==='Idle'||s==='Hover')
  const items=gazeController.decorate(sk.drawList(),gazeTarget,gazeSeconds,allowed)
  gazeSeconds=0
  const drawable=Object.create(sk) as typeof sk
  drawable.drawList=()=>items
  return drawable
 }
 function documentElement(){const c=window.document.createElement('canvas');c.width=doc.width;c.height=doc.height;return c}
 function fallback(){
  gl?.dispose()
  gl=undefined
  const w=canvas.width,h=canvas.height
  canvas.removeEventListener('webglcontextlost',lose)
  canvas=documentElement();canvas.width=w;canvas.height=h
  const context=canvas.getContext('2d',{alpha:true,willReadFrequently:!!rigHalfOcclusion(doc).length})
  if(!context)throw Error('리깅 Canvas2D 초기화 실패')
  ctx?.dispose();ctx=new HalfOcclusionCanvasRenderer(context,resolver,()=>window.document.createElement('canvas').getContext('2d',{willReadFrequently:true})!)
  backend='canvas2d';dirty=true
 }
 function lose(e:Event){e.preventDefault();if(!disposed)fallback()}
 try{
  // The host composites our frame later, even when paused. Ask for preserved pixels before
  // upstream renderer obtains this context (WebGL default would erase the prior frame).
  // Half-occlusion is a localized alpha-aware compositor on native Canvas2D.
  // Unfiltered rigs keep their usual hardware-accelerated renderer.
  if(rigHalfOcclusion(doc).length)throw Error('half-occlusion requires Canvas2D compositor')
  const context=canvas.getContext('webgl2',{premultipliedAlpha:true,alpha:true,antialias:true,stencil:true,preserveDrawingBuffer:true})
  if(!context||doc.images.some(a=>Math.max(a.width,a.height)>context.getParameter(context.MAX_TEXTURE_SIZE)))throw Error('WebGL2 texture capacity unavailable')
  gl=new WebGLRenderer(canvas,resolver);canvas.addEventListener('webglcontextlost',lose)
 }
 catch{fallback()}
 function draw(){
  if(!disposed&&dirty){
   dirty=false
   const sk=renderSkeleton()
   if(gl){
    try{gl.render(sk,view,[0,0,0,0])}
    catch{fallback();ctx!.render(sk,{view,background:null});dirty=false}
   }else ctx!.render(sk,{view,background:null})
  }
  return canvas
 }
 const player:RigPlayer={
  get document(){return doc},get canvas(){return canvas},get ready(){return !disposed},get states(){return Object.fromEntries(Object.entries(instance.stateMachine?.activeStates??{}).filter(([name])=>name!=='AutoBlink'))},get backend(){return backend},
  advance(seconds){
   if(disposed||paused)return
   if(!Number.isFinite(seconds)||seconds<0)return
   if(move){queued.push(move);move=null}
   for(const e of queued){
    const [x,y]=instance.artboardToSkeleton(e.x,e.y)
    // Gate pointer gestures before forwarding to native listeners, not just manual click().
    // Always release a forwarded press, even if another gesture fired during the hold.
    if(e.type==='down'){
     if(acceptedDown||elapsed-lastClick<.4||Object.values(player.states).some(s=>s!=='Idle'&&s!=='Hover'))continue
     acceptedDown=true
    }
    if(e.type==='up'){
     if(!acceptedDown)continue
     acceptedDown=false
     lastClick=elapsed
    }
    instance.pointer(e.type,x,y)
   }
   queued=[]
   // Fixed substeps, clamp a discontinuous host resume instead of huge simulation jump.
   let dt=Math.min(seconds,.2)
   elapsed+=dt
   while(dt>1e-7){const step=Math.min(dt,1/60);instance.advance(step);dt-=step}
   if(seconds===0)instance.advance(0)
   dirty=true
  },
  draw,
  pointer(type,x,y){
   if(disposed||paused||!Number.isFinite(x)||!Number.isFinite(y)||!['move','down','up'].includes(type))return
   const event={type,x:Math.max(-32768,Math.min(32768,x)),y:Math.max(-32768,Math.min(32768,y))}
   if(type==='move'){move=event;return}
   if(move){queued.push(move);move=null}
   if(queued.length<32)queued.push(event)
  },
  gaze(target,seconds){
   if(disposed)return false
   if(target&&!gazeAttempted){
    gazeAttempted=true
    if(hasNamedGazeParts(doc))try{gazeController=createGazeController(doc,id=>{const img=images.get(id);return img&&readGazeAlpha(img)})}catch{/* unsupported eye textures stay untouched */}
   }
   if(!gazeController?.count)return false
   const changed=target?.x!==gazeTarget?.x||target?.y!==gazeTarget?.y||target?.config.strength!==gazeTarget?.config.strength||target?.config.smoothness!==gazeTarget?.config.smoothness
   gazeTarget=target;gazeSeconds=Math.max(0,Math.min(.25,Number.isFinite(seconds)?seconds:0))
   const tracking=changed||gazeController.moving
   if(tracking)dirty=true
   return tracking
  },
  gazeStatus(){return {checked:gazeAttempted,eyes:gazeController?.count??0}},
  setHover(value){if(!disposed&&!paused)instance.stateMachine?.setBool('hovered',value)},
  click(){
   if(disposed||paused||elapsed-lastClick<.4||Object.values(player.states).some(s=>s!=='Idle'&&s!=='Hover'))return
   lastClick=elapsed;instance.stateMachine?.fire('interact')
  },
  playClip(animation){
   const clip=playableClips(doc).find(a=>a.id===animation)
   if(!clip||disposed||paused||elapsed-lastClick<.4||Object.values(player.states).some(s=>s!=='Idle'&&s!=='Hover'))return false
   lastClick=elapsed
   instance.stateMachine?.fire(clip.name==='React'?'interact':clipTrigger(clip.id))
   return true
  },
  resize(width,height){
   if(disposed||!Number.isFinite(width)||!Number.isFinite(height))return
   const w=Math.max(1,Math.min(4096,Math.round(width))),h=Math.max(1,Math.min(4096,Math.round(height)))
   if(w===canvas.width&&h===canvas.height)return
   canvas.width=w;canvas.height=h
   const zoom=Math.min(w/doc.width,h/doc.height)
   view={x:(w-doc.width*zoom)/2,y:(h-doc.height*zoom)/2,zoom}
   dirty=true
  },
  pause(){
   if(disposed)return
   if(acceptedDown){
    instance.pointer('up',...instance.artboardToSkeleton(-32768,-32768))
    instance.advance(0);acceptedDown=false;dirty=true
   }
   paused=true;queued=[];move=null
  },
  resume(){if(!disposed)paused=false},
  reset(){
   if(disposed)return
   gazeController?.reset();gazeTarget=null;gazeSeconds=0;instance.dispose();instance=instantiateRig(doc,assetIds);elapsed=0;lastClick=-Infinity;acceptedDown=false;queued=[];move=null;dirty=true
  },
  seek(seconds){
   if(disposed||!Number.isFinite(seconds)||seconds<0)return
   player.reset()
   // Only time-seek an idle pose; interactive states are not reconstructed from
   // synthetic click history. The host may resume live playback from this frame.
   const duration=doc.animations.find(a=>a.name==='Idle')?.duration??6
   elapsed=autoBlinkClip(doc)?seconds:seconds%duration
   instance.advance(elapsed);dirty=true
  },
  dispose(){
   if(disposed)return
   disposed=true;queued=[];move=null;gazeController=undefined;gazeTarget=null
   canvas.removeEventListener('webglcontextlost',lose)
   gl?.dispose();gl=undefined;ctx?.dispose();ctx=undefined;instance.dispose();images.clear()
   canvas.width=canvas.height=1
  }
 }
 draw();onReady?.()
 return player
}
