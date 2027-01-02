import {w as workshopText} from "./workshop-messages"
import type { DecompositionPartView } from '../server/decomposition'
import './separated-parts-preview.css'

type PreviewPart = Pick<DecompositionPartView,'id'|'name'|'role'|'asset'>

/** Read-only contact sheet of actual cropped textures, not a new part atlas. */
export function SeparatedPartsPreview({parts,src,color,inspect}:{parts:readonly PreviewPart[];src:(id:string)=>string;color?:(id:string)=>readonly number[]|undefined;inspect?:(id:string)=>void}){
 return <section className="dive-separated-preview" aria-label={workshopText("preview")}>
  <header className="dive-separated-heading">
   <h4>{workshopText('previewCount',{count:parts.filter(part=>part.role!=='base').length})}</h4>
   <p>{workshopText("previewDesc")}</p>
  </header>
  <div className="dive-separated-grid">
   {parts.map((part,index)=><figure key={part.id} className="dive-separated-card" data-part-id={part.id}>
    <div className="dive-separated-image">
     <img src={src(part.id)} alt={part.role==='base'?workshopText("unassignedPixels"):part.name} loading="lazy" decoding="async"/>
    </div>
    <figcaption>
     <strong>{color?.(part.id)&&<span aria-label={workshopText("pixelColor")} style={{display:'inline-block',width:12,height:12,marginRight:5,background:'rgb('+color(part.id)!.join(',')+')'}}/>}{part.role==='base'?workshopText("unassignedBase"):`${index+1}. ${part.name}`}</strong>
     <span>{part.asset.width} × {part.asset.height} px</span>
     <code>{part.id}</code>
     {inspect&&<button type="button" onClick={()=>inspect(part.id)}>{workshopText("inspect")}</button>}
    </figcaption>
   </figure>)}
  </div>
 </section>
}
