import {useRef,useState} from 'react'
import {isMergedLeg,semanticPlan,type LegGuide,type SemanticPlan,type SemanticPoint} from '../../packages/decomposition.ts'
import {validateLegGuide} from '../../packages/leg-guide.ts'
import type {DecompositionView} from '../server/decomposition.ts'

const landmarks=['hip','knee','ankle'] as const
const labels={hip:'고관절',knee:'무릎',ankle:'발목'}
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
 return <section aria-label="다리 관절 가이드 편집" style={{display:'flex',flexDirection:'column',gap:10,alignItems:'stretch',padding:12}}>
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}><strong>원본 좌표 · 다리 관절 가이드</strong><span>{guides.length}개 다리 지정</span><button onClick={onCancel} disabled={busy}>편집 취소</button></div>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}><label>다리 파츠<select aria-label="다리 가이드 파츠" value={selected} onChange={e=>{setSelected(e.target.value);setError('')}}>{plan.parts.filter(isMergedLeg).map(p=><option key={p.id} value={p.id}>{p.name} {p.legGuide?'✓':''}</option>)}</select></label>
  {part&&<><label>화면 기준<select aria-label="다리 화면 좌우" value={part.side} onChange={e=>{const side=e.target.value as 'left'|'right'|'center';setPart(part.id,{side,legGuide:g?{...g,footPart:undefined}:undefined});setError('')}}><option value="center">미지정</option><option value="left">화면 왼쪽</option><option value="right">화면 오른쪽</option></select></label>{!g?<button onClick={start} disabled={part.side==='center'}>가이드 추가</button>:<><label>몸통·골반 연결<select aria-label="다리 부모 파츠" value={part.parentId??''} onChange={e=>setPart(part.id,{parentId:e.target.value||null})}><option value="">루트 (독립)</option>{plan.parts.filter(p=>p.id!==part.id&&(['torso','chest','hips','skirt'].includes(p.role)||p.role==='cloth'&&/topwear|bottomwear/i.test(p.name))).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>독립 발 연결<select aria-label="발목에 연결할 발 파츠" value={g.footPart??''} onChange={e=>{const foot=e.target.value;if(foot&&plan.parts.find(p=>p.id===foot)?.side==='center')setPart(foot,{side:part.side});setGuide({...g,footPart:foot||undefined})}}><option value="">독립 발 없음</option>{feet.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button onClick={()=>setPart(part.id,{legGuide:undefined})}>이 가이드 삭제</button></>}</>}</div>
  {!part?<p className="warn">합쳐진 다리 파츠가 없습니다. 분리된 허벅지·종아리·발은 기존 관절 추론을 사용합니다.</p>:<p>색 점을 실제 고관절·무릎·발목 위치로 드래그하세요. 초기 배치는 추정값이며, 발 파츠가 따로 있으면 해당 발을 선택하세요. 기존 그림과 PSD 순서는 바뀌지 않습니다.</p>}
  <svg ref={svg} viewBox={'0 0 '+w+' '+h} aria-label="관절 가이드 캔버스" style={{width:'100%',maxHeight:'60vh',touchAction:'none',background:'#1b2431'}} onPointerMove={move} onPointerUp={()=>{active.current=undefined}} onPointerCancel={()=>{active.current=undefined}}>
   <image href={src} width={w} height={h} pointerEvents="none"/>
   {guides.map(p=>{const guide=p.legGuide!,chosen=p.id===selected,r=Math.max(5,Math.min(w,h)*.012),color=p.side==='left'?'#4ade80':'#60a5fa';return <g key={p.id} opacity={chosen?1:.55}>
    <polyline points={landmarks.map(k=>[guide[k][0]*w,guide[k][1]*h].join(',')).join(' ')} fill="none" stroke={color} strokeWidth={r*.55} strokeLinecap="round" pointerEvents="none"/>
    {landmarks.map(k=><g key={k}><circle data-guide-point={k} aria-label={p.name+' '+labels[k]} role="button" tabIndex={chosen?0:-1} cx={guide[k][0]*w} cy={guide[k][1]*h} r={r} fill={color} stroke="#172033" strokeWidth={r*.2} style={{cursor:'grab'}} onPointerDown={e=>{if(!chosen){setSelected(p.id);return}active.current=k;svg.current?.setPointerCapture(e.pointerId);e.preventDefault()}} onKeyDown={e=>{if(!chosen||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();setGuide({...guide,[k]:[clamp(guide[k][0]+(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0)/w),clamp(guide[k][1]+(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0)/h)]})}}/><text x={guide[k][0]*w+r*1.3} y={guide[k][1]*h-r*.5} fontSize={Math.max(12,r*1.4)} fill="#fff" stroke="#111827" strokeWidth={r*.2} paintOrder="stroke" pointerEvents="none">{labels[k]}</text></g>)}</g>})}
  </svg>
  {error&&<p className="warn" role="alert">{error}</p>}
  <button className="primary" onClick={save} disabled={busy}>다리 관절 가이드 저장</button>
 </section>
}
