import {useEffect,useRef,useState} from 'react'
import {WandSparkles,X} from 'lucide-react'
import {type Asset} from '../../packages/schema'
import {ddayPlan,ddayPlanErrorDetail} from '../../packages/dday'
import type {ParallelView} from '../server/parallel-dday'
import {post,locationOf,type Studio} from './studio'
import {Icon} from './controls'
import {JobElapsed} from './JobElapsed'

type Props={s:Studio;a:Asset;initialBrief:string;agent:boolean;back:()=>void;close:()=>void;attach:(blob:Blob,ref:{id:string;revision:number},signal:AbortSignal)=>Promise<void>}
export function ParallelDdayWorkshop({s,a,initialBrief,agent,back,close,attach}:Props){
 const [state,setState]=useState<ParallelView|null>(null),[ready,setReady]=useState(false),[busy,work]=useState(''),[error,fail]=useState('')
 const [brief,setBrief]=useState(initialBrief),[maxParts,setMaxParts]=useState(63),[planText,setPlanText]=useState(''),[showPlan,setShowPlan]=useState(false),[newCopy,setNewCopy]=useState(false)
 const [strategy,setStrategy]=useState<'source-first'|'economy'|'legacy'>('source-first')
 const [initialCap,setInitialCap]=useState(11),[showOwnership,setShowOwnership]=useState(false)
 const [reason,setReason]=useState(''),[selected,setSelected]=useState<string[]>([]),[zoom,setZoom]=useState<string|null>(null),[showOriginal,setShowOriginal]=useState(false),[foregroundReview,setForegroundReview]=useState<{hash:string;reason:string;preview:string;brief:string}>()
 const controller=useRef<AbortController|null>(null),base=useRef(s.data.current),pollRef=useRef<{id:string;revision:number}|null>(null),lastRef=useRef<{id:string;revision:number}|null>(null),oldJob=useRef<string|null>(null)
 const codex=s.providerInfo?.providers.find(p=>p.id==='codex'),image=s.providerInfo?.imageProviders.find(p=>p.id==='codex')
 const model=s.provider==='codex'?s.model:codex?.models.find(m=>m.isDefault)?.model??codex?.models[0]?.model??''
 const effort=s.provider==='codex'?s.effort:codex?.models.find(m=>m.model===model)?.defaultReasoningEffort??''
 const canUse=!!codex?.ready&&codex.capabilities.imageInput==='ready'&&!!image?.ready&&image.capabilities.referenceImageEdit==='ready'
 const provider={provider:'codex',model,effort,confirmed:true}
 const path=(kind:string)=>'/parallel-dday-image/'+s.p.id+'/'+a.id+'/'+state?.job+'/'+kind+'?v='+state?.version
 async function json(kind:string,body:unknown,signal?:AbortSignal){const r=await post('parallel-dday/'+kind,body,signal),v=await r.json();if(!r.ok){if(kind==='start'&&v.foregroundReview&&typeof v.foregroundReview.preview==='string')setForegroundReview(v.foregroundReview);if(kind==='start'&&typeof v.candidate==='string'){setPlanText(v.candidate);setShowPlan(true)}throw Error(v.error||'병렬 DDAY 요청 실패');}return v as ParallelView|null}
 const stamp=(ref:{id:string;revision:number})=>({...ref,asset:a.id,job:state!.job,version:state!.version})
 async function run(label:string,fn:(ref:{id:string;revision:number},signal:AbortSignal)=>Promise<void>){
  if(controller.current)return
  const ctrl=new AbortController();controller.current=ctrl;work(label);fail('')
  let ref:{id:string;revision:number}|undefined
  try{if(s.data.current!==base.current)throw Error('프로젝트가 변경되었습니다. 작업실을 다시 여세요.');ref=await s.flush();pollRef.current=ref;lastRef.current=ref;await fn(ref,ctrl.signal)}
  catch(e){fail(ctrl.signal.aborted?'요청 취소 · 완료된 파츠는 보존되었습니다.':(e as Error).message)}
  finally{pollRef.current=null;controller.current=null;work('');setReady(true);if(ref){try{setState(await json('open',{...ref,asset:a.id}))}catch{/* original error is retained */}}}
 }
 useEffect(()=>{void run('기존 작업 확인',async(ref,signal)=>{setState(await json('open',{...ref,asset:a.id},signal))});const cancel=()=>controller.current?.abort();window.addEventListener('dive-agent-cancel-dday',cancel);return()=>{window.removeEventListener('dive-agent-cancel-dday',cancel);cancel()}},[])
 useEffect(()=>{if(busy||!state?.busy)return;let alive=true;const timer=setInterval(()=>{const ref=lastRef.current;if(ref)void json('open',{...ref,asset:a.id}).then(v=>{if(alive)setState(v)}).catch(()=>{})},1000);return()=>{alive=false;clearInterval(timer)}},[busy,state?.busy])
 useEffect(()=>{if(!busy)return;let alive=true;const timer=setInterval(()=>{const ref=pollRef.current;if(ref)void json('open',{...ref,asset:a.id}).then(v=>{if(alive&&v){setState(v);if(oldJob.current&&v.job!==oldJob.current){setNewCopy(false);oldJob.current=null}}}).catch(()=>{})},1500);return()=>{alive=false;clearInterval(timer)}},[busy])
 function start(approval?:string){
  if(!canUse)return
  if(approval&&(!foregroundReview||foregroundReview.hash!==approval||foregroundReview.brief!==brief||!confirm('자동 배경 제거 검수 경고를 확인했습니다. 이 후보의 잔여 배경 또는 누락을 감수하고 현재 전경을 기준으로 계속할까요?')))return
  let plan:ReturnType<typeof ddayPlan.parse>|undefined
  if(showPlan){try{plan=ddayPlan.parse(JSON.parse(planText))}catch(e){fail('순서 JSON을 확인하세요. '+ddayPlanErrorDetail(e));return}}
  if(!confirm('Codex에 원본과 좌표를 보내 배경이 있으면 먼저 자동 제거하고 완성 파츠를 여러 개씩 생성하고 연결점 정합을 자동 처리합니다. '+(strategy==='source-first'?'ECO 원본 가시부 · 의미 소유권 · 숨은 면 복원. 최초 이미지 최대 '+initialCap+'시트, 자동 추가 2시트'+(!a.transparent?', 배경 최대 2회':'')+'. 비전 최대 '+(a.transparent?'5':'7')+'회.':strategy==='economy'?'CPU 정합 우선 · 자동 추가 복원 최대 2시트 · 불확실 비전 정합 최대 2시트.':'기존 정밀 모드 · 추가 개별 생성 및 검수 호출이 많을 수 있습니다.')+' 계정 사용량이 발생하며 마지막 검수 전에는 중간 승인을 기다리지 않습니다. 시작할까요?'))return
  oldJob.current=newCopy?state?.job??null:null;void run(a.transparent?'병렬 완성 파츠 생성 · 연결점 정합 진행 중':'자동 배경 제거 · 완성 파츠 생성 및 정합 진행 중',async(ref,signal)=>{setState(await json('start',{...ref,asset:a.id,...provider,brief,maxParts,plan,strategy,initialCap,newCopy:newCopy||undefined,foregroundApproval:approval},signal));setNewCopy(false);setForegroundReview(undefined)})
 }
 function resume(){void run('미완료 파츠 재개',async(ref,signal)=>{setState(await json('resume',{...stamp(ref),...provider},signal))})}
 function repair(){
  if(!reason.trim())return
  if(state?.eco&&!confirm('선택 수정은 별도 이미지 예산 최대 '+(Math.ceil((selected.length||state.rows.length)/4)+2)+'시트 및 비전 최대 4회입니다. 다른 파츠의 소유권과 저장 RGBA를 유지합니다. 계속할까요?'))return
  void run('지정 파츠만 재복원',async(ref,signal)=>{setState(await json('repair',{...stamp(ref),...provider,ids:selected,reason},signal));setSelected([]);setReason('')})
 }
 function approve(){
  if(!state)return
  const override=!state.canApprove
  if(override&&(!state.canOverride||!window.confirm('정합 검증 미통과 경고를 확인했습니다. 현재 보이는 파츠의 위치나 형상이 어긋날 수 있습니다. AI를 추가 호출하지 않고 현재 후보로 PSD를 완성할까요?')))return
  void run('최종 PSD 저장',async(ref,signal)=>{
  const v=await json('approve',{...stamp(ref),confirmed:true,...(override?{allowUnverified:true}:{})},signal);setState(v)
  if(agent&&v){const r=await post('parallel-dday/export',{...ref,asset:a.id,job:v.job,version:v.version,confirmed:true},signal);if(!r.ok)throw Error((await r.json()).error);await attach(await r.blob(),ref,signal)}
 })}
 function exportPsd(attachNow=false){
  void run(attachNow?'완성 PSD 읽기':'완성 PSD 다운로드',async(ref,signal)=>{
   const r=await post('parallel-dday/export',{...stamp(ref),confirmed:true},signal);if(!r.ok)throw Error((await r.json()).error)
   const blob=await r.blob();if(attachNow){await attach(blob,ref,signal);return}
   const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=a.name.replace(/\.[^.]+$/,'')+'-DDAY-parallel.psd';link.click();setTimeout(()=>URL.revokeObjectURL(url),10000)
  })
 }
 const current=state&&!newCopy,emptyRecovery=!!(current&&state.eco&&state.phase==='review'&&!state.rows.some(r=>r.candidate||r.layer)),review=current&&!emptyRecovery&&['review','approved'].includes(state.phase),approved=current&&state.phase==='approved'
 const generated=!!state?.pipeline
 const activePhase=busy||state?.busy?'running':review?(approved?'done':'review'):current?'resume':'start'
 const source=locationOf(s.p,a.id),prepared=!!state?.foreground&&!newCopy,reference=prepared&&!showOriginal?path('dday_foreground'):source
 const blocked=state?.quality?.blocked??[],problems=state?.rows.filter(r=>r.error||!r.layer)??[],warnings=state?.rows.filter(r=>r.warning)??[]
 return <div className="shade" style={zoom?{zIndex:60}:undefined} role="dialog" aria-label="Dive 제작 작업실"><div className="workshop dive-workshop" data-agent-dday="on" data-agent-dday-parallel="on" data-agent-dday-phase={activePhase} data-agent-job={busy||state?.busy?'busy':'idle'}><h3><WandSparkles/>병렬 DDAY · 완성 파츠 시트 · 좌표 정합<b/><small>{a.width} × {a.height}</small><Icon title="Dive 닫기" i={X} disabled={!!busy||!!state?.busy} click={close}/></h3>
 <div className="parts-grid"><section className="part-canvas" style={{display:'block',overflow:'auto',padding:12}}>
 <div style={{display:'flex',gap:12,alignItems:'flex-start',justifyContent:'center'}}>
 <figure style={{width:'48%',margin:0}}><figcaption>{prepared&&!showOriginal?"자동 배경 제거 전경 · 원본 좌표":"원본 · 좌표 기준"} {prepared&&<button type="button" onClick={()=>setShowOriginal(v=>!v)}>{showOriginal?"자동 전경 보기":"원본 배경 보기"}</button>}</figcaption><img alt={prepared&&!showOriginal?"병렬 DDAY 자동 배경 제거 전경":"병렬 DDAY 원본"} src={reference} style={{width:'100%',maxHeight:'55vh',objectFit:'contain'}}/></figure>
 <figure style={{width:'48%',margin:0}}><figcaption>{!current&&foregroundReview?'자동 배경 제거 실제 경고 후보':'파츠 합성본 · 원본 좌표'}</figcaption>{!current&&foregroundReview?<img alt="자동 배경 제거 경고 후보" src={'data:image/png;base64,'+foregroundReview.preview} style={{width:'100%',maxHeight:'55vh',objectFit:'contain'}}/>:review?<img alt="파츠 합성본" src={path(showOwnership&&state?.eco?'eco-owner':'composite')} style={{width:'100%',maxHeight:'55vh',objectFit:'contain'}}/>:<p>완성 파츠 생성과 연결점 정합이 완료되면 합성본이 표시됩니다.</p>}</figure>
 </div>
 {review&&<><h4>ImageGen 분리 파츠 시트 · 실제 PSD 후보 ({state.rows.length}개)</h4><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(140px,1fr))',gap:8}}>
 {state.rows.map((r,i)=><div key={r.id} style={{border:selected.includes(r.id)?'2px solid #56e6c4':'1px solid #44505e',padding:6,borderRadius:5}}><button style={{width:'100%',padding:0}} title="크게 보기" onClick={()=>setZoom(r.id)}><img alt={state.plan.parts[i].name} src={path(r.id)} style={{width:'100%',height:135,objectFit:'contain'}}/></button><label><input type="checkbox" checked={selected.includes(r.id)} disabled={!!busy||!!approved} onChange={e=>setSelected(v=>e.target.checked?[...v,r.id]:v.filter(x=>x!==r.id))}/>{state.plan.parts[i].name}</label><small style={{display:'block'}}>{r.id} · {generated?(r.alignment?.status==='adjusted'?'위치 보정':r.alignment?.status==='identity'?'좌표 일치':'검수 필요'):'복원 '+r.restored.toLocaleString()+'px'}</small>{generated&&r.alignment?.transform&&<small style={{display:'block'}}>이동 {r.alignment.transform.dx.toFixed(1)}, {r.alignment.transform.dy.toFixed(1)}px · 회전 {r.alignment.transform.angle.toFixed(1)}° · 배율 {r.alignment.transform.scale.toFixed(3)}</small>}{state.eco&&<><small style={{display:'block'}}>시드 {r.seed?.tier??'미확정'} · 가시 {r.ecoMetrics?.visible??0}px · 숨은 면 {r.ecoMetrics?.hidden??0}px · 과잉 {r.ecoMetrics?.rejectedHidden??0}px</small>{r.candidate&&<button type="button" onClick={()=>setZoom('eco-raw-'+r.id)}>생성 후보 원본</button>}{r.layer&&<><button type="button" onClick={()=>setZoom('eco-hide-'+r.id)}>가림 파츠 숨겨 보기</button><button type="button" onClick={()=>setZoom('eco-peek-'+r.id)}>소폭 이동 미리보기</button></>}</>}{r.error&&<p className="warn">{r.error}</p>}{r.warning&&<p className="warn">{r.warning}</p>}{r.sourceAnchorWarning&&<p className="warn">{r.sourceAnchorWarning}</p>}{blocked.find(b=>b.id===r.id)&&<p className="warn">전체 검증 불합격 · {blocked.find(b=>b.id===r.id)?.reason}</p>}</div>)}
 {!generated&&state.residual>0&&<div style={{border:'1px solid #888',padding:6}}><button onClick={()=>setZoom('residual')}><img alt="미배정 원본 픽셀" src={path('residual')} style={{width:'100%',height:135,objectFit:'contain'}}/></button><p>회색 · 미배정 원본 픽셀 {state.residual.toLocaleString()}px</p></div>}
 </div>{zoom&&<div style={{position:'fixed',inset:'10% 20%',background:'#17202b',zIndex:50,border:'1px solid #56e6c4',padding:16,display:'grid',gridTemplateRows:'auto 1fr'}}><button onClick={()=>setZoom(null)}>크게 보기 닫기</button><img alt="독립 파츠 확대" src={path(zoom)} style={{width:'100%',height:'100%',minHeight:0,objectFit:'contain'}}/></div>}</>}
 </section><section className="part-tools">
 {!busy&&state?.busy&&<p role="status">중지 처리 중 · 이미 완료한 파츠는 저장됩니다.</p>}{busy&&<p role="status">{busy} <JobElapsed active={!!busy}/><button type="button" onClick={()=>controller.current?.abort()}>중지</button></p>}
 <fieldset disabled={!!busy||!!state?.busy}>
 {!current?<><h4>01　병렬 완성 파츠 생성 및 정합</h4><p>가려진 부분까지 완성된 ImageGen 파츠 시트를 최대 4개씩 생성하고, 최대 두 작업을 동시에 처리합니다. 연결점 분석·수치 정합과 필요한 파츠의 재생성을 거쳐 중간 승인 없이 최종 검수로 이동합니다. 고정 장식은 묶고, 머리카락·얼굴·이목구비는 필수 분리합니다.</p><label className="row">분절 전략<select aria-label="DDAY 제작 전략" value={strategy} onChange={e=>setStrategy(e.target.value as 'source-first'|'economy'|'legacy')}><option value="source-first">ECO · 원본 소유권 + 가림 복원 (권장)</option><option value="economy">기존 경제형 · 원본 표면 이식</option><option value="legacy">기존 전체 재생성 · 정밀 AI 검수</option></select></label>{strategy==='source-first'&&<><label className="row">최초 생성 시트 상한<input aria-label="ECO 최초 시트 예산" type="number" min={1} max={63} value={initialCap} onChange={e=>setInitialCap(Math.max(1,Math.min(63,Math.round(Number(e.target.value)||1))))}/></label><p>자동 추가 2시트{!a.transparent?' + 배경 2회':''} · 이미지 총 최대 {initialCap+2+(a.transparent?0:2)}회 / 비전 {a.transparent?5:7}회. 예산을 초과하면 생성 전에 배치 또는 계획을 조정합니다.</p></>}{strategy==='economy'&&<p>독립 원본 소품은 그대로 사용, 실제 가려진 표면을 복원합니다. CPU 특징점·RANSAC 정합 우선, 불확실 비전 검수 최대 2시트 및 자동 추가 재생성 최대 2시트. 초과 후보는 경고로 표시합니다.</p>}{!a.transparent&&<p>배경이 있는 원본 · Codex ImageGen으로 먼저 자동 배경을 제거합니다. 원본 캔버스와 RGB는 보존합니다.</p>}<textarea aria-label="병렬 DDAY 제작 목표" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={4000}/><label className="row">최대 파츠 수<input aria-label="병렬 DDAY 최대 파츠 수" type="number" min={2} max={63} value={maxParts} onChange={e=>setMaxParts(Math.max(2,Math.min(63,Math.round(Number(e.target.value)||2))))}/></label><p>Codex · {canUse?'비전 및 ImageGen 준비':'CLI 로그인·ImageGen 확인 필요'}</p><button onClick={s.refreshProviders}>CLI 상태 새로 확인</button><button onClick={()=>setShowPlan(v=>!v)}>선택 사항 · 순서 JSON 직접 입력</button>{showPlan&&<textarea aria-label="병렬 DDAY 순서 JSON" rows={12} value={planText} onChange={e=>setPlanText(e.target.value)}/>}<button className="primary wide" data-agent-target="dday-plan" disabled={!ready||!canUse||a.width<2||a.height<2||a.width>4096||a.height>4096||a.width*a.height>12_000_000} onClick={()=>start()}>병렬 분절·복원 시작</button>{foregroundReview&&<div className="result"><p className="warn">배경 검수 경고: {foregroundReview.reason}</p><button className="outline wide" disabled={!canUse||foregroundReview.brief!==brief} onClick={()=>start(foregroundReview.hash)}>경고 확인 · 현재 전경으로 계속</button><p>다시 시작하면 이 실제 후보를 참조하여 배경만 재시도합니다.</p></div>}{newCopy&&<button onClick={()=>setNewCopy(false)}>기존 작업으로 돌아가기</button>}</>:<>
 <h4>{approved?'03　승인 완료':review?'02　최종 일괄 검수':'01　자동 처리 중'}</h4><p>{generated?'완성 파츠 생성':'분절'} {state.cutDone}/{state.rows.length} · {generated?'정합/저장':'복원/저장'} {state.restoreDone}/{state.rows.length}</p>{generated?<p>{state.validationStage==='anchors'?'원본 고정 기준점 및 공유 관절 분석 중':state.validationStage==='generate'?'RGBA 완성 파츠 병렬 생성 중':state.validationStage==='align'?(state.economy?'CPU 특징점·RANSAC 정합 · 가림 복원 보호':'고정 기준점·공유 관절 수치 정합 중'):state.validationStage==='ownership'?'원본 의미 소유권 확정 및 가려진 면 조립 중':state.validationStage==='whole'?(state.economy?'최종 합성본 수치 및 일괄 비전 검수 중':'최종 합성본 전체 및 확대 검증 중'):(state.economy?'원본 보이는 픽셀 보존 · 생성된 가려진 영역과 알파 유지':'원본과 후보 연결점 수치 보정 · 실제 생성 색상 및 알파 보존')}</p>:<p>이전 픽셀 마스크 방식 작업 · 새 PSD 작업 사본을 만들면 신규 완성 파츠 방식으로 전환됩니다. 미배정 {state.residual.toLocaleString()}px</p>}
 {emptyRecovery&&<p className="warn">이전 시트 준비 실패 또는 빈 생성 결과 · 기존 호출 예산과 전경·계획·기준점을 유지하여 이어서 진행하세요.</p>}{prepared&&<p>배경 제거 완료 · 실루엣 검증은 자동 투명 전경 기준</p>}{state.foreground?.reviewMode==='user-override'&&<p className="warn">배경 제거 검수 경고 사용자 확인: {state.foreground.warning}</p>}{state.match!==undefined&&<p>RGBA 일치 {(100*state.match).toFixed(2)}% · 실루엣 {(100*(state.silhouette??0)).toFixed(2)}%</p>}
 {state.eco&&<>{state.rows.some(r=>r.sourceAnchorWarning)&&<p className="warn">전경 기준점 일부 제외 · {state.rows.filter(r=>r.sourceAnchorWarning).length}개 파츠 직접 검수 필요</p>}<p>계획 전체/가시 커버리지 {((state.eco.coverage??0)*100).toFixed(2)}% / {((state.eco.visibleCoverage??0)*100).toFixed(2)}% · 예상 {state.eco.projectedSheets}시트 · 최초 {state.eco.initialUsed}/{state.eco.initialCap} · 자동 추가 {state.eco.repairUsed}/2 · 비전 {state.eco.visionUsed}/5</p><p>원본 가시부 배정 {state.eco.assigned??0}px · 미배정 {state.eco.unassigned??0}px · 불확실 {state.eco.uncertain??0}px · 불투명 일치 {state.eco.opaqueMatch===undefined?'검사 전':(100*state.eco.opaqueMatch).toFixed(2)+'%'}</p>{review&&state.ownerFile&&<button type="button" onClick={()=>setShowOwnership(v=>!v)}>{showOwnership?'원본 합성본 보기':'소유권 진단 지도 보기'}</button>}</>}{state.economy&&<p>원본 보존 {state.rows.reduce((n,r)=>n+(r.sourcePixels??0),0).toLocaleString()}px · 자동 추가 시트 {state.economy.autoSheets}/2 · 비전 정합 {state.economy.fallbackSheets}/2{state.economy.paused?' · 계정 한도 대기':''}</p>}{review?<>{warnings.length>0&&<p className="warn">재생성 이력/경고 {warnings.length}개 · 검증 통과 여부와 별개로 후보를 확인하세요.</p>}{approved?<>{state.approvalMode==='user-override'&&<p className="warn" role="status">검증 미통과 · 사용자 경고 확인 승인 완료. 현재 PSD는 기존 정합 경고를 포함합니다.</p>}<button className="primary wide" data-agent-target="dday-attach" onClick={()=>exportPsd(true)}>완성 PSD 첨부 · 리깅 준비</button><button onClick={()=>exportPsd()}>완성 PSD 다운로드</button></>:<>
 {generated&&!state.canApprove&&<p className="warn" role="status">정합 검증 미통과 · 문제 파츠 수정 권장. 현재 모습에 만족하면 경고를 확인하고 그대로 승인할 수 있습니다. {state.quality?.summary??'원본 기준점 검증 기록이 없습니다.'}</p>}{state.quality?.status==='blocked'&&<button onClick={()=>{setSelected(blocked.map(b=>b.id));setReason('원본 기준점·공유 관절·전체 합성 검증에서 실패한 파츠만 정합 기준에 맞춰 복원해주세요.')}}>검증 불합격 파츠 선택 ({blocked.length})</button>}{generated&&state.qaVersion===1&&!state.canApprove&&<button onClick={resume}>현재 합성본 다시 검증 (재생성 없음)</button>}{problems.length>0&&<p className="warn">오류/누락 {problems.length}개: {problems.map(r=>r.id).join(', ')}. 해당 파츠를 재복원하거나 새 계획을 시작하세요.</p>}
 <button className="primary wide" data-agent-target="dday-approve" disabled={problems.length>0||(!state.canApprove&&!state.canOverride)} onClick={approve}>{state.canApprove?'최종 승인 · PSD 완성':'경고 확인 · 그대로 PSD 완성'}</button>
 <label>마음에 들지 않는 파츠와 이유<textarea aria-label="병렬 DDAY 수정 요청" value={reason} onChange={e=>setReason(e.target.value)} placeholder="예: 오른쪽 옆머리 끝이 너무 뭉툭해. 가닥을 부드럽게 복원해줘." maxLength={2000}/></label><p>선택된 파츠 {selected.length}개 · 선택하지 않으면 설명에서 Codex가 대상 ID만 찾습니다. {generated?'선택 파츠만 다시 완성하고 정합합니다. 다른 파츠의 원본 좌표와 저장 RGBA는 유지합니다.':'기존 픽셀 소유권이 유지됩니다.'}</p><button className="outline wide" disabled={!canUse||!reason.trim()} onClick={repair}>지정 파츠만 다시 복원</button>
 </>}</>:<button className="primary wide" data-agent-target="dday-plan" disabled={!canUse} onClick={resume}>미완료 파츠 이어서 진행</button>}
 <button className="outline wide" onClick={()=>{setNewCopy(true);setPlanText('');setShowPlan(false)}}>새 PSD 작업 사본 만들기</button>
 </>}
 {!agent&&<button onClick={back}>제작 방식으로 돌아가기</button>}
 </fieldset>{error&&<p role="alert" className="warn">{error}</p>}
 </section></div></div></div>
}
