import {eyePartMorphology} from './facial-intent.ts'

/** A named independent lash is sufficient to prepare artwork, but NOT to
 * claim a usable blink: the full eye group still needs native rig validation. */
export function isPsdLash(part:{role:string;name:string}){
 return part.role==='eye'&&eyePartMorphology(part.name).component==='lash'
}
