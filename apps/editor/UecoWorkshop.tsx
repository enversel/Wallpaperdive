import {useState,useRef,useEffect,useMemo,type PointerEvent as ReactPointer} from 'react'
import {Brush,MousePointer2,Hand,X,Trash2,Plus,Save,FolderOpen,Undo2,ZoomIn,ZoomOut} from 'lucide-react'
import {newWpdl,wpdlSchema,brushMask,autoHiddenMask,UECO_MAX,UECO_MAX_POINTS,type Wpdl,type ULayer,type UPoint,type UStroke} from '../../packages/ueco'
import {decompositionRoles} from '../../packages/decomposition'
import type {UecoStatus} from '../server/ueco'
import type {Asset} from '../../packages/schema'
import {locationOf,post,type Studio} from './studio'
import './ueco.css'

function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000)}
function strokePath(s:UStroke){return 'M '+s.points.map(p=>p.join(' ')).join(' L ')+(s.points.length===1?' l 0.001 0':'')}
function polygonPath(p:UPoint[]){return p.map(x=>x.join(',')).join(' ')}
// Native binary-mask contour, with contiguous horizontal/vertical edges merged.
function contours(mask:Uint8Array,w:number,h:number){const paths:string[]=[]
 for(let y=0;y<=h;y++){let start=-1;for(let x=0;x<=w;x++){const edge=x<w&&Number(y>0&&!!mask[(y-1)*w+x])!==Number(y<h&&!!mask[y*w+x]);if(edge&&start<0)start=x;if(!edge&&start>=0){paths.push('M '+start+' '+y+' H '+x);start=-1}}}
 for(let x=0;x<=w;x++){let start=-1;for(let y=0;y<=h;y++){const edge=y<h&&Number(x>0&&!!mask[y*w+x-1])!==Number(x<w&&!!mask[y*w+x]);if(edge&&start<0)start=y;if(!edge&&start>=0){paths.push('M '+x+' '+start+' V '+y);start=-1}}}
 return paths.join(' ')
}
type Props={s:Studio;a:Asset;close:()=>void;back:()=>void;agent?:boolean;attach:(file:Blob,ref:{id:string;revision:number},signal:AbortSignal)=>Promise<void>}
export function UecoWorkshop({s,a,close,back,agent,attach}:Props){
 const [doc,setDoc]=useState<Wpdl>(()=>newWpdl(a.id,a.width,a.height))
 const [selected,setSelected]=useState(doc.layers[0].id),[mode,setMode]=useState<'lasso'|'brush'>('lasso'),[radius,setRadius]=useState(16)
 const [camera,setCamera]=useState({zoom:1,x:0,y:0}),[active,setActive]=useState<UStroke>(),[space,setSpace]=useState(false)
 const [stage,setStage]=useState<'edit'|'review'>('edit'),[status,setStatus]=useState<UecoStatus>(),[error,setError]=useState(''),[busy,setBusy]=useState(''),[cap,setCap]=useState(11),[retryCap,setRetryCap]=useState(13),[preview,setPreview]=useState('composite'),[retryIds,setRetryIds]=useState<string[]>([]),[retryReason,setRetryReason]=useState('')
 const root=useRef<SVGSVGElement>(null),world=useRef<SVGGElement>(null),fileInput=useRef<HTMLInputElement>(null),spaceDown=useRef(false),pan=useRef<{start:UPoint;x:number;y:number}|undefined>(undefined),gesture=useRef<UStroke|undefined>(undefined),controller=useRef<AbortController|undefined>(undefined),dragged=useRef<string|undefined>(undefined),base=useRef(s.data.current)
 const part=doc.layers.find(l=>l.id===selected)??doc.layers[0]
 const [showOthers,setShowOthers]=useState(true)
 const [sourcePixels,setSourcePixels]=useState<Uint8Array>()
 useEffect(()=>{let active=true;const image=new Image();image.src=locationOf(s.p,a.id);void image.decode().then(()=>{if(!active)return;const canvas=document.createElement('canvas');canvas.width=a.width;canvas.height=a.height;const ctx=canvas.getContext('2d')!;ctx.drawImage(image,0,0);setSourcePixels(new Uint8Array(ctx.getImageData(0,0,a.width,a.height).data))}).catch(()=>{});return()=>{active=false}},[a.id,a.width,a.height])
 const auto=useMemo(()=>autoHiddenMask(doc,part.id,sourcePixels),[doc,part.id,sourcePixels])
 const autoImage=useMemo(()=>{if(!auto.some(Boolean))return '';const canvas=document.createElement('canvas');canvas.width=a.width;canvas.height=a.height;const ctx=canvas.getContext('2d')!,data=ctx.createImageData(a.width,a.height);for(let j=0;j<auto.length;j++)if(auto[j])data.data.set([255,255,255,255],j*4);ctx.putImageData(data,0,0);return canvas.toDataURL('image/png')},[auto,a.width,a.height])
 const automaticCount=useMemo(()=>auto.reduce((n,v)=>n+v,0),[auto])
 const maskOutline=useMemo(()=>contours(brushMask(a.width,a.height,part.strokes,auto),a.width,a.height),[part.strokes,auto,a.width,a.height])
 const strokes=active?[...part.strokes,active]:part.strokes
 const imageURL=locationOf(s.p,a.id),phase=stage==='edit'?'edit':status?.ready?'review':'restore'
 const codex=s.providerInfo?.imageProviders.find(p=>p.id==='codex'),conversation=s.providerInfo?.providers.find(p=>p.id==='codex'),ready=!!codex?.ready&&codex.capabilities.referenceImageEdit==='ready'
 const codexModel=s.provider==='codex'?s.model:conversation?.models.find(m=>m.isDefault)?.model??conversation?.models[0]?.model??'',codexEffort=s.provider==='codex'?s.effort:conversation?.models.find(m=>m.model===codexModel)?.defaultReasoningEffort??''
 function patch(d:Partial<ULayer>){setDoc(v=>({...v,layers:v.layers.map(l=>l.id===part.id?{...l,...d}:l)}));setStatus(undefined)}
 function select(id:string){setSelected(id);setMode('lasso');setActive(undefined);gesture.current=undefined}
 function add(){if(doc.layers.length>=UECO_MAX)return;const id='layer_'+crypto.randomUUID().replaceAll('-','').slice(0,12);setDoc(v=>({...v,layers:[...v.layers,{id,name:'새 레이어 '+(v.layers.length+1),role:'other',side:'center',points:[],closed:false,strokes:[]}]}));select(id)}
 function remove(id:string){const item=doc.layers.find(l=>l.id===id);if(!item||doc.layers.length<=1||!confirm(item.name+' 레이어를 삭제할까요?'))return;const next=doc.layers.filter(l=>l.id!==id);setDoc(v=>({...v,layers:next}));if(selected===id)select(next[0].id)}
 function reorder(from:string,to:string){if(from===to)return;setDoc(v=>{const layers=v.layers.slice(),i=layers.findIndex(l=>l.id===from),j=layers.findIndex(l=>l.id===to);if(i<0||j<0)return v;layers.splice(j,0,...layers.splice(i,1));return {...v,layers}})}
 function clearUnused(){const unused=doc.layers.filter(l=>!l.closed&&!l.points.length&&!l.strokes.length);if(!unused.length||unused.length===doc.layers.length||!confirm('작성하지 않은 빈 레이어 '+unused.length+'개를 목록에서 제외할까요?'))return;const layers=doc.layers.filter(l=>!unused.includes(l));setDoc(v=>({...v,layers}));if(!layers.some(l=>l.id===selected))select(layers[0].id)}
 function rootPoint(cx:number,cy:number):UPoint{const p=new DOMPoint(cx,cy).matrixTransform(root.current!.getScreenCTM()!.inverse());return [p.x,p.y]}
 function nativePoint(cx:number,cy:number):UPoint{const p=new DOMPoint(cx,cy).matrixTransform(world.current!.getScreenCTM()!.inverse());return [Math.max(0,Math.min(a.width,Math.round(p.x*10)/10)),Math.max(0,Math.min(a.height,Math.round(p.y*10)/10))]}
 function zoomAt(factor:number,x:number,y:number){setCamera(v=>{const z=Math.max(.2,Math.min(16,v.zoom*factor)),f=z/v.zoom;return{zoom:z,x:x-(x-v.x)*f,y:y-(y-v.y)*f}})}
 useEffect(()=>{function down(e:KeyboardEvent){if(e.code==='Space'&&!(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLButtonElement)){e.preventDefault();spaceDown.current=true;setSpace(true)}}
  function up(e:KeyboardEvent){if(e.code==='Space'){spaceDown.current=false;setSpace(false)}}
  function blur(){spaceDown.current=false;setSpace(false);pan.current=undefined;gesture.current=undefined;setActive(undefined)}
  window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',blur);return()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur);controller.current?.abort()}
 },[])
 useEffect(()=>{const el=root.current;if(!el)return;const wheel=(e:WheelEvent)=>{e.preventDefault();const [x,y]=rootPoint(e.clientX,e.clientY);zoomAt(e.deltaY<0?1.18:1/1.18,x,y)};el.addEventListener('wheel',wheel,{passive:false});return()=>el.removeEventListener('wheel',wheel)},[stage])
 const totalPoints=doc.layers.reduce((n,l)=>n+l.points.length+l.strokes.reduce((m,s)=>m+s.points.length,0),0)
 function closeLasso(){if(part.points.length>=3)patch({closed:true})}
 function down(e:ReactPointer<SVGSVGElement>){if(busy||stage!=='edit')return;e.preventDefault();e.currentTarget.focus()
  if(spaceDown.current||e.button===1){const start=rootPoint(e.clientX,e.clientY);pan.current={start,x:camera.x,y:camera.y};e.currentTarget.setPointerCapture(e.pointerId);return}
  if(e.button!==0&&e.button!==2)return
  const pt=nativePoint(e.clientX,e.clientY)
  if(mode==='brush'&&part.closed){if(totalPoints>=UECO_MAX_POINTS||part.strokes.length>=512){setError('브러시 편집 한도에 도달했습니다.');return}const stroke={erase:e.button===2,radius,points:[pt]};gesture.current=stroke;setActive(stroke);e.currentTarget.setPointerCapture(e.pointerId);return}
  if(e.button===2){if(part.closed)patch({closed:false});else patch({points:part.points.slice(0,-1)});return}
  if(part.closed)return
  const first=part.points[0]
  if(first&&part.points.length>=3){const m=world.current!.getScreenCTM()!,p=new DOMPoint(...first).matrixTransform(m);if(Math.hypot(p.x-e.clientX,p.y-e.clientY)<=12){closeLasso();return}}
  if(part.points.length>=4096||totalPoints>=UECO_MAX_POINTS){setError('올가미 점 한도에 도달했습니다.');return}
  if(!part.points.some(p=>p[0]===pt[0]&&p[1]===pt[1]))patch({points:[...part.points,pt]})
 }
 function move(e:ReactPointer<SVGSVGElement>){if(pan.current){const p=rootPoint(e.clientX,e.clientY),v=pan.current;setCamera(c=>({...c,x:v.x+p[0]-v.start[0],y:v.y+p[1]-v.start[1]}));return}
  if(!gesture.current)return
  const pt=nativePoint(e.clientX,e.clientY),prev=gesture.current.points.at(-1)!;if(gesture.current.points.length>=4096||totalPoints+gesture.current.points.length>=UECO_MAX_POINTS||Math.hypot(pt[0]-prev[0],pt[1]-prev[1])<Math.max(.5,radius*.12))return
  gesture.current={...gesture.current,points:[...gesture.current.points,pt]};setActive(gesture.current)
 }
 function up(){pan.current=undefined;if(gesture.current){patch({strokes:[...part.strokes,gesture.current]});gesture.current=undefined;setActive(undefined)}}
 function saveFile(){try{const d=wpdlSchema.parse({...doc,initialCap:cap});download(new Blob([JSON.stringify(d,null,2)],{type:'application/json'}),a.name.replace(/\.[^.]+$/,'')+'.wpdl');setError('')}catch(e){setError((e as Error).message)}}
 async function loadFile(f:File){try{if(f.size>2e6)throw Error('WPDL 파일 크기 제한');const d=wpdlSchema.parse(JSON.parse(await f.text()));if(d.asset!==a.id||d.width!==a.width||d.height!==a.height)throw Error('이 WPDL은 다른 원본 이미지의 작업입니다.');setDoc(d);setCap(d.initialCap);select(d.layers[0].id);setStage('edit');setStatus(undefined);setError('')}catch(e){setError((e as Error).message)}}
 async function run(label:string,fn:(ref:{id:string;revision:number;asset:string},signal:AbortSignal)=>Promise<void>){if(controller.current)return;const c=new AbortController();controller.current=c;setBusy(label);setError('')
  try{if(s.data.current!==base.current)throw Error('장면이 변경되었습니다. 닫고 다시 열어주세요.');const ref={...await s.flush(),asset:a.id};await fn(ref,c.signal)}catch(e){setError(c.signal.aborted?'중지됨 · 저장 후보와 WPDL 유지':(e as Error).message)}finally{controller.current=undefined;setBusy('')}
 }
 async function query(path:string,input:unknown,signal:AbortSignal){const r=await post(path,input,signal),v=await r.json();if(!r.ok)throw Error(v.error||'UECO 작업 실패');return v as UecoStatus}
 function complete(){void run('원본 좌표 마스크 검사 (AI 호출 없음)',async(ref,signal)=>{const v=await query('ueco/prepare',{...ref,document:wpdlSchema.parse({...doc,initialCap:cap}),cap},signal);setStatus(v);setRetryIds([]);setRetryCap(Math.min(30,v.cap+2));setPreview(v.unassigned&&!doc.excludeUnassigned?'unassigned':'composite');setStage('review')})}
 function restore(retry=false,ids?:string[]){if(!status||!status.canRestore||!ready)return;const n=retry?Math.max(status.cap,retryCap):status.cap
  if(!retry&&!status.pendingInitial){setError('초기 시트는 모두 시도했어요. 미완료 또는 선택 파츠 재복원을 사용하세요.');return}
  if(ids&&!ids.length){setError('재복원할 레이어를 선택하세요.');return}
  const targets=ids?status.rows.filter(r=>ids.includes(r.id)):retry?status.rows.filter(r=>!r.done&&r.hidden>0):[]
  const details=retry?'선택 '+targets.length+'개 파츠: '+targets.map(r=>r.name).join(', ')+'. 기존 비선택 후보는 변경하지 않습니다. ':''
  if(!confirm(details+'가림 영역만 Codex ImageGen으로 복원합니다. 총 시트 호출 상한 '+n+'회, 현재 '+status.used+'회. 가림 물체가 제거된 레이어와 브러시 가이드만 전송됩니다. 계속할까요?'))return
  void run('가림 영역 ImageGen 복원',async(ref,signal)=>{try{const v=await query('ueco/restore',{...ref,job:status.job,provider:'codex',model:codexModel,effort:codexEffort,confirmed:true,retry,ids,reason:retry?retryReason:undefined,cap:n},signal);setStatus(v);setRetryIds([]);setPreview(ids?.length===1?ids[0]:'composite')}catch(e){if(!signal.aborted)setStatus(await query('ueco/status',{...ref,job:status.job},signal));throw e}})
 }
 function refresh(){if(status)void run('저장 후보 확인',async(ref,signal)=>setStatus(await query('ueco/status',{...ref,job:status.job},signal)))}
 function finish(attachNow:boolean){if(!status?.ready)return;if(!confirm('합성 및 레이어를 확인했나요? 승인된 마스크와 복원 픽셀로 PSD를 저장합니다.'))return
  void run('PSD 저장',async(ref,signal)=>{const r=await post('ueco/export',{...ref,job:status.job,confirmed:true},signal);if(!r.ok)throw Error((await r.json()).error);const blob=await r.blob();download(blob,a.name.replace(/\.[^.]+$/,'')+'-UECO.psd');if(attachNow)await attach(blob,ref,signal)})
 }
 function leave(){if(busy){controller.current?.abort();return}if(confirm('편집 도구를 닫을까요? WPDL을 저장하면 다시 이어갈 수 있습니다.'))close()}
 useEffect(()=>{const cancel=()=>controller.current?.abort();window.addEventListener('dive-agent-cancel-dday',cancel);return()=>window.removeEventListener('dive-agent-cancel-dday',cancel)},[])
 return <div className="shade" role="dialog" aria-label="Dive 제작 작업실"><div className="workshop dive-workshop ueco-workshop" data-agent-ueco="on" data-agent-ueco-phase={phase} data-agent-job={busy?'busy':'idle'} data-agent-dday={agent?'on':undefined} data-agent-dday-parallel={agent?'on':undefined} data-agent-dday-phase={phase==='review'?'done':'start'}>
 <header className="ueco-header"><strong>UECO · ECO 수동 원본 좌표 편집</strong><span>{a.width} × {a.height} · 왼쪽/오른쪽은 화면 기준</span><button onClick={leave} title="닫기" aria-label="닫기"><X/></button></header>
 <input ref={fileInput} type="file" hidden accept=".wpdl,application/json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void loadFile(f)}}/>
 {stage==='edit'?<div className="ueco-grid">
 <aside className="ueco-layers"><h4>레이어 · 앞에서 뒤로 ({doc.layers.length}/{UECO_MAX})</h4><p>상위 레이어가 겹친 원본 픽셀을 소유합니다.</p>
 <div className="ueco-list">{doc.layers.map((l,i)=><div className={'ueco-row '+(l.id===part.id?'selected':'')} key={l.id} draggable onDragStart={e=>{dragged.current=l.id;e.dataTransfer.setData('text/plain',l.id);e.dataTransfer.effectAllowed='move'}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(dragged.current)reorder(dragged.current,l.id);dragged.current=undefined}}><button className="ueco-select" onClick={()=>select(l.id)} title={l.name}>{i+1}. {l.closed?'✓':l.points.length?'…':'○'} {l.name}{l.strokes.length?' ✎':''}</button><button title={l.name+' 삭제'} disabled={doc.layers.length===1} onClick={()=>remove(l.id)}><Trash2 size={15}/></button></div>)}</div>
 <button disabled={doc.layers.length>=UECO_MAX} onClick={add}><Plus size={16}/> 레이어 추가</button><button onClick={clearUnused}>미작성 빈 레이어 제외</button>
 </aside>
 <div className="ueco-canvas">
 <div className="ueco-toolbar"><button className={mode==='lasso'?'active':''} onClick={()=>setMode('lasso')}><MousePointer2 size={16}/> 올가미</button><button className={mode==='brush'?'active':''} disabled={!part.closed} onClick={()=>setMode('brush')}><Brush size={16}/> 가려진 부분 브러시</button><button onClick={()=>zoomAt(1.25,a.width/2,a.height/2)} title="줌 인"><ZoomIn size={16}/></button><button onClick={()=>zoomAt(.8,a.width/2,a.height/2)} title="줌 아웃"><ZoomOut size={16}/></button><button onClick={()=>setCamera({zoom:1,x:0,y:0})}>{Math.round(camera.zoom*100)}% · 초기화</button><span><Hand size={15}/> Space 이동</span></div>
 <div className="ueco-image-wrap"><svg ref={root} className={'ueco-svg '+(space?'moving':mode==='brush'?'brushing':'')} viewBox={'0 0 '+a.width+' '+a.height} tabIndex={0} aria-label="UECO 원본 편집 캔버스" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={e=>e.preventDefault()}>
 <defs><mask id="ueco-brush-mask" maskUnits="userSpaceOnUse" x="0" y="0" width={a.width} height={a.height}><rect width={a.width} height={a.height} fill="black"/>{autoImage&&<image href={autoImage} width={a.width} height={a.height}/ >}{strokes.map((st,i)=><path key={i} d={strokePath(st)} stroke={st.erase?'black':'white'} strokeWidth={st.radius*2} strokeLinecap="round" strokeLinejoin="round" fill="none"/>)}</mask></defs>
 <g ref={world} transform={'translate('+camera.x+' '+camera.y+') scale('+camera.zoom+')'}><image href={imageURL} width={a.width} height={a.height}/>
 {showOthers&&doc.layers.filter(l=>l.id!==part.id&&l.closed).map(l=><polygon key={l.id} points={polygonPath(l.points)} fill="#57ace5" fillOpacity=".10" stroke="#8bb6d6" strokeOpacity=".5" strokeWidth={1/camera.zoom}/>)}
 {part.points.length>0&&(part.closed?<polygon points={polygonPath(part.points)} fill="#40debb" fillOpacity=".15" stroke="#46f1cf" strokeWidth={2/camera.zoom}/>:<polyline points={polygonPath(part.points)} fill="none" stroke="#46f1cf" strokeWidth={2/camera.zoom}/>)}
 {mode==='lasso'&&part.points.map((p,i)=><circle key={i} cx={p[0]} cy={p[1]} r={(i===0?5:2.6)/camera.zoom} fill={i===0?'#fff':'#46f1cf'} stroke="#14252a" strokeWidth={1/camera.zoom}/>)}
 {(!!strokes.length||!!automaticCount)&&<rect x="0" y="0" width={a.width} height={a.height} fill="#ff4da5" opacity=".42" mask="url(#ueco-brush-mask)"/>}
 {!!maskOutline&&<><path d={maskOutline} stroke="#17171e" strokeWidth={2/camera.zoom} fill="none"/><path d={maskOutline} className="ueco-ants" stroke="#fff4fa" strokeWidth={1.5/camera.zoom} strokeDasharray={4/camera.zoom+' '+3/camera.zoom} fill="none"/></>}
 </g></svg></div>
 </div>
 <aside className="ueco-tools"><h4>선택 레이어 편집</h4><label>이름<input value={part.name} maxLength={80} onChange={e=>patch({name:e.target.value})}/></label><label>역할<select value={part.role} onChange={e=>patch({role:e.target.value as ULayer['role']})}>{decompositionRoles.map(r=><option key={r}>{r}</option>)}</select></label><label>화면 좌우<select value={part.side} onChange={e=>patch({side:e.target.value as ULayer['side']})}><option value="left">왼쪽</option><option value="center">중앙</option><option value="right">오른쪽</option></select></label>
 <p>{part.closed?'올가미 완성됨':'첫 점을 다시 클릭하면 완성됩니다. 우클릭: 최근 점 취소.'} · {part.points.length}점</p><button disabled={part.points.length<3||part.closed} onClick={closeLasso}>올가미 닫기</button><button onClick={()=>{if(confirm('이 레이어의 올가미 및 브러시를 초기화할까요?')){patch({points:[],closed:false,strokes:[]});setMode('lasso')}}}>영역 초기화</button>
 <label>브러시 반경 (원본 px)<select value={radius} onChange={e=>setRadius(+e.target.value)}>{[2,4,8,12,16,24,32,48,64,96,128,192,256].map(r=><option key={r}>{r}</option>)}</select></label><button disabled={!part.strokes.length} onClick={()=>patch({strokes:part.strokes.slice(0,-1)})}><Undo2 size={16}/> 최근 브러시 취소</button><p>상위 올가미와 겹치는 가림 {automaticCount.toLocaleString()}px 자동 선택. 좌클릭 칠하기 · 우클릭 지우기. 분홍색은 가려진 면. 원본 보이는 픽셀은 변경하지 않습니다.</p>
 <label><input type="checkbox" checked={showOthers} onChange={e=>setShowOthers(e.target.checked)}/> 다른 올가미 표시</label><label><input type="checkbox" checked={doc.excludeUnassigned} onChange={e=>setDoc(v=>({...v,excludeUnassigned:e.target.checked}))}/> 미배정 원본은 배경으로 제외 (명시적 선택)</label>
 <label>초기 시트 호출 상한<input type="number" min="1" max="30" value={cap} onChange={e=>setCap(Math.max(1,Math.min(30,Number(e.target.value)||1)))}/></label>
 <button onClick={saveFile}><Save size={16}/> WPDL 저장</button><button onClick={()=>fileInput.current?.click()}><FolderOpen size={16}/> WPDL 불러오기</button><button className="primary" onClick={complete} disabled={!!busy}>편집 완료</button><button onClick={back}>PSD 준비로 돌아가기</button></aside>
 </div>:status&&<div className="ueco-review"><div className="ueco-compare"><figure><figcaption>원본 · 고정 좌표</figcaption><img src={imageURL}/></figure><figure><figcaption>{preview==='composite'?'파츠 합성본':preview==='unassigned'?'미배정 원본':preview}</figcaption><img src={'/ueco-image/'+s.p.id+'/'+a.id+'/'+status.job+'/'+preview+'?v='+status.used+'-'+status.rows.filter(r=>r.done).length}/></figure></div><aside className="ueco-tools"><h4>검수 · 사용자 지정 영역만 복원</h4><p>원본 배정 {status.foreground-status.unassigned}/{status.foreground}px · 미배정 {status.unassigned}px</p>{status.unassigned>0&&doc.excludeUnassigned&&<p className="warn">사용자 선택: 미배정 {status.unassigned}px은 배경으로 제외됩니다.</p>}<p>레이어 {status.rows.length}개 · 가림 채움 확인 {status.rows.filter(r=>r.hidden>0&&r.done).length}/{status.rows.filter(r=>r.hidden>0).length} · 초기 {status.expectedSheets}시트 · 미시도 {status.pendingInitial}시트 · 사용 {status.used}/{status.cap}회</p>{!!status.empty.length&&<p className="warn">비어 있는 레이어: {status.empty.join(', ')}. 편집에서 직접 삭제 또는 지정하세요.</p>}{!!status.unfinished.length&&<p className="warn">미완성 올가미: {status.unfinished.join(', ')}</p>}{!status.canRestore&&<p className="warn">미배정·빈 레이어·잘못된 가림 또는 시트 상한을 확인하세요. ImageGen 요청 전 중지됩니다.</p>}{status.rows.some(r=>r.partial>0)&&<p className="warn">반투명 원본 뒤의 복원은 합성 시 미세한 색/알파 차이가 생길 수 있습니다.</p>}
 <button onClick={()=>setPreview('composite')}>전체 합성 보기</button><button onClick={()=>setPreview('unassigned')}>미배정 원본 보기</button><div className="ueco-review-list">{status.rows.map(r=><div key={r.id}><label><input type="checkbox" aria-label={r.name+' 재복원 선택'} disabled={!r.hidden||!!busy} checked={retryIds.includes(r.id)} onChange={e=>setRetryIds(v=>e.target.checked?[...v,r.id]:v.filter(x=>x!==r.id))}/><strong>{r.name} · {!r.hidden?'원본만':r.done?'픽셀 채움 확인 · 의미 검수 필요':'가림 복원 미완료'}</strong></label><small>원본 {r.visible}px · 가림 {r.hidden}px {r.invalid?' · 허용되지 않는 가림 '+r.invalid+'px':''}</small>{r.hidden>0&&<small>투명/미복원 {r.quality.missing}px · 내부 반투명 {r.quality.weak}px{r.quality.copied?' · 상위 레이어 복제 의심':''}</small>}{r.error&&<p className="warn">{r.error}</p>}<button onClick={()=>setPreview(r.id)}>레이어</button><button onClick={()=>setPreview('hide-'+r.id)}>숨겨 보기</button><button onClick={()=>setPreview('visible-'+r.id)}>가시 원본만</button>{r.hidden>0&&<><button onClick={()=>setPreview('hidden-'+r.id)}>복원 픽셀만</button><button onClick={()=>setPreview('mask-'+r.id)}>가림 마스크</button></>}</div>)}</div>
 <button onClick={saveFile}><Save size={16}/> WPDL 저장</button><button disabled={!!busy} onClick={()=>setStage('edit')}>편집으로 돌아가기</button>
 <button disabled={!!busy} onClick={s.refreshProviders}>CLI 상태 새로 확인</button>{!ready&&status.expectedSheets>0&&<p className="warn">Codex CLI 로그인 및 이미지 생성 준비 필요</p>}
 {status.pendingInitial>0&&<button className="primary" data-agent-target="dday-plan" disabled={!!busy||!status.canRestore||!ready} onClick={()=>restore()}>이대로 복원 시작</button>}
 {status.used>0&&<><label>재시도 포함 총 상한<input type="number" min={status.cap} max="30" value={retryCap} onChange={e=>setRetryCap(Math.max(status.cap,Math.min(30,Number(e.target.value)||status.cap)))}/></label><label>복원 수정 요청 (선택)<textarea maxLength={600} value={retryReason} onChange={e=>setRetryReason(e.target.value)} placeholder="예: 허벅지는 치마 없이 스타킹만, 뒷머리는 빈틈 없이 이어줘"/></label>
 {!status.ready&&<button className="primary" data-agent-target="dday-plan" disabled={!!busy||!status.canRestore||!ready||!status.rows.some(r=>!r.done&&r.hidden>0)} onClick={()=>restore(true)}>미완료 파츠 다시 복원</button>}
 <button disabled={!retryIds.length||!!busy||!status.canRestore||!ready} onClick={()=>restore(true,retryIds)}>선택 파츠 다시 복원 ({retryIds.length})</button><button disabled={!!busy} onClick={refresh}>저장 후보 새로 확인</button></>}

 {status.ready&&<><p>모든 지정 가림 픽셀의 채움 검사 통과. 의미와 형태는 독립 레이어 및 숨겨 보기로 직접 확인하세요.</p><button disabled={!!busy} onClick={()=>finish(false)}>완성 PSD 다운로드</button><button className="primary" data-agent-target="dday-attach" disabled={!!busy} onClick={()=>finish(true)}>PSD 승인 · 리깅 첨부</button></>}</aside></div>}
 <footer className="ueco-footer">{busy&&<><span>{busy}</span><button onClick={()=>controller.current?.abort()}>중지</button></>}{error&&<span className="warn" role="alert">{error}</span>}{!busy&&!error&&<span>올가미는 원본 가시 픽셀만, 분홍색 브러시는 앞 레이어 뒤의 가림만 지정합니다.</span>}</footer>
 </div></div>
}
