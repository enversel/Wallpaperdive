import {useEffect,useRef,useState} from 'react'
import {WandSparkles,X} from 'lucide-react'
import {type Asset} from '../../packages/schema'
import {ddayPlan} from '../../packages/dday'
import type {DdayView} from '../server/dday'
import {post,locationOf,type Studio} from './studio'
import {Icon} from './controls'
import {JobElapsed} from './JobElapsed'

type Stroke={x:number;y:number;radius:number;add:boolean}
export function DdayWorkshop({s,a,initialBrief,agent,back,close,attach}:{s:Studio;a:Asset;initialBrief:string;agent:boolean;back:()=>void;close:()=>void;attach:(blob:Blob,ref:{id:string;revision:number},signal:AbortSignal)=>Promise<void>}){
 const [state,setState]=useState<DdayView|null>(null),[ready,setReady]=useState(false),[busy,work]=useState(''),[error,fail]=useState('')
 const [brief,setBrief]=useState(initialBrief),[maxParts,setMaxParts]=useState(2),[planText,setPlanText]=useState(''),[showPlan,setShowPlan]=useState(false),[newCopy,setNewCopy]=useState(false)
 const [view,setView]=useState('work'),[threshold,setThreshold]=useState(128),[dx,setDx]=useState(0),[dy,setDy]=useState(0),[strokes,setStrokes]=useState<Stroke[]>([]),[brush,setBrush]=useState(8),[add,setAdd]=useState(true)
 const controller=useRef<AbortController|null>(null),strokePointer=useRef<number|null>(null),lastStroke=useRef<Stroke|null>(null)
 const base=useRef(s.data.current)
 const codex=s.providerInfo?.providers.find(p=>p.id==='codex'),image=s.providerInfo?.imageProviders.find(p=>p.id==='codex')
 const model=s.provider==='codex'?s.model:codex?.models.find(m=>m.isDefault)?.model??codex?.models[0]?.model??''
 const effort=s.provider==='codex'?s.effort:codex?.models.find(m=>m.model===model)?.defaultReasoningEffort??''
 const canUse=!!codex?.ready&&codex.capabilities.imageInput==='ready'&&!!image?.ready&&image.capabilities.referenceImageEdit==='ready'
 const c=state?.candidate
 const dirty=!!c&&c.mode==='cut'&&(threshold!==c.threshold||dx!==c.dx||dy!==c.dy||JSON.stringify(strokes)!==JSON.stringify(c.strokes))
 function update(v:DdayView|null){setState(v);if(v){setPlanText(JSON.stringify(v.plan,null,2));setThreshold(v.candidate?.threshold??128);setDx(v.candidate?.dx??0);setDy(v.candidate?.dy??0);setStrokes(v.candidate?.strokes??[])}}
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
  void run('고정 캔버스 PSD 저장',async(ref,signal)=>{update(await json('start',{...ref,asset:a.id,plan,confirmed:true,newCopy:newCopy||undefined},signal));setNewCopy(false);setShowPlan(false);setView('work')})
 }
 function replan(){const plan=parsed();if(!plan)return
  void run('미완성 순서 수정',async(ref,signal)=>{update(await json('replan',{...stamp(ref),plan,confirmed:true},signal));setShowPlan(false);setView('work')})
 }
 function generate(){
  if(!state||!canUse||!confirm('Codex ImageGen에 현재 남은 픽셀과 참조 프레임을 전송하여 이미지 한 장을 요청합니다. 계정 사용량이 발생할 수 있습니다.'))return
  void run(state.phase==='cut'?'ImageGen · 현재 앞 파츠 누끼':'ImageGen · 가림 뒤 그림 복원',async(ref,signal)=>{const v=await json('candidate',{...stamp(ref),provider:'codex',model,effort,brief:brief.slice(0,2000),confirmed:true},signal);update(v);setView(v.phase==='cut'?'cut':'restored')})
 }
 function adjust(){if(!c)return
  void run('원본 좌표 마스크 미리보기 수정',async(ref,signal)=>{update(await json('adjust',{...stamp(ref),candidate:c.id,threshold,dx,dy,strokes},signal));setView('mask')})
 }
 function decide(accept:boolean,extra?:'final'|'empty'){
  if(!state||(!c&&!extra)||dirty&&accept&&!extra)return
  if(accept&&!confirm(extra==='final'?'남아 있는 모든 픽셀을 마지막 레이어로 확정하고 모든 레이어를 표시할까요?':extra==='empty'?'가려졌던 부분에 실제로 다른 그림이 없는 경우에만 선택하세요. 해당 부분을 투명하게 유지할까요?':state.phase==='cut'?'이 실제 픽셀 마스크를 확정하고 앞 레이어를 같은 좌표에 저장한 뒤 숨길까요?':'표시된 허용 영역에만 복원 픽셀을 합성하고 저장할까요?'))return
  void run(accept?'같은 PSD에 원자적 저장':'후보 거절',async(ref,signal)=>{const v=await json('decide',{...stamp(ref),confirmed:true,accept,...(extra?{[extra]:true}:{candidate:c!.id})},signal);update(v);setView(v.phase==='done'?'composite':'work')})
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
 const url=(kind:string)=>state?'/dday-image/'+s.p.id+'/'+a.id+'/'+state.job+'/'+kind+'?v='+state.version+(c?'&candidate='+c.id:''):''
 const source=locationOf(s.p,a.id),selectedView=state&&view!=='original'?url(view):source
 const current=state?.plan.parts[state.index],canFinal=state?.phase==='cut'&&state.index===state.plan.parts.length-1
 const display=state&&!newCopy
 function paint(e:React.PointerEvent<SVGSVGElement>,start=false){
  if(!c||c.mode!=='cut'||view!=='mask'||busy||!start&&strokePointer.current!==e.pointerId)return
  const r=e.currentTarget.getBoundingClientRect(),x=Math.max(0,Math.min(a.width-1,Math.floor((e.clientX-r.left)*a.width/r.width))),y=Math.max(0,Math.min(a.height-1,Math.floor((e.clientY-r.top)*a.height/r.height)))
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
 <figure style={{width:'47%',margin:0}}><figcaption>원본 · 좌표 기준</figcaption><img alt="DDAY 원본" src={source} style={{width:'100%',maxHeight:'66vh',objectFit:'contain'}}/></figure>
 <figure style={{width:'47%',margin:0}}><figcaption>{view==='mask'?'마스크 편집 · 초록 선택':view==='work'?'남은 그림 · 앞 레이어 숨김':view==='composite'?'모든 레이어 표시':view==='remaining'?'예상 분리 후 남는 그림':view==='cut'?'분리할 실제 원본 픽셀':view==='restored'?'허용 영역 합성 후보':view==='hole'?'분홍색 · 복원 허용 영역':'레이어 검수'}</figcaption>
 {display&&view==='mask'&&c?.mode==='cut'?<svg aria-label="DDAY 마스크 편집" viewBox={'0 0 '+a.width+' '+a.height} style={{width:'min(100%, '+a.width/a.height*66+'vh)',aspectRatio:a.width/a.height,touchAction:'none'}} onPointerDown={e=>paint(e,true)} onPointerMove={e=>paint(e)} onPointerUp={()=>{strokePointer.current=null;lastStroke.current=null}} onLostPointerCapture={()=>{strokePointer.current=null;lastStroke.current=null}}><image href={selectedView} width={a.width} height={a.height}/>{strokes.slice(c.strokes.length).map((v,i)=><circle key={i} cx={v.x} cy={v.y} r={v.radius} fill={v.add?'#56e6c4':'#ff6080'} fillOpacity=".65"/>)}</svg>:<img alt="DDAY 작업 미리보기" src={display?selectedView:source} style={{width:'100%',maxHeight:'66vh',objectFit:'contain'}}/>}
 </figure></div></section>
 <section className="part-tools"><fieldset disabled={!!busy}>
 {busy&&<p role="status">{busy} <JobElapsed active={!!busy}/><button type="button" onClick={()=>controller.current?.abort()}>취소</button></p>}
 {!display?<><h4>01　레이어 순서만 추론</h4><p>다각형을 계산하지 않습니다. 우선 앞머리와 남은 인물 2개로 실험한 뒤 확대할 수 있습니다. 투명 전경 1,200만 픽셀 이하.</p><textarea aria-label="DDAY 제작 목표" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={4000}/><label className="row">최대 파트 수<input type="number" min={2} max={64} value={maxParts} onChange={e=>setMaxParts(Math.max(2,Math.min(64,Number(e.target.value)||2)))}/></label><p>Codex · {canUse?'비전 및 ImageGen 준비':'CLI 로그인·ImageGen 확인 필요'}</p>
 <button onClick={s.refreshProviders}>CLI 상태 새로 확인</button><button className="primary wide" data-agent-target="dday-plan" disabled={!ready||!canUse||!a.transparent||a.width*a.height>12_000_000} onClick={infer}>Codex 레이어 순서 추론</button><button onClick={()=>setShowPlan(true)}>순서 JSON 직접 입력</button>
 {showPlan&&<><textarea aria-label="DDAY 순서 JSON" value={planText} onChange={e=>setPlanText(e.target.value)} rows={12}/><button className="primary wide" data-agent-target="dday-start" onClick={start}>계획 승인 · PSD 작업 시작</button></>}
 {newCopy&&<button onClick={()=>{setNewCopy(false);setShowPlan(false)}}>기존 PSD로 돌아가기</button>}{!agent&&<button onClick={back}>제작 방식으로 돌아가기</button>}</>:<>
 <h4>{state.phase==='done'?'03　완성 PSD':'02　앞에서 뒤로 제자리 분리·복원'}</h4><p>확정 {state.layers.length}/{state.plan.parts.length}개 · 같은 PSD에 저장됨</p><p>정지 원본 RGBA 일치 {(state.match*100).toFixed(2)}% · 최대 채널 오차 {state.maxError} · 좌표 이동 없음</p>
 <div className="chips"><button onClick={()=>setView('original')}>원본</button><button onClick={()=>setView('work')}>남은 그림</button><button onClick={()=>setView('composite')}>전체 표시</button>{state.phase==='fill'&&<button onClick={()=>setView('hole')}>복원 영역</button>}</div>
 <h4>레이어 표시 검수</h4>{state.layers.map(p=><div className="row" key={p.id}><span>{p.name}</span><button onClick={()=>setView('layer-'+p.id)}>독립 파츠</button><button onClick={()=>setView('hide-'+p.id)}>눈 끄기</button></div>)}
 {state.phase!=='done'&&<><p>현재: {current?.name} · {state.phase==='fill'?'이 레이어 아래 허용된 가림 영역 '+state.holePixels.toLocaleString()+'픽셀 복원':'원본 픽셀 마스크 추출'}</p><p>앞 → 뒤: {state.plan.parts.slice(state.index).map(x=>x.name).join(' → ')}</p><textarea aria-label="DDAY 보충 설명" value={brief} onChange={e=>setBrief(e.target.value)} maxLength={4000}/>
 {state.phase==='cut'&&!c&&<><button onClick={()=>setShowPlan(v=>!v)}>남은 순서·위치 편집</button>{showPlan&&<><textarea aria-label="DDAY 순서 JSON" value={planText} onChange={e=>setPlanText(e.target.value)} rows={8}/><button onClick={replan}>남은 계획 적용</button></>}</>}
 {canFinal?<button className="primary wide" data-agent-target="dday-final" onClick={()=>decide(true,'final')}>마지막 남은 레이어 확정 · 전체 표시</button>:!c?<><button className="primary wide" data-agent-target="dday-generate" disabled={!canUse} onClick={generate}>{state.phase==='cut'?'ImageGen 누끼 후보 만들기':'ImageGen 가림 복원 후보 만들기'}</button>{state.phase==='fill'&&<button onClick={()=>decide(true,'empty')}>가림 뒤가 실제 빈 공간 · 투명 유지</button>}</>:<>
 <div className="chips"><button onClick={()=>setView('generated')}>ImageGen 실제 출력</button>{c.mode==='cut'?<><button onClick={()=>setView('cut')}>분리될 원본 픽셀</button><button onClick={()=>setView('remaining')}>분리 후 남은 그림</button><button onClick={()=>setView('mask')}>마스크 편집</button></>:<button onClick={()=>setView('restored')}>복원 적용 후보</button>}</div>
 {c.mode==='cut'&&<><p>선택 {c.selectedPixels.toLocaleString()}픽셀. 윤곽이 밀렸다면 마스크만 수정합니다. 확정 레이어는 움직이지 않습니다.</p><label className="row">알파 기준<input type="number" min={1} max={255} value={threshold} onChange={e=>setThreshold(Math.max(1,Math.min(255,Number(e.target.value)||1)))}/></label><label className="row">마스크 X 보정(px)<input type="number" min={-256} max={256} value={dx} onChange={e=>setDx(Math.max(-256,Math.min(256,Math.round(Number(e.target.value)||0))))}/></label><label className="row">마스크 Y 보정(px)<input type="number" min={-256} max={256} value={dy} onChange={e=>setDy(Math.max(-256,Math.min(256,Math.round(Number(e.target.value)||0))))}/></label>
 <label className="row">브러시 반경<input type="number" min={1} max={256} value={brush} onChange={e=>setBrush(Math.max(1,Math.min(256,Number(e.target.value)||1)))}/></label><div className="chips"><button className={add?'on':''} onClick={()=>{setAdd(true);setView('mask')}}>추가</button><button className={!add?'on':''} onClick={()=>{setAdd(false);setView('mask')}}>제외</button><button onClick={()=>setStrokes([])}>브러시 초기화</button></div><button onClick={adjust}>마스크 수정 미리보기 적용</button>{dirty&&<p>변경 사항을 미리보기에 적용해야 승인할 수 있습니다.</p>}</>}
 <button className="primary wide" data-agent-target="dday-approve" disabled={dirty||c.mode==='cut'&&!c.selectedPixels} onClick={()=>decide(true)}>{c.mode==='cut'?'원본 픽셀 분리 승인 · 레이어 숨김':'복원 승인 · 다음 파츠로'}</button><button onClick={()=>decide(false)}>후보 거절 · 다시 생성</button></>}
 </>}
 <button className="outline wide" onClick={()=>exportPsd()}>{state.phase==='done'?'완성 PSD 다운로드':'작업 PSD 사본 다운로드 (미완성)'}</button>{state.phase==='done'&&<button className="primary wide" data-agent-target="dday-attach" onClick={()=>exportPsd(true)}>완성 PSD 첨부 · 리깅으로</button>}<button onClick={()=>{setNewCopy(true);setShowPlan(false);setPlanText('')}}>새 PSD 작업 사본 만들기</button>
 </>}
 </fieldset>{error&&<p className="warn" role="alert">{error}</p>}{busy&&<button data-agent-cancel onClick={()=>controller.current?.abort()}>현재 요청 취소</button>}</section></div></div></div>
}
