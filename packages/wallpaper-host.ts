import {resolveWeLocale} from './wallpaper-i18n'
import { render } from './renderer'
import { defaultView,merge,scalarValues, type Values } from './properties'
import { createWallpaperPanel } from './wallpaper-panel'
import type { Project } from './schema'
declare global {
  interface Window {
    scene: Project & {settingsKey?:string}
    rigTextures?: Record<string,string>
    wallpaperPropertyListener: {
      applyGeneralProperties: (p: { fps?: number; language?: string }) => void
      applyUserProperties: (p: Values) => void
      setPaused: (paused: boolean) => void
    }
    wallpaperRequestRandomFileForProperty?: (
      key: string,
      cb: (key: string, path: string) => void,
    ) => void
    wallpaperRegisterMediaStatusListener?: (callback:(event:{enabled:boolean})=>void)=>void
    wallpaperRegisterMediaPropertiesListener?: (callback:(event:{title:string;artist:string})=>void)=>void
    wallpaperRegisterMediaThumbnailListener?: (callback:(event:{thumbnail:string})=>void)=>void
    wallpaperRegisterMediaPlaybackListener?: (callback:(event:{state:number})=>void)=>void
    wallpaperRegisterMediaTimelineListener?: (callback:(event:{position:number;duration:number})=>void)=>void
    wallpaperRegisterAudioListener?: (callback: (values: number[]) => void) => void
  }
}
export function bootWallpaper() {
  const scene = window.scene
  const canvas = document.querySelector('canvas')!
  const player = render(canvas, scene, (id) => window.rigTextures?.[id] || './' + id)
  let language=resolveWeLocale(navigator.language)
  player.locale(language)
  document.documentElement.lang=language
  const authored={...scene.effects},authoredFit=scene.fit
  let folderRequest = 0
  // WE cannot write its own native property controls from JS. Retain panel-only
  // changes locally until the corresponding native value actually changes.
  // Both stores are scalar, validated, and scoped to the exported project.
  const storageKey=scene.settingsKey?'wallpaperdive-settings-v1-'+scene.settingsKey:''
  let local:Values={}, native:Values={}
  if(scene.wallpaperPanel!==false&&storageKey){
    try{
      const saved=JSON.parse(localStorage.getItem(storageKey)||'{}')
      local=scalarValues(scene,saved.local);native=scalarValues(scene,saved.native)
    }catch{/* storage disabled or malformed */}
  }
  function save(){
    if(scene.wallpaperPanel===false||!storageKey)return
    try{localStorage.setItem(storageKey,JSON.stringify({local,native}))}catch{/* private mode / file origin */}
  }
  let sync:ReturnType<typeof createWallpaperPanel>|undefined
  function refresh(){
    const values={...native,...local},view=defaultView()
    scene.effects={...authored}
    scene.fit=authoredFit
    player.opacity(1)
    merge(scene,values,()=>{},player.opacity,view)
    player.view(view)
    player.update(scene)
    sync?.(values)
  }
  window.wallpaperPropertyListener = {
    applyGeneralProperties(p) {
      if (p.fps) player.limit(p.fps)
      if(p.language!==undefined){language=resolveWeLocale(p.language);document.documentElement.lang=language;player.locale(language);sync?.setLocale(language)}
    },
    applyUserProperties(p) {
      const incoming=scalarValues(scene,p)
      for(const [key,next] of Object.entries(incoming)){
        if(native[key]?.value!==next.value)delete local[key]
        native[key]=next
      }
      // Keep externally selected paths out of local storage.
      merge(scene,p,player.image)
      if (scene.properties.includes('wd_folder') && p.wd_folder) {
        const current = ++folderRequest
        player.image('')
        if (p.wd_folder.value)
          window.wallpaperRequestRandomFileForProperty?.('wd_folder', (_, file) => {
            if (current === folderRequest && file)
              player.image('file:///' + file.replaceAll('%', '%25').replaceAll('#', '%23'))
          })
      }
      refresh();save()
    },
    setPaused: player.pause,
  }
  if (scene.effects.audio) window.wallpaperRegisterAudioListener?.(player.audio)
  // Register immediately, before waiting on timers or image loads. Optional
  // handlers let ordinary browsers and unavailable media-integration work too.
  if(window.wallpaperRegisterMediaPropertiesListener){
    player.media({type:'status',enabled:true})
    window.wallpaperRegisterMediaStatusListener?.(e=>player.media({type:'status',enabled:e.enabled===true}))
    window.wallpaperRegisterMediaPropertiesListener(e=>player.media({type:'properties',title:e.title,artist:e.artist}))
    window.wallpaperRegisterMediaThumbnailListener?.(e=>player.media({type:'thumbnail',thumbnail:e.thumbnail}))
    window.wallpaperRegisterMediaPlaybackListener?.(e=>player.media({type:'playback',state:e.state}))
    window.wallpaperRegisterMediaTimelineListener?.(e=>player.media({type:'timeline',position:e.position,duration:e.duration}))
  }
  if(scene.wallpaperPanel!==false&&scene.properties.some(k=>k!=='wd_folder'&&k!=='wd_background'&&k!=='wd_caption')){
    sync=createWallpaperPanel(scene,values=>{Object.assign(local,scalarValues(scene,values));refresh();save()},()=>{
      local={};refresh();save()
    },language)
  }
  refresh()
  function resize() {
    canvas.width = window.innerWidth
    canvas.height = window.innerHeight
    player.resize()
  }
  window.addEventListener('resize', resize)
  resize()
  function inSettings(e:MouseEvent){return e.target instanceof Element&&!!e.target.closest('#wd-settings')}
  window.addEventListener('mousemove', (e) => {if(!inSettings(e))player.pointer(e.clientX, e.clientY);else player.pointerLeave()})
  window.addEventListener('blur',player.pointerLeave)
  document.documentElement.addEventListener('mouseleave',player.pointerLeave)
  window.addEventListener('click', (e) => {
    if (!e.button&&!inSettings(e)) player.pointer(e.clientX, e.clientY, true)
  })
}
