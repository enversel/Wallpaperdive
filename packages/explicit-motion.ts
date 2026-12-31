// Exact, bounded timed instructions can be compiled locally. This is not
// unrestricted natural-language interpretation: any unknown clause falls
// back to the existing planner, never a partially executed timeline.
import type {OpenBoneDocument} from '@openbone/core'
import {OpenBoneInstance} from '@openbone/runtime'
type Evidence={name:string;textureName?:string;textureNames?:string[];role:string;side?:string;verified:boolean;bone?:string;box:{x:number;y:number;width:number;height:number}}
type Axis='x'|'y'|'rotation'
type Directive={target:string;kind:'rotate'|'move';amount:number;axis:Axis;sign:number;automatic?:boolean}
type Row={time:number;after:boolean;commands:Directive[];restore:boolean}
const canonical=(name:string)=>name.normalize('NFKC').toLowerCase().replace(/\.(?:png|webp|jpe?g)$/i,'').replace(/[-_ ](?:[24]x|×[24])$/i,'').replace(/[ _-]+/g,' ').trim()
const clean=(s:string)=>s.trim().replace(/[을를]$/,'').trim()
const bound=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n))
function parse(prompt:string):Row[]|undefined{
 const lines=prompt.normalize('NFKC').split(/\r?\n/).map(s=>s.trim()).filter(Boolean),rows:Row[]=[]
 if(!lines.some(s=>/^\d+(?:\.\d+)?\s*초(?:\s+이후)?\s*[:：]/.test(s)))return
 for(const line of lines){
  const m=/^(\d+(?:\.\d+)?)\s*초(\s+이후)?\s*[:：]\s*(.+)$/.exec(line)
  if(!m){
   // Only known non-motion headings; anything else belongs in the AI planner.
   if(/^(?:\[[^\]]{1,30}\]\s*)?(?:[\w가-힣 -]{1,40}\s*애니메이션\s*(?:생성|수정)|내용|목표\s*시간\s*[:：]?\s*\d+(?:\.\d+)?\s*초|트리거\s*[:：]\s*캐릭터[^\n]{0,80}좌클릭[^\n]{0,40}|화면\s*기준(?:으로)?(?:\s*좌우)?)[\s:：]*$/i.test(line))continue
   return
  }
  const time=Number(m[1]),after=!!m[2],body=m[3].trim().replace(/[.!。]$/,'')
  if(/^(?:모든\s*파츠\s*)?(?:원래\s*(?:상태|자세)(?:로)?\s*)?(?:복귀|돌아오기|원상복구|복원)$/.test(body)){rows.push({time,after,commands:[],restore:true});continue}
  if(after)return
  const commands:Directive[]=[]
  for(const clause of body.split(/[,，;；]/).map(s=>s.trim())){
   const rot=/^(.+?)\s+(반시계|시계)\s*(?:방향(?:으로)?\s*)?(\d+(?:\.\d+)?)\s*(?:도|°)\s*(?:회전(?:함|하기|시킴)?|돌림)$/.exec(clause)
   if(rot){commands.push({target:clean(rot[1]),kind:'rotate',axis:'rotation',sign:rot[2]==='반시계'?1:-1,amount:Number(rot[3])});continue}
   const move=/^(.+?)\s+(위(?:로)?|아래(?:로)?|왼쪽(?:으로)?|오른쪽(?:으로)?)\s*(?:(\d+(?:\.\d+)?)\s*(?:px|픽셀)\s*)?(?:올림|올리기|올려|내림|내리기|내려|이동(?:시킴|하기)?|움직임|움직이기)$/.exec(clause)
   if(move){const v=move[2].startsWith('위')||move[2].startsWith('아래');commands.push({target:clean(move[1]),kind:'move',axis:v?'y':'x',sign:move[2].startsWith('위')||move[2].startsWith('오른')?1:-1,amount:move[3]?Number(move[3]):0,automatic:!move[3]});continue}
   return
  }
  if(!commands.length)return
  rows.push({time,after:false,commands,restore:false})
 }
 if(!rows.length||rows.length>16||!rows.some(r=>r.commands.length))return
 return rows
}
function resolve(target:string,anatomy:Evidence[]){
 const known=anatomy.filter(p=>p.verified&&p.bone),key=canonical(target)
 const names=(p:Evidence)=>[p.name,p.textureName,...p.textureNames??[]].filter((s):s is string=>!!s).map(canonical)
 let matches=known.filter(p=>names(p).includes(key)),approx=false
 // STR role/side evidence refers to canvas left/right. Never infer character-
 // physical left/right from a posed illustration. A grouped handwear layer
 // is only a visible-part rotation, not a full anatomical arm chain.
 const arm=/^(?:화면\s*(?:기준(?:으로)?\s*)?)?(왼쪽|오른쪽)\s*팔$/.exec(target)
 if(!matches.length&&arm){
  const side=arm[1]==='왼쪽'?'left':'right'
  matches=known.filter(p=>p.side===side&&p.role==='upper_arm')
  if(!matches.length){matches=known.filter(p=>p.side===side&&p.role==='hand'&&/handwear|armwear|팔|소매/i.test(p.name));approx=matches.length===1}
 }
 if(matches.length!==1)throw Error('명시 키프레임 대상 '+target+' · '+(matches.length?'일치하는 파츠가 여러 개입니다. 정확한 파츠 이름을 입력하세요.':'일치하는 독립 뼈대를 찾지 못했습니다. 실제 파츠 이름으로 지정하세요.'))
 const part=matches[0]
 if(known.filter(p=>p.bone===part.bone).length!==1)throw Error('명시 키프레임 대상 '+target+'의 독립 뼈대가 확인되지 않습니다.')
 return {part,approx,screenSide:!!arm}
}
const deltaAngle=(a:number,b:number)=>((a-b+540)%360)-180
/** No provider or texture generation. Generates ordinary bounded setKeys;
 * the caller still validates anatomy, renders and asks the user to approve. */
export function compileExplicitMotion(prompt:string,d:OpenBoneDocument,animation:string,anatomy:Evidence[]){
 const rows=parse(prompt)
 if(!rows)return
 const clip=d.animations.find(a=>a.id===animation)
 if(!clip)throw Error('선택 애니메이션 없음')
 if(rows.some((r,i)=>r.time<0||r.time>clip.duration||i>0&&r.time<=rows[i-1].time||r.after&&r.time>=clip.duration))throw Error('명시 키프레임 시간이 클립 길이 또는 시간 순서를 벗어났습니다. 클립 길이를 확인하세요.')
 if(rows.some((r,i)=>r.after&&i!==rows.length-1))return
 const runtime=new OpenBoneInstance(d);runtime.skeleton.setToSetupPose();runtime.skeleton.updateWorldTransform()
 const tracks=new Map<string,{bone:string;property:Axis;base:number;keys:{time:number;value:number;curve:'easeInOut'|'linear'}[]}>(),selected=new Map<string,Evidence>(),notes=new Set<string>()
 try{
  const set=(p:Evidence,axis:Axis,time:number,value:number)=>{
   const b=d.skeleton.bones.find(b=>b.id===p.bone)!
   const key=b.id+':'+axis;let t=tracks.get(key)
   if(!t){t={bone:b.id,property:axis,base:b[axis],keys:[]};tracks.set(key,t);if(time>0)t.keys.push({time:0,value:t.base,curve:'linear'})}
   if(t.keys.at(-1)?.time===time)t.keys[t.keys.length-1]={time,value,curve:'easeInOut'}
   else t.keys.push({time,value,curve:'easeInOut'})
  }
  const hold=(time:number)=>{for(const t of tracks.values())if(t.keys.at(-1)?.time!==time)t.keys.push({time,value:t.keys.at(-1)!.value,curve:'linear'})}
  for(const row of rows){
   if(row.restore){if(!tracks.size)throw Error('복귀할 명시 키프레임이 없습니다.')
    if(row.after)hold(row.time)
    for(const t of tracks.values()){const time=row.after?clip.duration:row.time;t.keys.push({time,value:t.base,curve:'easeInOut'})}
    continue
   }
   const changed=new Set<string>()
   for(const c of row.commands){
    const {part:p,approx,screenSide}=resolve(c.target,anatomy);const b=d.skeleton.bones.find(b=>b.id===p.bone),r=runtime.skeleton.bones.find(v=>v.data.id===p.bone)
    if(!b||!r||b.inherit!=='normal')throw Error('명시 키프레임에 지원되는 기본 뼈대가 아닙니다.')
    selected.set(b.id,p)
    if(screenSide)notes.add('화면 기준 '+(p.side==='left'?'왼쪽':'오른쪽')+' · '+p.name+(approx?' (병합 파츠 회전, 완전한 팔 IK 아님)':''))
    if(approx)notes.add('독립 상완이 없어 해당 화면 쪽 handwear 레이어 전체를 회전합니다. 관절과 손 모양을 검수하세요.')
    const parent=r.parent,local=(x:number,y:number):[number,number]=>parent?parent.worldToLocal(x,y):[x,y]
    const [lx,ly]=local(r.worldX,r.worldY)
    if(c.kind==='rotate'){
     if(c.amount>180)throw Error('명시 회전은 180도 이내로 지정하세요.')
     const a=r.worldRotation*Math.PI/180,goal=a+c.sign*c.amount*Math.PI/180
     const [sx,sy]=local(r.worldX+Math.cos(a),r.worldY+Math.sin(a)),[gx,gy]=local(r.worldX+Math.cos(goal),r.worldY+Math.sin(goal))
     const angle=(x:number,y:number)=>Math.atan2(y,x)*180/Math.PI
     const k=b.id+':rotation';if(changed.has(k))throw Error('같은 시간에 동일한 회전 명령이 중복됩니다.');changed.add(k)
     set(p,'rotation',row.time,b.rotation+deltaAngle(angle(gx-lx,gy-ly),angle(sx-lx,sy-ly)))
    }else{
     const face=anatomy.filter(a=>a.role==='face'&&/^face$|^얼굴$/i.test(a.name)),size=c.automatic?bound((face[0]?.box.height??d.height*.25)*.015,2,12):c.amount
     if(c.automatic)notes.add(p.name+' 이동 거리 미지정 · '+size.toFixed(1)+'px 적용')
     if(size>Math.max(d.width,d.height))throw Error('명시 이동 거리 범위를 초과했습니다.')
     const [x,y]=local(r.worldX+(c.axis==='x'?c.sign*size:0),r.worldY+(c.axis==='y'?c.sign*size:0))
     for(const [axis,value] of [['x',b.x+x-lx],['y',b.y+y-ly]] as const){
      const k=b.id+':'+axis;if(changed.has(k))throw Error('동일 시간의 이동 명령이 중복됩니다.');changed.add(k)
      // Store both axes together (rotated parent can require both).
      set(p,axis,row.time,value)
     }
    }
   }
   hold(row.time)
  }
  // Simultaneously transforming a parent and a descendant would invalidate
  // rest-relative screen displacement. Keep the general motion planner for it.
  for(const id of selected.keys()){let parent=d.skeleton.bones.find(b=>b.id===id)?.parent;while(parent){if(selected.has(parent))return;parent=d.skeleton.bones.find(b=>b.id===parent)?.parent}}
  if(!tracks.size)return
  hold(clip.duration)
  const ops=[...tracks.values()].filter(t=>t.keys.some(k=>Math.abs(k.value-t.base)>1e-7)).map(t=>({op:'setKeys' as const,animation,bone:t.bone,property:t.property,keys:t.keys}))
  if(!ops.length||ops.length>32||ops.some(o=>o.keys.length>32))return
  return {ops,summary:'로컬 명시 키프레임 · '+[...selected.values()].map(p=>p.name).join(', '),phases:rows.map(r=>({time:r.time,label:r.restore?(r.after?'복귀 시작':'복귀'):'지정 키프레임'})),warnings:[...notes]}
 }finally{runtime.dispose()}
}
