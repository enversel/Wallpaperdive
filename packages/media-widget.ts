import {wt} from './wallpaper-i18n'
import type {Locale} from './i18n'
// Wallpaper Engine's native Windows media metadata is display-only.
// This module never plays, fetches or controls any music.
export const mediaStyles=['glass','minimal','vinyl','album'] as const
export type MediaStyle=typeof mediaStyles[number]
export const mediaStyleLabels:Record<MediaStyle,string>={glass:'글래스 카드',minimal:'미니멀 투명형',vinyl:'레코드 플레이어',album:'앨범 아트 중심'}
export const localizedMediaStyleLabels=(locale:Locale)=>Object.fromEntries(mediaStyles.map(k=>[k,wt(k,locale)])) as Record<MediaStyle,string>
export type MediaSettings={enabled:boolean;style:MediaStyle;size:number;x:number;y:number;color:string;hideWhenStopped:boolean}
export const defaultMedia=():MediaSettings=>({enabled:false,style:'glass',size:.43,x:.025,y:.96,color:'#8fe3ce',hideWhenStopped:true})
export type MediaState={available:boolean;title:string;artist:string;thumbnail:string;playback:0|1|2;position:number;duration:number;at:number}
export type MediaEvent={type:'status';enabled:boolean}|{type:'properties';title?:unknown;artist?:unknown}|{type:'thumbnail';thumbnail?:unknown}|{type:'playback';state?:unknown}|{type:'timeline';position?:unknown;duration?:unknown}
export const emptyMedia=():MediaState=>({available:false,title:'',artist:'',thumbnail:'',playback:0,position:0,duration:0,at:0})
export const demoMedia=(at:number):MediaState=>({...emptyMedia(),available:true,title:'Winter Reverie',artist:'Studio Demo',playback:1,position:84,duration:200,at})
const finite=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,v):0
const label=(v:unknown)=>typeof v==='string'?v.slice(0,240):''
const validCover=(v:unknown)=>typeof v==='string'&&v.length<=8_000_000&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/i.test(v)?v:''
export function mediaPosition(s:MediaState,now:number){
  const v=s.position+(s.playback===1?Math.max(0,now-s.at)/1000:0)
  return s.duration>0?Math.min(s.duration,v):v
}
export function mediaEvent(s:MediaState,e:MediaEvent,now:number):MediaState{
  if(e.type==='status')return e.enabled?{...s,available:true}:{...emptyMedia(),at:now}
  if(e.type==='properties'){
    const title=label(e.title),artist=label(e.artist)
    // Native callbacks may be delivered in any order. An updated track must
    // not continue displaying a stale duration, but keep an already received
    // thumbnail (a thumbnail callback can precede the metadata callback).
    const changed=!!s.title&&(s.title!==title||s.artist!==artist)
    return {...s,title,artist,...(changed?{position:0,duration:0,at:now}:{})}
  }
  if(e.type==='thumbnail')return {...s,thumbnail:validCover(e.thumbnail)}
  if(e.type==='timeline'){
    const duration=finite(e.duration),position=finite(e.position)
    return {...s,duration,position:duration?Math.min(position,duration):position,at:now}
  }
  if(e.state!==0&&e.state!==1&&e.state!==2)return s
  return {...s,playback:e.state,position:e.state===0?0:mediaPosition(s,now),duration:e.state===0?0:s.duration,at:now}
}
export function mediaVisible(f:MediaSettings,s:MediaState){return f.enabled&&s.available&&(!f.hideWhenStopped||s.playback!==0)}
export const mediaTime=(seconds:number)=>{const n=Math.floor(Math.min(359999,Math.max(0,seconds)));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0')}
export function mediaRect(f:MediaSettings,w:number,h:number){
  const vertical=f.style==='album', width=vertical?220:400,height=vertical?305:f.style==='minimal'?110:140
  const scale=Math.max(0,Math.min(h*f.size/400,(w*.96)/width,(h*.96)/height))
  const mw=width*scale,mh=height*scale
  const pad=Math.min(w,h)*.02
  const x=pad+Math.max(0,w-mw-pad*2)*f.x,y=pad+Math.max(0,h-mh-pad*2)*f.y
  return {x,y,w:mw,h:mh,scale,width,height}
}
function rounded(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){ctx.beginPath();ctx.roundRect(x,y,w,h,Math.min(r,w/2,h/2))}
function cover(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number,img?:CanvasImageSource){
  ctx.save();rounded(ctx,x,y,w,h,r);ctx.clip()
  if(img){
    // Native thumbnails are square in most players; cover-fit without distortion.
    const i=img as HTMLImageElement,iw=i.naturalWidth,ih=i.naturalHeight
    if(iw&&ih){const scale=Math.max(w/iw,h/ih);ctx.drawImage(i,x+(w-iw*scale)/2,y+(h-ih*scale)/2,iw*scale,ih*scale)}
  }else{
    const g=ctx.createLinearGradient(x,y,x+w,y+h);g.addColorStop(0,'#e89aa4');g.addColorStop(1,'#48516e');ctx.fillStyle=g;ctx.fillRect(x,y,w,h)
    ctx.fillStyle='#f8ddce';ctx.beginPath();ctx.arc(x+w*.77,y+h*.24,w*.09,0,2*Math.PI);ctx.fill()
    ctx.fillStyle='#7b5e7c';ctx.beginPath();ctx.moveTo(x,y+h*.67);ctx.lineTo(x+w*.32,y+h*.31);ctx.lineTo(x+w*.61,y+h*.65);ctx.lineTo(x+w,y+h*.45);ctx.lineTo(x+w,y+h);ctx.lineTo(x,y+h);ctx.fill()
    ctx.fillStyle='#283952';ctx.beginPath();ctx.moveTo(x,y+h*.89);ctx.lineTo(x+w*.52,y+h*.56);ctx.lineTo(x+w,y+h*.86);ctx.lineTo(x+w,y+h);ctx.lineTo(x,y+h);ctx.fill()
  }
  ctx.restore()
}
function textFit(ctx:CanvasRenderingContext2D,text:string,x:number,y:number,max:number){
  if(ctx.measureText(text).width<=max){ctx.fillText(text,x,y);return}
  const a=Array.from(text);while(a.length&&ctx.measureText(a.join('')+'…').width>max)a.pop();ctx.fillText(a.join('')+'…',x,y,max)
}
/** Draw HUD in screen coordinates, never part of scene camera/parallax. */
export function drawMediaWidget(ctx:CanvasRenderingContext2D,f:MediaSettings,s:MediaState,now:number,w:number,h:number,img?:HTMLImageElement,blurCanvas?:HTMLCanvasElement,locale:Locale='ko-KR'){
  if(!mediaVisible(f,s))return false
  const a=mediaRect(f,w,h),album=f.style==='album',vinyl=f.style==='vinyl',minimal=f.style==='minimal'
  if(a.scale<=0)return false
  const accent=f.color
  ctx.save();ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.translate(a.x,a.y);ctx.scale(a.scale,a.scale)
  if(!minimal){
    // Only sample a small region in the glass variant, at half resolution.
    if(f.style==='glass'&&blurCanvas){
      const bw=Math.max(1,Math.min(512,Math.ceil(a.w/2))),bh=Math.max(1,Math.min(256,Math.ceil(a.h/2)))
      if(blurCanvas.width!==bw)blurCanvas.width=bw;if(blurCanvas.height!==bh)blurCanvas.height=bh
      const blur=blurCanvas.getContext('2d')!
      blur.clearRect(0,0,bw,bh);blur.drawImage(ctx.canvas,a.x,a.y,a.w,a.h,0,0,bw,bh)
      ctx.save();rounded(ctx,0,0,a.width,a.height,22);ctx.clip();ctx.filter='blur('+Math.max(1,a.scale*10)+'px)';ctx.drawImage(blurCanvas,-4,-4,a.width+8,a.height+8);ctx.filter='none';ctx.restore()
    }
    rounded(ctx,0,0,a.width,a.height,vinyl?56:22)
    ctx.fillStyle=f.style==='glass'?'rgba(20,33,50,.57)':'rgba(18,24,37,.88)';ctx.fill()
    ctx.strokeStyle='rgba(255,255,255,.25)';ctx.lineWidth=1;ctx.stroke()
  }
  if(album)cover(ctx,12,12,196,172,13,img)
  else if(vinyl){
    ctx.save();ctx.translate(69,70)
    if(s.playback!==0)ctx.rotate((mediaPosition(s,now)%6)/6*Math.PI*2)
    ctx.fillStyle='#080c15';ctx.beginPath();ctx.arc(0,0,55,0,Math.PI*2);ctx.fill()
    ctx.strokeStyle='#34404f';ctx.lineWidth=1
    for(let r=26;r<55;r+=4){ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.stroke()}
    cover(ctx,-24,-24,48,48,24,img);ctx.fillStyle='#111827';ctx.beginPath();ctx.arc(0,0,4,0,Math.PI*2);ctx.fill()
    ctx.restore()
  }else cover(ctx,minimal?0:16,minimal?10:18,minimal?83:104,minimal?83:104,minimal?8:13,img)
  const x=album?16:vinyl?135:minimal?100:137,y=album?193:minimal?11:17,max=a.width-x-15
  ctx.textAlign='left';ctx.textBaseline='top'
  if(minimal){ctx.shadowColor='rgba(0,0,0,.9)';ctx.shadowBlur=5}
  ctx.fillStyle=accent;ctx.font='600 12px sans-serif';textFit(ctx,s.playback===1?'●  '+wt('playing',locale):s.playback===2?'Ⅱ  '+wt('paused',locale):'○  '+wt('stopped',locale),x,y,max)
  ctx.fillStyle='#ffffff';ctx.font='700 '+(album?20:23)+'px sans-serif';textFit(ctx,s.playback===0?wt('noMedia',locale):s.title||wt('noTitle',locale),x,y+20,max)
  ctx.fillStyle='#d7dce8';ctx.font='15px sans-serif';textFit(ctx,s.playback===0?'':s.artist||'',x,y+50,max)
  if(s.playback!==0&&s.duration>0){
    const pos=mediaPosition(s,now),py=y+77
    ctx.fillStyle='rgba(255,255,255,.26)';rounded(ctx,x,py,max,4,2);ctx.fill()
    const bar=max*pos/s.duration
    if(bar>0){ctx.fillStyle=accent;rounded(ctx,x,py,bar,4,2);ctx.fill()}
    ctx.fillStyle='#d5dce5';ctx.font='11px sans-serif';ctx.fillText(mediaTime(pos),x,py+8);ctx.textAlign='right';ctx.fillText(mediaTime(s.duration),x+max,py+8)
  }
  ctx.restore()
  return s.playback===1&&(vinyl||s.duration>0&&mediaPosition(s,now)<s.duration)
}
