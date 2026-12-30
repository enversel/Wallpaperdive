// Optional derived working image for generated assets whose entire interior is
// almost, but not quite, opaque. Exact source bytes are never edited.
export function normalizeOpaqueInterior(rgba:Uint8Array,width:number,height:number){
 const n=width*height
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||n>12_000_000||rgba.length!==n*4)throw Error('알파 보정은 최대 1,200만 픽셀까지 지원합니다.')
 const out=new Uint8Array(rgba);let changed=0
 for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
  const i=(y*width+x)*4+3,a=rgba[i]
  if(a<250||a===255)continue
  let interior=true
  for(let dy=-1;dy<=1&&interior;dy++)for(let dx=-1;dx<=1;dx++)if(rgba[i+(dy*width+dx)*4]<250){interior=false;break}
  if(interior){out[i]=255;changed++}
 }
 return {rgba:out,changed}
}
