import type {Locale} from './i18n'
import type { Layer, Pose, Project, RigClickRegion, GazeTracking } from './schema'
import {cameraFrame,identityCamera,invertCamera,trackingEase,clamp,type CameraFrame} from './pointer-camera'
import {defaultView,type ViewSettings} from './properties'
import {drawClock,clockTickPeriod} from './clock'
import {demoMedia,emptyMedia,mediaEvent,drawMediaWidget,type MediaEvent} from './media-widget'
import {clickSprites,sampleClickSprite,MAX_CLICK_SPRITES,type ClickSprite} from './click-image'

// Installed only in the editor and rig-capable export bundle. Ordinary scenes
// never import OpenBone or start an additional animation loop.
export interface FrameRig {
  canvas: HTMLCanvasElement
  advance(seconds: number): void
  draw(): void
  pointer(type: 'move' | 'down' | 'up', x: number, y: number): void
  resize(width:number,height:number): void
  playClip?(animation:string):boolean
  dispose(): void
  reset?(): void
  seek?(seconds:number): void
  gaze?(target:{x:number;y:number;config:GazeTracking}|null,seconds:number):boolean
  gazeStatus?():{checked:boolean;eyes:number}
  pause?(): void
  resume?(): void
}
type RigLoader = (doc: Record<string,unknown>, resolveImage: (id:string)=>string) => Promise<FrameRig>
let loadBoneRig: RigLoader | undefined
export function setRigLoader(loader: RigLoader) { loadBoneRig = loader }


export function inRegion(u:number,v:number,r:{area:'rect'|'circle';hx:number;hy:number;hw:number;hh:number}){
    const a=(u-r.hx)*2/r.hw,b=(v-r.hy)*2/r.hh
    return r.area==='circle'?a*a+b*b<=1:Math.abs(a)<=1&&Math.abs(b)<=1
  }
export function findRigClickRegion(zones:readonly RigClickRegion[],u:number,v:number){
 return zones.findLast(r=>inRegion(u,v,r))
}
export function sample(l: Layer, t: number, out: Pose) {
  const keys = l.keys
  if (!keys.length) {
    Object.assign(out, l.pose)
    if (l.frames > 1) out.frame = (l.pose.frame + Math.floor(t * l.rate)) % l.frames
    return out
  }
  let i = 0
  while (i < keys.length - 1 && keys[i + 1].time <= t) i++
  const a = keys[i],
    b = keys[i + 1] || a
  let v = a === b || a.ease === 'step' ? 0 : Math.max(0, (t - a.time) / (b.time - a.time))
  if (a.ease === 'smooth') v = v * v * (3 - 2 * v)
  out.x = a.x + (b.x - a.x) * v
  out.y = a.y + (b.y - a.y) * v
  out.rotation = a.rotation + (b.rotation - a.rotation) * v
  out.opacity = a.opacity + (b.opacity - a.opacity) * v
  out.scale = a.scale + (b.scale - a.scale) * v
  out.frame = a.frame
  return out
}

export function layout(w: number, h: number, fit: Project['fit']) {
  const scale = fit === 'cover' ? Math.max(w / 16, h / 9) : Math.min(w / 16, h / 9)
  return fit === 'stretch' ? { w, h } : { w: 16 * scale, h: 9 * scale }
}

// All content is placed in the same 16:9 composition. Fit is a camera
// transform of that composition, never a different fit policy per asset.
export function composition(w:number,h:number,fit:Project['fit']){
  const frame=layout(w,h,fit)
  const logical=fit==='stretch'?layout(w,h,'contain'):frame
  return {w:logical.w,h:logical.h,x:(w-frame.w)/2,y:(h-frame.h)/2,
    sx:frame.w/logical.w,sy:frame.h/logical.h}
}

export function render(
  canvas: HTMLCanvasElement,
  p: Project,
  src: (id: string) => string,
  onFrame?: (time: number) => void,
) {
  const ctx = canvas.getContext('2d', { alpha: false })!
  let w = canvas.width,
    h = canvas.height,
    scene = composition(w, h, p.fit)
  const cache = new Map<string, HTMLImageElement>()
  const rigs = new Map<string,{document:Layer['boneRig'];player?:FrameRig;failed?:boolean}>()
  function disposeRig(id:string){ const old=rigs.get(id);rigs.delete(id);old?.player?.dispose() }
  function updateRigs(next:Project) {
    for(const [id,r] of rigs) if(!next.layers.some(l=>l.id===id&&l.visible&&l.boneRig?.enabled&&l.boneRig===r.document)) disposeRig(id)
    for(const l of next.layers){
      if(!loadBoneRig || !l.visible || !l.boneRig?.enabled || rigs.has(l.id))continue
      const bone=l.boneRig,entry:{document:Layer['boneRig'];player?:FrameRig;failed?:boolean}={document:bone}
      rigs.set(l.id,entry)
      void loadBoneRig(bone.document,src).then(player=>{
        if(!alive||rigs.get(l.id)!==entry){player.dispose();return}
        entry.player=player;if(paused||!playing)player.pause?.();player.seek?.(time);wake()
      }).catch(()=>{if(rigs.get(l.id)===entry){entry.failed=true;console.warn('OpenBone layer could not load; rendering the original image.');wake()}})
    }
  }
  let front = 0,
    back = 0,
    opacity = 1
  let view=defaultView(), subject=''
  let replacement: HTMLImageElement | undefined
  const hitCanvas = onFrame ? document.createElement('canvas') : null
  if (hitCanvas) hitCanvas.width = hitCanvas.height = 1
  const pixel = hitCanvas?.getContext('2d', { willReadFrequently: true })
  const bounds = new Map<
    string,
    {
      x: number
      y: number
      a: number
      b: number
      width: number
      height: number
      sx: number
      sy: number
      sw: number
      sh: number
    }
  >()
  let lastRigTarget = ''
  let alive = true,
    paused = false,
    playing = true,
    editing = false,
    outline = '',
    hover = '',
    fps = 30,
    raf = 0,
    timer = 0
  let stamp = performance.now(),
    last = -Infinity,
    elapsed = 0,
    time = 0
  let mx = 0,
    my = 0,
    tx = 0,
    ty = 0,
    peak = 0.001,
    received = -1e6,
    signal = 0,
    level = 0
  let pointerPosition:[number,number]|undefined,camX=0,camY=0,camera:CameraFrame=identityCamera
  let burstX = 0,
    burstY = 0,
    burst = -10
  let clockStamp=-1,clockUnit=60000,clockDate=new Date()
  let language:Locale='ko-KR'
  let media=onFrame?demoMedia(performance.now()):emptyMedia(),mediaCover:HTMLImageElement|undefined
  let mediaBlur:HTMLCanvasElement|undefined
  function changeMedia(event:MediaEvent){
    const next=mediaEvent(media,event,performance.now())
    if(next.thumbnail!==media.thumbnail){
      mediaCover=undefined
      if(next.thumbnail){const image=new Image();image.onload=()=>{if(mediaCover===image)wake()};image.onerror=()=>{if(mediaCover===image){mediaCover=undefined;wake()}};mediaCover=image;image.src=next.thumbnail}
    }
    media=next;wake()
  }
  const imageBursts:ClickSprite[]=[]
  let clickSeed=0
  const active = new Map<string, number>()
  const regionActive=new Map<string,number>()
  const pose = { x: 0, y: 0, opacity: 1, scale: 1, rotation: 0, frame: 0 }
  const parentPose = { ...pose }
  const dots = Array.from({ length: 600 }, (_, i) => ({
    x: (i * 0.6180339) % 1,
    y: Math.sin(i * 74) ** 2,
    scale: 0.35 + (i % 13) / 15,
  }))
  const tau = 2 * Math.PI
  function wake() {
    if (alive && !paused && !raf) raf = requestAnimationFrame(tick)
  }
  function update(next: Project) {
    p = next
    updateRigs(next)
    front = p.layers.findLastIndex((l) => l.visible)
    back = p.layers.findIndex((l) => l.visible)
    subject=(p.layers.findLast(l=>l.visible&&!l.rig&&l.boneRig?.enabled)??p.layers.findLast(l=>l.visible&&!l.rig))?.id??''
    scene = composition(w, h, p.fit)
    const needed=new Set<string>()
    for(const l of p.layers)if(l.visible&&(!l.rig||p.layers.some(x=>x.id===l.rig!.parent&&x.visible))){
      if(l.assetId)needed.add(l.assetId)
      if(l.trigger!=='off'&&l.action==='image'&&l.clickImage)needed.add(l.clickImage.assetId)
    }
    for(const id of cache.keys())if(!needed.has(id))cache.delete(id)
    for(const id of needed)if(!cache.has(id)){
      const img=new Image();img.onload=wake;img.src=src(id);cache.set(id,img)
    }
    for(let i=imageBursts.length-1;i>=0;i--){
      const b=imageBursts[i],l=p.layers.find(l=>l.id===b.layer)
      if(!l?.visible||(l.rig&&!p.layers.some(x=>x.id===l.rig!.parent&&x.visible))||l.action!=='image'||l.trigger==='off'||l.clickImage?.assetId!==b.effect.assetId||!needed.has(b.effect.assetId))imageBursts.splice(i,1)
    }
    for (const id of active.keys()) if (!p.layers.some((l) => l.id === id)) active.delete(id)
    const regionKeys=new Set(p.layers.flatMap(l=>(l.rigClickRegions??[]).map(r=>l.id+':'+r.id)))
    for(const k of regionActive.keys())if(!regionKeys.has(k))regionActive.delete(k)
    for (const id of bounds.keys()) if (!p.layers.some((l) => l.id === id)) bounds.delete(id)
    wake()
  }
  function resize() {
    w = canvas.width
    h = canvas.height
    scene = composition(w, h, p.fit)
    wake()
  }
  function localPoint(l:Layer,x:number,y:number){
    const g=bounds.get(l.id);if(!g)return
    const dx=x-g.x,dy=y-g.y
    return {u:(dx*g.a+dy*g.b)/g.width+l.ax,v:(dy*g.a-dx*g.b)/g.height+l.ay}
  }
  function logicalPointer(x:number,y:number):[number,number]{return invertCamera(camera,(x-scene.x)/scene.sx,(y-scene.y)/scene.sy)}
  function insideFrame(x:number,y:number){return x>=scene.x&&y>=scene.y&&x<scene.x+scene.w*scene.sx&&y<scene.y+scene.h*scene.sy}
  function hit(x:number,y:number,select=false){
    if(!insideFrame(x,y))return
    return hitScene(...logicalPointer(x,y),select)
  }
  function hitScene(x: number, y: number, select = false) {
    if(x<0||y<0||x>=scene.w||y>=scene.h)return
    for (let i = p.layers.length - 1; i >= 0; i--) {
      const l = p.layers[i],
        g = bounds.get(l.id)
      if (
        !l.visible ||
        (l.rig && !p.layers.find((x) => x.id === l.rig!.parent)?.visible) ||
        !g ||
        (select ? l.locked : l.trigger === 'off' && !l.boneRig?.enabled)
      )
        continue
      const dx = x - g.x,
        dy = y - g.y
      const u = (dx * g.a + dy * g.b) / g.width + l.ax,
        v = (dy * g.a - dx * g.b) / g.height + l.ay
      if (select) {
        if (u < 0 || v < 0 || u >= 1 || v >= 1) continue
        const image = l.assetId && cache.get(l.assetId)
        if (image && pixel) {
          pixel.clearRect(0, 0, 1, 1)
          pixel.drawImage(
            image,
            Math.floor(g.sx + u * g.sw),
            Math.floor(g.sy + v * g.sh),
            1,
            1,
            0,
            0,
            1,
            1,
          )
          if (pixel.getImageData(0, 0, 1, 1).data[3] < 12) continue
        }
        return l
      }
      if(l.boneRig?.enabled && u>=0 && u<1 && v>=0 && v<1) return l
      if (inRegion(u,v,l)) return l
    }
  }
  function fire(l: Layer | undefined, x: number, y: number) {
    if (!l || elapsed - (active.get(l.id) ?? -Infinity) < l.cooldown * 1000) return
    if(l.action==='image'){
      const effect=l.clickImage,img=effect&&cache.get(effect.assetId)
      if(!effect||!img?.naturalWidth)return
      const boundsOf=bounds.get(l.id)
      const centerX=effect.anchor==='center'&&boundsOf?boundsOf.x+(l.hx-l.ax)*boundsOf.width*boundsOf.a-(l.hy-l.ay)*boundsOf.height*boundsOf.b:x
      const centerY=effect.anchor==='center'&&boundsOf?boundsOf.y+(l.hx-l.ax)*boundsOf.width*boundsOf.b+(l.hy-l.ay)*boundsOf.height*boundsOf.a:y
      const sprites=clickSprites(l.id,effect,centerX/scene.w,centerY/scene.h,elapsed,++clickSeed)
      imageBursts.splice(0,Math.max(0,imageBursts.length+sprites.length-MAX_CLICK_SPRITES));imageBursts.push(...sprites)
    }
    active.set(l.id, elapsed)
    if (l.action === 'burst') {
      burst = elapsed
      burstX = x
      burstY = y
    }
    wake()
  }
  function pointer(x: number, y: number, click = false) {
    if (paused || editing) return
    const now = performance.now()
    if (!raf && playing) {
      elapsed += now - stamp
      stamp = now
    }
    if(!Number.isFinite(x)||!Number.isFinite(y))return
    pointerPosition=[x,y]
    const inFrame=insideFrame(x,y)
    // Parallax uses viewport-relative input, never a feedback loop through the
    // translated camera. Hit testing uses the exact last rendered transform.
    tx = clamp((x-scene.x)/scene.sx/scene.w-.5,-.5,.5)
    ty = clamp((y-scene.y)/scene.sy/scene.h-.5,-.5,.5)
    ;[x,y]=logicalPointer(x,y)
    const tracks=!!p.effects.cameraTracking?.enabled||p.layers.some(l=>l.visible&&(l.follow||l.gaze?.enabled))
    if(!view.reactions){if(p.effects.parallax||tracks)wake();return}
    const target = inFrame?hitScene(x, y):undefined
    const rigTarget = target?.boneRig?.enabled ? target : undefined
    if(lastRigTarget && lastRigTarget!==rigTarget?.id) rigs.get(lastRigTarget)?.player?.pointer('move',-1e6,-1e6)
    lastRigTarget=rigTarget?.id||''
    if(rigTarget){
      const g=bounds.get(rigTarget.id), player=rigs.get(rigTarget.id)?.player, bone=rigTarget.boneRig!
      if(g&&player){
        const dx=x-g.x,dy=y-g.y
        const u=(dx*g.a+dy*g.b)/g.width+rigTarget.ax
        const v=(dy*g.a-dx*g.b)/g.height+rigTarget.ay
        const rx=u*bone.width,ry=v*bone.height
        player.pointer('move',rx,ry)
        if(click){
          // The last-added region wins overlaps; never also fire native React.
          const zones=rigTarget.rigClickRegions??[]
          const zone=findRigClickRegion(zones,u,v)
          if(zones.length){
            if(zone){
              const key=rigTarget.id+':'+zone.id
              if(elapsed-(regionActive.get(key)??-Infinity)>=zone.cooldown*1000&&player.playClip?.(zone.animation))regionActive.set(key,elapsed)
            }
          }else{player.pointer('down',rx,ry);player.pointer('up',rx,ry)}
        }
        wake()
      }
    }
    const local=target&&localPoint(target,x,y)
    const effectTarget=target&&local&&target.trigger!=='off'&&inRegion(local.u,local.v,target)?target:undefined
    if (click && effectTarget?.trigger === 'click') fire(effectTarget, x, y)
    if (hover !== (effectTarget?.id || '')) {
      const old = p.layers.find((l) => l.id === hover)
      if (old?.trigger === 'exit') fire(old, x, y)
      if (effectTarget?.trigger === 'enter') fire(effectTarget, x, y)
      hover = effectTarget?.id || ''
    }
    if(p.effects.parallax||tracks)wake()
  }
  function pointerLeave(){
    pointerPosition=undefined;tx=0;ty=0
    if(lastRigTarget)rigs.get(lastRigTarget)?.player?.pointer('move',-1e6,-1e6)
    lastRigTarget='';hover='';wake()
  }
  function tick(now: number) {
    raf = 0
    if (paused || !alive) return
    const step = 1000 / fps
    if (now - last < step - 0.01) {
      wake()
      return
    }
    // Carry fractional refresh intervals without accumulating rounding drift.
    last = Number.isFinite(last) ? last + Math.floor((now - last + 0.01) / step) * step : now
    const dt = Math.max(0, now - stamp)
    stamp = now
    if (playing) {
      elapsed += dt
      time += dt / 1000 * view.motionSpeed/100
    }
    if (time > p.duration) time = p.loop ? time % p.duration : p.duration
    const f = p.effects
    const ease = 1 - Math.exp(-dt * 0.009)
    mx += (tx - mx) * ease
    my += (ty - my) * ease
    const tracking = Math.abs(mx - tx) + Math.abs(my - ty) > 0.0001
    const cam=!editing?f.cameraTracking:undefined
    const targetX=cam?.enabled&&pointerPosition?clamp(pointerPosition[0]/canvas.width*2-1,-1,1):0
    const targetY=cam?.enabled&&pointerPosition?clamp(pointerPosition[1]/canvas.height*2-1,-1,1):0
    if(cam?.enabled){
      const k=trackingEase(dt,cam.smoothness);camX+=(targetX-camX)*k;camY+=(targetY-camY)*k
      if(Math.abs(camX-targetX)<.0001)camX=targetX;if(Math.abs(camY-targetY)<.0001)camY=targetY
      camera=cameraFrame(scene.w,scene.h,cam,camX,camY)
    }else{camera=identityCamera;camX=0;camY=0}
    const cameraMoving=!!cam?.enabled&&(Math.abs(camX-targetX)+Math.abs(camY-targetY)>.0001)
    const trackPoint=!editing&&pointerPosition?logicalPointer(...pointerPosition):undefined
    let gazeMoving=false
    const target = f.audio && now - received < 500 ? signal : 0
    level += (target - level) * (1 - Math.exp(-dt * (target > level ? 0.03 : 0.008)))
    let animate = (tracking && !!f.parallax) || !!f.pulse || level > 0.001 || target > 0.001
    ctx.fillStyle = p.background
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    // Draw in logical composition coordinates; clip oversize layers/effects
    // so letterboxes are exclusively the project background, even during motion.
    const {w,h}=scene
    ctx.save()
    ctx.translate(scene.x,scene.y)
    ctx.scale(scene.sx,scene.sy)
    ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip()
    // Keep the composition clipping (letterbox) fixed while moving the world.
    ctx.save();ctx.translate(camera.x,camera.y);ctx.scale(camera.scale,camera.scale)
    const wave = Math.sin((tau * time) / p.duration)
    function evaluate(l: Layer, pose: Pose) {
      sample(l, time, pose)
      if(l.id===subject){pose.scale*=view.scale/100;pose.x+=view.x/100;pose.y+=view.y/100;pose.rotation+=view.rotation}
      if (
        ((l.keys.length > 1 || l.frames > 1 || l.motion !== 'none') && (p.loop || time < p.duration)) ||
        (tracking && l.follow)
      )
        animate = true
      const phase = (tau * time) / p.duration
      const power =
        l.amplitude * (l.rig ? Math.sin(phase * 2) * (l.rig.kind === 'cloth' ? -1 : 1) : wave)
      if (l.motion === 'float') pose.y += power * 0.06
      if (l.motion === 'sway') pose.rotation += power * 10
      if (l.motion === 'slide') pose.x += power * 0.06
      if (l.motion === 'breathe' && !l.rig) pose.scale *= 1 + power * 0.06
      let sy = l.motion === 'blink' ? 1 - 0.96 * Math.pow(Math.max(0, wave), 100) : 1
      if (l.rig && l.motion === 'breathe') sy = 1 + power * 0.085
      const progress = (elapsed - (active.get(l.id) ?? -1e6)) / 650
      if (progress < 1) {
        animate = true
        const v = Math.sin(Math.PI * progress)
        if (l.action === 'bounce') pose.y -= v * 0.1
        if (l.action === 'spin') pose.rotation += 360 * progress
        if (l.action === 'flash') pose.opacity *= 1 - v
      }
      return sy
    }
    for (let i = 0; i < p.layers.length; i++) {
      const l = p.layers[i]
      if (!l.visible) continue
      const img =
        i === back && replacement?.naturalWidth
          ? replacement
          : l.assetId
            ? cache.get(l.assetId)
            : undefined
      if (img && !img.naturalWidth) continue
      const liveRig=l.boneRig?.enabled ? rigs.get(l.id)?.player : undefined
      const parent = l.rig ? p.layers.find((x) => x.id === l.rig!.parent) : undefined
      if (l.rig && !parent?.visible) continue
      const sy = evaluate(l, pose)
      const parentY = parent ? evaluate(parent, parentPose) : 1
      const rows = Math.ceil(l.frames / l.columns)
      const sw = liveRig ? l.boneRig!.width : img ? (img.naturalWidth - l.gap * (l.columns - 1)) / l.columns : 16
      const sh = liveRig ? l.boneRig!.height : img ? (img.naturalHeight - l.gap * (rows - 1)) / rows : 9
      if (sw <= 0 || sh <= 0) continue
      // Parts keep the full original canvas. Their pose is relative to the base;
      // rotating at a pivot must leave the neutral composition unchanged.
      const world = parent ? parentPose : pose
      // Scale the whole composition around the viewport centre, not just the
      // selected subject. Bounds below also drive all click-region hit tests.
      const sceneScale=view.sceneScale/100
      const size = Math.max(w / sw, h / sh) * world.scale * sceneScale
      const bw = sw * size
      const bh = sh * size * parentY
      const width = bw * (parent ? pose.scale : 1),
        height = bh * sy * (parent ? pose.scale : 1)
      const root = parent ?? l
      const follow =
        root.follow + (f.parallax * ((parent ? p.layers.indexOf(parent) : i) + 1)) / p.layers.length
      let x = w / 2 + w * sceneScale * (world.x - 0.5 + mx * follow),
        y = h / 2 + h * sceneScale * (world.y - 0.5 + my * follow)
      const rootAngle = (world.rotation * tau) / 360
      const angle = rootAngle + (parent ? (pose.rotation * tau) / 360 : 0)
      if (parent && l.rig) {
        const dx = (l.rig.px - parent.ax) * bw,
          dy = (l.rig.py - parent.ay) * bh
        const ux = (l.ax - l.rig.px) * width,
          uy = (l.ay - l.rig.py) * height
        x +=
          dx * Math.cos(rootAngle) -
          dy * Math.sin(rootAngle) +
          ux * Math.cos(angle) -
          uy * Math.sin(angle) +
          w * sceneScale * (pose.x - 0.5 + mx * l.follow)
        y +=
          dy * Math.cos(rootAngle) +
          dx * Math.sin(rootAngle) +
          uy * Math.cos(angle) +
          ux * Math.sin(angle) +
          h * sceneScale * (pose.y - 0.5 + my * l.follow)
        pose.opacity *= world.opacity
      }
      let g = bounds.get(l.id)
      if (!g) {
        g = { x, y, a: 1, b: 0, width, height, sx: 0, sy: 0, sw, sh }
        bounds.set(l.id, g)
      }
      g.x = x
      g.y = y
      g.width = width
      g.height = height
      g.a = Math.cos(angle)
      g.b = Math.sin(angle)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      ctx.translate(-width * l.ax, -height * l.ay)
      ctx.globalAlpha = pose.opacity * (i === front ? opacity : 1)
      ctx.globalCompositeOperation = l.blend
      if(liveRig){
        animate = true
        // Bound the raster target to actual screen coverage and keep the artboard
        // coordinates for pointer events. Advance on the host's capped frame clock.
        const maxTextureScale=l.boneRig!.textureScale??1
        const coverage=camera.scale*Math.max(width*scene.sx/sw,height*scene.sy/sh)
        const targetScale=Math.min(maxTextureScale,2048/Math.max(sw,sh),Math.max(.1,maxTextureScale>1?Math.ceil(coverage*16)/16:coverage))
        const rw=Math.max(1,Math.round(sw*targetScale)),rh=Math.max(1,Math.round(sh*targetScale))
        if(liveRig.canvas.width!==rw||liveRig.canvas.height!==rh)liveRig.resize(rw,rh)
        if(playing)liveRig.advance(Math.min(dt/1000,0.1)*view.motionSpeed/100)
        const gaze=trackPoint&&l.gaze?.enabled?localPoint(l,...trackPoint):undefined
        if(liveRig.gaze?.(gaze?{x:gaze.u*sw,y:gaze.v*sh,config:l.gaze!}:null,Math.min(dt/1000,.25)))gazeMoving=true
        liveRig.draw()
        ctx.imageSmoothingEnabled=!l.pixel
        ctx.drawImage(liveRig.canvas,0,0,width,height)
        g.sx=0;g.sy=0;g.sw=sw;g.sh=sh
      } else if (img) {
        ctx.imageSmoothingEnabled = !l.pixel
        g.sx = (pose.frame % l.columns) * (sw + l.gap)
        g.sy = Math.floor(pose.frame / l.columns) * (sh + l.gap)
        g.sw = sw
        g.sh = sh
        ctx.drawImage(img, g.sx, g.sy, sw, sh, 0, 0, width, height)
      } else {
        ctx.fillStyle = l.color
        ctx.fillRect(0, 0, width, height)
      }
      ctx.restore()
    }
    ctx.fillStyle = ctx.strokeStyle = f.tint
    if (f.pulse || level > 0.001) {
      ctx.globalAlpha = Math.min(0.55, f.pulse * (1 + Math.sin(elapsed * 0.002)) * 0.12 + level * 0.32)
      ctx.globalCompositeOperation = 'lighter'
      ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'source-over'
    }
    if (f.weather !== 'off') {
      animate = true
      ctx.globalAlpha = f.strength
      ctx.beginPath()
      for (let i = 0; i < f.count; i++) {
        const d = dots[i],
          t = elapsed * 0.001 * f.speed * d.scale
        const x = w * d.x,
          y = h * ((d.y + t * (f.weather === 'rain' ? 0.6 : 0.054)) % 1)
        if (f.weather === 'rain') {
          ctx.moveTo(x, y)
          ctx.lineTo(x - 4, y + h * 0.026)
        } else if (f.weather === 'snow') {
          const a = x + Math.sin(i + t) * w * 0.025
          ctx.moveTo(a, y)
          ctx.arc(a, y, Math.max(1, d.scale * h * 0.004), 0, tau)
        } else {
          const s = d.scale * (1 + Math.sin(t * 3 + i)) * h * 0.002
          ctx.rect(x - s, y - 0.5, 2 * s, 1)
          ctx.rect(x - 0.5, y - s, 1, 2 * s)
        }
      }
      if (f.weather === 'rain') ctx.stroke()
      else ctx.fill()
    }
    const age = (elapsed - burst) / 840
    if (age >= 0 && age < 1 && burst >= 0) {
      animate = true
      ctx.globalAlpha = 1 - age
      for (let i = 0; i < 28; i++) {
        const radius = Math.sqrt(age) * h * 0.17 * dots[i].scale
        ctx.fillRect(burstX + Math.cos(i * 31) * radius, burstY + Math.sin(i * 31) * radius, 4, 4)
      }
    }
    ctx.globalAlpha = 1
    for(let i=0;i<imageBursts.length;){
      const b=imageBursts[i],img=cache.get(b.effect.assetId)
      if(elapsed>=b.start+b.effect.duration*1000||!img?.naturalWidth){imageBursts.splice(i,1);continue}
      animate=true;i++
      const sample=sampleClickSprite(b,elapsed,w,h)
      if(!sample)continue
      const scale=sample.size/Math.max(img.naturalWidth,img.naturalHeight),ww=img.naturalWidth*scale,hh=img.naturalHeight*scale
      ctx.save();ctx.globalAlpha=sample.opacity;ctx.imageSmoothingEnabled=true
      ctx.translate(sample.x,sample.y);ctx.rotate(sample.angle);ctx.drawImage(img,-ww/2,-hh/2,ww,hh);ctx.restore()
    }
    ctx.restore() // HUD does not participate in camera movement.
    const unit=clockTickPeriod(f.clockFormat)
    if (f.clock || f.caption) {
      ctx.textAlign='center';ctx.textBaseline='middle'
      let captionOffset=0
      if(f.clock){
        const current=Math.floor(Date.now()/unit)
        if(current!==clockStamp||unit!==clockUnit){clockStamp=current;clockUnit=unit;clockDate=new Date()}
        captionOffset=drawClock(ctx,clockDate,w*f.cx,h*f.cy,h,f.clockStyle,f.clockColor??f.tint,f.clockSize,f.clockFormat)
      }
      if(f.caption){ctx.fillStyle=f.tint;ctx.font=h*.03+'px sans-serif';ctx.fillText(f.caption,w*f.cx,h*f.cy+captionOffset,w*.95)}
    }
    if(f.media?.enabled){
      if(f.media.style==='glass'&&!mediaBlur)mediaBlur=document.createElement('canvas')
      animate=drawMediaWidget(ctx,f.media,media,performance.now(),w,h,mediaCover?.complete&&mediaCover.naturalWidth?mediaCover:undefined,mediaBlur,language)||animate
    }
    if (outline) {
      ctx.save();ctx.translate(camera.x,camera.y);ctx.scale(camera.scale,camera.scale)
      const l = p.layers.find((l) => l.id === outline),
        g = bounds.get(outline)
      if (l?.visible && g) {
        ctx.save()
        ctx.translate(g.x, g.y)
        ctx.rotate(Math.atan2(g.b, g.a))
        const zones=[...(l.trigger!=='off'?[{...l,name:'기존 반응'}]:[]),...(l.boneRig?.enabled?l.rigClickRegions??[]:[])]
        for(const zone of zones){
          ctx.save()
          ctx.translate((zone.hx-l.ax)*g.width,(zone.hy-l.ay)*g.height)
          ctx.strokeStyle='#40ffd4';ctx.lineWidth=3
          ctx.beginPath()
          const a=zone.hw*g.width/2,b=zone.hh*g.height/2
          if(zone.area==='circle')ctx.ellipse(0,0,a,b,0,0,tau)
          else ctx.rect(-a,-b,a*2,b*2)
          ctx.stroke()
          ctx.fillStyle='#40ffd4';ctx.font='14px sans-serif';ctx.textAlign='center'
          ctx.fillText(zone.name,0,-b-6)
          ctx.restore()
        }
        ctx.restore()
      }
      ctx.restore()
    }
    ctx.restore()
    onFrame?.(time)
    clearTimeout(timer)
    if (cameraMoving||gazeMoving||playing && (animate || (onFrame && (p.loop || time < p.duration)))) wake()
    else if (f.clock && playing) timer = window.setTimeout(wake, unit+5-(Date.now()%unit))
  }
  update(p)
  return {
    update,
    resize,
    media:changeMedia,
    locale(value:Locale){language=value;wake()},
    hit,
    pointer,
    pointerLeave,
    view(value:ViewSettings){
      if(view.reactions&&!value.reactions){
        if(lastRigTarget)rigs.get(lastRigTarget)?.player?.pointer('move',-1e6,-1e6)
        lastRigTarget='';hover='';active.clear();regionActive.clear();imageBursts.length=0;burst=-1e6
      }
      view={...value};wake()
    },
    opacity(value: number) {
      opacity = value
      wake()
    },
    image(url: string) {
      replacement = undefined
      if (url) {
        replacement = new Image()
        replacement.onload = wake
        replacement.src = url
      }
      wake()
    },
    guide(id: string, edit: boolean) {
      outline = id
      editing = edit
      if(edit)pointerLeave()
      wake()
    },
    audio(data: number[]) {
      if (paused || !p.effects.audio) return
      const now = performance.now()
      let value = 0
      for (let i = 0; i < 64; i++) value += Math.max(0, (data[i] + data[i + 64]) / 128)
      peak = Math.max(0.001, value, peak * Math.exp(-0.0005 * (now - received)))
      received = now
      signal = Math.sqrt(value / peak)
      if (signal || level > 0.001) wake()
    },
    limit(value: number) {
      if (Number.isFinite(value) && value > 0) fps = value
    },
    testRigClip(layer:string,animation:string){const r=rigs.get(layer)?.player;const result=!!r?.playClip?.(animation);if(result)wake();return result},
    gazeStatus(id:string){return rigs.get(id)?.player?.gazeStatus?.()},
    rigStatus(){const r=[...rigs.values()];return {ready:r.filter(x=>x.player).length,loading:r.filter(x=>!x.player&&!x.failed).length,failed:r.filter(x=>x.failed).length}},
    play(v: boolean) {
      playing = v
      for(const r of rigs.values())if(v&&!paused)r.player?.resume?.();else r.player?.pause?.()
      stamp = performance.now()
      wake()
    },
    seek(t: number) {
      time = t
      elapsed = t * 1000
      active.clear();regionActive.clear();imageBursts.length=0
      for(const r of rigs.values()) {if(r.player?.seek)r.player.seek(t);else r.player?.reset?.()}
      burst = -10
      stamp = performance.now()
      wake()
    },
    pause(v: boolean) {
      if (paused === v) return
      paused = v
      if(v)pointerLeave()
      lastRigTarget=''
      for(const r of rigs.values())if(v||!playing)r.player?.pause?.();else r.player?.resume?.()
      cancelAnimationFrame(raf)
      raf = 0
      clearTimeout(timer)
      stamp = performance.now()
      wake()
    },
    destroy() {
      alive = false
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      cache.clear();imageBursts.length=0;mediaCover=undefined;mediaBlur=undefined
      for(const id of rigs.keys()) disposeRig(id)
    },
  }
}
