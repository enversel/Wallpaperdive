import {render} from './renderer'
import {merge,type Values} from './properties'
import type {Project} from './schema'
declare global {
 interface Window{
 scene:Project
 wallpaperPropertyListener:{applyGeneralProperties:(p:{fps?:number})=>void,applyUserProperties:(p:Values)=>void,setPaused:(paused:boolean)=>void}
 wallpaperRegisterAudioListener?:(callback:(values:number[])=>void)=>void
 }
}
const scene=window.scene
const canvas=document.querySelector('canvas')!
const player=render(canvas,scene,id=>'./'+id)
window.wallpaperPropertyListener={
 applyGeneralProperties(p){if(p.fps)player.limit(p.fps)},
 applyUserProperties(p){merge(scene,p,player.image);player.update(scene)},
 setPaused:player.pause
}
if(scene.effects.audio)window.wallpaperRegisterAudioListener?.(player.audio)
function resize(){canvas.width=window.innerWidth;canvas.height=window.innerHeight;player.resize()}
window.addEventListener('resize',resize)
resize()
window.addEventListener('mousemove',e=>player.pointer(e.clientX,e.clientY))
window.addEventListener('click',e=>{if(!e.button)player.pointer(e.clientX,e.clientY,true)})
