import {motionIntentText} from './motion-language.ts'
// Conservative intent hints for Korean/English motion requests. These are
// evidence-driven planning and review hints, not a text-to-motion generator
// and not an authority on 3D anatomy or physical left/right.
import type {OpenBoneDocument} from '@openbone/core'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import type {MotionIK} from './motion-plan.ts'

export type MotionKind='walk'|'sit'|'stand'|'squat'|'wave'|'raise-arms'|'hair'|'idle'|'free'
export type MotionScreenSide='left'|'right'|'center'
type RequestedSide='left'|'right'|'both'|'unspecified'
type SideBasis='screen'|'physical'|'unspecified'
export interface MotionIntentPart {
 id:string
 name:string
 role:string
 side?:string
 bone?:string
 tipBones?:readonly string[]
}
export interface IntentChain {
 kind:'arm'|'leg'
 side:MotionScreenSide|'unknown'
 upper:string
 middle:string
 end:string
}
export interface MotionIntent {
 kind:MotionKind
 side:RequestedSide
 sideBasis:SideBasis
 repetitions?:{count:number;unit:'steps'|'waves'|'times'}
 holdSeconds?:number
 duration:number
 phases:{fraction:number;label:string}[]
 chains:IntentChain[]
 pelvis?:string
 focusBones:string[]
 guidance:string[]
 warnings:string[]
}
export interface MotionIntentQA {
 status:'pass'|'warn'|'unavailable'
 warnings:string[]
 blocking:string[]
 metrics:Record<string,number>
}
const sideOf=(p:MotionIntentPart):IntentChain['side']=>p.side==='left'||p.side==='right'||p.side==='center'?p.side:'unknown'
const isLR=(s:string)=>s==='left'||s==='right'
const hairRoles=new Set(['hair','front_hair','back_hair'])
const trunkRoles=new Set(['hips','torso','chest'])
const deg=180/Math.PI
const hypot=(x:number,y:number)=>Math.hypot(x,y)
const round=(v:number)=>Math.round(v*100)/100
const normalize=(v:number)=>((v+180)%360+360)%360-180
const range=(v:number[])=>v.length?Math.max(...v)-Math.min(...v):0

/** Only inspect one bone per explicitly labeled part. A chain with ambiguous
 * ownership or mismatched side is not called anatomical just because it
 * happens to have three connected bones. */
function identifyChains(anatomy:readonly MotionIntentPart[],d:OpenBoneDocument):IntentChain[]{
 const bones=new Map(d.skeleton.bones.map(b=>[b.id,b])),by=new Map<string,MotionIntentPart[]>()
 for(const a of anatomy)if(a.bone&&bones.has(a.bone)){const list=by.get(a.bone)??[];list.push(a);by.set(a.bone,list)}
 const unique=[...by.entries()].flatMap(([bone,parts])=>parts.length===1?[{...parts[0],bone}]:[]),out:IntentChain[]=[]
 const roles=[{kind:'arm' as const,upper:'upper_arm',middle:'forearm',ends:['hand']},{kind:'leg' as const,upper:'thigh',middle:'shin',ends:['foot','boot']}]
 for(const r of roles)for(const u of unique.filter(a=>a.role===r.upper)){
  const mids=unique.filter(a=>a.role===r.middle&&bones.get(a.bone)?.parent===u.bone)
  if(mids.length!==1)continue
  const m=mids[0],ends=unique.filter(a=>r.ends.includes(a.role)&&bones.get(a.bone)?.parent===m.bone)
  if(ends.length!==1)continue
  const e=ends[0],known=[...new Set([sideOf(u),sideOf(m),sideOf(e)].filter(isLR))]
  if(known.length>1)continue
  // A labeled side on only part of a chain is usable for that chain, but not
  // geometry-based inference: no side is invented for old/unlabeled rigs.
  out.push({kind:r.kind,side:known.length===1?known[0] as 'left'|'right':([u,m,e].every(x=>sideOf(x)==='center')?'center':'unknown'),upper:u.bone,middle:m.bone,end:e.bone})
 }
 return out
}
const walk=/(?:\b(?:walk(?:ing|s|ed)?|march(?:ing)?|step(?:ping|s)?|gait)\b|걷[가-힣]*|걸어[가-힣]*|걸음|보행|워킹|제자리걸음)/
const sit=/(?:\b(?:sit(?:ting|s)?(?:\s+down)?|sat|seated)\b|앉[가-힣]*|좌정|착석)/
const stand=/(?:\b(?:stand(?:ing|s)?\s+up|rise|rising|get\s+up)\b|일어(?:서[가-힣]*|나[가-힣]*)|기립)/
const squat=/(?:\b(?:squat(?:ting|s)?|crouch(?:ing)?)\b|스쿼트|쪼그려|쪼그려앉|웅크[가-힣]*|웅크리)/
const wave=/(?:\b(?:wav(?:e|es|ing|ed)\b|hand[- ]?wav(?:e|ing))\b|(?:손(?:목|을|으로)?|팔)[^.!?。\n]{0,15}(?:흔들|흔드|휘저)|손인사|손\s*인사)/
const raise=/(?:\b(?:raise|lift|put)\b[^.!?\n]{0,25}\b(?:hands?|arms?)\b|\b(?:both\s+)?(?:hands?|arms?)\s+up\b|만세|(?:양팔|두\s*팔|팔|양손|두\s*손|손)(?:을|를)?[^.!?。\n]{0,12}(?:올려|들어|올리|들다|들기|들고))/
const hair=/(?:\b(?:hair|bangs|fringe)\b|머리카락|앞머리|뒷머리|옆머리)/
const holdOnly=/(?:\b(?:stay|remain|keep)\s+(?:seated|sitting|standing)\b|(?:앉은|선)\s*(?:자세|상태)(?:를|로)?[^.!?。\n]{0,20}(?:유지|그대로|계속|멈춤))/
const postureTransition=/(?:\bsit\s+down\b|\bstand\s+up\b|앉(?:았다가|고|아줘|아라|아서)|일어(?:나|서))/
const bodyNegated=/(?:\b(?:don['’]?t|do\s+not|without|never)\s+(?:moving?|mov(?:e|ing)|lift(?:ing)?|swing(?:ing)?)\s+(?:the\s+)?(?:feet|legs?|arms?|hands?)\b|(?:다리|팔|발|손)[^.!?。\n]{0,15}(?:움직이|들|흔들)지\s*(?:말|않))/
const fromLowered=/(?:\b(?:from|out\s+of)\s+(?:a\s+|the\s+)?(?:sitting|seated|squat(?:ting)?|crouch(?:ed|ing)?|chair|seat)\b|앉(?:아\s*(?:있던|있는|있다|있어)|은\s*(?:자세|상태))|쪼그린\s*(?:자세|상태))/
const hairMotion=/(?:살랑|흩날|날려|날리|흔들|흔드|움직|바람|\b(?:sway|wind|flutter|flow|bounce|move|wav(?:e|ing))\w*\b)/
const idle=/(?:\b(?:idle|breath(?:e|ing|es)?|breathe|at\s+rest)\b|숨\s*쉬|숨쉬|호흡|대기\s*(?:자세|모션)|아이들)/
const negated=/(?:\b(?:don['’]?t|do\s+not|never|without|not)\b[^.!?\n]{0,32}\b(?:walk|sit|stand|squat|crouch|wave|raise|lift|greet|breath\w*|hair)\b|(?:걷|걸|앉|일어서|쪼그려|흔들|올리|들|만세|숨쉬|호흡|머리카락)[가-힣\s]{0,7}(?:지\s*(?:말|않)|금지|없이|하지\s*말))/
// Sitting then standing and preparing a wave by raising the arm are normal
// phases of one action. Other combined major actions are left free-form.
function classify(text:string):MotionKind{
 if(!text||negated.test(text)||bodyNegated.test(text)||holdOnly.test(text)&&!postureTransition.test(text))return 'free'
 const hits:MotionKind[]=[]
 if(walk.test(text))hits.push('walk')
 if(stand.test(text)&&fromLowered.test(text))hits.push('stand')
 else if(squat.test(text))hits.push('squat')
 else if(sit.test(text))hits.push('sit')
 else if(stand.test(text))hits.push('stand')
 // The word 'wave' can describe hair, not a greeting.
 if(wave.test(text)&&!(hair.test(text)&&!/(?:손|팔|\b(?:hand|arm)s?\b)/.test(text)))hits.push('wave')
 else if(raise.test(text))hits.push('raise-arms')
 if(hits.length>1)return 'free'
 if(hits.length===1)return hits[0]
 if(hair.test(text)&&hairMotion.test(text)&&!idle.test(text))return 'hair'
 if(idle.test(text))return 'idle'
 return 'free'
}
function requestedSide(text:string,kind:MotionKind):{side:RequestedSide;sideBasis:SideBasis}{
 if(kind!=='wave'&&kind!=='raise-arms')return {side:'unspecified',sideBasis:'unspecified'}
 const both=/(?:양\s*(?:팔|손)|두\s*(?:팔|손)|(?:\bboth\b|\btwo\b)\s+(?:arms?|hands?)\b|만세)/
 const screenLeft=/(?:화면\s*(?:상|기준(?:으로)?|에서(?:의)?)?\s*(?:의\s*)?왼(?:쪽\s*(?:의\s*)?(?:팔|손)|팔|손)|(?:스크린|관찰자|보는\s*사람)\s*(?:기준(?:으로)?\s*)?왼(?:쪽\s*(?:의\s*)?(?:팔|손)|팔|손)|\bscreen[ -]?left(?:[- ]side)?\s+(?:arms?|hands?)\b|\bviewer(?:'s|’s)?\s+left\s+(?:arms?|hands?)\b)/
 const screenRight=/(?:화면\s*(?:상|기준(?:으로)?|에서(?:의)?)?\s*(?:의\s*)?오른(?:쪽\s*(?:의\s*)?(?:팔|손)|팔|손)|(?:스크린|관찰자|보는\s*사람)\s*(?:기준(?:으로)?\s*)?오른(?:쪽\s*(?:의\s*)?(?:팔|손)|팔|손)|\bscreen[ -]?right(?:[- ]side)?\s+(?:arms?|hands?)\b|\bviewer(?:'s|’s)?\s+right\s+(?:arms?|hands?)\b)/
 const l=screenLeft.test(text),r=screenRight.test(text)
 // A wave often says "left and right twice" to describe *direction*.
 // Plain 왼쪽/오른쪽 is not a limb unless hand/arm is adjacent.
 const pl=/(?:왼(?:쪽\s*(?:팔|손)|팔|손)|\bleft\s+(?:arm|hand)\b)/.test(text)
 const pr=/(?:오른(?:쪽\s*(?:팔|손)|팔|손)|\bright\s+(?:arm|hand)\b)/.test(text)
 if((l&&r)||(!l&&!r&&pl&&pr))return {side:'unspecified',sideBasis:'unspecified'}
 if(both.test(text)&&!l&&!r&&!pl&&!pr&&!/(?:한\s*(?:쪽\s*)?(?:팔|손)|\bone\s+(?:arm|hand)\b)/.test(text))return {side:'both',sideBasis:'unspecified'}
 if(l||r)return {side:l?'left':'right',sideBasis:'screen'}
 if(pl||pr)return {side:pl?'left':'right',sideBasis:'physical'}
 return {side:'unspecified',sideBasis:'unspecified'}
}
const countMap:Record<string,number>={한:1,하나:1,첫:1,두:2,둘:2,세:3,셋:3,네:4,넷:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,once:1,twice:2,thrice:3}
const countToken='(?:\\d{1,2}|한|하나|첫|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열|one|two|three|four|five|six|seven|eight|nine|ten)'
function repetitions(text:string,kind:MotionKind):MotionIntent['repetitions']{
 if(kind==='free'||kind==='hair'||kind==='idle')return
 const find=(p:RegExp,unit:NonNullable<MotionIntent['repetitions']>['unit'])=>{
  const m=p.exec(text);if(!m)return
  const count=countMap[m[1]]??Number(m[1])
  if(Number.isInteger(count)&&count>0&&count<=24)return {count,unit}
 }
 if(kind==='walk'){
  const steps=find(new RegExp('(?<![0-9])('+countToken+')\\s*(?:걸음|발짝|steps?\\b)'),'steps')
  if(steps)return steps
 }
 const n=find(new RegExp('(?<![0-9])('+countToken+')\\s*(?:번|회(?:\\s|$)|times?\\b|reps?\\b)'),'times')
 if(n)return {...n,unit:kind==='wave'?'waves':'times'}
 const f=find(/\b(once|twice|thrice)\b/,'times')
 return f?{...f,unit:kind==='wave'?'waves':'times'}:undefined
}
function holdSeconds(text:string,kind:MotionKind){
 if(kind==='free'||kind==='walk'||kind==='hair'||kind==='idle')return
 const m=/(\d{1,3}(?:\.\d+)?)\s*(?:초(?:간)?|seconds?\b|secs?\b)\s*(?:동안\s*)?(?:(?:앉은|선|올린)\s*)?(?:자세를\s*)?(?:유지|정지|멈춰|멈춤|hold\b)/.exec(text)??/\bhold(?:\s+(?:the|this)\s+(?:pose|position))?\s+(?:for\s+)?(\d{1,3}(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/.exec(text)
 const n=m?Number(m[1]):NaN
 return n>0&&n<=600?n:undefined
}
const stages=(pairs:readonly [number,string][])=>pairs.map(([fraction,label])=>({fraction,label}))
export function deriveMotionIntent(prompt:string,duration:number,anatomy:readonly MotionIntentPart[],document:OpenBoneDocument,verifiedChains?:readonly Pick<IntentChain,'upper'|'middle'|'end'>[]):MotionIntent{
 const text=motionIntentText(prompt),kind=classify(text)
 const sides=requestedSide(text,kind),chains=identifyChains(anatomy,document).filter(c=>!verifiedChains||verifiedChains.some(v=>v.upper===c.upper&&v.middle===c.middle&&v.end===c.end)),warnings:string[]=[],guidance:string[]=[]
 const by=anatomy.filter(a=>a.bone&&document.skeleton.bones.some(b=>b.id===a.bone))
 const hips=[...new Set(by.filter(a=>a.role==='hips').map(a=>a.bone!))],pelvis=hips.length===1?hips[0]:undefined
 const reps=repetitions(text,kind),hold=holdSeconds(text,kind)
 // Specific hair requests must never be 'verified' from unrelated hair.
 const front=/앞머리|\bbangs\b|\bfront[- ]hair\b|\bfringe\b/.test(text),back=/뒷머리|\bback[- ]hair\b/.test(text),lateral=/옆머리|\bside[- ]hair\b/.test(text)
 const hairFocus=front||back||lateral?new Set([...(front?['front_hair']:[]),...(back?['back_hair']:[]),...(lateral?['hair']:[])]):hairRoles
 const focusBones=[...new Set(by.filter(a=>kind==='hair'?hairFocus.has(a.role):kind==='idle'?trunkRoles.has(a.role):false).flatMap(a=>[a.bone!,...(a.tipBones??[])].filter(b=>document.skeleton.bones.some(x=>x.id===b))))]
 let phases:MotionIntent['phases']=[]
 const legs=chains.filter(c=>c.kind==='leg'),arms=chains.filter(c=>c.kind==='arm')
 const bilateral=(list:IntentChain[])=>list.filter(c=>c.side==='left').length===1&&list.filter(c=>c.side==='right').length===1
 if(kind==='walk'||kind==='sit'||kind==='stand'||kind==='squat'){
  if(!bilateral(legs))warnings.push('화면 좌·우가 명시되고 실제 직계 허벅지→종아리→발/부츠가 각각 연결된 두 다리 체인이 없습니다. 완전한 보행·접지 동작으로 판정하지 않습니다.')
  if(!pelvis)warnings.push('고유한 골반(hips) 뼈대가 없습니다. 몸통만 이동시키지 말고 확인된 다리 체인을 기준으로 제한된 계획을 제안하세요.')
 }
 if(kind==='wave'||kind==='raise-arms'){
  const available=sides.sideBasis==='screen'&&isLR(sides.side)?arms.filter(a=>a.side===sides.side):arms
  if(sides.side==='both'?!bilateral(arms):available.length===0)warnings.push('요청된 팔의 직접 상완→전완→손 체인을 확인할 수 없습니다. 가능한 파츠만 움직이고 전신 관절 성공으로 보고하지 않습니다.')
  if(sides.sideBasis==='physical')warnings.push('캐릭터의 실제 ' +(sides.side==='left'?'왼쪽':'오른쪽')+'과 화면 좌·우는 다릅니다. 정면/후면·방향 메타데이터가 없으므로 물리적 좌우 일치 여부는 자동 인증할 수 없습니다.')
 }
 if(kind==='hair'&&!focusBones.length)warnings.push('머리카락 역할 및 연결된 뼈대를 찾지 못했습니다.')
 if(kind==='idle'&&!focusBones.length)warnings.push('골반·몸통·가슴 역할 뼈대를 찾지 못했습니다.')
 if(kind==='walk'){
  const steps=reps?.unit==='steps'&&reps.count<=6?reps.count:2,stepPhases:[number,string][]=[]
  for(let n=0;n<steps;n++){
   const at=.12+n*.72/steps,w=.72/steps,which=n%2?'other':'first'
   stepPhases.push([round(at+w*.42),which+' foot swing; support on opposite foot'],[round(at+w*.85),which+' foot contact / transfer'])
  }
  phases=stages([[0,'rest / ready'],[.10,'weight transfer'],...stepPhases,[1,'rest or loop closure']])
  guidance.push('Use both verified leg chains; alternate swing/contact. Keep one foot on its support surface; specify planted intervals with equal world target coordinates at their endpoints. Check foot lift against the other foot, not whole-root bobbing.')
  guidance.push('Use pelvis weight transfer with modest hip/torso and opposite arm counter-swing. For in-place walks keep root horizontal travel small; do not slide planted feet or finish a one-shot clip in a displaced pose.')
  if(/(?:제자리|in[- ]place|stationary)/.test(text))guidance.push('User explicitly requested in-place motion.')
  if(reps?.unit==='steps')guidance.push('User explicitly requested '+reps.count+' steps: each step is one alternating foot swing and contact, not a full two-foot gait cycle.')
 }else if(kind==='sit'||kind==='stand'||kind==='squat'){
  const start=kind==='stand'?'seated or lowered start':'supported starting pose',lower=kind==='stand'?'push through feet and extend hips/knees':'lower pelvis through hip and knee flexion'
  const startHold=.45,endHold=hold?Math.min(.78,startHold+hold/Math.max(.1,duration)):.65
  phases=stages([[0,start],[.16,'prepare / shift balance'],[startHold,lower],[endHold,'hold requested posture'],[.85,'controlled recovery or settle'],[1,'rest or supported end']])
  guidance.push('Keep both feet supported where geometry permits. Move pelvis relative to feet; coordinate hip/knee flex and torso; do not lower all bones by root translation alone or stretch limb textures.')
  guidance.push('A 2D rig cannot demonstrate chair contact, true 3D foreshortening or out-of-plane turns without matching artwork. In a one-shot return to the resting setup, not an unverified permanent seat pose.')
  if(kind==='stand')guidance.push('Standing up must start from a plausibly lowered pose; do not reinterpret an already-standing setup as flight or tiptoe.')
 }else if(kind==='wave'||kind==='raise-arms'){
  const waves=reps?.unit==='waves'&&reps.count<=5?reps.count:2,wavePhases:[number,string][]=[]
  for(let n=0;n<2*waves;n++)wavePhases.push([round(.32+.39*(n+1)/(2*waves)),(n%2?'opposite':'outward')+' wrist / forearm sweep'])
  phases=kind==='wave'?stages([[0,'rest'],[.18,'raise hand in requested side'],[.30,'hand reaches gesture height'],...wavePhases,[.81,'finish gesture'],[1,'return to rest']]):stages([[0,'rest'],[.20,'prepare shoulders'],[.48,'raise hand(s)'],[hold?Math.min(.78,.48+hold/Math.max(.1,duration)):.62,'hold'],[.85,'lower together'],[1,'rest']])
  guidance.push('Use exact upper-arm, forearm, hand IDs in chain inventory; keep shoulder anchored and elbow connected. Use wrist/forearm oscillations rather than translating detached arm sprites.')
  if(kind==='wave')guidance.push('A single raised static pose or only raising/lowering is not waving. Include visible side-to-side reversals; keep hand away from head unless explicitly requested.')
  if(sides.sideBasis==='screen'&&isLR(sides.side))guidance.push('Use SCREEN '+sides.side.toUpperCase()+' arm only for the primary gesture; preserve opposite arm except requested secondary motion.')
  if(sides.sideBasis==='physical')guidance.push('Physical side is not equivalent to screen side. Resolve using actual orientation evidence if available; otherwise explicitly state limitation instead of claiming correct side.')
 }else if(kind==='hair'){
  phases=stages([[0,'neutral'],[.24,'root sway'],[.36,'delayed hair tip'],[.70,'counter-sway'],[.86,'tip follow-through'],[1,'loop seam']])
  guidance.push('Animate only confirmed requested hair roles and weighted tip bones (focusBones), phase-shift hair root and tip rather than rotating entire face/body. Do not treat unrequested hair parts as primary motion.')
 }else if(kind==='idle'){
  phases=stages([[0,'neutral'],[.48,'gentle inhale'],[.72,'exhale'],[1,'matching initial frame']])
  guidance.push('Use subtle chest breathing/root movement; for loop keep start/end equal and preserve unrelated tracks.')
 }else{
  guidance.push('Free-form/combined/negated request: respect complete user text, do not force an action template or infer a limb from keywords. Plan only available roles and actual direct chains; express missing capabilities explicitly.')
 }
 if(reps&&reps.count>1&&reps.unit!=='steps')guidance.push('Requested '+reps.count+' repetitions; distribute gesture phases in the selected clip rather than claiming more cycles than the rendered frames show.')
 if(hold){if(hold>duration*.65)warnings.push('요청된 정지 시간 '+hold+'초는 '+duration+'초 클립의 준비·회복 구간과 함께 담기 어려울 수 있습니다. 사용자에게 길이 한계를 명시하세요.');guidance.push('Requested hold '+hold+'s; reserve a stable pose interval, then explicit recovery if this is a one-shot clip.')}
 return {kind,...sides,repetitions:reps,holdSeconds:hold,duration,phases,chains,pelvis,focusBones,guidance,warnings}
}

type BonePose={x:number;y:number;angle:number;localAngle:number;scaleX:number;scaleY:number}
type Sample=Map<string,BonePose>
function sample(d:OpenBoneDocument,clipId:string,times:number[],ids:Set<string>):Sample[]{
 const clip=d.animations.find(a=>a.id===clipId)
 if(!clip)return []
 const instance=new OpenBoneInstance(d),out:Sample[]=[]
 try{
  const bones=instance.skeleton.bones.filter(b=>ids.has(b.data.id))
  for(const t of times){seekAnimation(instance.skeleton,clip,Math.min(t,clip.duration));const m:Sample=new Map();for(const b of bones)m.set(b.data.id,{x:b.worldX+d.originX,y:d.originY-b.worldY,angle:b.worldRotation,localAngle:b.rotation,scaleX:b.scaleX,scaleY:b.scaleY});out.push(m)}
 }finally{instance.dispose()}
 return out
}
type ChainFrame={u:BonePose;m:BonePose;e:BonePose;relX:number;relY:number;length:number;flex:number;foreAngle:number;handAngle:number}
function frames(chain:IntentChain,samples:Sample[]):ChainFrame[]{
 return samples.flatMap(s=>{
  const u=s.get(chain.upper),m=s.get(chain.middle),e=s.get(chain.end)
  if(!u||!m||!e)return []
  const a=Math.atan2(m.y-u.y,m.x-u.x)*deg,b=Math.atan2(e.y-m.y,e.x-m.x)*deg
  return [{u,m,e,relX:e.x-u.x,relY:e.y-u.y,length:hypot(m.x-u.x,m.y-u.y)+hypot(e.x-m.x,e.y-m.y),flex:Math.abs(normalize(b-a)),foreAngle:normalize(b-a),handAngle:normalize(e.angle-m.angle)}]
 })
}
const unwrap=(values:number[])=>values.reduce<number[]>((o,v)=>{o.push(o.length?o[o.length-1]+normalize(v-o[o.length-1]):v);return o},[])
function reversals(values:number[],threshold:number){
 if(values.length<3)return 0
 let direction=0,peak=values[0],origin=peak,n=0
 for(const v of values.slice(1)){
  if(!direction){if(v-origin>=threshold){direction=1;peak=v}else if(origin-v>=threshold){direction=-1;peak=v}continue}
  if(direction>0){if(v>peak)peak=v;else if(peak-v>=threshold){direction=-1;peak=v;n++}}
  else {if(v<peak)peak=v;else if(v-peak>=threshold){direction=1;peak=v;n++}}
 }
 return n
}
function liftStarts(values:number[],threshold:number){
 const starts:number[]=[];let active=false
 for(let i=0;i<values.length;i++){const v=values[i];if(!active&&v>=threshold){active=true;starts.push(i)}else if(active&&v<=threshold*.45)active=false}
 return starts
}
function explicitContacts(chain:IntentChain,ik:readonly MotionIK[]){
 const t=ik.find(x=>x.upper===chain.upper&&x.middle===chain.middle&&x.end===chain.end)?.targets
 if(!t)return 0
 let duration=0
 for(let i=1;i<t.length;i++)if(t[i-1].planted&&t[i].planted&&hypot(t[i].x-t[i-1].x,t[i].y-t[i-1].y)<.05)duration+=t[i].time-t[i-1].time
 return duration
}
function rigidContact(f:ChainFrame[],tolerance:number,total:number){
 // This is ankle stationarity near the initial ankle level, not proof that
 // the sole touches a ground mesh. Evaluate contiguous positions, not just
 // identical adjacent frames (which would reward imperceptible drift).
 if(f.length<2)return 0
 let best=0,start=0
 for(let i=0;i<f.length;i++){
  if(Math.abs(f[i].e.y-f[0].e.y)>tolerance*2||hypot(f[i].e.x-f[start].e.x,f[i].e.y-f[start].e.y)>tolerance){start=i;continue}
  best=Math.max(best,i-start)
 }
 return best*total/(f.length-1)
}
// Relative pose QA is intentionally narrower than render/anatomy/IK QA. It
// flags missing evidence, wrong screen limb, or motion that doesn't do what
// the supported intent described. It never modifies animation data.
export function inspectMotionIntent(intent:MotionIntent,before:OpenBoneDocument,after:OpenBoneDocument,clipId:string,proposal?:{ik:readonly MotionIK[]}):MotionIntentQA{
 const warnings=[...intent.warnings],blocking:string[]=[],metrics:Record<string,number>={}
 const clip=after.animations.find(a=>a.id===clipId),old=before.animations.find(a=>a.id===clipId)
 if(intent.kind==='free'||!clip||!old)return {status:'unavailable',warnings,blocking,metrics}
 const ids=new Set([...intent.chains.flatMap(c=>[c.upper,c.middle,c.end]),...intent.focusBones,...(intent.pelvis?[intent.pelvis]:[])])
 if(!ids.size)return {status:'warn',warnings:[...warnings,'확인 가능한 의미 뼈대가 없어 동작을 수치 검증할 수 없습니다.'],blocking,metrics}
 // 30 Hz grid includes whole duration, no extra model or render calls. Keep
 // bounded by the native 12s clip limit; independent actual-render QA also
 // samples action phase markers and attachment swaps.
 const count=Math.min(361,Math.max(9,Math.ceil(clip.duration*30)+1)),times=Array.from({length:count},(_,i)=>clip.duration*i/(count-1))
 const poses=sample(after,clipId,times,ids),baseline=sample(before,clipId,[0],ids)[0]
 if(!poses.length||!baseline)return {status:'unavailable',warnings,blocking,metrics}
 const chainMap=new Map(intent.chains.map(c=>[c.end,frames(c,poses)])),arm=intent.chains.filter(c=>c.kind==='arm'),leg=intent.chains.filter(c=>c.kind==='leg')
 const selected=(list:IntentChain[],side:'left'|'right')=>{const a=list.filter(c=>c.side===side);return a.length===1?a[0]:undefined}
 const qaFrames=(c:IntentChain)=>chainMap.get(c.end)??[]
 const legLeft=selected(leg,'left'),legRight=selected(leg,'right')
 if(intent.kind==='walk'&&legLeft&&legRight){
  const left=qaFrames(legLeft),right=qaFrames(legRight)
  if(left.length!==count||right.length!==count)return {status:'warn',warnings:[...warnings,'양쪽 다리의 실제 월드 자세를 추출하지 못했습니다.'],blocking,metrics}
  const length=Math.min(left[0].length,right[0].length),threshold=Math.max(1.5,length*.045)
  const lLift=left.map(x=>left[0].e.y-x.e.y),rLift=right.map(x=>right[0].e.y-x.e.y)
  const lFlex=range(left.map(x=>x.flex)),rFlex=range(right.map(x=>x.flex))
  const lRange=hypot(range(left.map(x=>x.relX)),range(left.map(x=>x.relY))),rRange=hypot(range(right.map(x=>x.relX)),range(right.map(x=>x.relY)))
  const hasL=lLift.some((v,i)=>v>=threshold&&v-rLift[i]>=threshold*.6),hasR=rLift.some((v,i)=>v>=threshold&&v-lLift[i]>=threshold*.6)
  const swings=[...liftStarts(lLift,threshold).map(i=>({i,side:'left'})),...liftStarts(rLift,threshold).map(i=>({i,side:'right'}))].sort((a,b)=>a.i-b.i),estimates=swings.length
  const singleStep=intent.repetitions?.unit==='steps'&&intent.repetitions.count===1
  metrics.leftLiftPx=round(Math.max(...lLift));metrics.rightLiftPx=round(Math.max(...rLift));metrics.estimatedSteps=estimates;metrics.leftKneeRangeDeg=round(lFlex);metrics.rightKneeRangeDeg=round(rFlex)
  if(singleStep?!(hasL||hasR):!hasL||!hasR)warnings.push('요청 걸음 수에 필요한 개별 발 들림 증거가 부족합니다. 몸통만 들썩이는 동작은 보행으로 인정하지 않습니다.')
  if(swings.some((v,i)=>i>0&&(v.side===swings[i-1].side||v.i===swings[i-1].i)))warnings.push('발 들림이 좌우 교대로 이어지지 않습니다. 실제 양발 보행 순서를 렌더에서 검수하세요.')
  if(singleStep?(lRange<threshold||lFlex<4)&&(rRange<threshold||rFlex<4):lRange<threshold||rRange<threshold||lFlex<4||rFlex<4)warnings.push('다리 관절 상대 움직임이 작습니다. 몸 전체의 이동만으로 보행을 만들지 마세요.')
  if(lRange<.3&&rRange<.3&&lFlex<.5&&rFlex<.5)blocking.push('보행 요청이지만 두 다리의 실제 연결 관절에 상대 움직임이 전혀 없습니다.')
  const tolerance=Math.max(1.25,length*.025)
  const contacts=[rigidContact(left,tolerance,clip.duration),rigidContact(right,tolerance,clip.duration)]
  metrics.leftAnkleStationarySeconds=round(contacts[0]);metrics.rightAnkleStationarySeconds=round(contacts[1])
  const explicit=[explicitContacts(legLeft,proposal?.ik??[]),explicitContacts(legRight,proposal?.ik??[])]
  if(explicit.some(x=>x<.08)||contacts.some(x=>x<.08))warnings.push('각 발에 연속적인 고정 접지 목표와 실제 발목 정지 구간을 모두 확인하지 못했습니다. 바닥 미끄러짐을 검수하세요.')
  if(intent.repetitions?.unit==='steps'&&estimates!==intent.repetitions.count)warnings.push('요청 '+intent.repetitions.count+'걸음 대비 들림 기반 추정 '+estimates+'걸음입니다. 실제 렌더에서 반복 수를 확인하세요.')
 }else if((intent.kind==='sit'||intent.kind==='stand'||intent.kind==='squat')&&legLeft&&legRight){
  const left=qaFrames(legLeft),right=qaFrames(legRight)
  if(left.length!==count||right.length!==count)return {status:'warn',warnings:[...warnings,'양쪽 다리의 실제 월드 자세를 추출하지 못했습니다.'],blocking,metrics}
  const length=Math.min(left[0].length,right[0].length),threshold=Math.max(2,length*.08)
  // pelvis in y-down coordinates relative to the two ankle positions. This
  // rejects whole-root translation as meaningful sit/stand movement.
  const height=left.map((f,i)=>((f.e.y+right[i].e.y)/2)-(intent.pelvis?poses[i].get(intent.pelvis)?.y??(f.u.y+right[i].u.y)/2:(f.u.y+right[i].u.y)/2))
  const standing=intent.kind==='stand',move=standing?Math.max(...height)-height[0]:height[0]-Math.min(...height)
  const flex=left.map((f,i)=>(f.flex+right[i].flex)/2),flexMove=standing?flex[0]-Math.min(...flex):Math.max(...flex)-flex[0]
  metrics.pelvisTravelRelativeFeetPx=round(move);metrics.kneeFlexChangeDeg=round(flexMove)
  if(move<threshold||flexMove<12)warnings.push('골반이 발에 상대적으로 움직이고 무릎이 굽거나 펴지는 증거가 부족합니다. 단순 몸통 이동은 앉기·일어서기로 인정하지 않습니다.')
  if(range(height)<.3&&range(flex)<.5)blocking.push('앉기·일어서기 요청이지만 실제 골반/발 높이와 무릎 관절의 상대 움직임이 없습니다.')
  if(range(left.map(v=>v.flex))<7||range(right.map(v=>v.flex))<7)warnings.push('두 무릎 중 한쪽의 실제 관절 변화가 적습니다. 앉는 자세의 비대칭·관절 연결을 렌더에서 확인하세요.')
  const tolerance=Math.max(1.5,length*.035)
  const drift=(f:ChainFrame[])=>Math.max(...f.map(x=>hypot(x.e.x-f[0].e.x,x.e.y-f[0].e.y)))
  metrics.leftAnkleDriftPx=round(drift(left));metrics.rightAnkleDriftPx=round(drift(right))
  if(drift(left)>tolerance||drift(right)>tolerance)warnings.push('앉기·일어서기 중 발목의 지지점 이동이 큽니다. 미끄러짐·발 들림·가림을 렌더에서 검수하세요.')
  const max=Math.max(0,move),extreme=standing?Math.max(...height):Math.min(...height)
  if(intent.holdSeconds&&max>threshold){
   let run=0,best=0
   for(const v of height){if(Math.abs(v-extreme)<=Math.max(1,max*.07)){run++;best=Math.max(best,run)}else run=0}
   const hold=Math.max(0,best-1)*clip.duration/(count-1)
   metrics.estimatedHoldSeconds=round(hold)
   if(hold+.12<intent.holdSeconds)warnings.push('요청한 '+intent.holdSeconds+'초에 비해 낮은/높은 자세의 정지 유지 시간이 짧습니다. 실제 렌더를 확인하세요.')
  }
  // We do not claim seat contact even when the projected lower pose passes.
 }else if(intent.kind==='wave'||intent.kind==='raise-arms'){
  const candidates=arm.map(c=>{
   const f=qaFrames(c)
   if(f.length!==count)return {chain:c,lift:0,above:0,turns:0,range:0,localMovement:0,observed:false}
   const length=Math.max(1,f[0].length),lift=f[0].relY-Math.min(...f.map(x=>x.relY))
   const localMovement=Math.max(range(unwrap(f.map(x=>x.u.localAngle))),range(unwrap(f.map(x=>x.m.localAngle))),range(unwrap(f.map(x=>x.e.localAngle))))
   // Only count reversals in a contiguous section of elevated hand posture;
   // a single raise/return outside that section is not a completed wave.
   let seg:ChainFrame[]=[],best=0
   const flush=()=>{
    if(seg.length<3){seg=[];return}
    best=Math.max(best,reversals(unwrap(seg.map(x=>x.handAngle)),7),reversals(unwrap(seg.map(x=>x.foreAngle)),8),reversals(unwrap(seg.map(x=>x.u.localAngle)),8))
    seg=[]
   }
   for(const x of f){if(x.relY<length*.35||x.relY<f[0].relY-length*.12)seg.push(x);else flush()}flush()
   const r=hypot(range(f.map(x=>x.relX)),range(f.map(x=>x.relY)))
   return {chain:c,lift,above:-Math.min(...f.map(x=>x.relY))/length,turns:best,range:r,localMovement,observed:true}
  })
  const valid=(v:typeof candidates[number])=>intent.kind==='wave'?v.turns>=2:(v.above>=.05&&v.lift>=2&&v.range>=2&&v.localMovement>=4)
  const want=intent.sideBasis==='screen'&&isLR(intent.side)?candidates.filter(v=>v.chain.side===intent.side):intent.side==='both'?candidates.filter(v=>isLR(v.chain.side)):candidates
  for(const side of ['left','right'] as const){
   const v=candidates.filter(a=>a.chain.side===side)
   if(v.length===1){metrics[side+'WaveReversals']=v[0].turns;metrics[side+'HandLiftPx']=round(v[0].lift)}
  }
  const selectedOk=intent.side==='both'?want.length===2&&want.some(v=>v.chain.side==='left')&&want.some(v=>v.chain.side==='right')&&want.every(valid):want.some(valid)
  if(!selectedOk)warnings.push(intent.kind==='wave'?'요청 팔이 올라가기만 하거나 두 방향 이상 흔들리는 실제 손목/전완 증거가 부족합니다.':'요청 팔이 어깨 위로 올라가는 실제 연결된 모션 증거가 부족합니다.')
  if(intent.sideBasis==='screen'&&isLR(intent.side)&&want.length===1&&!want.some(valid)&&candidates.some(v=>isLR(v.chain.side)&&v.chain.side!==intent.side&&valid(v)))blocking.push('요청한 화면 '+(intent.side==='left'?'왼쪽':'오른쪽')+' 팔이 아닌 반대 팔에서 주요 동작이 검출됐습니다.')
  // Scope hard failure to clear absence of any local arm articulation:
  // unlike world displacement, local rotation cannot be caused by torso sway.
  const complete=intent.sideBasis==='screen'&&isLR(intent.side)?want.length===1&&want[0].observed:want.length===2&&want.some(v=>v.chain.side==='left')&&want.some(v=>v.chain.side==='right')&&want.every(v=>v.observed)
  if(complete&&want.every(v=>v.localMovement<.3)&&intent.sideBasis!=='physical'&&!want.some(valid))blocking.push('팔 동작 요청이지만 확인된 대상 팔 관절에 실제 시간 변화가 없습니다.')
  if(intent.repetitions?.unit==='waves'&&intent.repetitions.count>1&&want.some(valid)){
   const turns=Math.max(...want.map(v=>v.turns))
   // Conservative lower bound only. Exact cycle count cannot be certified
   // from image-plane angular peaks and unspecified meanings of "wave".
   if(turns<intent.repetitions.count)warnings.push('요청 흔들기 횟수 대비 방향 전환이 적습니다. 반복 횟수는 실제 렌더로 확인하세요.')
  }
 }else if(intent.kind==='hair'||intent.kind==='idle'){
  let maxAngle=0,maxScale=0,maxShift=0
  for(const id of intent.focusBones){
   const v=poses.flatMap(p=>p.get(id)?[p.get(id)!]:[])
   maxAngle=Math.max(maxAngle,range(unwrap(v.map(x=>intent.kind==='hair'?x.localAngle:x.angle))))
   maxScale=Math.max(maxScale,range(v.map(x=>x.scaleY)),range(v.map(x=>x.scaleX)))
   maxShift=Math.max(maxShift,hypot(range(v.map(x=>x.x)),range(v.map(x=>x.y))))
  }
  metrics.maxRotationRangeDeg=round(maxAngle);metrics.maxScaleRange=round(maxScale);metrics.maxPositionRangePx=round(maxShift)
  if(intent.kind==='hair'?maxAngle<.8&&maxScale<.007:maxAngle<.5&&maxScale<.007&&maxShift<.8)warnings.push('요청 동작에 해당하는 의미 뼈대의 실제 시간 변화가 너무 작습니다.')
 }
 // Expose whether the animated candidate actually changed the analyzed
 // bones at any time; don't bless a plan just because its JSON has keys.
 const prior=sample(before,clipId,times,ids)
 let maxDelta=0
 if(prior.length===poses.length)for(let i=0;i<count;i++)for(const id of ids){
  const a=prior[i].get(id),b=poses[i].get(id)
  if(a&&b)maxDelta=Math.max(maxDelta,hypot(a.x-b.x,a.y-b.y),Math.abs(normalize(a.angle-b.angle)),100*Math.abs(a.scaleX-b.scaleX),100*Math.abs(a.scaleY-b.scaleY))
 }
 metrics.maxObservedChange=round(maxDelta)
 if(maxDelta<.05)warnings.push('대상 의미 뼈대에서 기존 클립과 유의미한 움직임 차이를 찾지 못했습니다.')
 return {status:warnings.length||blocking.length?'warn':'pass',warnings,blocking,metrics}
}

/** Known missing capability: fail before spending a planning call unless the
 * user explicitly permits an incomplete/partial motion proposal. Uncertain
 * physical side alone is a review advisory, not a guessed mapping. */
export function partialMotionReason(intent:MotionIntent):string|undefined{
 const bilateral=(kind:'arm'|'leg')=>intent.chains.filter(c=>c.kind===kind&&c.side==='left').length===1&&intent.chains.filter(c=>c.kind===kind&&c.side==='right').length===1
 if(['walk','sit','stand','squat'].includes(intent.kind)&&!bilateral('leg'))return '완전한 양쪽 허벅지→종아리→발 직계 체인 없음'
 if(intent.kind==='wave'||intent.kind==='raise-arms'){
  const arms=intent.chains.filter(c=>c.kind==='arm')
  if(intent.side==='both'&&!bilateral('arm'))return '완전한 양쪽 상완→전완→손 직계 체인 없음'
  if(intent.sideBasis==='screen'&&isLR(intent.side)&&arms.filter(c=>c.side===intent.side).length!==1)return '요청한 화면 쪽의 상완→전완→손 직계 체인 없음'
  if(!arms.length)return '완전한 상완→전완→손 직계 체인 없음'
 }
 if(intent.kind==='hair'&&!intent.focusBones.length)return '요청된 머리카락 역할/뼈대 없음'
}
