/** Closed, semantic motion compiler adapter. The external model chooses only
 * control names, timing, and normalized strengths. No native vertices, bones,
 * clip polygons, raster edits, or scripts are accepted from the model. */
import sharp from 'sharp'
import {z} from 'zod'
import type {OpenBoneDocument} from '@openbone/core'
import type {BoneRig} from '../../packages/schema.ts'
import type {FacialIntent,FacialPartEvidence} from '../../packages/facial-intent.ts'
import {deriveEyeControls,applyEyeControls,inspectEyeControls,type EyeControlInventory,type EyeControlRequest,type EyeAlphaGeometry} from '../../packages/eye-controls.ts'
import {listPuppetParts,compilePuppetControls,derivePuppetAlphaBounds,puppetControlSchema,type PuppetControlRequest,type PuppetAlphaBounds} from '../../packages/puppet-controls.ts'
import {validateRigDocument} from '../../packages/openbone-contract.ts'
import {compoundIdleRequest} from '../../packages/blink-request.ts'
import {Problem} from './storage.ts'
const id=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
export const eyeControlSchema=z.strictObject({group:id,keys:z.array(z.strictObject({time:z.number().finite().min(0).max(12),openness:z.number().finite().min(0).max(1)})).min(2).max(24)})
export const softControls={eyes:z.array(eyeControlSchema).max(4).default([]),puppet:z.array(puppetControlSchema).max(8).default([])}
export type SoftRequest={eyes:EyeControlRequest[];puppet:PuppetControlRequest[]}
export type SoftContext={eye?:EyeControlInventory;puppet:ReturnType<typeof listPuppetParts>;alphaBounds?:Readonly<Record<string,PuppetAlphaBounds>>;eyeExpected?:{kind:string;groups:string[];anyOne:boolean;side?:string;repetitions?:number;holdSeconds?:number};puppetExpected?:{parts:string[];motion:'sway'|'breath';region?:'left'|'right'|'root'|'mid'|'tip'|'all';independent?:boolean}[]}
export type SoftQA={eye?:ReturnType<typeof inspectEyeControls>;puppet?:ReturnType<typeof compilePuppetControls>['report']}
const continuousKinds=new Set(['blink','wink','close-eyes','sleep','sleepy'])
export function eyeGesture(intent:FacialIntent){return [intent.kind,intent.secondary].find(k=>k&&continuousKinds.has(k))}
function fail(s:string):never{throw new Problem('퍼펫/연속 눈꺼풀 · '+s+' · 기존 모션 유지')}
export async function softContext(rig:BoneRig,d:OpenBoneDocument,anatomy:FacialPartEvidence[],pngs:Map<string,Buffer>,face:FacialIntent,prompt:string,enableEye:boolean,enablePuppet:boolean):Promise<SoftContext>{
 const alphaBounds:Record<string,PuppetAlphaBounds>={}
 if(enablePuppet)for(const part of rig.parts.filter(p=>['hair','front_hair','back_hair','chest','torso','tail','cloth','sleeve','skirt'].includes(p.role))){const png=pngs.get(part.assetId);if(!png)continue
  const raw=await sharp(png,{limitInputPixels:12_000_000}).ensureAlpha().extractChannel('alpha').raw().toBuffer({resolveWithObject:true}),{width:w,height:h}=raw.info
  const bounds=derivePuppetAlphaBounds(raw.data,w,h);if(bounds)alphaBounds[part.id]=bounds
 }
 const puppet=enablePuppet?listPuppetParts(rig,d,alphaBounds):[],text=prompt.normalize('NFKC').toLowerCase()
 let eye:EyeControlInventory|undefined,eyeExpected:SoftContext['eyeExpected'],puppetExpected:SoftContext['puppetExpected']
 const gesture=eyeGesture(face)
 if(enableEye&&gesture){
  const sources:EyeAlphaGeometry[]=[]
  for(const p of anatomy.filter(p=>p.verified&&p.role==='eye'&&p.slot)){
   const slot=d.skeleton.slots.find(s=>s.id===p.slot),base=slot?.attachment?d.skeleton.skins[0]?.attachments[slot.id]?.[slot.attachment]:undefined
   if(!slot||!base||(base.type!=='region'&&base.type!=='mesh'))continue
   const img=d.images.find(i=>i.id===base.image),png=img?pngs.get(img.src):undefined;if(!img||!png)continue
   const a=await sharp(png,{limitInputPixels:12_000_000}).ensureAlpha().raw().toBuffer({resolveWithObject:true})
   if(a.info.width!==img.width||a.info.height!==img.height||a.info.channels!==4)fail('눈 원본 텍스처 크기 불일치')
   const alpha=new Uint8Array(img.width*img.height);for(let i=0;i<alpha.length;i++)alpha[i]=a.data[i*4+3]
   sources.push({slot:slot.id,width:img.width,height:img.height,alpha})
  }
  eye=deriveEyeControls(d,anatomy,sources)
  const groups=eye.groups,split=groups.filter(g=>g.side==='left'||g.side==='right')
  const bilateral=split.length===2&&split.some(g=>g.side==='left')&&split.some(g=>g.side==='right')
  const pair=groups.length===1&&groups[0].side==='both'
  if(gesture==='wink'){
   if(bilateral&&face.sideBasis!=='physical'){
    const chosen=face.sideBasis==='screen'&&face.side!=='unspecified'?split.filter(g=>g.side===face.side):split
    eyeExpected={kind:gesture,groups:chosen.map(g=>g.id),anyOne:face.side==='unspecified'||face.sideBasis!=='screen',side:face.side,repetitions:face.repetitions,holdSeconds:face.holdSeconds}
   }
  }else if(bilateral||pair)eyeExpected={kind:gesture,groups:groups.map(g=>g.id),anyOne:false,repetitions:face.repetitions,holdSeconds:face.holdSeconds}
 }
 // Recognise an explicit request for local deformation, but do not turn a
 // plain rigid motion into a forced shape edit. Model may still choose a valid
 // semantic puppet controller for ordinary hair/cloth/breathing prompts.
 const breath=/흉곽|가슴[가-힣\s]{0,12}(?:팽창|부풀|수축)|chest\s*(?:expand|breath|bulge)|breath\w*\s*(?:mesh|deform)|호흡[가-힣\s]{0,8}(?:메[쉬시]|변형)|팽창/.test(text)
 const compound=compoundIdleRequest(prompt)
 const sway=!!compound||/퍼펫|메[쉬시]|웨이브|국소\s*변형|좌우[가-힣\s]{0,10}(?:독립|따로)|puppet|mesh\s*(?:deform|wave)|\b(?:wave|wavy)\s+hair|independent.*(?:sway|hair)/.test(text)&&/머리|앞머리|뒷머리|꼬리|치마|옷|천|hair|bang|tail|cloth|skirt/.test(text)
 if(breath||sway){
  puppetExpected=[]
  const region=/화면\s*(?:기준\s*)?왼쪽|screen\s+left/.test(text)?'left':/화면\s*(?:기준\s*)?오른쪽|screen\s+right/.test(text)?'right':undefined
  if(breath)puppetExpected.push({parts:puppet.filter(p=>p.motions.includes('breath')).map(p=>p.part),motion:'breath'})
  if(sway){const roles=compound?['hair','front_hair','back_hair']:/앞머리|bangs|front\s+hair/.test(text)?['front_hair']:/뒷머리|back\s+hair/.test(text)?['back_hair']:/꼬리|tail/.test(text)?['tail']:/치마|옷|천|cloth|skirt/.test(text)&&!/머리|hair|bang/.test(text)?['cloth','skirt','sleeve']:['hair','front_hair','back_hair'];puppetExpected.push({parts:puppet.filter(p=>p.motions.includes('sway')&&roles.includes(p.role)).map(p=>p.part),motion:'sway',region,independent:/좌우[가-힣\s]{0,10}(?:독립|따로)|independent|각각/.test(text)})}
 }
 return {eye,puppet,alphaBounds,eyeExpected,puppetExpected}
}
export function softSummary(s:SoftContext){return {eyes:s.eye?.groups.map(g=>({id:g.id,side:g.side,driver:g.driver,slots:g.slots,closedVariant:g.closedVariant})),eyeExpected:s.eyeExpected,eyeWarnings:s.eye?.warnings,puppet:s.puppet,puppetExpected:s.puppetExpected}}
export function missingSoft(s:SoftContext,face:FacialIntent,enableEye:boolean){
 const missing:string[]=[]
 if(enableEye&&eyeGesture(face)&&!s.eyeExpected){const gesture=eyeGesture(face);missing.push(gesture==='wink'?'연속 윙크에는 분리된 화면 왼쪽·오른쪽 눈 세트와 실제 알파 영역이 필요합니다.':'연속 눈꺼풀에 필요한 눈 파츠/마스크 형상이 확인되지 않습니다. 기존 소재 교체 방식으로 전환하거나 파츠를 수정하세요.');if(s.eye?.warnings.length)missing.push(...s.eye.warnings.slice(0,4))}
 if(s.puppetExpected?.some(p=>!p.parts.length))missing.push('요청한 국소 변형을 적용할 검증된 파츠가 없습니다.')
 return missing
}
// Keep the legacy mouth/brow and non-continuous expression checks. Remove
// only eye requirements that have been independently validated geometrically.
export function legacyFaceIntent(face:FacialIntent,s:SoftContext):FacialIntent{
 if(!s.eyeExpected)return s.puppetExpected?.length?{...face,faceOnly:false}:face
 return {...face,faceOnly:s.puppetExpected?.length?false:face.faceOnly,requirements:face.requirements.filter(r=>!(r.role==='eye'&&(r.state==='closed'||r.state==='half-closed'))),missing:face.missing.filter(x=>!x.startsWith('eye closed')&&!x.startsWith('eye half-closed')&&!x.startsWith('eye 독립')&&!x.startsWith('윙크에는 화면')),warnings:face.warnings.filter(x=>!x.includes('병합 눈 구성 요소는 함께 닫을 수'))}
}
function eyeRuns(keys:EyeControlRequest['keys']){let runs=0,closed=false;for(const k of keys){if(k.openness<=.025){if(!closed)runs++;closed=true}else if(k.openness>.35)closed=false}return runs}
export function validateSoftRequests(s:SoftContext,req:SoftRequest,duration:number,face:FacialIntent,allowPartial:boolean){
 const ex=s.eyeExpected
 if(ex){
  if(!req.eyes.length)fail('연속 눈꺼풀 계획이 누락되었습니다. EyeOpen을 사용하세요.')
  const groups=new Set(req.eyes.map(r=>r.group));if(groups.size!==req.eyes.length||req.eyes.some(r=>!ex.groups.includes(r.group))||req.eyes.length>0&&(ex.anyOne?req.eyes.length!==1:groups.size!==ex.groups.length))fail('요청한 눈 좌우/그룹이 다르거나 중복되었습니다.')
  for(const r of req.eyes){const k=r.keys;if(k[0].time!==0||Math.abs(k.at(-1)!.time-duration)>1e-6||k.some((v,i)=>v.time>duration||i>0&&v.time<=k[i-1].time))fail('EyeOpen 키는 0초부터 클립 끝까지 증가해야 합니다.')
   const min=Math.min(...k.map(v=>v.openness)),max=Math.max(...k.map(v=>v.openness))
   if(ex.kind==='blink'||ex.kind==='wink'){if(k[0].openness<.98||k.at(-1)!.openness<.98||min>1e-6||max-min<.85||ex.repetitions&&eyeRuns(k)!==ex.repetitions)fail('깜빡임·윙크는 열린 눈에서 시작해 완전히 감았다가 요청 횟수만큼 다시 떠야 합니다.')}
   else if(ex.kind==='sleepy'){if(min<.15||min>.8)fail('졸린 눈은 완전히 닫지 말고 반쯤 감으세요.')}
   else if(min>1e-6)fail('감은 눈 상태에 도달해야 합니다.')
   if(ex.holdSeconds){let longest=0,start:number|undefined;for(const v of k){if(v.openness<=Math.max(.025,min+.04)){start??=v.time;longest=Math.max(longest,v.time-start)}else start=undefined}if(longest+.08<ex.holdSeconds)fail('요청한 눈 상태의 유지 시간이 부족합니다.')}
  }
  if(!ex.anyOne&&req.eyes.length>1&&req.eyes.some(r=>JSON.stringify(r.keys)!==JSON.stringify(req.eyes[0].keys)))fail('양쪽 눈 깜빡임은 같은 시간에 닫고 떠야 합니다.')
 }else if(req.eyes.length)fail('연속 눈꺼풀 대상 또는 의도 확인 불가')
 const expected=s.puppetExpected??[]
 if(expected.length){
  for(const p of expected){const selected=req.puppet.filter(v=>v.motion===p.motion&&p.parts.includes(v.part)&&(!p.region||v.region===p.region));if((!selected.length||selected.every(v=>v.strength<=0))&&(p.parts.length>0||!allowPartial))fail('요청한 메쉬 변형 제어가 누락되었습니다.')
   if(p.independent&&selected.length&&(!(selected.some(v=>v.region==='left')&&selected.some(v=>v.region==='right')||new Set(selected.map(v=>v.part)).size>=2)||new Set(selected.map(v=>Math.round(v.phase*100)+':'+v.cycles)).size<2))fail('좌우 독립 움직임을 요청했으므로 서로 다른 위상의 제어가 필요합니다.')
  }
  if(req.puppet.some(v=>!expected.some(p=>v.motion===p.motion&&p.parts.includes(v.part)&&(!p.region||v.region===p.region))))fail('요청한 국소 파츠/영역과 메쉬 계획이 다릅니다.')
 }
 for(const v of req.puppet){const target=s.puppet.find(x=>x.part===v.part);if(!target||!target.motions.includes(v.motion)||!target.regions.includes(v.region))fail('허용된 퍼펫 파츠·영역이 아닙니다.')}
 if(face.faceOnly&&face.kind!=='free'&&req.puppet.length&&!s.puppetExpected?.length)fail('표정만 요청했는데 몸/머리카락을 변형했습니다.')
}
export function compileSoft(rig:BoneRig,d:OpenBoneDocument,clipId:string,s:SoftContext,req:SoftRequest){
 let document=d;const qa:SoftQA={}
 if(req.puppet.length){const r=compilePuppetControls(rig,document,clipId,req.puppet,s.alphaBounds);document=r.document;qa.puppet=r.report;if(s.puppetExpected?.length&&r.report.maxDisplacement<=.05)fail('요청한 퍼펫 메쉬 움직임이 실제로 확인되지 않았습니다.')}
 if(req.eyes.length){if(!s.eye)fail('연속 눈꺼풀 준비가 없습니다.');document=applyEyeControls(document,clipId,s.eye!,req.eyes);qa.eye=inspectEyeControls(document,clipId,s.eye!,req.eyes);if(qa.eye.blocking.length)fail(qa.eye.blocking.join(' · '))}
 const checked=validateRigDocument(document,document.images.map(i=>i.src));if(JSON.stringify(checked).length>1_200_000)fail('기존 저장본의 OpenBone 문서 크기 한도를 넘습니다. 파츠/제어 수를 줄이세요.');return {document:checked,qa}
}
