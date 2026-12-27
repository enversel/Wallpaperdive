import {useEffect,useRef,useState} from 'react'
import {WandSparkles,X} from 'lucide-react'
import {type Asset} from '../../packages/schema'
import {DDAY_MAX_PARTS,ddayPlan} from '../../packages/dday'
import type {DdayView} from '../server/dday'
import {post,locationOf,type Studio} from './studio'
import {Icon} from './controls'
import {JobElapsed} from './JobElapsed'

type Stroke={x:number;y:number;radius:number;add:boolean}
export function DdayWorkshop({s,a,initialBrief,agent,back,close,attach}:{s:Studio;a:Asset;initialBrief:string;agent:boolean;back:()=>void;close:()=>void;attach:(blob:Blob,ref:{id:string;revision:number},signal:AbortSignal)=>Promise<void>}){
 const [state,setState]=useState<DdayView|null>(null),[ready,setReady]=useState(false),[busy,work]=useState(''),[error,fail]=useState('')
 const [brief,setBrief]=useState(initialBrief),[maxParts,setMaxParts]=useState(DDAY_MAX_PARTS),[planText,setPlanText]=useState(''),[showPlan,setShowPlan]=useState(false),[newCopy,setNewCopy]=useState(false)
 const [review,setReview]=useState<{id:string;mask:boolean;applied:boolean}>({id:'',mask:false,applied:false})
 const [mode,setMode]=useState<'strict'|'quality'>('quality')
 const [view,setView]=useState('work'),[zoom,setZoom]=useState(true),[threshold,setThreshold]=useState(128),[dx,setDx]=useState(0),[dy,setDy]=useState(0),[strokes,setStrokes]=useState<Stroke[]>([]),[brush,setBrush]=useState(8),[add,setAdd]=useState(true)
 const controller=useRef<AbortController|null>(null),strokePointer=useRef<number|null>(null),lastStroke=useRef<Stroke|null>(null)
 const base=useRef(s.data.current)
 const codex=s.providerInfo?.providers.find(p=>p.id==='codex'),image=s.providerInfo?.imageProviders.find(p=>p.id==='codex')
 const model=s.provider==='codex'?s.model:codex?.models.find(m=>m.isDefault)?.model??codex?.models[0]?.model??''
 const effort=s.provider==='codex'?s.effort:codex?.models.find(m=>m.model===model)?.defaultReasoningEffort??''
 const canUse=!!codex?.ready&&codex.capabilities.imageInput==='ready'&&!!image?.ready&&image.capabilities.referenceImageEdit==='ready'
 const c=state?.candidate
 const quality=state?.mode==='quality',editable=!!c&&(c.mode==='cut'||quality)
 const semanticReview=quality&&c?.mode==='fill',reviewed=!semanticReview||(review.id===c?.id&&review.mask&&review.applied)
 useEffect(()=>{if(c&&semanticReview)setReview(v=>{const prev=v.id===c.id?v:{id:c.id,mask:false,applied:false};return {...prev,mask:prev.mask||view==='mask',applied:prev.applied||view==='restored'}})},[c?.id,view,semanticReview])
 const dirty=!!c&&(dx!==c.dx||dy!==c.dy||editable&&(threshold!==c.threshold||JSON.stringify(strokes)!==JSON.stringify(c.strokes)))
 function update(v:DdayView|null){setState(v);if(v){setPlanText(JSON.stringify(v.plan,null,2));setThreshold(v.candidate?.threshold??128);setDx(v.candidate?.dx??0);setDy(v.candidate?.dy??0);setStrokes(v.candidate?.strokes??[]);if(v.warning)fail(v.warning)}}
 async function run(label:string,fn:(ref:{id:string;revision:number},signal:AbortSignal)=>Promise<void>){
  if(controller.current)return
  const ctrl=new AbortController();controller.current=ctrl;work(label);fail('')
  try{if(s.data.current!==base.current)throw Error('프로젝트가 변경되었습니다. 닫고 작업 PSD를 다시 여세요.');const ref=await s.flush();await fn(ref,ctrl.signal)}
  catch(e){fail(ctrl.signal.aborted?'요청 취소됨 · 승인한 PSD는 유지됩니다.':(e as Error).message)}
  finally{controller.current=null;work('');setReady(true)}
 }
 async function json(path:string,body:unknown,signal:AbortSignal){const response=await post('dday/'+path,body,signal),v=await response.json();if(!response.ok){if(path==='plan'&&typeof v.candidate==='string'){setPlanText(v.candidate);setShowPlan(true)}throw Error(v.error||'DDAY 작업 실패')};return v}
 const stamp=(ref:{id:string;revision:number})=>({...ref,asset:a.id,job:state!.job,version:state!.version})
 useEffect(()=>{void run('기존 PSD 확인',async(ref,signal)=>{const v=await json('open',{...ref,asset:a.id},signal);update(v);setView(v?.phase==='done'?'composite':v?.candidate?(v.candidate.mode==='cut'?'cut':'restored'):'work')});return()=>controller.current?.abort()},[])
 function infer(){
  if(!canUse||!confirm('원본 이미지를 Codex에 전송해 앞뒤 순서와 대략적인 위치만 추론합니다. 계정 사용량이 발생할 수 있습니다.'))return
  void run('Codex · 레이어 순서 추론',async(ref,signal)=>{const v=await json('plan',{...ref,asset:a.id,provider:'codex',model,effort,confirmed:true,brief,maxParts},signal);setPlanText(JSON.stringify(v.plan,null,2));setShowPlan(true)})
 }
 function parsed(){try{return ddayPlan.parse(JSON.parse(planText))}catch{fail('파트 순서 JSON을 확인하세요. 고유 ID, 이름, 역할, 방향, [왼쪽,위,오른쪽,아래] 범위가 필요합니다.');return undefined}}
 function start(){const plan=parsed();if(!plan)return
  if(!confirm('이 순서대로 새 PSD 작업 사본을 만들까요? 기존 승인 파일과 원본은 그대로 보존됩니다.'))return
  void run('고정 캔버스 PSD 저장',async(ref,signal)=>{update(await json('start',{...ref,asset:a.id,plan,mode,confirmed:true,newCopy:newCopy||undefined},signal));setNewCopy(false);setShowPlan(false);setView('work')})
 }
 function replan(){const plan=parsed();if(!plan)return
  void run('미완성 순서 수정',async(ref,signal)=>{update(await json('replan',{...stamp(ref),plan,confirmed:true},signal));setShowPlan(false);setView('work')})
 }
 function generate(){
  if(!state||!canUse||!confirm('Codex ImageGen에 남은 그림과 최초 원본 참조를 전송합니다. 고품질 복원 단계에서는 복원 그림과 의미 마스크를 각각 요청합니다. 계정 사용량이 발생할 수 있습니다.'))return
  void run(state.phase==='cut'?'ImageGen · 현재 앞 파츠 누끼':'ImageGen · 가림 뒤 그림 복원',async(ref,signal)=>{const v=await json('candidate',{...stamp(ref),provider:'codex',model,effort,brief:brief.slice(0,2000),confirmed:true},signal);update(v);setView(v.candidate?(v.phase==='cut'?'cut':'restored'):'work');setZoom(true)})
 }
 function adjust(suggestion?:{dx:number;dy:number}){
  if(!c)return
  const x=suggestion?.dx??dx,y=suggestion?.dy??dy
  void run('후보만 CPU 좌표 보정 · 미리보기',async(ref,signal)=>{update(await json('adjust',{...stamp(ref),candidate:c.id,threshold,dx:x,dy:y,strokes},signal));setView(editable?'mask':'restored');setZoom(true)})
 }
 function reuse(id:string){void run('저장된 ImageGen 후보 다시 열기',async(ref,signal)=>{const v=await json('reuse',{...stamp(ref),rawId:id,confirmed:true},signal);update(v);setView(v.phase==='cut'?'cut':'restored');setZoom(true)})}
 function removeCandidate(id:string){if(!confirm('이 거절 후보의 저장 이미지와 후보 정보만 삭제할까요? 승인된 PSD는 그대로 유지됩니다.'))return;void run('거절 후보 삭제',async(ref,signal)=>{update(await json('delete-candidate',{...stamp(ref),rawId:id,confirmed:true},signal));setView('work')})}
 function undoCut(){if(!state||state.phase!=='fill'||!confirm('현재 앞 레이어의 분리만 되돌려 마스크를 편집할까요? 기존 PSD와 생성 후보는 이전 단계 사본으로 보존되고 다른 확정 레이어는 그대로 유지됩니다.'))return
  void run('현재 분리 마스크 복구',async(ref,signal)=>{update(await json('undo-cut',{...stamp(ref),confirmed:true},signal));setView('mask');setZoom(true)})
 }
 function decide(accept:boolean,extra?:'final'|'empty'){
  if(!state||(!c&&!extra)||(dirty||!reviewed)&&accept&&!extra)return
  if(accept&&!confirm(extra==='final'?'남아 있는 모든 픽셀을 마지막 레이어로 확정하고 모든 레이어를 표시할까요?':extra==='empty'?'가려졌던 부분에 실제로 다른 그림이 없는 경우에만 선택하세요. 해당 부분을 투명하게 유지할까요?':state.phase==='cut'?'정합 전후와 남은 그림을 직접 검수한 실제 픽셀 마스크를 확정하고 앞 레이어를 같은 좌표에 저장한 뒤 숨길까요?':quality?'초록색 의미 마스크와 분홍색 가림 영역만 재생성합니다. 그 밖의 픽셀과 앞 레이어는 그대로입니다. 실제 합성 후보를 검수했습니까?':'정합 전후의 경계를 직접 검수했습니까? 표시된 허용 영역에만 복원 픽셀을 합성하고 저장할까요?'))return
  void run(accept?'같은 PSD에 원자적 저장':'후보 거절',async(ref,signal)=>{const v=await json('decide',{...stamp(ref),confirmed:true,accept,...(extra?{[extra]:true}:{candidate:c!.id,reviewedRegistration:accept?true:undefined,reviewedSemantic:accept&&semanticReview?true:undefined})},signal);update(v);setView(v.phase==='done'?'composite':'work')})
 }
 function exportPsd(attachNow=false){
  if(!state)return
  if(attachNow&&state.phase!=='done')return
  void run(attachNow?'완성 PSD 읽기':'현재 PSD 작업 사본 다운로드',async(ref,signal)=>{
   const r=await post('dday/export',{...stamp(ref),confirmed:true},signal);if(!r.ok)throw Error((await r.json()).error)
   const blob=await r.blob()
   if(attachNow){await attach(blob,ref,signal);return}
   const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=a.name.replace(/\.[^.]+$/,'')+(state.phase==='done'?'-DDAY.psd':'-DDAY-incomplete.psd');link.click();setTimeout(()=>URL.revokeObjectURL(url),10000)
  })
 }
 const useZoom=!!state&&state.phase!=='done'&&zoom&&view!=='composite'&&!view.startsWith('layer-')&&!view.startsWith('hide-'),region=useZoom?(c?.region??state?.context):undefined
 const url=(kind:string,localZoom=useZoom)=>state?'/dday-image/'+s.p.id+'/'+a.id+'/'+state.job+'/'+kind+'?v='+state.version+(c?'&candidate='+c.id:'')+(localZoom&&kind!=='mask'&&kind!=='raw'&&kind!=='semantic-raw'&&!kind.startsWith('saved-')?'&zoom=1':''):''
 const source=locationOf(s.p,a.id),selectedView=state&&view!=='original'?url(view):useZoom?url('original'):source
 const refPreview=useZoom&&region?url('work'):source
 const brushBox=region??{x:0,y:0,width:a.width,height:a.height}
 const reg=c?.registration
 const current=state?.plan.parts[state.index],canFinal=state?.phase==='cut'&&state.index===state.plan.parts.length-1
 const display=state&&!newCopy
 let planned:ReturnType<typeof ddayPlan.parse>|undefined
 if(showPlan){try{planned=ddayPlan.parse(JSON.parse(planText))}catch{/* the editable raw draft remains available */}}
 function paint(e:React.PointerEvent<SVGSVGElement>,start=false){
  if(!c||!editable||view!=='mask'||busy||!start&&strokePointer.current!==e.pointerId)return
  const r=e.currentTarget.getBoundingClientRect(),x=Math.max(0,Math.min(a.width-1,Math.floor(brushBox.x+(e.clientX-r.left)*brushBox.width/r.width))),y=Math.max(0,Math.min(a.height-1,Math.floor(brushBox.y+(e.clientY-r.top)*brushBox.height/r.height)))
  if(start){strokePointer.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);lastStroke.current=null}
  const now={x,y,radius:brush,add},prev=lastStroke.current
  if(prev&&Math.hypot(prev.x-x,prev.y-y)<Math.max(1,brush/3))return
  const dist=prev?Math.hypot(prev.x-x,prev.y-y):0,n=Math.max(1,Math.ceil(dist/Math.max(1,brush/2)))
  const list=Array.from({length:n},(_,i):Stroke=>({...now,x:Math.round(prev?prev.x+(x-prev.x)*(i+1)/n:x),y:Math.round(prev?prev.y+(y-prev.y)*(i+1)/n:y)}))
  lastStroke.current=now;setStrokes(v=>[...v,...list].slice(0,2000))
 }
 return <div className="shade" role="dialog" aria-label="Dive 제작 작업실"><div className="workshop dive-workshop" data-agent-dday="on" data-agent-dday-phase={display?state.phase:showPlan?'plan':'start'} data-agent-dday-candidate={c?'yes':'no'} data-agent-job={busy?'busy':'idle'}><h3><WandSparkles/>DDAY · Codex 원본 좌표 PSD<b/><small>{a.width} × {a.height}</small><Icon title="Dive 닫기" i={X} disabled={!!busy} click={close}/></h3>
 <div className="parts-grid"><section className="part-canvas">
 <div style={{display:'flex',gap:12,width:'100%',alignItems:'center',justifyContent:'center'}}>
 <figure style={{width:'47%',margin:0}}><figcaption>{useZoom?'실제 남은 그림 · 정합 문맥 확대':'원본 · 좌표 기준'}</figcaption><img alt="DDAY 원본" src={refPreview} style={{width:'100%',maxHeight:'66vh',objectFit:'contain'}}/></figure>
 <figure style={{width:'47%',margin:0}}><figcaption>{view==='mask'?(quality&&c?.mode==='fill'?'초록: 재생성할 파츠 · 분홍: 가림 복원':'마스크 편집 · 초록 선택'):view==='work'?'남은 그림 · 앞 레이어 숨김':view==='composite'?'모든 레이어 표시':view==='remaining'?'예상 분리 후 남는 그림':view==='cut'?(quality?'실제 저장될 정제 파츠':'분리할 실제 원본 픽셀'):view==='restored'?'허용 영역 합성 후보':view==='hole'?'분홍색 · 복원 허용 영역':view==='semantic-raw'?'의미 마스크 실제 출력 · 해당 알파만 사용':view==='raw'||view.startsWith('saved-')?'ImageGen 원본 출력 · 모델 프레임':view==='generated'?'프레임 매핑 · 보정 전':view==='aligned'?'후보 좌표 보정 후':view==='overlay'?'정합 기준 영역 50% 겹쳐 보기':view==='diff'?'공통 픽셀 에지·색 차이 · 높을수록 빨강':view==='restored-before'?'정합 없이 복원 적용':'레이어 검수'}</figcaption>
 {display&&view==='mask'&&editable&&c?<svg aria-label="DDAY 마스크 편집" viewBox={brushBox.x+' '+brushBox.y+' '+brushBox.width+' '+brushBox.height} style={{width:'min(100%, '+brushBox.width/brushBox.height*66+'vh)',aspectRatio:brushBox.width/brushBox.height,touchAction:'none'}} onPointerDown={e=>paint(e,true)} onPointerMove={e=>paint(e)} onPointerUp={()=>{strokePointer.current=null;lastStroke.current=null}} onLostPointerCapture={()=>{strokePointer.current=null;lastStroke.current=null}}><image href={selectedView} width={a.width} height={a.height}/>{strokes.slice(c.strokes.length).map((v,i)=><circle key={i} cx={v.x} cy={v.y} r={v.radius} fill={v.add?'#56e6c4':'#ff6080'} fillOpacity=".65"/>)}</svg>:<img alt="DDAY 작업 미리보기" src={display?selectedView:source} style={{width:'100%',maxHeight:'66vh',objectFit:'contain'}}/>}
 </figure></div></section>
 <section className="part-tools"><fieldset disabled={!!busy}>
 {busy&&<p role="status">{busy} <JobElapsed active={!!busy}/><button type="button" onClick={()=>controller.current?.abort()}>취소</button></p>}
 {!display?<><h4>01　레이어 순서만 추론</h4><p>실제 움직임에 필요한 수만 자동 추천합니다. 고정 장식은 부모 파츠에 합치고, 독립 관절·흔들림·가림 관계가 필요한 부위만 분리합니다. 앞머리·옆머리·이목구비·얼굴 피부·뒷머리는 기본 필수 분절입니다. 투명 전경 1,200만 픽셀 이하.</p><textarea aria-label="DDAY 제작 목표" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={4000}/><label className="row">DDAY 제작 방식<select aria-label="DDAY 제작 방식" value={mode} onChange={e=>setMode(e.target.value as 'strict'|'quality')}><option value="quality">고품질 파츠 재생성 · 좌표 고정</option><option value="strict">엄격한 원본 픽셀 보존</option></select></label><p>{mode==='quality'?'ImageGen의 깔끔한 그림과 의미 마스크를 결합합니다. 원본 좌표와 다른 파츠는 고정되지만, 선택된 파츠의 색과 알파는 달라질 수 있습니다.':'기존 방식: 원본 RGBA를 그대로 분리하고 가림 영역만 복원합니다.'}</p><label className="row">최대 파트 수 (상한)<input aria-label="DDAY 최대 파트 수" type="number" min={2} max={DDAY_MAX_PARTS} value={maxParts} onChange={e=>setMaxParts(Math.max(2,Math.min(DDAY_MAX_PARTS,Math.round(Number(e.target.value)||2))))}/></label><p>최대 파트 수는 안전 상한이지 분절 목표가 아닙니다. 예: 단추·밀착 손목시계는 함께, 긴 머리·끈·리본 및 관절은 독립 분리.</p><p>Codex · {canUse?'비전 및 ImageGen 준비':'CLI 로그인·ImageGen 확인 필요'}</p>
 <button onClick={s.refreshProviders}>CLI 상태 새로 확인</button><button className="primary wide" data-agent-target="dday-plan" disabled={!ready||!canUse||!a.transparent||a.width*a.height>12_000_000} onClick={infer}>Codex 레이어 순서 추론</button><button onClick={()=>setShowPlan(true)}>순서 JSON 직접 입력</button>
 {showPlan&&<>{planned&&<><p><b>추천 {planned.parts.length}개 독립 파츠 · 앞 → 뒤</b></p><p>{planned.parts.map(p=>p.name).join(' → ')}</p></>}<textarea aria-label="DDAY 순서 JSON" value={planText} onChange={e=>setPlanText(e.target.value)} rows={12}/><button className="primary wide" data-agent-target="dday-start" onClick={start}>계획 승인 · PSD 작업 시작</button></>}
 {newCopy&&<button onClick={()=>{setNewCopy(false);setShowPlan(false)}}>기존 PSD로 돌아가기</button>}{!agent&&<button onClick={back}>제작 방식으로 돌아가기</button>}</>:<>
 <h4>{state.phase==='done'?'03　완성 PSD':'02　앞에서 뒤로 제자리 분리·복원'}</h4><p>확정 {state.layers.length}/{state.plan.parts.length}개 · 같은 PSD에 저장됨</p><p>{quality?'고품질 재생성 · 원본 대비 변화 측정':'원본 픽셀 보존 모드'}</p><p>정지 원본 RGBA 일치 {(state.match*100).toFixed(2)}% · 최대 채널 오차 {state.maxError} · 좌표 이동 없음 · 실루엣 {(state.silhouette*100).toFixed(2)}%</p>
 <div className="chips"><button onClick={()=>setView('original')}>원본</button><button onClick={()=>setView('work')}>남은 그림</button><button onClick={()=>setView('composite')}>전체 표시</button>{state.phase==='fill'&&<button onClick={()=>setView('hole')}>복원 영역</button>}</div>
 {state.phase!=='done'&&<div className="chips"><button className={zoom?'on':''} onClick={()=>setZoom(v=>!v)}>{zoom?'전체 캔버스로 보기':'정합 영역 확대'}</button>{state.context&&<span>참조 {state.context.width}×{state.context.height}px</span>}</div>}
 <h4>레이어 표시 검수</h4>{state.layers.map(p=><div className="row" key={p.id}><span>{p.name}</span><button onClick={()=>setView('layer-'+p.id)}>독립 파츠</button><button onClick={()=>setView('hide-'+p.id)}>눈 끄기</button></div>)}
 {state.phase!=='done'&&<><p>현재: {current?.name} · {state.phase==='fill'?'이 레이어 아래 허용된 가림 영역 '+state.holePixels.toLocaleString()+'픽셀 복원':quality?'정제된 파츠 생성 · 의미 마스크':'원본 픽셀 마스크 추출'}</p><p>앞 → 뒤: {state.plan.parts.slice(state.index).map(x=>x.name).join(' → ')}</p><textarea aria-label="DDAY 보충 설명" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={4000}/>
 {state.phase==='fill'&&<button className="outline wide" onClick={undoCut}>현재 앞 파츠 분리 되돌리기 · 마스크 수정</button>}
 {state.phase==='cut'&&!c&&<><button onClick={()=>setShowPlan(v=>!v)}>남은 순서·위치 편집</button>{showPlan&&<><textarea aria-label="DDAY 순서 JSON" value={planText} onChange={e=>setPlanText(e.target.value)} rows={8}/><button onClick={replan}>남은 계획 적용</button></>}</>}
 {canFinal?<button className="primary wide" data-agent-target="dday-final" onClick={()=>decide(true,'final')}>마지막 남은 레이어 확정 · 전체 표시</button>:!c?<><button className="primary wide" data-agent-target="dday-generate" disabled={!canUse} onClick={generate}>{state.phase==='cut'?'ImageGen 누끼 후보 만들기':'ImageGen 가림 복원 후보 만들기'}</button>{state.phase==='fill'&&<button onClick={()=>decide(true,'empty')}>가림 뒤가 실제 빈 공간 · 투명 유지</button>}</>:<>
 <div className="chips"><button onClick={()=>setView('raw')}>ImageGen 실제 출력</button><button onClick={()=>setView('generated')}>프레임 매핑 · 보정 전</button><button onClick={()=>setView('aligned')}>정합 보정 후보</button><button onClick={()=>setView('overlay')}>겹쳐 보기</button><button onClick={()=>setView('diff')}>차이 보기</button>{c.mode==='cut'?<><button onClick={()=>setView('cut')}>{quality?'정제 파츠 적용 후보':'분리될 원본 픽셀'}</button><button onClick={()=>setView('remaining')}>분리 후 남은 그림</button><button onClick={()=>setView('mask')}>마스크 편집</button></>:<><button onClick={()=>setView('restored-before')}>보정 전 복원</button><button onClick={()=>setView('restored')}>복원 적용 후보</button>{quality&&<><button onClick={()=>setView('mask')}>재생성 의미 마스크 편집</button>{c.semanticReady&&<button onClick={()=>setView('semantic-raw')}>의미 마스크 실제 출력</button>}</>}</>}</div>
 {reg&&<><p>CPU 정합: {reg.status==='confident'?'이동 제안 있음':reg.status==='identity'?'기준 위치와 일치':reg.status==='insufficient'?'기준 특징 부족':'신뢰도 불충분 · 수동 검수'} · 기준점 {reg.anchors}개 / {reg.cells}구역 · 오차 {reg.before.toFixed(3)} → {reg.after.toFixed(3)} (낮을수록 좋음)</p><p>제안 X {reg.dx}px / Y {reg.dy}px · 원본 위치는 움직이지 않음</p>{reg.status==='confident'&&<button className="primary wide" onClick={()=>adjust({dx:reg.dx,dy:reg.dy})}>수치 정합 제안 적용 · 미리보기</button>}</>}
 {quality&&c.mode==='fill'&&<p>{c.semanticReady?'AI 의미 마스크 준비':'자동 의미 마스크 없음 · 직접 그리거나 가림 영역만 복원'} · 기존 표시 영역 중 {c.visibleEditPixels.toLocaleString()}픽셀 재생성 허용. 초록색 부분 외에는 가림 영역만 수정됩니다.</p>}
 {editable&&<><p>선택 {c.selectedPixels.toLocaleString()}픽셀. 윤곽이 밀렸다면 마스크만 수정합니다. 확정 레이어는 움직이지 않습니다.</p><label className="row">알파 기준<input type="number" min={1} max={255} value={threshold} onChange={e=>setThreshold(Math.max(1,Math.min(255,Number(e.target.value)||1)))}/></label>
 <label className="row">브러시 반경<input type="number" min={1} max={256} value={brush} onChange={e=>setBrush(Math.max(1,Math.min(256,Number(e.target.value)||1)))}/></label><div className="chips"><button className={add?'on':''} onClick={()=>{setAdd(true);setView('mask')}}>추가</button><button className={!add?'on':''} onClick={()=>{setAdd(false);setView('mask')}}>제외</button><button onClick={()=>setStrokes([])}>브러시 초기화</button></div></>}
 <label className="row">{c.mode==='cut'?'마스크 X 보정(px)':'복원 X 보정(px)'}<input type="number" min={-256} max={256} value={dx} onChange={e=>setDx(Math.max(-256,Math.min(256,Math.round(Number(e.target.value)||0))))}/></label><label className="row">{c.mode==='cut'?'마스크 Y 보정(px)':'복원 Y 보정(px)'}<input type="number" min={-256} max={256} value={dy} onChange={e=>setDy(Math.max(-256,Math.min(256,Math.round(Number(e.target.value)||0))))}/></label><button onClick={()=>adjust()}>{editable?'마스크 수정 미리보기 적용':'복원 위치 수정 미리보기 적용'}</button><button onClick={()=>adjust({dx:0,dy:0})}>보정 없음으로 초기화</button>{semanticReview&&!reviewed&&<p>재생성 의미 마스크와 실제 복원 적용 후보를 각각 확인해야 승인할 수 있습니다.</p>}{dirty&&<p>변경 사항을 미리보기에 적용해야 승인할 수 있습니다.</p>}
 <button className="primary wide" data-agent-target="dday-approve" disabled={dirty||!reviewed||c.mode==='cut'&&!c.selectedPixels} onClick={()=>decide(true)}>{c.mode==='cut'?(quality?'정제 파츠 분리 승인 · 레이어 숨김':'원본 픽셀 분리 승인 · 레이어 숨김'):'복원 승인 · 다음 파츠로'}</button><button onClick={()=>decide(false)}>후보 거절 · 저장된 후보 유지</button></>}
 </>}
 {state.history.length>0&&<details open={!c}><summary>저장된 후보 {state.history.length}개 (재요청 없음)</summary>{state.history.map((r,i)=><div key={r.id}><p>후보 {i+1} · {r.active?'현재 검수':r.valid?'복구 가능':'프레임 오류 출력 보존'} {r.reason}</p><div className="chips"><button onClick={()=>setView('saved-'+r.id)}>실제 출력</button><a className="outline" href={url('saved-'+r.id,false)} download={'DDAY-candidate-'+(i+1)+'.png'}>PNG 저장</a>{!r.active&&r.valid&&<button onClick={()=>reuse(r.id)}>이 후보 다시 검수</button>}{!r.active&&<button onClick={()=>removeCandidate(r.id)}>후보 삭제</button>}</div></div>)}</details>}
 <button className="outline wide" onClick={()=>exportPsd()}>{state.phase==='done'?'완성 PSD 다운로드':'작업 PSD 사본 다운로드 (미완성)'}</button>{state.phase==='done'&&<button className="primary wide" data-agent-target="dday-attach" onClick={()=>exportPsd(true)}>완성 PSD 첨부 · 리깅으로</button>}<button onClick={()=>{setNewCopy(true);setShowPlan(false);setPlanText('')}}>새 PSD 작업 사본 만들기</button>
 </>}
 </fieldset>{error&&<p className="warn" role="alert">{error}</p>}{busy&&<button data-agent-cancel onClick={()=>controller.current?.abort()}>현재 요청 취소</button>}</section></div></div></div>
}
