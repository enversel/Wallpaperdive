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
