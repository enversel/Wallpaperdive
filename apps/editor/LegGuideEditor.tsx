import {w as workshopText} from "./workshop-messages"
import {useRef,useState} from 'react'
import {isMergedLeg,semanticPlan,type LegGuide,type SemanticPlan,type SemanticPoint} from '../../packages/decomposition.ts'
import {validateLegGuide} from '../../packages/leg-guide.ts'
import type {DecompositionView} from '../server/decomposition.ts'

const landmarks=['hip','knee','ankle'] as const
const labels=()=>({hip:workshopText("hip"),knee:workshopText("knee"),ankle:workshopText("ankle")})
const clamp=(n:number)=>Math.max(0,Math.min(1,n))
export function LegGuideEditor({draft,src,onSave,onCancel,busy}:{draft:DecompositionView;src:string;onSave:(plan:SemanticPlan)=>void;onCancel:()=>void;busy:boolean}){
 const [plan,setPlan]=useState(()=>structuredClone(draft.plan)),[selected,setSelected]=useState(()=>draft.plan.parts.find(isMergedLeg)?.id??''),[error,setError]=useState('')
 const svg=useRef<SVGSVGElement>(null),active=useRef<typeof landmarks[number]|undefined>(undefined)
 const w=draft.source.width,h=draft.source.height,part=plan.parts.find(p=>p.id===selected),raw=draft.parts.find(p=>p.id===selected),g=part?.legGuide
 const setPart=(id:string,change:Partial<SemanticPlan['parts'][number]>)=>setPlan(p=>({...p,parts:p.parts.map(v=>v.id===id?{...v,...change}:v)}))
 const setGuide=(next:LegGuide)=>{if(part)setPart(part.id,{legGuide:next,joint:next.hip});setError('')}
 const feet=plan.parts.filter(v=>['foot','boot'].includes(v.role)&&(v.side===part?.side||v.side==='center')&&!plan.parts.some(p=>p.id!==selected&&p.legGuide?.footPart===v.id))
 const start=()=>{if(!part||!raw)return
  const {x,y,width,height}=raw.box,cx=(x+width*.5)/w
  const at=(f:number):SemanticPoint=>[clamp(cx),clamp((y+height*f)/h)]
  setGuide({hip:at(.08),knee:at(.5),ankle:at(.93)})
 }
 const move=(e:React.PointerEvent<SVGSVGElement>)=>{if(!active.current||!g||!svg.current)return
  const matrix=svg.current.getScreenCTM();if(!matrix)return
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
  setGuide({...g,[active.current]:[clamp(p.x/w),clamp(p.y/h)]})
 }
 const save=()=>{try{
  const checked=semanticPlan.parse(plan)
  const parts=draft.parts.map(p=>({...p,side:checked.parts.find(v=>v.id===p.id)?.side??p.side,role:checked.parts.find(v=>v.id===p.id)?.role??p.role}))
  for(const p of checked.parts.filter(p=>p.legGuide))validateLegGuide(p.legGuide!,parts.find(v=>v.id===p.id)!,parts,w,h)
  onSave(checked)
 }catch(e){setError((e as Error).message)}}
 const guides=plan.parts.filter(p=>p.legGuide)
 return <section aria-label={workshopText("legGuideEdit")} style={{display:'flex',flexDirection:'column',gap:10,alignItems:'stretch',padding:12}}>
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}><strong>{workshopText("legGuide")}</strong><span>{workshopText("legCount",{count:guides.length})}</span><button onClick={onCancel} disabled={busy}>{workshopText("cancel")}</button></div>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}><label>{workshopText("legPart")}<select aria-label={workshopText("legGuidePart")} value={selected} onChange={e=>{setSelected(e.target.value);setError('')}}>{plan.parts.filter(isMergedLeg).map(p=><option key={p.id} value={p.id}>{p.name} {p.legGuide?'✓':''}</option>)}</select></label>
  {part&&<><label>{workshopText("screenSide")}<select aria-label={workshopText("legSide")} value={part.side} onChange={e=>{const side=e.target.value as 'left'|'right'|'center';setPart(part.id,{side,legGuide:g?{...g,footPart:undefined}:undefined});setError('')}}><option value="center">{workshopText("unassigned")}</option><option value="left">{workshopText("screenLeft")}</option><option value="right">{workshopText("screenRight")}</option></select></label>{!g?<button onClick={start} disabled={part.side==='center'}>{workshopText("addGuide")}</button>:<><label>{workshopText("torsoLink")}<select aria-label={workshopText("legParent")} value={part.parentId??''} onChange={e=>setPart(part.id,{parentId:e.target.value||null})}><option value="">{workshopText("rootPart")}</option>{plan.parts.filter(p=>p.id!==part.id&&(['torso','chest','hips','skirt'].includes(p.role)||p.role==='cloth'&&/topwear|bottomwear/i.test(p.name))).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>{workshopText("footLink")}<select aria-label={workshopText("footPart")} value={g.footPart??''} onChange={e=>{const foot=e.target.value;if(foot&&plan.parts.find(p=>p.id===foot)?.side==='center')setPart(foot,{side:part.side});setGuide({...g,footPart:foot||undefined})}}><option value="">{workshopText("noFoot")}</option>{feet.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button onClick={()=>setPart(part.id,{legGuide:undefined})}>{workshopText("deleteGuide")}</button></>}</>}</div>
  {!part?<p className="warn">{workshopText("noMergedLeg")}</p>:<p>{workshopText("dragGuide")}</p>}
  <svg ref={svg} viewBox={'0 0 '+w+' '+h} aria-label={workshopText("jointCanvas")} style={{width:'100%',maxHeight:'60vh',touchAction:'none',background:'#1b2431'}} onPointerMove={move} onPointerUp={()=>{active.current=undefined}} onPointerCancel={()=>{active.current=undefined}}>
   <image href={src} width={w} height={h} pointerEvents="none"/>
   {guides.map(p=>{const guide=p.legGuide!,chosen=p.id===selected,r=Math.max(5,Math.min(w,h)*.012),color=p.side==='left'?'#4ade80':'#60a5fa';return <g key={p.id} opacity={chosen?1:.55}>
    <polyline points={landmarks.map(k=>[guide[k][0]*w,guide[k][1]*h].join(',')).join(' ')} fill="none" stroke={color} strokeWidth={r*.55} strokeLinecap="round" pointerEvents="none"/>
    {landmarks.map(k=><g key={k}><circle data-guide-point={k} aria-label={p.name+' '+labels()[k]} role="button" tabIndex={chosen?0:-1} cx={guide[k][0]*w} cy={guide[k][1]*h} r={r} fill={color} stroke="#172033" strokeWidth={r*.2} style={{cursor:'grab'}} onPointerDown={e=>{if(!chosen){setSelected(p.id);return}active.current=k;svg.current?.setPointerCapture(e.pointerId);e.preventDefault()}} onKeyDown={e=>{if(!chosen||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();setGuide({...guide,[k]:[clamp(guide[k][0]+(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0)/w),clamp(guide[k][1]+(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0)/h)]})}}/><text x={guide[k][0]*w+r*1.3} y={guide[k][1]*h-r*.5} fontSize={Math.max(12,r*1.4)} fill="#fff" stroke="#111827" strokeWidth={r*.2} paintOrder="stroke" pointerEvents="none">{labels()[k]}</text></g>)}</g>})}
  </svg>
  {error&&<p className="warn" role="alert">{error}</p>}
  <button className="primary" onClick={save} disabled={busy}>{workshopText("saveGuide")}</button>
 </section>
}
