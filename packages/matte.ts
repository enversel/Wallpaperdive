// Deterministic local chroma key for intentionally flat backgrounds.
// Only matching pixels connected to the outer border are removed. No palette replacement,
// no automatic inpainting and no changes to the remaining RGBA values.
export function keyBackground(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, color: string, tolerance: number) {
  const n = width * height
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      n > 12_000_000 || rgba.length !== n * 4) throw Error('단색 배경 제거는 최대 1,200만 픽셀까지 지원합니다.')
  if (!/^#[0-9a-f]{6}$/i.test(color) || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 100)
    throw Error('색상 또는 허용 오차 확인')
  const rgb = [1,3,5].map(k=>parseInt(color.slice(k,k+2),16))
  const out = new Uint8ClampedArray(rgba), checked = new Uint8Array(n), queue = new Uint32Array(n)
  let head=0, tail=0, removed=0, visible=0
  const limit = tolerance * tolerance
  function add(i:number) {
    if(checked[i])return
    checked[i]=1
    const offset=i*4
    if(out[offset+3] && rgb.reduce((sum,v,c)=>sum+(out[offset+c]-v)**2,0)>limit)return
    queue[tail++]=i
  }
  for(let x=0;x<width;x++){add(x);add((height-1)*width+x)}
  for(let y=0;y<height;y++){add(y*width);add(y*width+width-1)}
  while(head<tail){
    const i=queue[head++]
    if(out[i*4+3]) { out[i*4+3]=0; removed++ }
    if(i%width)add(i-1)
    if(i%width!==width-1)add(i+1)
    if(i>=width)add(i-width)
    if(i+width<n)add(i+width)
  }
  for(let i=3;i<out.length;i+=4)if(out[i])visible++
  if(!removed)throw Error('가장자리와 연결된 일치 색상이 없습니다.')
  if(!visible)throw Error('이미지가 전부 제거됩니다. 색상이나 허용 오차를 바꾸세요.')
  return { rgba:out, removed, visible }
}
