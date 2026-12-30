import {MAX_SEMANTIC_PARTS} from '../../packages/rig-limits'
import {JobElapsed} from './JobElapsed'
import {useState,useEffect,useLayoutEffect,useRef} from 'react'
import {assemblyPlan,auditComponentAssignments,assignmentProblems,toggleComponentOwner,excludeAssemblyPart,type AssemblyPlan,type Component,type AlphaCleanup} from '../../packages/assembly'
import {decompositionRoles} from '../../packages/decomposition'
import type {Asset,BoneRig} from '../../packages/schema'
import type {DecompositionView} from '../server/decomposition'
import {registerAssemblyIntervention} from './assembly-intervention'
import {locationOf,post,type Studio} from './studio'

type SheetView={job:string;asset:Asset;approved:boolean;components:Component[];cleanup?:AlphaCleanup;recoverySaved?:boolean}
type Ref={id:string;revision:number}
type Run=(label:string,fn:(ref:Ref,signal:AbortSignal)=>Promise<void>)=>Promise<unknown>
const colors=['#56e6c4','#ffb979','#ae98ff','#72c9ff','#ff88a6','#e9ec85','#e39fea','#85ea81']
export function AssemblySheet({s,a,brief,setBrief,pixel,busy,error,run,fail,onBack,onPrepared,stop,previous,active=true,suggestion,onSuggestionApplied}:{s:Studio;a:Asset;brief:string;setBrief:(v:string)=>void;pixel:boolean;busy:string;error:string;run:Run;fail:(message:string)=>void;onBack:()=>void;onPrepared:(d:DecompositionView)=>void;stop:()=>void;previous?:BoneRig['assembly'];active?:boolean;suggestion?:AssemblyPlan;onSuggestionApplied?:()=>void}){
 const [sheet,setSheet]=useState<SheetView>(),[plan,setPlan]=useState<AssemblyPlan>(),[jsonEdit,setJsonEdit]=useState(''),[view,setView]=useState<'sheet'|'placement'>('sheet'),[selected,pick]=useState(0)
 const [color,setColor]=useState('#00ff00'),[tolerance,setTolerance]=useState(25),[resolution,setResolution]=useState('1536×1024')
 const image=s.activeImageProvider,vision=s.activeProvider,p=s.p
 const canImage=!!image?.ready&&image.capabilities.referenceImageEdit==='ready'&&s.imageProvider!=='manual'
 const canVision=!!vision?.ready&&vision.capabilities.imageInput==='ready'&&s.provider!=='mock'&&s.provider!=='manual'
 const sheetRef=useRef<SheetView|undefined>(undefined)
 const current=useRef({plan,sheet,busy,active,source:a.id});current.current={plan,sheet,busy,active,source:a.id}
 useLayoutEffect(()=>registerAssemblyIntervention(()=>{
  const v=current.current
  return v.active&&!v.busy&&v.sheet?.approved&&v.plan?{source:v.source,job:v.sheet.job,plan:v.plan,components:v.sheet.components}:undefined
 },next=>{
  const v=current.current
  if(!v.active||v.busy||!v.sheet?.approved||!v.plan)return false
  const parsed=assemblyPlan.safeParse(next)
  if(!parsed.success||assignmentProblems(auditComponentAssignments(parsed.data,v.sheet.components.map(c=>c.id))).length)return false
  setPlan(parsed.data);pick(0);setView('placement');fail('');return true
 }),[])
 useEffect(()=>{
  if(!active||!suggestion||!sheet?.approved)return
  const parsed=assemblyPlan.safeParse(suggestion)
  if(parsed.success&&!assignmentProblems(auditComponentAssignments(parsed.data,sheet.components.map(c=>c.id))).length){
   setPlan(parsed.data);pick(0);setView('placement');fail('')
  }else fail('AI 수정안의 시트 조각 배정을 다시 확인하세요.')
  onSuggestionApplied?.()
 },[active,suggestion,sheet])
 const audit=sheet&&plan?auditComponentAssignments(plan,sheet.components.map(c=>c.id)):undefined
 const problems=audit?assignmentProblems(audit):[]
 const assignmentIssue=(id:number)=>!!audit&&(audit.missing.includes(id)||audit.duplicates.some(x=>x.id===id))
 const ownerLabel=(id:number)=>audit?.owners.get(id)?.join(', ')||'미배정'
 useEffect(()=>{sheetRef.current=sheet},[sheet])
 useEffect(()=>()=>{const d=sheetRef.current;if(d)void post('dive/sheet-approve',{id:p.id,revision:s.data.rev,asset:a.id,job:d.job,accept:false}).catch(()=>{})},[])
 async function json(path:string,input:unknown,signal:AbortSignal){const r=await post(path,input,signal),v=await r.json();if(!r.ok)throw Error(v.error||'작업 실패');return v}
 function generate(){if(!canImage||sheet)return;if(!confirm(s.imageProvider+'에 원본 그림을 전송하고 독립 복원 파트 시트 한 장을 생성합니다. 사용량 또는 API 요금이 발생할 수 있습니다.'))return;void run('AI 독립 복원 파트 시트 생성',async(ref,signal)=>{
   setSheet(await json('dive/sheet-generate',{...ref,asset:a.id,provider:s.imageProvider,model:s.imageModel,effort:s.imageEffort,resolution,brief,confirmed:true},signal));setView('sheet')
 })}
 function reopen(){if(!previous)return;void run('저장된 복원 시트 열기',async(ref,signal)=>{setSheet(await json('dive/sheet-reopen',{...ref,asset:a.id,sheet:previous.sheetAssetId},signal));setView('sheet')})}
 function recover(){void run('최근 복원 시트·조립 초안 복구',async(ref,signal)=>{const v=await json('dive/sheet-recover',{...ref,asset:a.id},signal);setSheet(v);setPlan(v.plan?assemblyPlan.parse(v.plan):undefined);pick(0);setView(v.plan?'placement':'sheet')})}
 function importFile(file:File){if(file.size>32*1024**2){fail('PNG 최대 32 MiB');return}void run('복원 파트 시트 가져오기',async(ref,signal)=>{
   const qs=new URLSearchParams({id:ref.id,revision:String(ref.revision),asset:a.id,confirmed:'true'}),r=await post('dive/sheet-import?'+qs,file,signal),v=await r.json();if(!r.ok)throw Error(v.error)
   setSheet(v);setView('sheet')
 })}
 function key(){if(!sheet)return;void run('시트의 단색 배경 제거',async(ref,signal)=>{setSheet(await json('dive/sheet-key',{...ref,asset:a.id,job:sheet.job,color,tolerance},signal))})}
 function approve(accept:boolean){if(!sheet)return;void run(accept?'파트 시트 조각 확인':'시트 거절',async(ref,signal)=>{
  const result=await json('dive/sheet-approve',{...ref,asset:a.id,job:sheet.job,accept,discard:!accept},signal)
  setSheet(accept?result:undefined);if(accept&&previous?.sheetAssetId===sheet.asset.id){setPlan(previous.plan);pick(0);setView('placement')}else{setPlan(undefined);setView('sheet')}
 })}
 function analyze(){if(!sheet?.approved||!canVision)return;if(!confirm(s.provider+'에 원본 캐릭터와 승인된 파트 시트를 전송합니다. 언어 모델이 부위별 조각, 위치·회전, 관절, 부모 순서의 조립 계획을 제안합니다. 사용량이 발생할 수 있습니다.'))return
  void run('AI 독립 파트 조립 계획 분석',async(ref,signal)=>{const v=await json('dive/sheet-analyze',{...ref,asset:a.id,job:sheet.job,provider:s.provider,model:s.model,effort:s.effort,brief,confirmed:true},signal);setPlan(assemblyPlan.parse(v.plan));setSheet(old=>old?{...old,recoverySaved:v.recoverySaved}:old);pick(0);setView('placement')})
 }
 function manual(){if(!sheet?.approved)return;const parts=sheet.components.slice(0,Math.min(MAX_SEMANTIC_PARTS,sheet.components.length)).map((c,i):AssemblyPlan['parts'][number]=>({id:'part_'+c.id,name:'조각 '+c.id,role:'other',side:'center',parentId:null,zOrder:i+1,components:[c.id],rotation:0,target:{x:.3,y:.3,width:.4,height:.4},pivot:[.5,.5]}));setPlan({parts,ignored:sheet.components.slice(parts.length).map(c=>c.id)});pick(0);setView('placement')}
 function patch(values:Partial<AssemblyPlan['parts'][number]>){setPlan(v=>v&&({...v,parts:v.parts.map((part,i)=>i===selected?{...part,...values}:part)}))}
 function prepare(){if(!sheet||!plan)return;if(problems.length){fail(problems.join(' / '));return}const result=assemblyPlan.safeParse(plan);if(!result.success){fail(result.error.issues[0].message);return}if(!confirm('검토한 독립 복원 파트를 조립합니다. 기존 원본은 그대로 보존되며 조립된 이미지는 원본과 픽셀이 다를 수 있습니다.'))return
  void run('독립 PNG 추출 · 원본 좌표 조립',async(ref,signal)=>{const d:DecompositionView=await json('dive/sheet-prepare',{...ref,asset:a.id,job:sheet.job,plan:result.data,pixel,confirmed:true},signal);onPrepared(d)})
 }
 const part=plan?.parts[selected]
 const source=locationOf(p,a.id),sheetUrl=sheet?'/dive-sheet-preview/'+p.id+'/'+sheet.job+'?v='+sheet.asset.id:''
 const size=view==='sheet'&&sheet?sheet.asset:a,dimension={width:'min(100%, '+size.width/size.height*61+'vh)',aspectRatio:String(size.width/size.height)}
 return <>
  <section className="part-canvas">
   {sheet&&view==='sheet'?<svg style={dimension} viewBox={'0 0 '+sheet.asset.width+' '+sheet.asset.height} aria-label="독립 복원 시트 미리보기">
    <image href={sheetUrl} width={sheet.asset.width} height={sheet.asset.height}/>
    {sheet.components.map(c=>{const chosen=part?.components.includes(c.id),b=c.box,fs=Math.max(13,sheet.asset.width/52);return <g key={c.id}><rect x={b.x} y={b.y} width={b.width} height={b.height} fill="none" stroke={assignmentIssue(c.id)?'#ff6e79':chosen?'#56e6c4':'#ffb979'} strokeWidth={Math.max(1,sheet.asset.width/400)}/><rect x={b.x} y={Math.max(0,b.y-fs)} width={fs*2.7} height={fs+4} fill="#121927"/><text x={b.x+3} y={Math.max(fs,b.y)} fontSize={fs} fill="#fff">{c.id}</text></g>})}
   </svg>:plan&&view==='placement'?<svg style={dimension} viewBox="0 0 1 1" preserveAspectRatio="none" aria-label="원본 기준 조립 배치 미리보기" onPointerDown={e=>{if(busy||!part)return;const b=e.currentTarget.getBoundingClientRect();patch({pivot:[Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))],joint:undefined})}}>
    <image href={source} width="1" height="1" preserveAspectRatio="none"/>
    {plan.parts.map((v,i)=><g key={v.id} onPointerDown={e=>{e.stopPropagation();pick(i)}}><rect x={v.target.x} y={v.target.y} width={v.target.width} height={v.target.height} fill={colors[i%colors.length]} fillOpacity={selected===i?.22:.05} stroke={colors[i%colors.length]} strokeWidth=".004"/><circle cx={(v.joint??v.pivot)[0]} cy={(v.joint??v.pivot)[1]} r=".01" fill="#fff" stroke={colors[i%colors.length]} strokeWidth=".004"/></g>)}
   </svg>:<img alt="기존 원본 캐릭터" style={dimension} src={source}/>}
  </section>
  <section className="part-tools" data-agent-state={plan?'sheet-plan':sheet?.approved?'sheet-approved':sheet?'sheet-preview':'sheet-ready'}>
   <fieldset disabled={!!busy}>
   <h4>독립 복원 시트 · 분절 후 조립</h4><textarea aria-label="Dive 제작 요청" maxLength={4000} value={brief} onChange={e=>setBrief(e.target.value)} placeholder="가려진 몸통, 소매 안쪽, 손 등 복원 요청"/><p>가려진 몸·팔·옷·꼬리를 완전하게 별도 생성한 뒤 원본의 자세에 맞춰 조립합니다. 원본은 유지되지만 AI가 추정한 숨은 그림이나 외형의 차이는 검수가 필요합니다.</p>
   <button className="outline" onClick={onBack}>기존 원본 다각형 분절로 돌아가기</button>
   {!sheet?<><p>이미지 제공자: {s.imageProvider} · {canImage?'참조 이미지 생성 준비':'직접 PNG 가져오기 가능'}</p>
    <label className="row">시트 요청 크기<select value={resolution} onChange={e=>setResolution(e.target.value)}>{(image?.resolutions?.length?image.resolutions:['1536×1024']).map(v=><option key={v}>{v}</option>)}</select></label>
    <button className="outline wide" onClick={recover}>최근 복원 시트·조립 초안 복구</button>{previous&&<button className="outline wide" onClick={reopen}>저장된 복원 시트·조립 계획 다시 열기</button>}<button className="primary wide" data-agent-target="sheet-generate" disabled={!canImage} onClick={generate}>AI 복원 파트 시트 생성</button>
    <label className="outline" data-agent-target="sheet-import">독립 파트 시트 PNG 가져오기<input hidden type="file" accept="image/png" aria-label="복원 파트 시트 PNG" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)importFile(f)}}/></label>
   </>:!sheet.approved?<><h4>01　생성/가져온 후보 검수</h4><p>{sheet.asset.width}×{sheet.asset.height} · {sheet.asset.transparent?'투명 영역 확인됨':'불투명 시트 — 투명 정리 필요'}</p>
    <details open={!sheet.asset.transparent}><summary>시트 단색 배경 제거 (필요할 때)</summary><p>완전히 단색인 배경만 선택하세요. 가장자리에 연결된 색상만 제거합니다. 격자나 접촉하는 파트는 새 시트가 필요할 수 있습니다.</p><label className="row">배경색<input type="color" value={color} onChange={e=>setColor(e.target.value)}/></label><label className="row">허용 오차<input type="number" min={0} max={100} value={tolerance} onChange={e=>setTolerance(+e.target.value)}/></label><button onClick={key}>시트 단색 배경 제거</button></details>
    <button className="primary wide" data-agent-target="sheet-approve" disabled={!sheet.asset.transparent} onClick={()=>approve(true)}>파트 시트 승인 · 조각 인식</button><button data-agent-reject="sheet-approve" onClick={()=>approve(false)}>시트 거절 및 다시 선택</button>
   </>:<>
    <h4>02　투명 조각과 원본 자세 대응</h4><p>{sheet.components.length}개 연결된 투명 조각 · 별개 부위끼리 접촉하지 않는지 확인하세요.</p>{sheet.cleanup&&<p className="warn">미세 알파 노이즈가 많아 {sheet.cleanup.threshold}/255 기준으로 조각을 인식했습니다. {sheet.cleanup.omittedPixels.toLocaleString()}개 미세·분리 픽셀 제외, {sheet.cleanup.fringePixels.toLocaleString()}개 경계 픽셀 유지. 원본 PNG는 그대로입니다. 번호와 경계를 검수해 주세요.</p>}<div className="chips"><button onClick={()=>setView('sheet')}>시트 조각 번호</button>{plan&&<button onClick={()=>setView('placement')}>원본 배치·관절</button>}</div>
    <p>조립 분석 AI: {s.provider} · {canVision?'비전 준비':'비전 미지원/수동 가능'}</p>
    <button className="primary wide" data-agent-target="sheet-analyze" disabled={!canVision} onClick={analyze}>선택한 AI로 조립·관절 분석</button>
    {!plan&&<button className="wide" onClick={manual}>수동 조립 계획 만들기</button>}
    <button data-agent-reject="sheet-analyze" onClick={()=>approve(false)}>시트 다시 선택</button>
    {plan&&part&&<>
     <p>각 번호는 한 파트에만 배정합니다. 다른 파트에서 번호를 선택하면 기존 소유자에서 이동합니다. 빨간색 번호는 확인이 필요합니다. 독립 부위를 옷/몸통에 섞지 마세요. 원본 좌표의 사각형은 완전한 파트 크기이며, 회전은 시트를 원본 자세에 맞추는 보정입니다. 흰 점은 관절입니다.</p>
     <div className="chips">{plan.parts.map((v,i)=><button key={v.id} style={{color:colors[i%colors.length]}} className={i===selected?'on':''} onClick={()=>pick(i)}>{v.name}</button>)}</div>
     <label className="row">파트 이름<input value={part.name} maxLength={80} onChange={e=>patch({name:e.target.value})}/></label>
     <label className="row">부위<select value={part.role} onChange={e=>patch({role:e.target.value as typeof part.role})}>{decompositionRoles.map(r=><option key={r}>{r}</option>)}</select></label>
     <label className="row">방향<select value={part.side} onChange={e=>patch({side:e.target.value as typeof part.side})}>{['left','right','center'].map(v=><option key={v}>{v}</option>)}</select></label>
     <label className="row">부모<select value={part.parentId??''} onChange={e=>patch({parentId:e.target.value||null})}><option value="">루트</option>{plan.parts.filter(v=>v.id!==part.id).map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
     <label className="row">앞뒤 순서<input type="number" min={0} max={100} value={part.zOrder} onChange={e=>patch({zOrder:+e.target.value})}/></label>
     {(['x','y','width','height'] as const).map((key,i)=><label className="row" key={key}>{['배치 X','배치 Y','배치 너비','배치 높이'][i]} %<input type="number" min={i<2?0:.1} max={100} step={.1} value={Math.round(part.target[key]*1000)/10} onChange={e=>patch({target:{...part.target,[key]:+e.target.value/100}})}/></label>)}
     <label className="row">회전 보정 °<input type="number" min={-180} max={180} step={1} value={part.rotation} onChange={e=>patch({rotation:+e.target.value})}/></label>
     {([0,1] as const).map(i=><label className="row" key={i}>관절 {i?'Y':'X'} %<input type="number" min={0} max={100} step={.1} value={Math.round((part.joint??part.pivot)[i]*1000)/10} onChange={e=>{const pos=[...(part.joint??part.pivot)] as [number,number];pos[i]=+e.target.value/100;patch({pivot:pos,joint:undefined})}}/></label>)}
     <p>선택 파트의 조각: {part.components.join(', ')||'없음'}</p>
     {audit&&<section className="result" aria-label="조각 배정 검수" data-assignment-valid={problems.length?'no':'yes'}>{problems.length?<><p className="warn" role="alert">배정 검수 오류 · {problems.join(' / ')}</p>{audit.duplicates.map(v=><p className="warn" key={v.id}>{v.id}번: {v.owners.join(' · ')}</p>)}<button type="button" onClick={()=>setView('sheet')}>문제 번호 시트에서 보기</button></>:<p>조각 배정 검수 통과 · {sheet.components.length}개 중 제외 {plan.ignored.length}개</p>}</section>}
     <div className="chips">{sheet.components.map(c=><button key={c.id} className={(part.components.includes(c.id)?'on ':'')+(assignmentIssue(c.id)?'warn':'')} title={c.id+'번 · '+ownerLabel(c.id)} aria-label={c.id+'번 · '+ownerLabel(c.id)} onClick={()=>{setPlan(old=>old&&toggleComponentOwner(old,c.id,part.id));fail('')}}>{c.id}</button>)}</div>
     <button onClick={()=>{const id='part_'+crypto.randomUUID().replaceAll('-','').slice(0,12);setPlan({...plan,parts:[...plan.parts,{id,name:'새 파트',role:'other',side:'center',parentId:null,zOrder:Math.max(...plan.parts.map(v=>v.zOrder))+1,components:[],rotation:0,target:{x:.3,y:.3,width:.4,height:.4},pivot:[.5,.5]}]});pick(plan.parts.length)}} disabled={plan.parts.length>=MAX_SEMANTIC_PARTS}>+ 독립 파트</button>
     <button onClick={()=>{setPlan(excludeAssemblyPart(plan,part.id));pick(Math.max(0,selected-1))}} disabled={plan.parts.length<3}>선택 파트 제외</button>
     <p>제외할 조각: {plan.ignored.join(', ')||'없음'}</p><details><summary>제외 조각 수정</summary><div className="chips">{sheet.components.map(c=><button key={c.id} className={(plan.ignored.includes(c.id)?'on ':'')+(assignmentIssue(c.id)?'warn':'')} title={c.id+'번 · '+ownerLabel(c.id)} onClick={()=>{setPlan(old=>old&&toggleComponentOwner(old,c.id,null));fail('')}}>{c.id}</button>)}</div></details>
     <details><summary>고급 조립 계획 JSON 편집</summary><button onClick={()=>setJsonEdit(JSON.stringify(plan,null,2))}>조립 계획 가져오기</button><textarea aria-label="조립 계획 JSON" value={jsonEdit} maxLength={100000} onChange={e=>setJsonEdit(e.target.value)}/><button onClick={()=>{try{setPlan(assemblyPlan.parse(JSON.parse(jsonEdit)));pick(0);fail('')}catch(e){fail((e as Error).message)}}}>조립 JSON 계획 적용</button></details>
     <button className="primary wide" data-agent-target="sheet-prepare" disabled={!!problems.length} onClick={prepare}>계획 승인 · 독립 PNG 조립</button>
    </>}
   </>}
   </fieldset>
   {sheet?.approved&&sheet.recoverySaved===false&&<p className="warn">자동 복구 저장에 실패했습니다. 아래 PNG를 다운로드해 보관하세요.</p>}{sheet?.approved&&sheet.recoverySaved===true&&<p>승인 시트와 검증된 조립 초안은 프로젝트 로컬 복구본에 보존됩니다.</p>}{sheet&&<a className="outline wide" href={sheetUrl} download="Restored_Parts.png">복원 시트 PNG 다운로드</a>}
   {busy&&<p>{busy}<JobElapsed active={!!busy}/> <button data-agent-cancel="true" onClick={stop}>중지</button></p>}{error&&<p className="warn" role="alert">{error}</p>}
  </section>
 </>
}
