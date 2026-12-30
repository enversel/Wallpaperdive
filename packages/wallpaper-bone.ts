import { setRigLoader } from './renderer'
import { loadRig } from './openbone-runtime'
import { bootWallpaper } from './wallpaper-host'
setRigLoader(loadRig)
bootWallpaper()
