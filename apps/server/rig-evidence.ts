/** Read-only, bounded evidence for parent/joint analysis. Sheet positions are
 * presentation-only; every coordinate given to the model is in the source canvas. */
import sharp from 'sharp'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import type {Box} from '../../packages/decomposition.ts'

export type RigEvidenceLayer={id:string;box:Box;rgba:Uint8Array;visible:Uint8Array;hidden:Uint8Array;depth?:Uint8Array;depthValid?:Uint8Array;candidateId?:string}
/** After original STR pixels are verified, replace only the ownership in
 * approved brow boxes. The original depth never describes a new drawing. */
export function refreshRedrawnBrowEvidence(w:number,h:number,r:{layers:RigEvidenceLayer[];owner:Uint32Array},rasters:Pick<RigEvidenceLayer,'id'|'box'|'rgba'>[],changed:ReadonlySet<string>){
 if(!changed.size)return
 if(r.owner.length!==w*h||r.layers.length!==rasters.length||r.layers.some((e,i)=>e.id!==rasters[i].id||JSON.stringify(e.box)!==JSON.stringify(rasters[i].box)||rasters[i].rgba.length!==e.box.width*e.box.height*4))throw Error('눈썹 교체 관절 근거 불일치')
 const affected=new Uint8Array(w*h)
 for(const l of rasters)if(changed.has(l.id)){const b=l.box;for(let y=b.y;y<b.y+b.height;y++){affected.fill(1,y*w+b.x,y*w+b.x+b.width);r.owner.fill(0,y*w+b.x,y*w+b.x+b.width)}}
 for(const [i,l] of rasters.entries()){
  const e=r.layers[i],b=l.box
  e.rgba=l.rgba
  if(changed.has(l.id)){e.depth=undefined;e.depthValid=undefined;e.candidateId=undefined}
  for(let k=0;k<b.width*b.height;k++){
   const j=(b.y+Math.floor(k/b.width))*w+b.x+k%b.width
   if(!affected[j])continue
   e.visible[k]=0;e.hidden[k]=0
   if(!l.rgba[k*4+3])continue
   if(r.owner[j])e.hidden[k]=1;else{r.owner[j]=i+1;e.visible[k]=1}
  }
 }
}
type Point=[number,number]
type Stats={pixels:number;x:number;y:number}
type Pair={front:string;back:string;overlap:Stats;contact:Stats}
const sum=():Stats=>({pixels:0,x:0,y:0})
function add(s:Stats,x:number,y:number){s.pixels++;s.x+=x;s.y+=y}
const round=(x:number)=>Math.round(x*1000000)/1000000
function center(s:Stats,w:number,h:number):Point|null{return s.pixels?[round(s.x/s.pixels/w),round(s.y/s.pixels/h)]:null}
const color=(index:number)=>{const hue=(index*137.508)%360;const c=192,x=Math.round(c*(1-Math.abs(hue/60%2-1)));const a=hue<60?[c,x,0]:hue<120?[x,c,0]:hue<180?[0,c,x]:hue<240?[0,x,c]:hue<300?[x,0,c]:[c,0,x];return a.map(v=>v+40)}
const png=(rgba:Uint8Array,w:number,h:number)=>sharp(rgba,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
export async function buildRigEvidence(w:number,h:number,layers:RigEvidenceLayer[],owner:Uint32Array,signal:AbortSignal){
 if(!layers.length||layers.length>64||owner.length!==w*h)throw Error('관절 자료 레이어 오류')
 // Input order is front-to-back, owner index is 1-based in this same order.
 const pairs=new Map<string,Pair>()
 function pair(f:number,b:number){
  if(!f||!b||f===b)return
  const front=Math.min(f,b),back=Math.max(f,b),key=front+':'+back
  if(!pairs.has(key))pairs.set(key,{front:layers[front-1].id,back:layers[back-1].id,overlap:sum(),contact:sum()})
  return pairs.get(key)!
 }
 const ownership=new Uint8Array(w*h*4),palette=layers.map((_,i)=>color(i+1))
 for(let y=0;y<h;y++){if(y%128===0)signal.throwIfAborted();for(let x=0;x<w;x++){
  const i=y*w+x,a=owner[i]
  if(a)ownership.set([...palette[a-1],255],i*4)
  if(x+1<w){const p=pair(a,owner[i+1]);if(p)add(p.contact,x+1,y+.5)}
  if(y+1<h){const p=pair(a,owner[i+w]);if(p)add(p.contact,x+.5,y+1)}
 }}
 const columns=Math.ceil(Math.sqrt(layers.length)),rows=Math.ceil(layers.length/columns)
 const cell=Math.min(256,Math.floor(1536/columns)),label=28
 const sw=columns*cell,sh=rows*cell
 const parts=createCanvas(sw,sh),depth=createCanvas(sw,sh),masks=createCanvas(sw+320,Math.max(sh,420))
 const pc=parts.getContext('2d'),dc=depth.getContext('2d'),mc=masks.getContext('2d')
 for(const c of [pc,dc,mc]){c.fillStyle='#18212d';c.fillRect(0,0,c.canvas.width,c.canvas.height);c.font='bold 13px sans-serif'}
 const ownerScale=Math.min(300/w,(masks.height-46)/h),ow=Math.max(1,Math.round(w*ownerScale)),oh=Math.max(1,Math.round(h*ownerScale))
 mc.fillStyle='#ffffff';mc.fillText('SOURCE OWNERSHIP',sw+8,18);mc.imageSmoothingEnabled=false
 mc.drawImage(await loadImage(await png(ownership,w,h)),sw+8,32,ow,oh)
 const info=[]
 for(const [i,l] of layers.entries()){
  signal.throwIfAborted()
  const b=l.box,n=b.width*b.height
  if(l.rgba.length!==n*4||l.visible.length!==n||l.hidden.length!==n||l.depth&&l.depth.length!==n||l.depthValid&&l.depthValid.length!==n)throw Error('관절 자료 마스크 크기 오류')
  const x=(i%columns)*cell,y=Math.floor(i/columns)*cell
  const scale=Math.min((cell-12)/b.width,(cell-label-8)/b.height),tw=Math.max(1,Math.round(b.width*scale)),th=Math.max(1,Math.round(b.height*scale))
  const tx=x+Math.floor((cell-tw)/2),ty=y+label+Math.floor((cell-label-th)/2)
  const labelText=(i+1)+' '+l.id
  for(const c of [pc,dc,mc]){c.strokeStyle='#536170';c.strokeRect(x+.5,y+.5,cell-1,cell-1);c.fillStyle='rgb('+palette[i].join(',')+')';c.fillRect(x+5,y+6,10,10);c.fillStyle='#fff';c.fillText(labelText,x+20,y+16,cell-24)}
  const mask=new Uint8Array(n*4),d=new Uint8Array(n*4),v=sum(),hidden=sum(),knownDepth=sum()
  let depthSum=0,missing=0
  for(let k=0;k<n;k++){
   const xx=b.x+k%b.width,yy=b.y+Math.floor(k/b.width),a=l.rgba[k*4+3]
   if(l.visible[k]){mask.set([40,210,230,255],k*4);add(v,xx+.5,yy+.5)}
   if(l.hidden[k]){
    mask.set(a?[241,70,182,255]:[255,155,35,255],k*4);add(hidden,xx+.5,yy+.5);if(!a)missing++
    const p=pair(owner[yy*w+xx],i+1);if(p)add(p.overlap,xx+.5,yy+.5)
   }
   if(l.depth&&l.depthValid?.[k]){const z=l.depth[k];d.set([z,z,z,255],k*4);depthSum+=z;add(knownDepth,xx+.5,yy+.5)}
  }
  pc.drawImage(await loadImage(await png(l.rgba,b.width,b.height)),tx,ty,tw,th)
  mc.drawImage(await loadImage(await png(mask,b.width,b.height)),tx,ty,tw,th)
  if(knownDepth.pixels){dc.imageSmoothingEnabled=false;dc.drawImage(await loadImage(await png(d,b.width,b.height)),tx,ty,tw,th)}
  else dc.fillText('NO DEPTH',x+8,y+label+18)
  info.push({id:l.id,index:i+1,sourceBox:b,sheetTile:{x:tx,y:ty,width:tw,height:th},ownerColor:palette[i],candidateId:l.candidateId??null,visiblePixels:v.pixels,visibleCenter:center(v,w,h),hiddenPixels:hidden.pixels,hiddenCenter:center(hidden,w,h),missingHiddenPixels:missing,depthPixels:knownDepth.pixels,meanDepth:knownDepth.pixels?round(depthSum/knownDepth.pixels/255):null})
 }
 return {images:[{kind:'parts',data:parts.toBuffer('image/png')},...(layers.some(l=>l.depth)?[{kind:'depth',data:depth.toBuffer('image/png')}]:[]),{kind:'masks',data:masks.toBuffer('image/png')}],metadata:{sourceWidth:w,sourceHeight:h,sourceOwnershipMap:{x:sw+8,y:32,width:ow,height:oh},layers:info,relations:[...pairs.values()].map(p=>({front:p.front,back:p.back,overlapPixels:p.overlap.pixels,overlapCenter:center(p.overlap,w,h),boundaryContacts:p.contact.pixels,contactCenter:center(p.contact,w,h)})),depthInterpretation:'Relative pseudo-depth: black near, white far; empty tile/pixel is unknown, not far. Only candidate-supported pixels within the approved part are shown.',maskInterpretation:'Cyan = visible source ownership, pink = occluded/restored, orange = hidden but empty. Right-hand map is front visible ownership color keyed by layer index. Contact/overlap centroids are geometric hints, not anatomical joints.'}}
}
