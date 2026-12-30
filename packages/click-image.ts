import type {ClickImage} from './schema'
export const MAX_CLICK_SPRITES=64
export type ClickSprite={layer:string;effect:ClickImage;x:number;y:number;start:number;sizeScale:number;drift:number;phase:number;riseScale:number;rotation:number}
const random=(n:number)=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v)}
/** One click releases a staggered, bounded cloud. A seed makes tests repeatable
 * without synchronizing the trajectories of successive clicks. */
export function clickSprites(layer:string,effect:ClickImage,x:number,y:number,start:number,seed:number):ClickSprite[]{
 const floating=effect.motion==='float',count=floating?(effect.count??6):1
 return Array.from({length:count},(_,i)=>{
  const n=seed*101+i*17
  return {layer,effect:{...effect},x,y,start:start+(floating?i*Math.min(65,240/Math.max(1,count-1)):0),
   sizeScale:floating ? .72+random(n+1)*.43 : 1,drift:floating?(i%2===0?-1:1)*(.42+.58*random(n+2)):0,
   phase:random(n+3)*Math.PI*2,riseScale:floating ? .78+.44*random(n+4) : 1,rotation:floating?(random(n+5)-.5)*.44:0}
 })
}
export function sampleClickSprite(b:ClickSprite,elapsed:number,w:number,h:number){
 const age=(elapsed-b.start)/(b.effect.duration*1000)
 if(age<0||age>=1)return
 const floating=b.effect.motion==='float',rise=(b.effect.rise??.28)*h*b.riseScale
 const pop=b.effect.motion==='pop'?(.3+.7*Math.min(1,age*6)):floating ? .5+.5*Math.min(1,age*7) : 1
 const sway=(b.effect.sway??.075)*h
 return {x:b.x*w+(floating?sway*(b.drift*age+.35*(Math.sin(b.phase+age*Math.PI*3)-Math.sin(b.phase))*Math.sqrt(age)):0),
  y:b.y*h-(floating?rise*(age*.88+.12*Math.sin(age*Math.PI/2)):0),
  size:h*b.effect.size*b.sizeScale*pop,angle:floating?b.rotation*Math.sin(Math.PI*age):0,
  opacity:b.effect.opacity*Math.min(1,(1-age)*3)*(floating?Math.min(1,.3+age*12):1)}
}
