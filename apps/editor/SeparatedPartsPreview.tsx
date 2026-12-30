import type { DecompositionPartView } from '../server/decomposition'
import './separated-parts-preview.css'

type PreviewPart = Pick<DecompositionPartView,'id'|'name'|'role'|'asset'>

/** Read-only contact sheet of actual cropped textures, not a new part atlas. */
export function SeparatedPartsPreview({parts,src,color,inspect}:{parts:readonly PreviewPart[];src:(id:string)=>string;color?:(id:string)=>readonly number[]|undefined;inspect?:(id:string)=>void}){
 return <section className="dive-separated-preview" aria-label="분리 파트 미리보기">
  <header className="dive-separated-heading">
   <h4>분리 파트 미리보기 · {parts.filter(part=>part.role!=='base').length}개</h4>
   <p>실제 분리된 파트를 개별 검수합니다. 미리보기만 제공하며 원본 좌표·저장·내보내기는 변경하지 않습니다.</p>
  </header>
  <div className="dive-separated-grid">
   {parts.map((part,index)=><figure key={part.id} className="dive-separated-card" data-part-id={part.id}>
    <div className="dive-separated-image">
     <img src={src(part.id)} alt={part.role==='base'?'미지정 원본 픽셀':part.name} loading="lazy" decoding="async"/>
    </div>
    <figcaption>
     <strong>{color?.(part.id)&&<span aria-label="픽셀 배정 색상" style={{display:'inline-block',width:12,height:12,marginRight:5,background:'rgb('+color(part.id)!.join(',')+')'}}/>}{part.role==='base'?'미지정 원본 픽셀 · 기본 레이어':`${index+1}. ${part.name}`}</strong>
     <span>{part.asset.width} × {part.asset.height} px</span>
     <code>{part.id}</code>
     {inspect&&<button type="button" onClick={()=>inspect(part.id)}>크게 보기</button>}
    </figcaption>
   </figure>)}
  </div>
 </section>
}
