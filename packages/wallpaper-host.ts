import { render } from './renderer'
import { merge, type Values } from './properties'
import type { Project } from './schema'
declare global {
  interface Window {
    scene: Project
    rigTextures?: Record<string,string>
    wallpaperPropertyListener: {
      applyGeneralProperties: (p: { fps?: number }) => void
      applyUserProperties: (p: Values) => void
      setPaused: (paused: boolean) => void
    }
    wallpaperRequestRandomFileForProperty?: (
      key: string,
      cb: (key: string, path: string) => void,
    ) => void
    wallpaperRegisterAudioListener?: (callback: (values: number[]) => void) => void
  }
}
export function bootWallpaper() {
const scene = window.scene
const canvas = document.querySelector('canvas')!
const player = render(canvas, scene, (id) => window.rigTextures?.[id] || './' + id)
let folderRequest = 0
window.wallpaperPropertyListener = {
  applyGeneralProperties(p) {
    if (p.fps) player.limit(p.fps)
  },
  applyUserProperties(p) {
    merge(scene, p, player.image, player.opacity)
    if (scene.properties.includes('wd_folder') && p.wd_folder) {
      const current = ++folderRequest
      player.image('')
      if (p.wd_folder.value)
        window.wallpaperRequestRandomFileForProperty?.('wd_folder', (_, file) => {
          if (current === folderRequest && file)
            player.image('file:///' + file.replaceAll('%', '%25').replaceAll('#', '%23'))
        })
    }
    player.update(scene)
  },
  setPaused: player.pause,
}
if (scene.effects.audio) window.wallpaperRegisterAudioListener?.(player.audio)
function resize() {
  canvas.width = window.innerWidth
  canvas.height = window.innerHeight
  player.resize()
}
window.addEventListener('resize', resize)
resize()
window.addEventListener('mousemove', (e) => player.pointer(e.clientX, e.clientY))
window.addEventListener('click', (e) => {
  if (!e.button) player.pointer(e.clientX, e.clientY, true)
})

}
