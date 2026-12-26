import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { keyBackground } from '../../packages/matte'
import { type Asset, type Layer } from '../../packages/schema'
import { api, locationOf, type Studio } from './studio'

export function Cutout({ s, a, l }: { s: Studio; a: Asset; l: Layer }) {
  const [open, show] = useState(false)
  if (a.transparent || !['캐릭터','모브'].includes(a.category || '') || l.rig || l.frames !== 1 || s.p.layers.some(x=>x.rig?.parent===l.id)) return null
  return <>
    <button className="outline wide" onClick={()=>show(true)}>단색 배경 제거</button>
    {open && createPortal(<Editor s={s} a={a} l={l} close={()=>show(false)}/>,document.body)}
  </>
}
function Editor({s,a,l,close}:{s:Studio;a:Asset;l:Layer;close:()=>void}) {
  const [color,setColor]=useState('#ff00ff'),[tolerance,setTolerance]=useState(30),
    [busy,setBusy]=useState(false),[error,warn]=useState(''),
    [preview,stage]=useState<{blob:Blob;url:string}>()
  const [base]=useState(s.data.current)
  const source=locationOf(s.p,a.id)
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url)},[preview])
  async function make() {
    stage(undefined); setBusy(true);warn('')
    try {
      if(a.width*a.height>12_000_000)throw Error('최대 1,200만 픽셀까지 지원합니다.')
      const img=new Image();img.src=source;await img.decode()
      const canvas=document.createElement('canvas');canvas.width=a.width;canvas.height=a.height
      const ctx=canvas.getContext('2d',{willReadFrequently:true})!
      ctx.drawImage(img,0,0,a.width,a.height)
      const original=ctx.getImageData(0,0,a.width,a.height)
      const result=keyBackground(original.data,a.width,a.height,color,tolerance)
      original.data.set(result.rgba);ctx.putImageData(original,0,0)
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG 생성 실패')),'image/png'))
      stage({blob,url:URL.createObjectURL(blob)})
    } catch(e){warn((e as Error).message)} finally{setBusy(false)}
  }
  async function accept(){
    if(!preview||busy)return
    setBusy(true);warn('')
    try{
      if(base!==s.data.current)throw Error('장면이 변경됐습니다. 다시 시작하세요.')
      if(s.p.layers.length>=64)throw Error('레이어 한도 초과')
      const result:Asset=await api('upload?id='+s.p.id+'&derived=1&name='+encodeURIComponent('투명-'+a.name.replace(/\.[^.]+$/, '')+'.png'),preview.blob)
      if(base!==s.data.current)throw Error('장면이 변경됐습니다.')
      s.register([{...result,category:a.category,derivedFrom:a.id}],l,false,[],true)
      close()
    }catch(e){warn((e as Error).message)}finally{setBusy(false)}
  }
  return <div className="shade" role="dialog" aria-label="단색 배경 제거 작업실">
    <div className="workshop"><h3>단색 배경 제거 · 원본은 유지 <b/><button disabled={busy} onClick={close}>닫기</button></h3>
      <div className="part-tools">
        <p>가장자리와 연결된 비슷한 색만 제거합니다. 일반 사진 배경이나 복잡한 경계에는 AI 재생성 또는 수동 마스크가 필요합니다.</p>
        <div style={{display:'flex',gap:12,alignItems:'center',justifyContent:'center'}}>
          <span style={{width:'49%'}}><small>원본</small><img src={source} style={{width:'100%',maxHeight:'55vh',objectFit:'contain'}}/></span>
          {preview&&<span style={{width:'49%'}}><small>투명 미리보기</small><img src={preview.url} style={{width:'100%',maxHeight:'55vh',objectFit:'contain',background:'#353b45'}}/></span>}
        </div>
        <label className="row">배경색<input type="color" value={color} onChange={e=>{setColor(e.target.value);stage(undefined)}}/></label>
        <label className="row">허용 오차<input type="range" min={0} max={100} value={tolerance} onChange={e=>{setTolerance(+e.target.value);stage(undefined)}}/>{tolerance}</label>
        <button disabled={busy} onClick={make}>배경 제거 미리보기</button>
        <button disabled={busy||!preview} onClick={accept}>승인 · 파생 레이어 추가</button>
        {error&&<p className="warn" role="alert">{error}</p>}
      </div>
    </div>
  </div>
}
