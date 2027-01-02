import {w as workshopText} from "./workshop-messages"
import {useState,useRef,useEffect,useMemo,type PointerEvent as ReactPointer} from 'react'
import {Brush,Scissors,Eraser,MousePointer2,Hand,X,Trash2,Plus,Save,Undo2,ZoomIn,ZoomOut} from 'lucide-react'
import {wpdlSchema,brushMask,autoHiddenMask,boundaryTrimap,splitUecoLayer,eraseUecoNodes,pointInUecoRect,UECO_MAX_POINTS,type Wpdl,type ULayer,type UPoint,type UStroke} from '../../packages/ueco'
import {cleanStrCornerDocument} from '../../packages/str-corner'
import {decompositionRoles} from '../../packages/decomposition'
import {HALF_OCCLUSION_MAX_SOURCES,pruneHalfOcclusionReferences} from '../../packages/half-occlusion'
import type {Asset} from '../../packages/schema'
import {locationOf,type Studio} from './studio'
import './ueco.css'

function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000)}
function strokePath(s:UStroke){return 'M '+s.points.map(p=>p.join(' ')).join(' L ')+(s.points.length===1?' l 0.001 0':'')}
function polygonPath(p:UPoint[]){return p.map(x=>x.join(',')).join(' ')}
function closedPath(rings:UPoint[][]){return rings.filter(r=>r.length).map(p=>'M '+p.map(x=>x.join(' ')).join(' L ')+' Z').join(' ')}
function ringsOf(l:ULayer){return [l.points,...l.rings??[]]}
function ringPatch(rings:UPoint[][]):Pick<ULayer,'points'|'rings'>{return {points:rings[0]??[],rings:rings.length>1?rings.slice(1):undefined}}
function maskImage(mask:Uint8Array,w:number,h:number,color:[number,number,number,number]){
 if(!mask.some(Boolean))return ''
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d')!,data=ctx.createImageData(w,h)
 for(let j=0;j<mask.length;j++)if(mask[j])data.data.set(color,j*4)
 ctx.putImageData(data,0,0);return canvas.toDataURL('image/png')
}
// Native binary-mask contour, with contiguous horizontal/vertical edges merged.
function contours(mask:Uint8Array,w:number,h:number){const paths:string[]=[]
 for(let y=0;y<=h;y++){let start=-1;for(let x=0;x<=w;x++){const edge=x<w&&Number(y>0&&!!mask[(y-1)*w+x])!==Number(y<h&&!!mask[y*w+x]);if(edge&&start<0)start=x;if(!edge&&start>=0){paths.push('M '+start+' '+y+' H '+x);start=-1}}}
 for(let x=0;x<=w;x++){let start=-1;for(let y=0;y<=h;y++){const edge=y<h&&Number(x>0&&!!mask[y*w+x-1])!==Number(x<w&&!!mask[y*w+x]);if(edge&&start<0)start=y;if(!edge&&start>=0){paths.push('M '+x+' '+start+' V '+y);start=-1}}}
 return paths.join(' ')
}
type Props={s:Studio;a:Asset;close:()=>void;back:()=>void;initialDocument:Wpdl;candidates:Pick<ULayer,'id'|'name'|'role'|'side'>[];onDocumentChange:(doc:Wpdl)=>void;onEdited:(doc:Wpdl)=>void;busy?:boolean}
export function UecoWorkshop({s,a,close,back,initialDocument,candidates,onDocumentChange,onEdited,busy=false}:Props){
 const [doc,setDoc]=useState<Wpdl>(()=>initialDocument)
 const [pendingHalf,setPendingHalf]=useState(false)
 const [selected,setSelected]=useState(doc.layers[0].id),[mode,setMode]=useState<'lasso'|'brush'|'knife'>('lasso'),[radius,setRadius]=useState(16)
 const [camera,setCamera]=useState({zoom:1,x:0,y:0}),[active,setActive]=useState<UStroke>(),[space,setSpace]=useState(false)
 const [error,setError]=useState(''),[notice,setNotice]=useState('')
 const [eraser,setEraser]=useState(false),[eraseBox,setEraseBox]=useState<{start:UPoint;end:UPoint}>()
 const eraseDrag=useRef<{id:string;pointerId:number;start:UPoint;end:UPoint;client:UPoint}|undefined>(undefined)
 const [eraseUndo,setEraseUndo]=useState<{before:Wpdl;after:Wpdl;id:string}>()
 const [knifePoints,setKnifePoints]=useState<UPoint[]>([]),[knifeUndo,setKnifeUndo]=useState<{before:Wpdl;after:Wpdl;id:string}>()
 const root=useRef<SVGSVGElement>(null),world=useRef<SVGGElement>(null),spaceDown=useRef(false),pan=useRef<{start:UPoint;x:number;y:number}|undefined>(undefined),gesture=useRef<UStroke|undefined>(undefined),dragged=useRef<string|undefined>(undefined)
 const part=doc.layers.find(l=>l.id===selected)??doc.layers[0]
 const halfSources=part.halfOccludedBy??[]
 const halfChoices=doc.layers.filter(l=>l.id!==part.id&&!halfSources.includes(l.id))
 const [showOthers,setShowOthers]=useState(true),[showBoundary,setShowBoundary]=useState(true)
 const nodeDrag=useRef<{id:string;ring:number;index:number;rings:UPoint[][]}|undefined>(undefined)
 const [nodePreview,setNodePreview]=useState<UPoint[][]>()
 const shownRings=nodePreview??ringsOf(part)
 useEffect(()=>{onDocumentChange?.(doc)},[doc,onDocumentChange])
 const [sourcePixels,setSourcePixels]=useState<Uint8Array>()
 useEffect(()=>{let active=true;const image=new Image();image.src=locationOf(s.p,a.id);void image.decode().then(()=>{if(!active)return;const canvas=document.createElement('canvas');canvas.width=a.width;canvas.height=a.height;const ctx=canvas.getContext('2d')!;ctx.drawImage(image,0,0);setSourcePixels(new Uint8Array(ctx.getImageData(0,0,a.width,a.height).data))}).catch(()=>{});return()=>{active=false}},[a.id,a.width,a.height])
 const auto=useMemo(()=>autoHiddenMask(doc,part.id,sourcePixels),[doc,part.id,sourcePixels])
 const painted=useMemo(()=>brushMask(a.width,a.height,part.strokes,auto,part.knifeCuts),[part.strokes,part.knifeCuts,auto,a.width,a.height])
 const paintedImage=useMemo(()=>maskImage(painted,a.width,a.height,[255,255,255,255]),[painted,a.width,a.height])
 const boundaryImage=useMemo(()=>showBoundary?maskImage(boundaryTrimap(doc,part.id,sourcePixels),a.width,a.height,[255,221,38,115]):'',[doc,part.id,showBoundary,sourcePixels,a.width,a.height])
 const automaticCount=useMemo(()=>auto.reduce((n,v)=>n+v,0),[auto])
 const maskOutline=useMemo(()=>contours(painted,a.width,a.height),[painted,a.width,a.height])
 const imageURL=locationOf(s.p,a.id)
 function patch(d:Partial<ULayer>){setDoc(v=>({...v,layers:v.layers.map(l=>l.id===part.id?{...l,...d}:l)}))}
 function cancelErase(){eraseDrag.current=undefined;setEraseBox(undefined)}
 function changeMode(m:typeof mode){cancelErase();setEraser(false);setKnifePoints([]);setError('');setMode(m)}
 function toggleEraser(){cancelErase();setEraser(v=>!v);setError('')}
 function eraseNodes(shouldErase:(point:UPoint,ring:number,index:number)=>boolean){
  const result=eraseUecoNodes(part,shouldErase);if(!result)return
  const next={...doc,layers:doc.layers.map(l=>l.id===part.id?{...l,...result.patch}:l)}
  setEraseUndo({before:doc,after:next,id:part.id});setDoc(next);setError('')
  setNotice(workshopText('eraseCount',{points:result.removed})+(result.removedRings?workshopText('eraseRings',{rings:result.removedRings}):''))
 }
 function undoErase(){if(eraseUndo&&eraseUndo.after===doc){setDoc(eraseUndo.before);setSelected(eraseUndo.id);setEraseUndo(undefined);cancelErase();setError('');setNotice(workshopText("eraseUndone"))}}

 function select(id:string){setPendingHalf(false);setSelected(id);changeMode('lasso');setActive(undefined);gesture.current=undefined;nodeDrag.current=undefined;setNodePreview(undefined)}
 function finishKnife(){
  try{const next=splitUecoLayer(doc,part.id,knifePoints,'layer_'+crypto.randomUUID().replaceAll('-','').slice(0,12))
   setKnifeUndo({before:doc,after:next,id:part.id});setDoc(next);changeMode('lasso');setNotice(workshopText("knifeDone"))
  }catch(e){setError((e as Error).message)}
 }
 function undoKnife(){if(knifeUndo&&knifeUndo.after===doc){setDoc(knifeUndo.before);select(knifeUndo.id);setKnifeUndo(undefined);setNotice(workshopText("knifeUndone"))}}
 function cleanCorners(){try{const result=cleanStrCornerDocument(doc);if(result.removedPixels)setDoc(result.document);setError('');setNotice(result.removedPixels?workshopText('cornerCleanup',{layers:result.removedLayers,pixels:result.removedPixels}):workshopText("noCorners"))}catch(e){setError((e as Error).message)}}
 function add(){const id='layer_'+crypto.randomUUID().replaceAll('-','').slice(0,12);setDoc(v=>({...v,layers:[...v.layers,{id,name:'새 레이어 '+(v.layers.length+1),role:'other',side:'center',points:[],closed:false,strokes:[]}]}));select(id)}
 function remove(id:string){const item=doc.layers.find(l=>l.id===id);if(!item||doc.layers.length<=1||!confirm(workshopText('deleteLayerConfirm',{name:item.name})))return;setPendingHalf(false);const next=pruneHalfOcclusionReferences(doc.layers.filter(l=>l.id!==id));setDoc(v=>({...v,layers:next}));if(selected===id)select(next[0].id)}
 function reorder(from:string,to:string){if(from===to)return;setDoc(v=>{const layers=v.layers.slice(),i=layers.findIndex(l=>l.id===from),j=layers.findIndex(l=>l.id===to);if(i<0||j<0)return v;layers.splice(j,0,...layers.splice(i,1));return {...v,layers}})}
 function clearUnused(){const unused=doc.layers.filter(l=>!l.closed&&!l.points.length&&!l.strokes.length);if(!unused.length||unused.length===doc.layers.length||!confirm(workshopText('removeEmptyConfirm',{count:unused.length})))return;setPendingHalf(false);const layers=pruneHalfOcclusionReferences(doc.layers.filter(l=>!unused.includes(l)));setDoc(v=>({...v,layers}));if(!layers.some(l=>l.id===selected))select(layers[0].id)}
 function rootPoint(cx:number,cy:number):UPoint{const p=new DOMPoint(cx,cy).matrixTransform(root.current!.getScreenCTM()!.inverse());return [p.x,p.y]}
 function rawNativePoint(cx:number,cy:number):UPoint{const p=new DOMPoint(cx,cy).matrixTransform(world.current!.getScreenCTM()!.inverse());return [p.x,p.y]}
 function nativePoint(cx:number,cy:number):UPoint{const [x,y]=rawNativePoint(cx,cy);return [Math.max(0,Math.min(a.width,Math.round(x*10)/10)),Math.max(0,Math.min(a.height,Math.round(y*10)/10))]}
 function zoomAt(factor:number,x:number,y:number){setCamera(v=>{const z=Math.max(.2,Math.min(16,v.zoom*factor)),f=z/v.zoom;return{zoom:z,x:x-(x-v.x)*f,y:y-(y-v.y)*f}})}
 useEffect(()=>{function down(e:KeyboardEvent){if(e.code==='Space'&&!(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLButtonElement)){e.preventDefault();spaceDown.current=true;setSpace(true)}}
  function up(e:KeyboardEvent){if(e.code==='Space'){spaceDown.current=false;setSpace(false)}}
  function blur(){cancelErase();spaceDown.current=false;setSpace(false);pan.current=undefined;gesture.current=undefined;nodeDrag.current=undefined;setNodePreview(undefined);setActive(undefined)}
  window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',blur);return()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur);}
 },[])
 useEffect(()=>{const el=root.current;if(!el)return;const wheel=(e:WheelEvent)=>{e.preventDefault();if(eraseDrag.current)return;const [x,y]=rootPoint(e.clientX,e.clientY);zoomAt(e.deltaY<0?1.18:1/1.18,x,y)};el.addEventListener('wheel',wheel,{passive:false});return()=>el.removeEventListener('wheel',wheel)},[])
 const totalPoints=doc.layers.reduce((n,l)=>n+l.points.length+(l.rings??[]).reduce((m,r)=>m+r.length,0)+l.strokes.reduce((m,s)=>m+s.points.length,0)+(l.knifeCuts??[]).reduce((m,c)=>m+c.points.length,0),0)
 function closeLasso(){if(part.points.length>=3)patch({closed:true})}
 // Hit-test in CSS pixels, not native image units: dragging stays usable at any zoom.
 function hit(cx:number,cy:number){
  const matrix=world.current!.getScreenCTM()!,rings=ringsOf(part),mouse={x:cx,y:cy}
  let node:{ring:number;index:number;distance:number}|undefined,edge:{ring:number;index:number;distance:number;point:UPoint}|undefined
  for(const [ring,pts] of rings.entries())for(const [index,pt] of pts.entries()){
   const a=new DOMPoint(...pt).matrixTransform(matrix),distance=Math.hypot(a.x-cx,a.y-cy)
   if(distance<=10&&(!node||distance<node.distance))node={ring,index,distance}
   if(!part.closed&&index===pts.length-1)continue
   const next=pts[(index+1)%pts.length],b=new DOMPoint(...next).matrixTransform(matrix),vx=b.x-a.x,vy=b.y-a.y,len=vx*vx+vy*vy
   if(!len)continue
   const t=Math.max(0,Math.min(1,((mouse.x-a.x)*vx+(mouse.y-a.y)*vy)/len)),dist=Math.hypot(mouse.x-a.x-t*vx,mouse.y-a.y-t*vy)
   if(dist<=7&&(!edge||dist<edge.distance))edge={ring,index,distance:dist,point:[pt[0]+t*(next[0]-pt[0]),pt[1]+t*(next[1]-pt[1])]}
  }
  return {node,edge}
 }
 function nodeStart(ring:number,index:number,rings:UPoint[][],e:ReactPointer<SVGSVGElement>){
  nodeDrag.current={id:part.id,ring,index,rings};setNodePreview(rings);e.currentTarget.setPointerCapture(e.pointerId)
 }
 function down(e:ReactPointer<SVGSVGElement>){if(busy||eraseDrag.current)return;e.preventDefault();e.currentTarget.focus()
  if(spaceDown.current||e.button===1){const start=rootPoint(e.clientX,e.clientY);pan.current={start,x:camera.x,y:camera.y};e.currentTarget.setPointerCapture(e.pointerId);return}
  if(e.button!==0&&e.button!==2)return
  if(mode==='lasso'&&eraser&&e.button===0){
   const start=rawNativePoint(e.clientX,e.clientY)
   eraseDrag.current={id:part.id,pointerId:e.pointerId,start,end:start,client:[e.clientX,e.clientY]};setEraseBox({start,end:start});e.currentTarget.setPointerCapture(e.pointerId);return
  }
  const pt=nativePoint(e.clientX,e.clientY)
  if(mode==='knife'){
   if(e.button===2){setKnifePoints(v=>v.slice(0,-1));setError('');return}
   const first=knifePoints[0]
   if(first&&knifePoints.length>=3){const p=new DOMPoint(...first).matrixTransform(world.current!.getScreenCTM()!);if(Math.hypot(p.x-e.clientX,p.y-e.clientY)<=10){finishKnife();return}}
   if(totalPoints+knifePoints.length>=UECO_MAX_POINTS){setError(workshopText("knifeLimit"));return}
   if(!knifePoints.some(p=>p[0]===pt[0]&&p[1]===pt[1])){setKnifePoints(v=>[...v,pt]);setError('')}
   return
  }
  if(mode==='brush'&&part.closed){if(totalPoints>=UECO_MAX_POINTS||part.strokes.length>=512){setError(workshopText("brushLimit"));return}const stroke={erase:e.button===2,radius,points:[pt]};gesture.current=stroke;setActive(stroke);e.currentTarget.setPointerCapture(e.pointerId);return}
  const {node,edge}=hit(e.clientX,e.clientY)
  if(e.button===2){
   if(node){
    eraseNodes((_p,ring,index)=>ring===node.ring&&index===node.index)
   }else if(!part.closed)patch({points:part.points.slice(0,-1)})
   return
  }
  if(!part.closed&&node?.ring===0&&node.index===0&&part.points.length>=3){closeLasso();return}
  if(node){nodeStart(node.ring,node.index,ringsOf(part).map(r=>r.slice()),e);return}
  if(edge&&part.closed){
   if(totalPoints>=UECO_MAX_POINTS){setError(workshopText("lassoLimit"));return}
   const rings=ringsOf(part).map(r=>r.slice()),i=edge.index+1
   rings[edge.ring].splice(i,0,edge.point);nodeStart(edge.ring,i,rings,e);return
  }
  if(part.closed)return
  if(totalPoints>=UECO_MAX_POINTS){setError(workshopText("lassoLimit"));return}
  if(!part.points.some(p=>p[0]===pt[0]&&p[1]===pt[1]))patch({points:[...part.points,pt]})
 }
 function move(e:ReactPointer<SVGSVGElement>){if(eraseDrag.current){const d=eraseDrag.current;if(d.pointerId===e.pointerId){d.end=rawNativePoint(e.clientX,e.clientY);setEraseBox({start:d.start,end:d.end})}return}if(pan.current){const p=rootPoint(e.clientX,e.clientY),v=pan.current;setCamera(c=>({...c,x:v.x+p[0]-v.start[0],y:v.y+p[1]-v.start[1]}));return}
  if(nodeDrag.current){const v=nodeDrag.current,rings=v.rings.map(r=>r.slice());rings[v.ring][v.index]=nativePoint(e.clientX,e.clientY);v.rings=rings;setNodePreview(rings);return}
  if(!gesture.current)return
  const pt=nativePoint(e.clientX,e.clientY),prev=gesture.current.points.at(-1)!;if(gesture.current.points.length>=4096||totalPoints+gesture.current.points.length>=UECO_MAX_POINTS||Math.hypot(pt[0]-prev[0],pt[1]-prev[1])<Math.max(.5,radius*.12))return
  gesture.current={...gesture.current,points:[...gesture.current.points,pt]};setActive(gesture.current)
 }
 function up(e:ReactPointer<SVGSVGElement>){
  if(eraseDrag.current){const d=eraseDrag.current;if(d.pointerId!==e.pointerId)return;cancelErase()
   if(!busy&&part.id===d.id&&e.type==='pointerup'&&Math.hypot(e.clientX-d.client[0],e.clientY-d.client[1])>=3){const end=rawNativePoint(e.clientX,e.clientY);eraseNodes(p=>pointInUecoRect(p,d.start,end))}
   return
  }
  pan.current=undefined;if(nodeDrag.current){const {id,rings}=nodeDrag.current;nodeDrag.current=undefined;setNodePreview(undefined);setDoc(v=>({...v,layers:v.layers.map(l=>l.id===id?{...l,...ringPatch(rings)}:l)}));setError('')}if(gesture.current){patch({strokes:[...part.strokes,gesture.current]});gesture.current=undefined;setActive(undefined)}}
 function saveFile(){try{const d=wpdlSchema.parse(doc);download(new Blob([JSON.stringify(d)],{type:'application/json'}),a.name.replace(/\.[^.]+$/,'')+'-STR.wpdl');setError('')}catch(e){setError((e as Error).message)}}
 function complete(){try{onEdited(wpdlSchema.parse({...doc,excludeUnassigned:true}));setError('')}catch(e){setError((e as Error).message)}}
 return <div className="shade str-edit-shade" role="dialog" aria-label={workshopText("workshop")}><div className="workshop dive-workshop ueco-workshop" data-agent-ueco="on" data-agent-str="edit" data-agent-job={busy?'busy':'idle'}>
 <header className="ueco-header"><strong>{workshopText("strEdit")}</strong><span>{a.width} × {a.height} · {workshopText("screenReference")}</span><button onClick={close} disabled={busy} title={workshopText("close")} aria-label={workshopText("close")}><X/></button></header>
 <div className="ueco-grid" inert={busy||undefined}>
 <aside className="ueco-layers"><h4>{workshopText('layerCount',{count:doc.layers.length})}</h4><p>{workshopText("layerExplanation")}</p>
 <div className="ueco-list">{doc.layers.map((l,i)=><div className={'ueco-row '+(l.id===part.id?'selected':'')} key={l.id} draggable onDragStart={e=>{dragged.current=l.id;e.dataTransfer.setData('text/plain',l.id);e.dataTransfer.effectAllowed='move'}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(dragged.current)reorder(dragged.current,l.id);dragged.current=undefined}}><button className="ueco-select" onClick={()=>select(l.id)} title={l.name}>{i+1}. {l.closed?'✓':l.points.length?'…':'○'} {l.name}{l.strokes.length?' ✎':''}</button><button title={workshopText('deleteNamed',{name:l.name})} disabled={doc.layers.length===1} onClick={()=>remove(l.id)}><Trash2 size={15}/></button></div>)}</div>
 <button onClick={add}><Plus size={16}/> {workshopText("addLayer")}</button><button onClick={clearUnused}>{workshopText("removeEmpty")}</button>
 </aside>
 <div className="ueco-canvas">
 <div className="ueco-toolbar"><button className={mode==='lasso'?'active':''} onClick={()=>changeMode('lasso')}><MousePointer2 size={16}/> {workshopText("lasso")}</button><button className={mode==='brush'?'active':''} disabled={!part.closed} onClick={()=>changeMode('brush')}><Brush size={16}/> {workshopText("hiddenBrush")}</button><button className={mode==='knife'?'active':''} disabled={!part.closed} onClick={()=>changeMode('knife')} title={workshopText("knifeTitle")}><Scissors size={16}/> {workshopText("knife")}</button><button onClick={()=>zoomAt(1.25,a.width/2,a.height/2)} title={workshopText("zoomIn")}><ZoomIn size={16}/></button><button onClick={()=>zoomAt(.8,a.width/2,a.height/2)} title={workshopText("zoomOut")}><ZoomOut size={16}/></button><button onClick={()=>setCamera({zoom:1,x:0,y:0})}>{Math.round(camera.zoom*100)}% · {workshopText('reset')}</button><span><Hand size={15}/> {workshopText("spacePan")}</span><button className={'ueco-eraser-toggle '+(eraser?'active':'')} disabled={mode!=='lasso'} onClick={toggleEraser} aria-pressed={eraser} title={workshopText("eraseTitle")}><Eraser size={16}/> {workshopText("eraser")}</button></div>
 <div className="ueco-image-wrap"><svg ref={root} className={'ueco-svg '+(space?'moving':mode==='brush'?'brushing':eraser?'erasing':'')} viewBox={'0 0 '+a.width+' '+a.height} tabIndex={0} aria-label={workshopText("editCanvas")} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onContextMenu={e=>e.preventDefault()}>
 <defs><mask id="ueco-brush-mask" maskUnits="userSpaceOnUse" x="0" y="0" width={a.width} height={a.height}><rect width={a.width} height={a.height} fill="black"/>{paintedImage&&<image href={paintedImage} width={a.width} height={a.height}/ >}{active&&<path d={strokePath(active)} stroke={active.erase?'black':'white'} strokeWidth={active.radius*2} strokeLinecap="round" strokeLinejoin="round" fill="none"/>}</mask></defs>
 <g ref={world} transform={'translate('+camera.x+' '+camera.y+') scale('+camera.zoom+')'}><image href={imageURL} width={a.width} height={a.height}/>
 {showOthers&&doc.layers.filter(l=>l.id!==part.id&&l.closed).map(l=><path key={l.id} d={closedPath(ringsOf(l))} fillRule="evenodd" fill="#57ace5" fillOpacity=".10" stroke="#8bb6d6" strokeOpacity=".5" strokeWidth={1/camera.zoom}/>)}
 {boundaryImage&&<image href={boundaryImage} width={a.width} height={a.height} pointerEvents="none"/>}
 {shownRings[0]?.length>0&&(part.closed?<path d={closedPath(shownRings)} fillRule="evenodd" fill="#40debb" fillOpacity=".15" stroke="#46f1cf" strokeWidth={2/camera.zoom}/>:<polyline points={polygonPath(shownRings[0])} fill="none" stroke="#46f1cf" strokeWidth={2/camera.zoom}/>)}
 {mode==='lasso'&&shownRings.flatMap((r,ring)=>r.map((p,i)=><circle className="ueco-node" key={ring+'-'+i} cx={p[0]} cy={p[1]} r={(i===0?8:6)/camera.zoom} fill={eraseBox&&pointInUecoRect(p,eraseBox.start,eraseBox.end)?'#ff7979':i===0?'#fff':'#46f1cf'} stroke="#14252a" strokeWidth={1.3/camera.zoom}/>))}
 {(!!paintedImage||!!active)&&<rect x="0" y="0" width={a.width} height={a.height} fill="#ff4da5" opacity=".42" mask="url(#ueco-brush-mask)"/>}
 {mode==='knife'&&knifePoints.length>0&&<><polyline points={polygonPath(knifePoints)} stroke="#ffcc55" strokeWidth={2/camera.zoom} fill="none"/>{knifePoints.map((p,i)=><circle className="ueco-knife-node" key={i} cx={p[0]} cy={p[1]} r={(i===0?8:5)/camera.zoom} fill={i===0?'white':'#ffcc55'} stroke="#422800" strokeWidth={1.2/camera.zoom}/>)}</>}
 {!!maskOutline&&<><path d={maskOutline} stroke="#17171e" strokeWidth={2/camera.zoom} fill="none"/><path d={maskOutline} className="ueco-ants" stroke="#fff4fa" strokeWidth={1.5/camera.zoom} strokeDasharray={4/camera.zoom+' '+3/camera.zoom} fill="none"/></>}
 {eraseBox&&<rect className="ueco-erase-box" x={Math.min(eraseBox.start[0],eraseBox.end[0])} y={Math.min(eraseBox.start[1],eraseBox.end[1])} width={Math.abs(eraseBox.end[0]-eraseBox.start[0])} height={Math.abs(eraseBox.end[1]-eraseBox.start[1])} fill="#58baff" fillOpacity=".20" stroke="#8fd4ff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
 </g></svg></div>
 </div>
 <aside className="ueco-tools"><h4>{workshopText("editLayer")}</h4><label>{workshopText("candidateLink")}<select aria-label={workshopText("candidateLink")} value={part.strCandidate===null?'':part.strCandidate??(candidates.some(c=>c.id===part.id)?part.id:'')} onChange={e=>patch({strCandidate:e.target.value||null})}><option value="">{workshopText("sourceOnly")}</option>{candidates.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>{workshopText("name")}<input value={part.name} maxLength={80} onChange={e=>patch({name:e.target.value})}/></label><label>{workshopText("role")}<select value={part.role} onChange={e=>patch({role:e.target.value as ULayer['role']})}>{decompositionRoles.map(r=><option key={r}>{r}</option>)}</select></label><label>{workshopText("screenSides")}<select value={part.side} onChange={e=>patch({side:e.target.value as ULayer['side']})}><option value="left">{workshopText("left")}</option><option value="center">{workshopText("center")}</option><option value="right">{workshopText("right")}</option></select></label>{(part.role==='eye'||part.role==='brow')&&<p>{workshopText("splitEyeHint")}</p>}
 <section className="ueco-half-occlusion" aria-label={workshopText("halfOcclusion")}><h4>{workshopText("halfOcclusion")}</h4><p>{workshopText("halfDescription")}</p>
 {halfSources.map((id,i)=><div key={id} className="ueco-half-row"><select aria-label={workshopText('halfLayerNumber',{index:i+1})} value={id} onChange={e=>patch({halfOccludedBy:halfSources.map((v,j)=>i===j?e.target.value:v)})}>{doc.layers.filter(l=>l.id===id||halfChoices.includes(l)).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select><button title={workshopText("deleteFilter")} aria-label={workshopText('halfFilterDelete',{index:i+1})} onClick={()=>{const kept=halfSources.filter(v=>v!==id);patch({halfOccludedBy:kept.length?kept:undefined})}}><Trash2 size={15}/></button></div>)}
 {pendingHalf&&halfChoices.length>0&&halfSources.length<HALF_OCCLUSION_MAX_SOURCES&&<div className="ueco-half-row"><select aria-label={workshopText("newHalfLayer")} value="" onChange={e=>{if(e.target.value)patch({halfOccludedBy:[...halfSources,e.target.value]});setPendingHalf(false)}}><option value="" disabled>{workshopText("selectLayer")}</option>{halfChoices.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select><button title={workshopText("cancelFilter")} aria-label={workshopText("cancelHalfFilter")} onClick={()=>setPendingHalf(false)}><Trash2 size={15}/></button></div>}
 <button disabled={pendingHalf||!halfChoices.length||halfSources.length>=HALF_OCCLUSION_MAX_SOURCES} onClick={()=>setPendingHalf(true)}><Plus size={16}/> {workshopText("newFilter")}</button><p>{workshopText("halfReview")}</p></section>
 <p>{mode==='knife'?workshopText("knifeHint"):eraser?workshopText("eraserHint"):part.closed?workshopText("closedLassoHint"):workshopText("openLassoHint")}{workshopText('pointsCount',{count:ringsOf(part).reduce((n,r)=>n+r.length,0)})}</p><button disabled={part.points.length<3||part.closed||mode==='knife'} onClick={closeLasso}>{workshopText("closeLasso")}</button>{mode==='knife'&&<><button disabled={knifePoints.length<3} onClick={finishKnife}>{workshopText("splitKnife")}</button><button onClick={()=>changeMode('lasso')}>{workshopText("cancelKnife")}</button></>}<button disabled={!knifeUndo||knifeUndo.after!==doc} onClick={undoKnife}><Undo2 size={16}/> {workshopText("undoKnife")}</button><button disabled={!eraseUndo||eraseUndo.after!==doc} onClick={undoErase}><Undo2 size={16}/> {workshopText("undoErase")}</button><button onClick={cleanCorners}>{workshopText("cleanCorners")}</button><button onClick={()=>{if(confirm(workshopText("resetRegionConfirm"))){patch({points:[],rings:undefined,closed:false,strokes:[],knifeCuts:undefined});changeMode('lasso')}}}>{workshopText("resetRegion")}</button>
 <label>{workshopText("brushRadius")}<select value={radius} onChange={e=>setRadius(+e.target.value)}>{[2,4,8,12,16,24,32,48,64,96,128,192,256].map(r=><option key={r}>{r}</option>)}</select></label><button disabled={!part.strokes.length} onClick={()=>patch({strokes:part.strokes.slice(0,-1),knifeCuts:part.knifeCuts?.map(c=>({...c,through:Math.min(c.through,part.strokes.length-1)}))})}><Undo2 size={16}/> {workshopText("undoBrush")}</button><p>{workshopText('paintHint',{count:automaticCount.toLocaleString()})}</p>
 <label>{workshopText('boundaryLabel',{count:doc.boundaryPx??0})}<input type="range" min="0" max="10" step="1" aria-label={workshopText("boundaryWidth")} value={doc.boundaryPx??0} onChange={e=>setDoc(v=>({...v,boundaryPx:Number(e.target.value)}))}/></label><label><input type="checkbox" checked={showBoundary} onChange={e=>setShowBoundary(e.target.checked)}/> {workshopText("showBoundary")}</label><p>{workshopText("boundaryHint")}</p>
 <label><input type="checkbox" checked={showOthers} onChange={e=>setShowOthers(e.target.checked)}/> {workshopText("showOthers")}</label><p>{workshopText("unassignedBg")}</p>
 <button disabled={busy||knifePoints.length>0} onClick={saveFile}><Save size={16}/> {workshopText("saveWPDL")}</button><button className="primary" data-agent-target="str-edit" onClick={complete} disabled={busy||knifePoints.length>0}>{workshopText("continue")}</button><button disabled={busy} onClick={back}>{workshopText("back")}</button></aside>
 </div><footer className="ueco-footer">{error?<span className="warn" role="alert">{error}</span>:<span role="status">{notice||workshopText("savedCandidates")}</span>}</footer>
 </div></div>
}
