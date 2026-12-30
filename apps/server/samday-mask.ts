import {semanticPlan,type Box} from '../../packages/decomposition.ts'
import {type DdayTarget,type DdayState} from '../../packages/dday.ts'
import {type SamdayConfig,auditSamMask,bounds} from '../../packages/samday.ts'
import {predictSamMasks} from './sam.ts'

type Target=Pick<DdayTarget,'region'|'samPoints'|'name'>&Partial<Pick<DdayTarget,'role'|'side'|'id'>>
/** Use SAM on the actual current RGBA canvas, with only a single semantic
 * object prompt. The server validates the returned frame and binary mask.
 * The engine may internally flatten RGB for inference; alpha is always
 * intersected with the actual current pixels, never a checkerboard. */
export async function predictSamdayMask(s:Pick<DdayState,'width'|'height'|'plan'|'index'|'phase'>,rgba:Uint8Array,target:Target,config:SamdayConfig,signal:AbortSignal,protectOthers=false,clip?:Box){
 const [l,t,r,b]=target.region,points=target.samPoints??[]
 const filtered=points.filter(p=>p[2]===0||rgba[(Math.min(s.height-1,Math.floor(p[1]*s.height))*s.width+Math.min(s.width-1,Math.floor(p[0]*s.width)))*4+3]>0)
 const plan=semanticPlan.parse({parts:[{id:target.id??'reveal_surface',name:target.name,role:target.role??'other',side:target.side??'center',zOrder:1,parentId:null,pivot:[(l+r)/2,(t+b)/2],points:[[l,t],[r,t],[r,b],[l,b]],samPoints:filtered}]})
 const {raster,audit}=await predictSamMasks(rgba,s.width,s.height,plan,config.engine,signal)
 const originalBox=bounds(target.region,s.width,s.height)
 const box=clip?{x:Math.max(originalBox.x,clip.x),y:Math.max(originalBox.y,clip.y),width:Math.min(originalBox.x+originalBox.width,clip.x+clip.width)-Math.max(originalBox.x,clip.x),height:Math.min(originalBox.y+originalBox.height,clip.y+clip.height)-Math.max(originalBox.y,clip.y)}:originalBox
 if(box.width<1||box.height<1)throw Error('SAMDAY · 의미 복원 범위가 실제 문맥 밖입니다.')
 const protect=protectOthers?s.plan.parts.slice(s.index+1).filter(p=>p.id!==target.id&&p.name!==target.name).flatMap(p=>p.visibleRegion?(p.samPoints??[]).filter(pt=>pt[2]===1&&pt[0]>=p.visibleRegion![0]&&pt[0]<=p.visibleRegion![2]&&pt[1]>=p.visibleRegion![1]&&pt[1]<=p.visibleRegion![3]):[]):[]
 return auditSamMask(raster.owners,rgba,s.width,s.height,box,filtered,protect,audit.parts[0].score)
}
