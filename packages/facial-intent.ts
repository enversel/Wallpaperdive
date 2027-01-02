import {motionIntentText} from './motion-language.ts'
// Evidence-based facial-expression planning for 2-D STR rigs. A role, name,
// and separate asset can establish a usable switch, not the image's expression.
// Human/render review remains required. Do not create or guess missing art.
import type {OpenBoneDocument} from '@openbone/core'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {stripPreservedBlink} from './blink-request.ts'

export type FacialKind='blink'|'wink'|'smile'|'eye-smile'|'laugh'|'surprise'|'anger'|'sad'|'sleepy'|'sleep'|'close-eyes'|'yawn'|'frown'|'free'
export type FacialRole='eye'|'brow'|'mouth'
type FaceSide='left'|'right'|'unspecified'
type SideBasis='screen'|'physical'|'unspecified'
type State='closed'|'half-closed'|'wide'|'smile'|'laugh'|'open'|'angry'|'sad'|'frown'|'raised'
type Component='iris'|'white'|'lash'|'pupil'|'highlight'|'other'
type EyeGroup={slot:string;hide:string[];side:Feature['side']}
export const FACIAL_EXPRESSION_DICTIONARY=[
 {kind:'blink',ko:['깜빡임','눈 깜박','눈 감았다 뜨기'],en:['blink','blinking'],feature:'closed eye artwork'},
 {kind:'close-eyes',ko:['눈 감기','감은 눈','눈을 감다'],en:['close eyes','closed eyes'],feature:'closed eye artwork with an explicit hold and recovery'},
 {kind:'wink',ko:['윙크','한쪽 눈 감기'],en:['wink','winking'],feature:'independent screen-side whole eyes'},
 {kind:'smile',ko:['미소','빙긋','방긋','웃는 표정'],en:['smile','grin'],feature:'smile mouth alternate'},
 {kind:'eye-smile',ko:['눈웃음','눈웃음 표정'],en:['eye smile','smiling eyes'],feature:'smiling whole-eye alternate'},
 {kind:'laugh',ko:['깔깔','폭소','크게 웃기'],en:['laugh','giggle'],feature:'laugh mouth alternate'},
 {kind:'surprise',ko:['깜짝 놀람','놀란 표정','당황'],en:['surprise','shocked','astonished'],feature:'open mouth and wide-eye/raised-brow cues'},
 {kind:'anger',ko:['화난 표정','분노','성난 표정'],en:['anger','angry','mad'],feature:'angry brows or paired brow tilt'},
 {kind:'sad',ko:['슬픈 표정','울상','울먹임'],en:['sad','unhappy','tearful'],feature:'sad brows or paired brow tilt'},
 {kind:'sleepy',ko:['졸린 표정','반쯤 감긴 눈','나른한 눈'],en:['sleepy','drowsy','half-closed eyes'],feature:'half-closed eye artwork'},
 {kind:'sleep',ko:['잠든 표정','눈을 감고 잠들기'],en:['asleep','sleeping'],feature:'closed eye artwork'},
 {kind:'yawn',ko:['하품','입을 벌리고 하품'],en:['yawn','yawning'],feature:'open mouth artwork'},
 {kind:'frown',ko:['찌푸린 표정','눈살 찌푸리기'],en:['frown','scowl'],feature:'frown brows or paired brow tilt'}
] as const

export interface FacialPartEvidence{
 id:string;name:string;role:string;side?:string;bone?:string;slot?:string;verified?:boolean
 box?:{x:number;y:number;width:number;height:number}
}
interface Feature{
 part:string;slot:string;bone:string;role:FacialRole;side:'left'|'right'|'both'|'unknown';complete:boolean
 setup:string;variants:{name:string;state:State}[];component?:Component;declaredSplit?:boolean
}
interface Requirement{
 role:FacialRole;state:State;slots:string[];mode:'all'|'one';required:boolean;geometry?:'brow-tilt'|'brow-raise';groups?:EyeGroup[]
}
export interface FacialIntent{
 kind:FacialKind;secondary?:FacialKind;side:FaceSide;sideBasis:SideBasis;faceOnly:boolean
 repetitions?:number;holdSeconds?:number;duration:number
 features:Feature[];requirements:Requirement[];phases:{fraction:number;label:string}[]
 warnings:string[];missing:string[];guidance:string[]
}
export interface FacialIntentQA{
 status:'pass'|'warn'|'unavailable';warnings:string[];blocking:string[];metrics:Record<string,number>
 appearanceNote:string
}
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g,' ').trim()
const isFaceRole=(r:string):r is FacialRole=>r==='eye'||r==='brow'||r==='mouth'
const appearanceNote='등록된 별도 이미지의 실제 슬롯 교체와 수치만 확인합니다. 눈꺼풀 모양·감정·가림의 자연스러움은 렌더/사람 검수 대상입니다.'
const namedState=(name:string,role:FacialRole):State|undefined=>{
 const n=norm(name).replace(/^(?:left|right|l|r)\s+/,'').replace(/\s+(?:left|right|l|r)$/,'')
 // Exact aliases and role-specific names, not arbitrary substring or model description.
 const aliases:Record<State,string[]>={
  closed:['closed','closed eye','closed eyes','eye closed','eyes closed','blink closed','wink closed','sleep closed','눈 감음','감은 눈','눈 감기','closed lash','closed lashes','closed eyelash','closed eyelashes','lash closed','eyelash closed'],
  'half-closed':['half closed','half closed eye','eye half closed','half closed eyes','eyes half closed','sleepy','sleepy eye','eye sleepy','drowsy eye','졸린 눈','반쯤 감은 눈'],
  wide:['wide','wide eye','wide eyes','eye wide','eyes wide','surprised eyes','eye surprise','놀란 눈','크게 뜬 눈'],
  smile:['smile','eye smile','smile eye','smiling eye','smiling eyes','mouth smile','smile mouth','smiling mouth','happy mouth','mouth happy','웃는 입','미소 입','눈웃음'],
  laugh:['laugh','laugh mouth','mouth laugh','laughing mouth','open smile','mouth open smile','웃는 열린 입','웃음 입'],
  open:['open','open mouth','mouth open','surprised mouth','mouth surprise','surprise mouth','yawn mouth','mouth yawn','벌린 입','하품 입','열린 입'],
  angry:['angry','angry brow','brow angry','angry brows','brows angry','angry mouth','mouth angry','angry eye','eye angry','angry eyes','화난 눈썹','화난 입'],
  sad:['sad','sad brow','brow sad','sad brows','brows sad','sad mouth','mouth sad','슬픈 눈썹','슬픈 입'],
  raised:['raised','raised brow','raised brows','raised eyebrow','brow raised','brows raised','surprised brow','brow surprise','들린 눈썹','올린 눈썹'],
  frown:['frown','frown brow','brow frown','frowning brow','frown brows','mouth frown','frown mouth','frowning mouth','찡그린 눈썹','찡그린 입']
 }
 const allowed:Record<FacialRole,State[]>={eye:['closed','half-closed','wide','smile','angry'],brow:['angry','sad','frown','raised'],mouth:['open','smile','laugh','sad','angry','frown']}
 const explicitOther=role==='eye'?/\b(?:mouth|brow|brows|eyebrow)\b|입|눈썹/:role==='brow'?/\b(?:mouth|eye|eyes)\b|입|(?<!썹)눈(?!썹)/:/\b(?:eye|eyes|brow|brows|eyebrow)\b|눈/
 if(explicitOther.test(n))return
 return allowed[role].find(state=>aliases[state].includes(n))
}
function wholeFeature(name:string,role:FacialRole){
 const t=norm(name).replace(/\b(?:(?:part|layer)\s*\d+)\b/g,'').trim()
 if(role==='eye'){
  const component:Component|undefined=/(?:irides|iris|홍채)/.test(t)?'iris':/(?:sclera|eye\s*white|white\s*eye|흰자)/.test(t)?'white':/(?:eye\s*lash|eyelash|lashes|속눈썹)/.test(t)?'lash':/(?:pupil|동공)/.test(t)?'pupil':/(?:highlight|반사광)/.test(t)?'highlight':/(?:eye\s*lid|eyelid|눈꺼풀)/.test(t)?'other':undefined
  if(component){
   const left=/^(?:screen )?(?:left|l) | (?:left|l)$|^(?:화면\s*)?왼쪽?/.test(t),right=/^(?:screen )?(?:right|r) | (?:right|r)$|^(?:화면\s*)?오른쪽?/.test(t)
   return {complete:false,component,side:left&&!right?'left' as const:right&&!left?'right' as const:'unknown' as const}
  }
 }
 if(role==='mouth'&&/(?:teeth|tongue|upper\s*lip|lower\s*lip|입술\s*(?:위|아래)|윗입술|아랫입술|치아|혀)/.test(t))return {complete:false,side:'unknown' as const}
 if(role==='mouth')return {complete:/^(?:mouth|lips|mouth\s+lips|whole\s+mouth|입|입술|전체\s*입)$/.test(t),side:'unknown' as const}
 // A plural label is evidence only when it explicitly denotes a complete pair,
 // not an eye-white/iris/eyelash pair with centroid mislabeled left/right.
 const eye=role==='eye',nameToken=eye?'(?:eye|whole eye)':'(?:brow|eyebrow|whole brow)'
 const left=new RegExp('^(?:(?:screen )?(?:left|l) '+nameToken+'|'+nameToken+' (?:left|l))$').test(t)||(eye?/^(?:화면\s*)?왼(?:쪽\s*)?눈$/:/^(?:화면\s*)?왼(?:쪽\s*)?눈썹$/).test(t)
 const right=new RegExp('^(?:(?:screen )?(?:right|r) '+nameToken+'|'+nameToken+' (?:right|r))$').test(t)||(eye?/^(?:화면\s*)?오른(?:쪽\s*)?눈$/:/^(?:화면\s*)?오른(?:쪽\s*)?눈썹$/).test(t)
 const pair=(eye?/^(?:eyes|both eyes|eye pair|whole eyes|양쪽\s*눈|양눈|두\s*눈)$/:/^(?:brows|eyebrows|both brows|both eyebrows|brow pair|양쪽\s*눈썹|양눈썹|두\s*눈썹)$/).test(t)
 return {complete:left||right||pair,side:left?'left' as const:right?'right' as const:pair?'both' as const:'unknown' as const}
}
/** Shared naming evidence used before and after rigging. Names alone never
 * certify any pixel geometry or a completed eye group. */
export function eyePartMorphology(name:string){
 const m=wholeFeature(name,'eye')
 return {component:'component' in m?m.component:undefined,side:m.side,complete:m.complete}
}
/** Preparing a texture requires a verified independent lash, not a complete
 * eye group. Never infer a lash target from an eye, face or unnamed component. */
export function closedLashTargets(anatomy:readonly FacialPartEvidence[],d:OpenBoneDocument){
 return featuresOf(anatomy,d).filter(f=>f.role==='eye'&&f.component==='lash').map(f=>({
  slot:f.slot,setup:f.setup,existing:f.variants.find(v=>v.state==='closed')?.name
 }))
}
function featuresOf(anatomy:readonly FacialPartEvidence[],d:OpenBoneDocument):Feature[]{
 const known=anatomy.filter(p=>p.verified===true&&p.slot&&p.bone&&isFaceRole(p.role))
 const face=anatomy.filter(p=>p.verified===true&&p.role==='face'&&p.box).length===1?anatomy.find(p=>p.verified===true&&p.role==='face'&&p.box)!.box:undefined
 const out:Feature[]=[]
 for(const p of known){
  if(known.filter(a=>a.slot===p.slot||a.bone===p.bone).length!==1)continue
  const role=p.role as FacialRole,slot=d.skeleton.slots.find(s=>s.id===p.slot&&s.bone===p.bone),attachments=slot?d.skeleton.skins[0]?.attachments[slot.id]:undefined,base=slot?.attachment?attachments?.[slot.attachment]:undefined
  const src=base&&(base.type==='region'||base.type==='mesh')?d.images.find(i=>i.id===base.image)?.src:undefined
  if(!slot||!slot.attachment||!src||!attachments)continue
  const morphology=wholeFeature(p.name,role),component='component' in morphology?morphology.component:undefined;let side:Feature['side']=morphology.side,complete=morphology.complete
  if(side==='left'||side==='right'){
   // Both explicit complete-side label AND verified association, plus source
   // bounds compatible with the relevant half where face evidence exists.
   if(p.side!==side||!p.box||p.box.width<=0||p.box.height<=0){side='unknown';complete=false}
   else if(face){
    const mid=face.x+face.width/2,margin=face.width*.1
    if(side==='left'?p.box.x+p.box.width>mid+margin:p.box.x<mid-margin){side='unknown';complete=false}
   }
  }
  const variants:Feature['variants']=[] // deliberately populated only by actual alternate source
  for(const [name,a] of Object.entries(attachments)){
   if(name===slot.attachment||(a.type!=='region'&&a.type!=='mesh'))continue
   const image=d.images.find(i=>i.id===a.image),state=namedState(name,role)
   if(state&&image&&image.src!==src)variants.push({name,state})
  }
  out.push({part:p.id,slot:slot.id,bone:slot.bone,role,side,complete,setup:slot.attachment,variants,component,declaredSplit:morphology.side==='left'||morphology.side==='right'})
 }
 // Even without a face box two eyes cannot be independent with overlapping
 // source extents or reversed screen labels. Never infer from their centroid.
 for(const role of ['eye','brow'] as const){
  const l=out.filter(f=>f.role===role&&f.complete&&f.side==='left'),r=out.filter(f=>f.role===role&&f.complete&&f.side==='right')
  if(l.length===1&&r.length===1){
   const a=known.find(p=>p.id===l[0].part)?.box,b=known.find(p=>p.id===r[0].part)?.box
   if(!a||!b||a.x+a.width/2>=b.x+b.width/2||a.x+a.width-b.x>Math.min(a.width,b.width)*.1){l[0].complete=false;r[0].complete=false}
  }
 }
 return out
}
function pairOf(features:Feature[],role:'eye'|'brow'){
 const v=features.filter(f=>f.role===role),left=v.filter(f=>f.complete&&f.side==='left'),right=v.filter(f=>f.complete&&f.side==='right')
 // Additional eye components remain visible after switching whole-eye sprite;
 // cannot safely promise a clean closed eye with the current runtime subset.
 if(v.length===2&&left.length===1&&right.length===1)return [left[0],right[0]]
 return []
}
function pairOrMerged(features:Feature[],role:'eye'|'brow'){
 const pair=pairOf(features,role),v=features.filter(f=>f.role===role)
 if(pair.length)return pair
 if(v.length===1&&v[0].complete&&v[0].side==='both')return [v[0]]
 return []
}
function eyeGroups(features:Feature[],anatomy:readonly FacialPartEvidence[]){
 const eyes=features.filter(f=>f.role==='eye'),whole=pairOrMerged(features,'eye')
 if(whole.length)return whole.map(f=>({slot:f.slot,hide:[],side:f.side}))
 const group=(fs:Feature[],side:Feature['side']):EyeGroup|undefined=>{
  if(fs.length<3||fs.some(f=>!f.component||f.component==='other')||['iris','white','lash'].some(c=>fs.filter(f=>f.component===c).length!==1)||new Set(fs.map(f=>f.component)).size!==fs.length)return
  const lash=fs.find(f=>f.component==='lash')!
  return {slot:lash.slot,hide:fs.filter(f=>f!==lash).map(f=>f.slot),side}
 }
 const left=eyes.filter(f=>f.side==='left'),right=eyes.filter(f=>f.side==='right')
 if(left.length+right.length===eyes.length&&left.length&&right.length){
  const l=group(left,'left'),r=group(right,'right')
  const boxes=(g:Feature[])=>g.map(f=>anatomy.find(p=>p.id===f.part)?.box)
  const a=boxes(left),b=boxes(right)
  // All components must be screen separated, including padded-canvas bounds.
  if(l&&r&&a.every(x=>!!x)&&b.every(x=>!!x)&&Math.max(...a.map(x=>x!.x+x!.width))<=Math.min(...b.map(x=>x!.x))+Math.min(...a.map(x=>x!.width),...b.map(x=>x!.width))*.1)return [l,r]
 }
 // Unsplit explicitly named component set (Ake-style) can close all its
 // visible eye components together. No promise that either eye is independently
 // controllable, regardless of the plan's possibly wrong centroid-side label.
 if(eyes.every(f=>f.side==='unknown'&&!f.declaredSplit)){
  const merged=group(eyes,'both')
  if(merged)return [merged]
 }
 return []
}
const negated=/(?:\b(?:don't|don’t|do not|never|without|not)\b[^.!?\n]{0,28}\b(?:blink|wink|smile|grin|laugh|yawn|frown|cry|close\s+(?:the\s+)?eyes)\b|(?:눈[을이]?\s*깜[빡박]|윙크|웃|미소|하품|찌푸|감)[가-힣\s]{0,7}(?:지\s*(?:말|않)|금지|하지\s*말))/
function identify(text:string):FacialKind[]{
 if(negated.test(text))return []
 const kinds:FacialKind[]=[]
 const wink=/\b(?:wink|winks|winking)\b|윙크|한\s*쪽\s*눈[^.!?。]{0,8}(?:감|닫)|(?:왼(?:쪽\s*)?|오른(?:쪽\s*)?)눈[^.!?。]{0,8}(?:감|닫)/.test(text)
 if(wink)kinds.push('wink')
 else if(/\b(?:blink|blinks|blinking|blinked)\b|(?:눈[을이]?\s*)?깜[빡박](?:이|임|여|여줘|거리|거리며)?|눈[^.!?。]{0,9}감았다[^.!?。]{0,8}(?:뜨|떠)/.test(text))kinds.push('blink')
 if(/\b(?:yawn|yawns|yawning|yawned)\b|하품/.test(text))kinds.push('yawn')
 else if(/\b(?:sleepy|drowsy|half[- ]closed\s+eyes)\b|졸[린려]|졸음|나른한\s*(?:눈|표정)|반쯤\s*감긴\s*눈/.test(text))kinds.push('sleepy')
 else if(/\b(?:asleep|sleeping|fall\s+asleep)\b|잠들|잠든\s*(?:표정|눈)|눈[을이]?\s*감고\s*자/.test(text))kinds.push('sleep')
 else if(!kinds.some(k=>k==='blink'||k==='wink')&&/\b(?:close|closed)\s+(?:(?:the|both|your)\s+)?eyes?\b|눈[을이]?\s*(?:감기|감아|감고|감는|감은)|감은\s*눈/.test(text))kinds.push('close-eyes')
 if(/눈웃음|\b(?:eye\s+smile|smiling\s+eyes)\b/.test(text))kinds.push('eye-smile')
 else if(/\b(?:laugh|laughs|laughing|laughed|giggle|giggling)\b|깔깔|폭소|크게\s*웃|하하/.test(text))kinds.push('laugh')
 else if(/\b(?:smile|smiles|smiling|smiled|grin|grinning)\b|미소|빙긋|방긋|씨익|싱긋|웃(?:어|는|음|으며|기|고)/.test(text))kinds.push('smile')
 if(/\b(?:surprise|surprised|shocked|astonished|startled)\b|깜짝\s*놀|놀란|놀라|당황/.test(text))kinds.push('surprise')
 if(/\b(?:angry|anger|mad|furious)\b|화난|화내|분노|성난/.test(text))kinds.push('anger')
 else if(/\b(?:sad|sadness|unhappy|tearful|crying|cry)\b|슬픈|슬퍼|울상|울먹|울[어는]/.test(text))kinds.push('sad')
 else if(/\b(?:frown|frowning|scowl|scowling)\b|찌푸|찡그/.test(text))kinds.push('frown')
 if(kinds.length>2)return []
 // Only nonconflicting explicit eye gesture + mouth expression get two
 // templates. Other multi-emotion or sequential requests remain free-form.
 if(kinds.length===2){
  const eye=new Set(['blink','wink','eye-smile','sleepy','sleep','close-eyes']),mouth=new Set(['smile','laugh'])
  if(!(eye.has(kinds[0])&&mouth.has(kinds[1])||mouth.has(kinds[0])&&eye.has(kinds[1])))return []
  if(mouth.has(kinds[0]))kinds.reverse()
 }
 return kinds
}
function requestedSide(text:string,kind:FacialKind):{side:FaceSide;sideBasis:SideBasis}{
 if(kind!=='wink')return {side:'unspecified',sideBasis:'unspecified'}
 const l=/(?:화면|스크린|관찰자)\s*(?:상|기준(?:으로)?|에서)?\s*(?:의\s*)?왼(?:쪽\s*)?눈|\bscreen[ -]?left\s+eye\b|\bviewer(?:'s|’s)?\s+left\s+eye\b/.test(text)
 const r=/(?:화면|스크린|관찰자)\s*(?:상|기준(?:으로)?|에서)?\s*(?:의\s*)?오른(?:쪽\s*)?눈|\bscreen[ -]?right\s+eye\b|\bviewer(?:'s|’s)?\s+right\s+eye\b/.test(text)
 if(l&&r)return {side:'unspecified',sideBasis:'unspecified'}
 if(l||r)return {side:l?'left':'right',sideBasis:'screen'}
 const pl=/왼(?:쪽\s*)?눈|\bleft\s+eye\b/.test(text),pr=/오른(?:쪽\s*)?눈|\bright\s+eye\b/.test(text)
 return pl!==pr?{side:pl?'left':'right',sideBasis:'physical'}:{side:'unspecified',sideBasis:'unspecified'}
}
function repeats(text:string){
 const m=/(\d{1,2}|한|두|세|네|다섯|one|two|three|four|five)\s*(?:번|회|times?\b|blinks?\b|winks?\b)/.exec(text)??/\b(once|twice|thrice)\b/.exec(text)
 if(!m)return
 const map:Record<string,number>={한:1,두:2,세:3,네:4,다섯:5,one:1,two:2,three:3,four:4,five:5,once:1,twice:2,thrice:3}
 const n=map[m[1]]??Number(m[1]);return n>0&&n<=12?n:undefined
}
function hold(text:string){
 const m=/(\d{1,2}(?:\.\d+)?)\s*(?:초(?:간)?|seconds?|secs?)\s*(?:동안\s*)?(?:유지|정지|감고|hold)/.exec(text)??/\bhold\s+(?:for\s+)?(\d{1,2}(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/.exec(text)
 const n=m?Number(m[1]):0;return n>0&&n<=120?n:undefined
}
const canonicalName=(r:FacialRole,s:State)=>r+'_'+s.replaceAll('-','_')
const accepts=(expected:State,actual:State)=>expected===actual
export function deriveFacialIntent(prompt:string,duration:number,anatomy:readonly FacialPartEvidence[],document:OpenBoneDocument,hybrid:boolean,motionKind?:string):FacialIntent{
 const text=norm(motionIntentText(stripPreservedBlink(prompt))),kinds=identify(text),kind=kinds[0]??'free',secondary=kinds[1],sides=requestedSide(text,kind),warnings:string[]=[],missing:string[]=[],guidance:string[]=[]
 const features=featuresOf(anatomy,document),requirements:Requirement[]=[],allRoleVerified=(role:FacialRole)=>anatomy.filter(p=>p.role===role).length===features.filter(f=>f.role===role).length,eyes=allRoleVerified('eye')?pairOrMerged(features,'eye'):[],groups=allRoleVerified('eye')?eyeGroups(features,anatomy):[],split=groups.length===2&&groups.every(g=>g.side==='left'||g.side==='right')?groups:[],brows=allRoleVerified('brow')?pairOrMerged(features,'brow'):[],splitBrows=allRoleVerified('brow')?pairOf(features,'brow'):[]
 const mouth=allRoleVerified('mouth')&&features.filter(f=>f.role==='mouth').length===1?features.filter(f=>f.role==='mouth'&&f.complete):[]
 const faceOnly=(!motionKind||motionKind==='free'||motionKind==='idle')&&!/\b(?:walk|sit|stand|squat|wave|raise\s+arms|breath\w*|hair\s+sway|nod|tilt\s+head|turn\s+head|dance)\b|걷|걸어|앉|일어나|만세|손[을이]?\s*흔들|머리카락[가-힣\s]{0,8}흔들|고개[가-힣\s]{0,8}(?:돌|갸웃|기울|끄덕)|호흡|춤/.test(text)
 const repetition=['blink','wink'].includes(kind)?repeats(text):undefined,holdSeconds=kind==='free'?undefined:hold(text)
 const req=(role:FacialRole,state:State,fs:Feature[],required=true,mode:Requirement['mode']='all',geometry?:Requirement['geometry'],eyeGroup?:EyeGroup[])=>{
  requirements.push({role,state,slots:fs.map(f=>f.slot),mode,required,geometry,groups:eyeGroup})
  const ready=(f:Feature)=>f.variants.some(v=>accepts(state,v.state)),has=mode==='all'?fs.length>0&&fs.every(ready):fs.some(ready),canGeometry=geometry==='brow-raise'?fs.length>0:!!geometry&&fs.length===2
  // Hybrid permission is not a blank cheque: there must be a complete
  // matching slot, spare attachment capacity, and an actual approved swap.
  const canMake=(f:Feature)=>{const a=document.skeleton.skins[0]?.attachments[f.slot];return !!a&&Object.keys(a).length<5}
  const canGenerate=hybrid&&(mode==='all'?fs.length>0&&fs.every(f=>ready(f)||canMake(f)):fs.some(f=>ready(f)||canMake(f)))
  if(!fs.length||!has&&!canGenerate&&!canGeometry){
   const reason=!fs.length?role+' 독립 완성 파츠 없음/병합·구성 요소만 있음':role+' '+state+' 별도 텍스처 없음'+(hybrid?' (교체 슬롯 한도 초과)':' (ImageGen 혼합 제작 꺼짐)')
   if(required)missing.push(reason);else warnings.push('선택적 표정 요소 생략 · '+reason)
  }else if(!has&&canGenerate)guidance.push('If needed and only with user-approved hybrid, create canonical '+canonicalName(role,state)+' on exactly the required complete slot(s) and swap it visibly. No new full character/face or unrelated layers.')
  else if(has)guidance.push('Reuse existing named alternate(s) for '+role+' '+state+'; do not request a new ImageGen variant for a slot that already has the needed distinct texture.')
  else if(!has&&canGeometry)warnings.push('독립 눈썹의 작은 회전/위치 변화는 표정 연출의 기하학적 근사입니다. 감정의 실제 외형을 검수하세요.')
 }
 const groupRequirement=(gs:EyeGroup[],mode:Requirement['mode']='all')=>{
  req('eye','closed',gs.flatMap(g=>features.filter(f=>f.slot===g.slot)),true,mode,undefined,gs)
  if(gs.some(g=>g.hide.length))guidance.push('For each closed-eye group swap exactly the lash driver to its distinct closed-lash alternate (canonical new name closed_lash); at the same key time set listed iris/white/other component attachments to null. Reopen by restoring ALL setup attachments synchronously. Never ask ImageGen for transparent replacements or hide the lash driver itself.')
  if(gs.length===1&&gs[0].hide.length)warnings.push('병합 눈 구성 요소는 함께 닫을 수 있지만 좌우 각각의 독립성·형상은 확인되지 않습니다.')
 }
 for(const k of kinds){
  if(k==='blink'||k==='sleep'||k==='close-eyes'){groupRequirement(groups)}
  else if(k==='wink'){
   const selected=sides.sideBasis==='screen'&&sides.side!=='unspecified'?split.filter(e=>e.side===sides.side):split
   groupRequirement(selected,sides.sideBasis==='screen'&&sides.side!=='unspecified'?'all':'one')
   if(!split.length)missing.push('윙크에는 화면 좌·우가 각각 분리된 눈 또는 좌우 속눈썹·흰자·홍채 세트가 필요합니다. 양쪽 눈이 하나의 레이어에 병합되면 한쪽 눈만 조작할 수 없습니다.')
   if(sides.sideBasis==='physical')warnings.push('캐릭터의 물리적 좌우와 화면 좌우는 다릅니다. 캐릭터의 방향을 확인하거나 “화면 기준 왼쪽/오른쪽 눈”으로 지정하세요.')
  }else if(k==='sleepy'){req('eye','half-closed',eyes)}
  else if(k==='eye-smile'){req('eye','smile',eyes)}
  else if(k==='smile'){req('mouth','smile',mouth)}
  else if(k==='laugh'){req('mouth','laugh',mouth)}
  else if(k==='surprise'){req('mouth','open',mouth);req('eye','wide',eyes,false);req('brow','raised',brows,false,'all','brow-raise')}
  else if(k==='yawn'){req('mouth','open',mouth);req('eye','half-closed',eyes,false)}
  else if(k==='anger'||k==='sad'||k==='frown'){
   req('brow',k==='anger'?'angry':k==='sad'?'sad':'frown',brows,true,'all',splitBrows.length?'brow-tilt':undefined)
   req('mouth',k==='sad'?'sad':'frown',mouth,false)
  }
 }
 if(kind!=='free'){
  guidance.push('Use only verified complete feature slots in facialIntent.requirements; semantic alternate names are candidates, not visual proof. Use attachment swaps for eye closure and mouth shape changes. Eye scaleY shrink, whole-head motion, iris-only stretch, arbitrary slot swaps cannot count as a real closed eye or expression.')
  guidance.push('Keep identity, base texture, unrelated existing tracks and other clips. Restore initial setup attachment after a one-shot, close the loop in Idle/Hover. Face-only requests must not change head/torso/limbs, draw order, or IK.')
  if(kind==='wink')guidance.push('For explicit SCREEN side use exactly that eye; keep the opposite eye unchanged and open during the wink. No physical side guess. For unspecified side choose one split eye, not both.')
  if(kind==='blink')guidance.push('Close both eyes simultaneously (or the verified complete merged eye slot) then reopen. Each blink normally takes ~0.10–0.25s; include distinct closed and open keys. Never animate only irises/lashes.')
  if(['surprise','yawn','sleepy','sleep','close-eyes'].includes(kind))guidance.push('Use a stable named expression pose and clear timing/return; do not stretch entire face or hide parts by scaling to zero.')
  if(repetition)guidance.push('Requested '+repetition+' distinct eye gesture event(s); separate by a reopened interval.')
  if(holdSeconds)guidance.push('Requested '+holdSeconds+'s hold; retain the active state for a stable interval and recover if one-shot budget allows.')
 }
 const eyeGesture=kind==='blink'||kind==='wink',count=Math.min(6,repetition??1)
 const pairs:[number,string][]=eyeGesture?[[0,'open setup'],...Array.from({length:count},(_,i)=>{const center=(i+1)/(count+1),half=Math.min(.07,.085/Math.max(.1,duration),.18/(count+1));return [[Math.max(0,center-half),'close requested eye(s)'],[Math.min(1,center+half),'reopen']] as [number,string][]}).flat(),[1,'setup / rest']]:[[0,'setup'],[.18,'anticipation'],[.36,'expression reached'],[.72,'hold/settle'],[1,'restore setup']]
 return {kind,secondary,...sides,faceOnly,features,requirements,repetitions:repetition,holdSeconds,duration,phases:kind==='free'?[]:pairs.map(([fraction,label])=>({fraction,label})),warnings:[...new Set(warnings)],missing:[...new Set(missing)],guidance}
}
export function facialPreflightReason(intent:FacialIntent):string|undefined{return intent.missing.length?intent.missing.join(' · '):undefined}

type Placeholder={slot:string;name:string}
type FaceQAOptions={placeholderVariants?:readonly Placeholder[];approvedGenerated?:readonly Placeholder[];allowPartial?:boolean}
type FaceFrame={time:number;states:Map<string,string|null>;bones:Map<string,{x:number;y:number;rotation:number;scaleX:number;scaleY:number}>}
const channel=(t:{target:string;id:string;property:string})=>t.target+':'+t.id+':'+t.property
const wrap=(n:number)=>((n+180)%360+360)%360-180
const round=(n:number)=>Math.round(n*1000)/1000
function sample(d:OpenBoneDocument,clipId:string,times:readonly number[],features:readonly Feature[]){
 const clip=d.animations.find(a=>a.id===clipId);if(!clip)return []
 const inst=new OpenBoneInstance(d),ids=new Set(features.map(f=>f.slot)),bones=new Set(features.map(f=>f.bone))
 try{
  const frames:FaceFrame[]=[]
  for(const time of times){
   seekAnimation(inst.skeleton,clip,time)
   frames.push({time,states:new Map(inst.skeleton.slots.filter(s=>ids.has(s.data.id)).map(s=>[s.data.id,s.attachmentName??null])),bones:new Map(inst.skeleton.bones.filter(b=>bones.has(b.data.id)).map(b=>[b.data.id,{x:b.x,y:b.y,rotation:b.rotation,scaleX:b.scaleX,scaleY:b.scaleY}]))})
  }
  return frames
 }finally{inst.dispose()}
}
function runs(frames:FaceFrame[],active:boolean[]){
 let events=0,longest=0,start:number|undefined
 for(let i=0;i<frames.length;i++){
  if(active[i]&&start===undefined){start=frames[i].time;events++}
  if(start!==undefined&&(!active[i]||i===frames.length-1)){
   longest=Math.max(longest,frames[i].time-start);start=undefined
  }
 }
 return {events,longest}
}
function temporalSamples(d:OpenBoneDocument,clipId:string){
 const clip=d.animations.find(a=>a.id===clipId)
 if(!clip)return []
 const n=Math.min(361,Math.max(9,Math.ceil(clip.duration*30)+1)),uniform=Array.from({length:n},(_,i)=>i*clip.duration/(n-1))
 // Stepped swaps can be shorter than 1/30s. Include exact boundaries and just
 // inside the sections so native sampling cannot skip a short blink.
 const states=clip.timelines.filter(t=>t.target==='slot').flatMap(t=>t.keys.map(k=>k.time))
 const knots=[...new Set([0,...states,clip.duration])].sort((a,b)=>a-b)
 const mids=knots.slice(1).map((t,i)=>(t+knots[i])/2)
 return [...new Set([...uniform,...knots,...mids])].sort((a,b)=>a-b)
}
function actualState(d:OpenBoneDocument,feature:Feature,attachment:string|null,state:State,placeholder?:readonly Placeholder[]){
 if(!attachment||attachment===feature.setup)return false
 const semantic=namedState(attachment,feature.role)
 if(!semantic||!accepts(state,semantic))return false
 const atts=d.skeleton.skins[0]?.attachments[feature.slot],original=atts?.[feature.setup],a=atts?.[attachment]
 if(!original||!a||(original.type!=='region'&&original.type!=='mesh')||(a.type!=='region'&&a.type!=='mesh'))return false
 const image=d.images.find(i=>i.id===a.image),base=d.images.find(i=>i.id===original.image)
 return !!image&&!!base&&(image.src!==base.src||!!placeholder?.some(v=>v.slot===feature.slot&&v.name===attachment))
}
/** Evaluate actual native stepped attachment switches including null. A named
 * visual alternate is not active simply because it appears in a proposal. */
export function inspectFacialIntent(intent:FacialIntent,before:OpenBoneDocument,after:OpenBoneDocument,clipId:string,options:FaceQAOptions={}):FacialIntentQA{
 const warnings=[...intent.warnings],blocking:string[]=[],metrics:Record<string,number>={}
 if(intent.kind==='free')return {status:'unavailable',warnings,blocking,metrics,appearanceNote}
 const old=before.animations.find(a=>a.id===clipId),clip=after.animations.find(a=>a.id===clipId)
 if(!old||!clip)return {status:'unavailable',warnings,blocking,metrics,appearanceNote}
 const features=intent.features,by=new Map(features.map(f=>[f.slot,f]))
 const allowedSlots=new Set(intent.requirements.flatMap(r=>[...r.slots,...(r.groups??[]).flatMap(g=>g.hide)]))
 const allowedBones=new Set(features.filter(f=>allowedSlots.has(f.slot)).map(f=>f.bone))
 const oldTracks=new Map(old.timelines.map(t=>[channel(t),JSON.stringify(t)])),newTracks=new Map(clip.timelines.map(t=>[channel(t),JSON.stringify(t)]))
 const changed=[...new Set([...oldTracks.keys(),...newTracks.keys()])].filter(k=>oldTracks.get(k)!==newTracks.get(k))
 if(intent.faceOnly){
  const foreign=changed.filter(k=>{const [target,id]=k.split(':');return target==='slot'?!allowedSlots.has(id):target==='bone'?!allowedBones.has(id):true})
  if(foreign.length)blocking.push('표정만 요청했는데 관련 없는 머리/몸/파츠 또는 그리기 순서 타임라인이 바뀌었습니다.')
  // Reject unrelated variant generation even without a switch: the preflight
  // document includes generated-placeholder attachments before any ImageGen.
  const added=Object.entries(after.skeleton.skins[0].attachments).flatMap(([slot,atts])=>Object.keys(atts).filter(k=>!before.skeleton.skins[0].attachments[slot]?.[k]).map(name=>({slot,name})))
  if(added.some(a=>!options.approvedGenerated?.some(v=>v.slot===a.slot&&v.name===a.name)&&!intent.requirements.some(r=>r.slots.includes(a.slot)&&namedState(a.name,r.role)===r.state)))blocking.push('표정 요청과 무관하거나 의미가 확인되지 않은 신규 교체 이미지 계획이 포함됐습니다.')
 }
 for(const r of intent.requirements)for(const g of r.groups??[])if(g.hide.length&&options.placeholderVariants?.some(v=>g.hide.includes(v.slot)))blocking.push('눈 구성 요소는 닫힌 눈꺼풀만 교체하고 홍채·흰자는 null로 숨겨야 합니다. 투명 이미지 생성은 필요하지 않습니다.')
 if(options.placeholderVariants){
  for(const v of options.placeholderVariants){
   const f=by.get(v.slot),r=intent.requirements.find(r=>r.slots.includes(v.slot)&&f&&namedState(v.name,f.role)===r.state)
   if(!r||!f)continue // unrelated mixed-motion variants handled by existing validation
   if(f.variants.some(a=>accepts(r.state,a.state)))blocking.push('이미 저장된 '+r.role+' '+r.state+' 교체 이미지가 있으므로 추가 ImageGen 없이 재사용하세요.')
   if(options.placeholderVariants.filter(x=>x.slot===v.slot&&namedState(x.name,f.role)===r.state).length>1)blocking.push('같은 표정 슬롯 및 상태에 둘 이상의 새 후보를 생성하지 않습니다.')
   if(r.mode==='one'&&r.slots.some(s=>by.get(s)?.variants.some(a=>accepts(r.state,a.state)))&&intent.kind==='wink'&&intent.sideBasis==='unspecified')blocking.push('한쪽 윙크에 사용 가능한 저장된 닫힌 눈이 있습니다. 추가 생성 대신 그쪽 눈을 재사용하세요.')
  }
 }
 const times=temporalSamples(after,clipId),frames=sample(after,clipId,times,features),baseFrames=sample(before,clipId,times,features)
 if(!frames.length){warnings.push('실제 표정 프레임을 추출할 수 없습니다.');return {status:'warn',warnings,blocking,metrics,appearanceNote}}
 const setupBones=new Map(before.skeleton.bones.map(b=>[b.id,b]))
 const active=(r:Requirement,frame:FaceFrame,slot:string)=>{
  const f=by.get(slot)
  if(!f||!actualState(after,f,frame.states.get(slot)??null,r.state,options.placeholderVariants))return false
  const group=r.groups?.find(g=>g.slot===slot)
  if(group?.hide.some(h=>frame.states.get(h)!==null))return false
  const b=frame.bones.get(f.bone),base=setupBones.get(f.bone)
  // A named closed-eye asset squashed to near-zero is not evidence of the
  // requested visible expression. Parent scaling is outside this local check.
  if(b&&base&&(b.scaleX<base.scaleX*.5||b.scaleY<base.scaleY*.5||b.scaleX>base.scaleX*1.8||b.scaleY>base.scaleY*1.8))return false
  return true
 }
 const geom=(r:Requirement,frame:FaceFrame)=>{
  if(!r.geometry)return false
  if(r.geometry==='brow-raise')return r.slots.length>0&&r.slots.every(slot=>{
   const f=by.get(slot),b=f?frame.bones.get(f.bone):undefined,a=f?setupBones.get(f.bone):undefined
   return !!b&&!!a&&b.y-a.y>=Math.max(.7,Math.min(before.width,before.height)*.003)
  })
  const left=r.slots.map(s=>by.get(s)).find(f=>f?.side==='left'),right=r.slots.map(s=>by.get(s)).find(f=>f?.side==='right')
  if(!left||!right)return false
  const l=frame.bones.get(left.bone),rPose=frame.bones.get(right.bone),lb=setupBones.get(left.bone),rb=setupBones.get(right.bone)
  if(!l||!rPose||!lb||!rb)return false
  const dir=r.state==='sad'?-1:1
  // Native angles are y-up. Anger/frown lowers inner corners; sadness does
  // the opposite. This is a rough projected cue relative to rest, not an
  // inference of 3D facial muscle activation.
  return dir*wrap(l.rotation-lb.rotation)<=-3&&dir*wrap(rPose.rotation-rb.rotation)>=3
 }
 let completed=0,requiredCount=0
 for(const [index,r] of intent.requirements.entries()){
  if(r.required)requiredCount++
  if(!r.slots.length)continue
  const enabled=frames.map(frame=>{
   const activeSlots=r.slots.map(slot=>active(r,frame,slot))
   return (r.mode==='all'?activeSlots.every(Boolean):activeSlots.some(Boolean))||geom(r,frame)
  })
  const measured=runs(frames,enabled)
  metrics['state'+index+'Events']=measured.events;metrics['state'+index+'HoldSeconds']=round(measured.longest)
  const good=enabled.some(Boolean)
  // For explicit partially supported requests, stop pretending the missing
  // capability succeeded, but allow a human to inspect the partial candidate.
  if(!good){
   const message=r.role+' '+r.state+' 표정의 실제 등록 이미지·동기화된 구성 요소 또는 허용된 기하학적 변화가 없습니다.'
   if(r.required&&!(intent.missing.length&&options.allowPartial))blocking.push(message)
   else warnings.push(message)
  }else{
   if(r.required)completed++
   if(r.geometry&&frames.some(frame=>geom(r,frame))&&!frames.some(frame=>r.slots.every(slot=>active(r,frame,slot))))warnings.push('눈썹 움직임은 수치적 근사입니다. 표정 외형을 확인하세요.')
   if(r.required&&r.role==='eye'&&(intent.kind==='blink'||intent.kind==='wink')&&intent.repetitions&&measured.events!==intent.repetitions)blocking.push('요청한 눈 동작 '+intent.repetitions+'회와 실제 별도 교체 '+measured.events+'회가 일치하지 않습니다.')
   if(r.required&&r.role==='eye'&&(intent.kind==='blink'||intent.kind==='wink')&&!intent.holdSeconds&&measured.longest>.5)warnings.push('눈 동작의 닫힘 구간이 0.5초를 넘습니다. 짧은 자연스러운 눈깜빡임인지 검수하세요.')
   if(r.required&&intent.holdSeconds&&measured.longest+.06<intent.holdSeconds)warnings.push('요청한 '+intent.holdSeconds+'초에 비해 표정 유지 시간이 짧습니다.')
  }
  if(r.required&&r.role==='eye'&&(intent.kind==='blink'||intent.kind==='wink')&&good){
   // An eye gesture must visibly reopen to the original slot state. A permanently
   // closed clip is not a blink, even if it contains a named alternate.
   for(const g of r.groups??[]){const ids=[g.slot,...g.hide],first=frames[0],last=frames.at(-1)!
    if(ids.some(id=>first.states.get(id)!==by.get(id)?.setup||last.states.get(id)!==by.get(id)?.setup))blocking.push('깜빡임·윙크는 처음과 끝에 기존 열린 눈으로 돌아와야 합니다.')
   }
  }
  // Component closure must switch all visible eye parts at an identical
  // instant. Sampling actual native attachment states ensures mismatched
  // timelines cannot pass even if the generated lash texture is valid.
  for(const g of r.groups??[]){
   const f=by.get(g.slot)!
   if(g.hide.length&&frames.some(frame=>actualState(after,f,frame.states.get(g.slot)??null,r.state,options.placeholderVariants)&&g.hide.some(h=>frame.states.get(h)!==null)))blocking.push('닫힌 눈꺼풀과 홍채·흰자 숨김이 동시에 이루어지지 않았습니다.')
  }
 }
 if(intent.kind==='wink'){
  // Inspect actual opposite eye from full verified inventory, not merely
  // selected slots. An unspecified wink must have one eye closed at a time.
  const eyeDrivers=features.filter(f=>f.role==='eye'&&(f.side==='left'||f.side==='right')&&(f.complete||f.component==='lash'))
  const left=eyeDrivers.filter(f=>f.side==='left'),right=eyeDrivers.filter(f=>f.side==='right')
  if(left.length===1&&right.length===1){
   const closed=(f:Feature,frame:FaceFrame)=>actualState(after,f,frame.states.get(f.slot)??null,'closed',options.placeholderVariants)
   const l=frames.map(f=>closed(left[0],f)),r=frames.map(f=>closed(right[0],f))
   metrics.leftClosedFrames=l.filter(Boolean).length;metrics.rightClosedFrames=r.filter(Boolean).length
   if(l.some((v,i)=>v&&r[i]))blocking.push('윙크 구간에 두 눈이 동시에 닫혔습니다. 한쪽 눈만 닫으세요.')
   if(intent.sideBasis==='screen'&&intent.side!=='unspecified'){
    const wanted=intent.side==='left'?l:r,opposite=intent.side==='left'?r:l
    // Old opposite blink tracks still have to stay open during a wink; only
    // claim *wrong side* when the requested closure never occurs.
    if(!wanted.some(Boolean)&&opposite.some(Boolean))blocking.push('요청된 화면 '+(intent.side==='left'?'왼쪽':'오른쪽')+' 눈이 아니라 반대쪽 눈이 닫혔습니다.')
   }else if(l.some(Boolean)&&r.some(Boolean))warnings.push('두 눈이 서로 다른 시점에 닫혔습니다. 한 번의 같은쪽 윙크인지 검수하세요.')
  }
 }
 // A component group may be hidden only to accompany the closed alternate,
 // never as a standalone invisibility trick. Check return and initial state.
 for(const r of intent.requirements)if(r.required)for(const g of r.groups??[]){
  const changedGroup=[g.slot,...g.hide].some(slot=>changed.includes('slot:'+slot+':attachment'))
  if(changedGroup&&g.hide.some(h=>frames.some(frame=>frame.states.get(h)===null&&!actualState(after,by.get(g.slot)!,frame.states.get(g.slot)??null,r.state,options.placeholderVariants))))blocking.push('눈꺼풀 교체 없이 눈 구성 요소만 숨겨진 구간이 있습니다.')
 }
 const expressionSlots=[...allowedSlots],first=frames[0],last=frames.at(-1)!
 if(expressionSlots.some(s=>first.states.get(s)!==last.states.get(s)))warnings.push('시작과 끝의 표정 교체 상태가 서로 다릅니다. 반복/복귀 상태를 확인하세요.')
 if(intent.missing.length)warnings.push('기존 리그 표정 지원 일부 없음 · '+intent.missing.join(' · '))
 if(baseFrames.length===frames.length&&!frames.some((f,i)=>expressionSlots.some(s=>f.states.get(s)!==baseFrames[i].states.get(s))||features.filter(x=>allowedBones.has(x.bone)).some(x=>{
  const a=f.bones.get(x.bone),b=baseFrames[i].bones.get(x.bone);return !!a&&!!b&&(Math.abs(a.y-b.y)>.1||Math.abs(a.x-b.x)>.1||Math.abs(wrap(a.rotation-b.rotation))>.2)
 })))warnings.push('관련 표정 슬롯과 뼈대에서 기존 모션과 유의미한 차이를 찾지 못했습니다.')
 metrics.sampleCount=frames.length;metrics.requiredTargets=requiredCount;metrics.completedTargets=completed
 return {status:warnings.length||blocking.length?'warn':'pass',warnings:[...new Set(warnings)],blocking:[...new Set(blocking)],metrics,appearanceNote}
}
