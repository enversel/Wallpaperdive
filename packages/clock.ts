import {wt} from './wallpaper-i18n'
import {translate,type Locale,type TranslationRow} from './i18n'
// All clocks are drawn on the shared preview/export canvas with no downloaded
// fonts or assets. The legacy default retains its original typography/color.
export const clockStyles=['bold','thin','serif','rounded','mono','segmented','outline','neon','analog','roman'] as const
export const clockFormats=['24h','12h','24h-seconds','12h-seconds'] as const
export type ClockStyle=typeof clockStyles[number]
export type ClockFormat=typeof clockFormats[number]
export const clockStyleLabels:Record<ClockStyle,string>={bold:'디지털 · 굵은 글씨',thin:'디지털 · 얇은 글씨',serif:'클래식 세리프',rounded:'둥근 글씨',mono:'모노스페이스',segmented:'7세그먼트 LED',outline:'아웃라인',neon:'네온 글로우',analog:'아날로그 미니멀',roman:'아날로그 로마 숫자'}
export const clockFormatLabels:Record<ClockFormat,string>={'24h':'24시간','12h':'12시간 AM/PM','24h-seconds':'24시간 · 초 표시','12h-seconds':'12시간 · 초 표시'}
export const clockColors=[['크림','#fff3d6'],['화이트','#ffffff'],['블랙','#171717'],['실버','#bfc8d4'],['골드','#edc266'],['피치','#ffbe9f'],['핑크','#ff9cc8'],['라벤더','#c6b8ff'],['시안','#71e7ff'],['민트','#8cf0c2'],['네이비','#26395b'],['레드','#ff656c']] as const
export const localizedClockStyleLabels=(locale:Locale)=>Object.fromEntries(clockStyles.map(k=>[k,wt(k,locale)])) as Record<ClockStyle,string>
export const localizedClockFormatLabels=(locale:Locale)=>Object.fromEntries(clockFormats.map(k=>[k,wt(k,locale)])) as Record<ClockFormat,string>
const colorRows:TranslationRow[]=[
['크림','Cream','奶油色','クリーム','Кремовый','Crema','Creme','Creme','Crème','Kremowy'],
['화이트','White','白色','白','Белый','Blanco','Branco','Weiß','Blanc','Biały'],
['블랙','Black','黑色','黒','Чёрный','Negro','Preto','Schwarz','Noir','Czarny'],
['실버','Silver','银色','シルバー','Серебристый','Plata','Prata','Silber','Argent','Srebrny'],
['골드','Gold','金色','ゴールド','Золотой','Dorado','Dourado','Gold','Or','Złoty'],
['피치','Peach','桃色','ピーチ','Персиковый','Durazno','Pêssego','Pfirsich','Pêche','Brzoskwiniowy'],
['핑크','Pink','粉色','ピンク','Розовый','Rosa','Rosa','Rosa','Rose','Różowy'],
['라벤더','Lavender','薰衣草色','ラベンダー','Лавандовый','Lavanda','Lavanda','Lavendel','Lavande','Lawendowy'],
['시안','Cyan','青色','シアン','Голубой','Cian','Ciano','Cyan','Cyan','Cyjan'],
['민트','Mint','薄荷色','ミント','Мятный','Menta','Menta','Minze','Menthe','Miętowy'],
['네이비','Navy','藏青色','ネイビー','Тёмно-синий','Azul marino','Azul-marinho','Marineblau','Bleu marine','Granatowy'],
['레드','Red','红色','赤','Красный','Rojo','Vermelho','Rot','Rouge','Czerwony']
]
export const localizedClockColors=(locale:Locale)=>clockColors.map(([,color],i)=>[translate(colorRows[i],locale),color] as const)
export function clockText(date:Date,format:ClockFormat='24h'){
 const twelve=format.startsWith('12'),h=date.getHours(),pad=(n:number)=>String(n).padStart(2,'0')
 return pad(twelve?h%12||12:h)+':'+pad(date.getMinutes())+(format.endsWith('seconds')?':'+pad(date.getSeconds()):'')+(twelve?(h<12?' AM':' PM'):'')
}
export function clockTickPeriod(format:ClockFormat='24h'){return format.endsWith('seconds')?1000:60000}
const segments:Record<string,number[]>={'0':[0,1,2,3,4,5],'1':[1,2],'2':[0,1,6,4,3],'3':[0,1,6,2,3],'4':[5,6,1,2],'5':[0,5,6,2,3],'6':[0,5,6,4,2,3],'7':[0,1,2],'8':[0,1,2,3,4,5,6],'9':[0,1,2,3,5,6]}
function drawSegments(ctx:CanvasRenderingContext2D,text:string,x:number,y:number,size:number){
 const [digits,ampm]=text.split(' '),d=size*.52,gap=size*.12,colon=size*.22
 const width=[...digits].reduce((n,c)=>n+(c===':'?colon:d)+gap,0)-gap
 let left=x-width/2
 const top=y-size*.45,mid=y,bottom=y+size*.45,t=size*.105
 ctx.lineWidth=t;ctx.lineCap='round'
 for(const c of digits){
  if(c===':'){for(const dy of [-.17,.17]){ctx.beginPath();ctx.arc(left+colon/2,y+dy*size,t*.55,0,Math.PI*2);ctx.fill()}left+=colon+gap;continue}
  const l=left+t*.65,r=left+d-t*.65
  const lines=[[l+t*.34,top,r-t*.34,top],[r,top+t,r,mid-t*.7],[r,mid+t*.7,r,bottom-t],[l+t*.34,bottom,r-t*.34,bottom],[l,mid+t*.7,l,bottom-t],[l,top+t,l,mid-t*.7],[l+t*.34,mid,r-t*.34,mid]]
  for(const i of segments[c]??[]){const [a,b,e,f]=lines[i];ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(e,f);ctx.stroke()}
  left+=d+gap
 }
 if(ampm){ctx.font='500 '+size*.25+'px sans-serif';ctx.fillText(ampm,x,y+size*.69)}
}
function drawAnalog(ctx:CanvasRenderingContext2D,date:Date,x:number,y:number,size:number,roman:boolean,seconds:boolean){
 const r=size*.93, tau=2*Math.PI
 ctx.lineWidth=Math.max(1,size*.025);ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.stroke()
 const numerals=['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI']
 for(let i=0;i<60;i++){
  const a=i*tau/60-Math.PI/2,major=i%5===0
  if(roman&&major){ctx.font='500 '+size*.15+'px Georgia, serif';ctx.fillText(numerals[i/5],x+Math.cos(a)*r*.78,y+Math.sin(a)*r*.78);continue}
  ctx.lineWidth=size*(major ? .025 : .009);ctx.beginPath();ctx.moveTo(x+Math.cos(a)*r*(major ? .82 : .91),y+Math.sin(a)*r*(major ? .82 : .91));ctx.lineTo(x+Math.cos(a)*r*.94,y+Math.sin(a)*r*.94);ctx.stroke()
 }
 const hand=(fraction:number,length:number,weight:number)=>{const a=fraction*tau-Math.PI/2;ctx.lineWidth=size*weight;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.cos(a)*r*length,y+Math.sin(a)*r*length);ctx.stroke()}
 const m=date.getMinutes()+(seconds?date.getSeconds()/60:0),h=date.getHours()%12+m/60
 hand(h/12,.48,.06);hand(m/60,.74,.037)
 if(seconds)hand(date.getSeconds()/60,.87,.014)
 ctx.beginPath();ctx.arc(x,y,size*.055,0,tau);ctx.fill()
}
// Returns a caption offset (screen pixels), keeping captions below analog faces.
export function drawClock(ctx:CanvasRenderingContext2D,date:Date,x:number,y:number,height:number,style:ClockStyle='bold',color='#fff3d6',sizeRatio=.105,format:ClockFormat='24h'){
 const size=height*sizeRatio
 ctx.save();ctx.fillStyle=ctx.strokeStyle=color;ctx.textAlign='center';ctx.textBaseline='middle'
 if(style==='analog'||style==='roman'){drawAnalog(ctx,date,x,y,size,style==='roman',format.endsWith('seconds'));ctx.restore();return size*1.18}
 const text=clockText(date,format)
 if(style==='segmented')drawSegments(ctx,text,x,y,size)
 else{
  const fonts:Record<string,string>={bold:'600 SIZEpx sans-serif',thin:'300 SIZEpx sans-serif',serif:'500 SIZEpx Georgia, serif',rounded:'600 SIZEpx "Arial Rounded MT Bold", "Trebuchet MS", sans-serif',mono:'500 SIZEpx Consolas, monospace',outline:'700 SIZEpx sans-serif',neon:'600 SIZEpx sans-serif'}
  ctx.font=(fonts[style]??fonts.bold).replace('SIZE',String(size))
  if(style==='outline'){ctx.lineJoin='round';ctx.lineWidth=Math.max(1,size*.027);ctx.strokeText(text,x,y)}
  else if(style==='neon'){ctx.shadowColor=color;ctx.shadowBlur=size*.18;ctx.fillText(text,x,y);ctx.shadowBlur=size*.06;ctx.fillText(text,x,y)}
  else ctx.fillText(text,x,y)
 }
 ctx.restore();return size*(style==='segmented'&&format.startsWith('12')?1.01:.085/.105)
}
