import type {Box} from './decomposition.ts'
/** Fixed source-to-generated frame; source width/height are never changed. */
export function foregroundFrame(w:number,h:number,size=1024,gutter=24):Box{
 if(w<2||h<2||size<=2*gutter)throw Error('DDAY 전경 프레임 오류')
 const scale=(size-2*gutter)/Math.max(w,h),width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale))
 return {x:Math.floor((size-width)/2),y:Math.floor((size-height)/2),width,height}
}
export function foregroundAlphaStats(raw:Uint8Array,w:number,h:number,frame:Box={x:0,y:0,width:w,height:h}){
 if(raw.length!==w*h*4)throw Error('DDAY 전경 픽셀 크기 오류')
 let visible=0,empty=0,opaque=0,outside=0
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const a=raw[(y*w+x)*4+3],inside=x>=frame.x&&y>=frame.y&&x<frame.x+frame.width&&y<frame.y+frame.height
  if(inside){if(a>=16)visible++;if(a===0)empty++;if(a>=224)opaque++}else if(a>=16)outside++
 }
 const area=frame.width*frame.height
 return {visible,empty,opaque,outside,area,valid:visible>=Math.max(4,area*.001)&&opaque>=Math.max(2,area*.0005)&&empty>=Math.max(1,area*.001)&&outside<=Math.max(2,area*.001)}
}
/** Background removal is alpha-only: preserve original source RGB and canvas;
 * no source/color ownership filter on subsequently generated semantic parts. */
export function applyForegroundAlpha(original:Uint8Array,mask:Uint8Array,w:number,h:number){
 if(original.length!==w*h*4||mask.length!==original.length)throw Error('DDAY 전경 좌표 불일치')
 const result=new Uint8Array(original.length)
 for(let i=0;i<original.length;i+=4){
  const a=Math.round(original[i+3]*mask[i+3]/255)
  if(a){result[i]=original[i];result[i+1]=original[i+1];result[i+2]=original[i+2];result[i+3]=a}
 }
 return result
}

/** Native-resolution conservative edge trim. Only reduce candidate opacity when
 * original RGB is strongly closer to a nearby definite exterior pixel than
 * a definite interior pixel. Never delete a color globally or expand coverage.
 * A white ribbon against white lettering remains ambiguous and is left for QA. */
export function refineForegroundEdges(original:Uint8Array,mask:Uint8Array,w:number,h:number){
 if(original.length!==w*h*4||mask.length!==original.length)throw Error('DDAY 전경 경계 좌표 불일치')
 const refined=new Uint8Array(mask),radius=Math.min(3,Math.max(1,Math.ceil(Math.max(w,h)/1024)))
 const rgbDistance=(a:number,b:number)=>Math.abs(original[a]-original[b])+Math.abs(original[a+1]-original[b+1])+Math.abs(original[a+2]-original[b+2])
 let trimmed=0
 const opaque=(x:number,y:number)=>x>=0&&y>=0&&x<w&&y<h&&mask[(y*w+x)*4+3]>=224
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,a=mask[i+3];if(!a)continue
  // Find a proven exterior near the edge. The entire interior is untouched.
  let bg=Infinity,fg=Infinity
  // Typical all-opaque center skip (4 cardinal directions at the band edge).
  if(a>=224&&opaque(x-radius,y)&&opaque(x+radius,y)&&opaque(x,y-radius)&&opaque(x,y+radius)&&opaque(x-radius,y-radius)&&opaque(x+radius,y-radius)&&opaque(x-radius,y+radius)&&opaque(x+radius,y+radius))continue
  for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
   const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h||(dx===0&&dy===0))continue
   const j=(yy*w+xx)*4,v=mask[j+3]
   if(v<=8)bg=Math.min(bg,rgbDistance(i,j))
  }
  if(bg>24)continue
  // Require a clear neighboring core, never remove detached/thin detail just
  // because it is pale or near the background.
  for(let dy=-radius-1;dy<=radius+1;dy++)for(let dx=-radius-1;dx<=radius+1;dx++){
   const xx=x+dx,yy=y+dy;if(!opaque(xx,yy)||!(opaque(xx-1,yy)&&opaque(xx+1,yy)&&opaque(xx,yy-1)&&opaque(xx,yy+1)))continue
   const j=(yy*w+xx)*4;fg=Math.min(fg,rgbDistance(i,j))
  }
  if(Number.isFinite(fg)&&fg-bg>=60){refined[i+3]=0;trimmed++}
 }
 return {mask:refined,trimmed}
}
