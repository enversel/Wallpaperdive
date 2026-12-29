/** Bounded structured local rig diagnostics. All joins use unrelated random
 * trace IDs, stable only in this server run; never log user IDs, names,
 * asset hashes, prompts, responses, image bytes, or error strings. */
import {createHash,randomUUID} from 'node:crypto'
import {logEvent,newDiagnosticTrace,type LogDetails,type LogPhase} from './diagnostics.ts'
import type {OpenBoneDocument} from '@openbone/core'
import type {BoneRig,Project} from '../../packages/schema.ts'
import type {SemanticPlan} from '../../packages/decomposition.ts'
import type {DecompositionView} from './decomposition.ts'
import type {buildRigEvidence} from './rig-evidence.ts'
import {deriveMotionConstraints,type MotionConstraints} from '../../packages/motion-anatomy.ts'
import {motionAnatomy} from '../../packages/motion-plan.ts'
import type {MotionIntent} from '../../packages/motion-intent.ts'
import type {RigEditProposal} from './rig-edit.ts'
import type {MotionQA} from './motion-review.ts'
import type {RigManifest} from './openbone.ts'
import {z} from 'zod'
import {uid} from '../../packages/schema.ts'
import {Problem} from './storage.ts'
import {validateRigDocument} from '../../packages/openbone-contract.ts'

const draftTraces=new Map<string,string>(),docTraces=new Map<string,string>()
function remember(map:Map<string,string>,key:string,trace:string=newDiagnosticTrace()){
 if(map.size>=128&&!map.has(key))map.delete(map.keys().next().value!)
 map.set(key,trace);return trace
}
export function traceRigDraft(job:string){return draftTraces.get(job)??remember(draftTraces,job)}
// Stable across texture/remap and animation edits, private in-memory key only.
const topology=(d:OpenBoneDocument)=>createHash('sha256').update(JSON.stringify(d.skeleton.bones.map(b=>[b.id,b.parent]))).digest('hex')
export function traceRigDocument(d:OpenBoneDocument,fromDraft?:string){const key=topology(d);return fromDraft?remember(docTraces,key,fromDraft):docTraces.get(key)??remember(docTraces,key)}
const num=(n:number)=>n>=0?n:undefined
const count=(v:boolean)=>v?1:0
const indexOf=(a:readonly {id:string}[],id:string|null|undefined)=>id==null?undefined:num(a.findIndex(x=>x.id===id))
const T=(rigTrace:string,motionTrace?:string)=>({rigTrace,...(motionTrace?{motionTrace}:{})})
export function logRigSource(draft:DecompositionView,ms:number,bytes:number){
 const rigTrace=traceRigDraft(draft.job)
 logEvent('rig-source',{rigTrace,outcome:'ok',stats:{parts:draft.parts.length,sourceWidth:draft.source.width,sourceHeight:draft.source.height,inputBytes:bytes,elapsedMs:ms}})
}
type Evidence=Awaited<ReturnType<typeof buildRigEvidence>>['metadata']
export function logRigEvidence(rigTrace:string,plan:SemanticPlan,e:Evidence,attachments:number,ms:number){
 logEvent('rig-evidence',{rigTrace,outcome:'ok',stats:{parts:e.layers.length,attachments,sourceWidth:e.sourceWidth,sourceHeight:e.sourceHeight,depthLayers:e.layers.filter(v=>v.depthPixels>0).length,depthPixels:e.layers.reduce((n,l)=>n+l.depthPixels,0),relationCount:e.relations.length,elapsedMs:ms}})
 for(const l of e.layers){
  const partIndex=indexOf(plan.parts,l.id),p=partIndex===undefined?undefined:plan.parts[partIndex]
  logEvent('rig-evidence-part',{rigTrace,partRole:p?.role,side:p?.side,outcome:l.missingHiddenPixels?'warning':'ok',stats:{partIndex,boxX:l.sourceBox.x,boxY:l.sourceBox.y,width:l.sourceBox.width,height:l.sourceBox.height,visiblePixels:l.visiblePixels,repairPixels:l.hiddenPixels,missingHiddenPixels:l.missingHiddenPixels,depthPixels:l.depthPixels,meanDepth:l.meanDepth??undefined}})
 }
 // The overlap graph can be quadratic; keep the strongest 32 relations only.
 for(const r of e.relations.slice().sort((a,b)=>b.boundaryContacts+b.overlapPixels-a.boundaryContacts-a.overlapPixels).slice(0,32)){
  const p=indexOf(plan.parts,r.front),q=indexOf(plan.parts,r.back)
  logEvent('rig-evidence-contact',{rigTrace,outcome:'ok',stats:{partIndex:p,otherPartIndex:q,overlapPixels:r.overlapPixels,boundaryContacts:r.boundaryContacts,contactX:r.contactCenter?.[0],contactY:r.contactCenter?.[1]}})
 }
}
export function logRigJointPlan(rigTrace:string,plan:SemanticPlan,stage:'proposal'|'accepted',before?:SemanticPlan,ms=0){
 const phase=stage==='proposal'?'rig-joint-proposal':'rig-joint-accepted',partPhase=stage==='proposal'?'rig-joint-proposal-part':'rig-joint-accepted-part'
 logEvent(phase,{rigTrace,outcome:'ok',stats:{parts:plan.parts.length,rootParts:plan.parts.filter(p=>!p.parentId).length,jointProvided:plan.parts.filter(p=>!!p.joint).length,elapsedMs:ms}})
 const previous=new Map(before?.parts.map(p=>[p.id,p])??[])
 for(const [partIndex,p] of plan.parts.entries()){
  const old=previous.get(p.id)
  logEvent(partPhase,{rigTrace,partRole:p.role,side:p.side,outcome:'ok',stats:{partIndex,parentPartIndex:indexOf(plan.parts,p.parentId),pivotX:p.pivot[0],pivotY:p.pivot[1],jointX:p.joint?.[0],jointY:p.joint?.[1],jointProvided:count(!!p.joint),parentChanged:old?count(old.parentId!==p.parentId):undefined,roleChanged:old?count(old.role!==p.role):undefined,sideChanged:old?count(old.side!==p.side):undefined}})
 }
}
export function logRigBuilt(rigTrace:string,rig:BoneRig,d:OpenBoneDocument,stats:{bones:number;slots:number;vertices:number;triangles:number;weightedMeshes:number},warnings:number,elapsedMs:number,meshAudit:RigManifest['meshAudit']=[],recheck=false){
 traceRigDocument(d,rigTrace)
 const c=deriveMotionConstraints(rig,d),anatomy=new Map(motionAnatomy(d).map(b=>[b.id,b])),known=new Map(c.bones.map(b=>[b.part,b]))
 const auditBy=new Map(meshAudit.map(v=>[v.part,v])),planBy=new Map(rig.plan?.parts.map(p=>[p.id,p])??[]),profilesByBone=new Map(c.bones.map(v=>[v.bone,v]))
 const expectedRole=(r:string)=>r==='forearm'?'upper_arm':r==='hand'?'forearm':r==='shin'?'thigh':r==='foot'||r==='boot'?'shin':r==='thigh'?'hips':r==='upper_arm'?'torso':undefined
 logEvent(recheck?'rig-recheck':'rig-native-build',{rigTrace,outcome:warnings?'warning':'ok',stats:{...stats,parts:rig.parts.length,clipCount:d.animations.length,textureScale:rig.textureScale??1,warnings,elapsedMs}})
 for(const [partIndex,p] of rig.parts.entries()){
  const slot=d.skeleton.slots.find(s=>s.id==='slot_part_'+partIndex),base=slot?d.skeleton.skins[0].attachments[slot.id]?.['part_'+partIndex]:undefined
  const bone=slot?d.skeleton.bones.find(b=>b.id===slot.bone):undefined,world=bone?anatomy.get(bone.id):undefined,profile=known.get(p.id),plan=planBy.get(p.id)
  const expected=expectedRole(p.role),actualParent=bone?.parent?profilesByBone.get(bone.parent):undefined
  const candidates=expected?c.bones.filter(v=>(v.role===expected||p.role==='upper_arm'&&v.role==='chest'||p.role==='thigh'&&v.role==='torso')&&(v.side==='unknown'||!profile||profile.side==='unknown'||v.side===profile.side)):[],expectedBone=candidates.length===1?candidates[0].bone:undefined
  const mismatch=!!profile&&!!expectedBone&&bone?.parent!==expectedBone,audit=auditBy.get(p.id)
  logEvent('rig-part-binding',{rigTrace,partRole:p.role,side:profile?.side??plan?.side,expectedParentRole:expected,actualParentRole:actualParent?.role,meshKind:base?.type==='mesh'?'mesh':base?.type==='region'?'region':'none',meshMode:audit?.mode,outcome:profile&&!mismatch&&!audit?.reason?'ok':'warning',reason:!profile?'rig-binding-mismatch':mismatch?'invalid-hierarchy':audit?.reason,stats:{alphaPixels:audit?.alphaPixels,partIndex,parentPartIndex:indexOf(rig.parts,plan?.parentId),expectedParentBoneIndex:indexOf(d.skeleton.bones,expectedBone),slotIndex:indexOf(d.skeleton.slots,slot?.id),boneIndex:indexOf(d.skeleton.bones,bone?.id),parentBoneIndex:indexOf(d.skeleton.bones,bone?.parent),boxX:p.box.x,boxY:p.box.y,width:p.box.width,height:p.box.height,boneX:world?.artboard[0],boneY:world?.artboard[1],boneRotation:bone?.rotation,boneLength:bone?.length,meshVertices:base?.type==='mesh'?base.vertices.length/2:base?.type==='region'?4:undefined,triangles:base?.type==='mesh'?base.triangles.length/3:base?.type==='region'?2:undefined,weightedMeshes:base?.type==='mesh'?count(!!base.weights?.length):0}})
 }
 const armChains=c.chains.filter(x=>x.kind==='arm').length,legChains=c.chains.filter(x=>x.kind==='leg').length,ambiguousChains=c.chains.filter(x=>x.bend==='ambiguous').length
 const summary={armChains,legChains,ambiguousChains,boundParts:c.bones.length,unboundParts:rig.parts.length-c.bones.length}
 logEvent('rig-chain-audit',{rigTrace,outcome:c.warnings.length||armChains<2||legChains<2?'warning':'ok',stats:{...summary,chainCount:c.chains.length,warnings:c.warnings.length}})
 for(const x of c.chains)logEvent('rig-chain',{rigTrace,limbKind:x.kind,side:x.side,bend:x.bend,outcome:x.bend==='ambiguous'?'warning':'ok',stats:{upperBoneIndex:indexOf(d.skeleton.bones,x.upper),middleBoneIndex:indexOf(d.skeleton.bones,x.middle),endBoneIndex:indexOf(d.skeleton.bones,x.end),restFlexion:x.restFlexion,maxFlexion:x.maxFlexion,extensionTolerance:x.extensionTolerance,maxUpperDelta:x.maxUpperDelta,maxEndDelta:x.maxEndDelta}})
 // Distinguish role absence, missing direct parent and unknown side without
 // exposing arbitrary part IDs. Each screen side gets its own testable counts.
 for(const kind of ['arm','leg'] as const)for(const side of ['left','right','unknown'] as const){
  const roles=kind==='arm'?['upper_arm','forearm','hand']:['thigh','shin','foot','boot']
  const parts=c.bones.filter(b=>b.side===side&&roles.includes(b.role)),chains=c.chains.filter(x=>x.kind===kind&&x.side===side)
  if(chains.length!==1&&(side!=='unknown'||parts.length))logEvent('rig-chain-incomplete',{rigTrace,limbKind:kind,side,outcome:'warning',reason:'rig-missing-chain',stats:{chainCount:chains.length,upperParts:parts.filter(b=>b.role===roles[0]).length,middleParts:parts.filter(b=>b.role===roles[1]).length,endParts:parts.filter(b=>roles.slice(2).includes(b.role)).length}})
 }
 return summary
}
/** Read-only audit for an already registered rig, including legacy saves.
 * No re-rig, no model call, no image load or project mutation. */
export function diagnoseSavedRig(p:Project,input:unknown){
 const q=z.strictObject({id:uid,revision:z.int().nonnegative(),layer:uid}).parse(input)
 if(q.id!==p.id||q.revision!==p.revision)throw new Problem('프로젝트가 변경되었습니다.')
 const rig=p.layers.find(l=>l.id===q.layer)?.boneRig
 if(!rig)throw new Problem('OpenBone 리그를 선택하세요.')
 const started=performance.now(),d=validateRigDocument(rig.document,rig.assetIds),c=deriveMotionConstraints(rig,d)
 const stats={bones:d.skeleton.bones.length,slots:d.skeleton.slots.length,vertices:0,triangles:0,weightedMeshes:0}
 for(const atts of Object.values(d.skeleton.skins[0].attachments))for(const a of Object.values(atts))if(a.type==='mesh'){stats.vertices+=a.vertices.length/2;stats.triangles+=a.triangles.length/3;if(a.weights?.length)stats.weightedMeshes++}
 const summary=logRigBuilt(traceRigDocument(d),rig,d,stats,c.warnings.length,performance.now()-started,[],true)
 return {...summary,warnings:c.warnings.slice(0,24),parts:rig.parts.length}
}
export function startMotionLog(d:OpenBoneDocument,intent:MotionIntent,constraints:MotionConstraints,allowPartial:boolean,clipId?:string){
 const clip=d.animations.find(a=>a.id===clipId),clipKind=clip?['Idle','Hover','React','Recover'].includes(clip.name)?clip.name:'custom':'setup'
 const rigTrace=traceRigDocument(d),motionTrace=newDiagnosticTrace()
 logEvent('motion-intent',{...T(rigTrace,motionTrace),outcome:intent.warnings.length?'warning':'ok',motionKind:intent.kind,side:intent.side,sideBasis:intent.sideBasis,clipKind,stats:{clipIndex:indexOf(d.animations,clipId),durationMs:intent.duration*1000,requestedRepetitions:intent.repetitions?.count,holdSeconds:intent.holdSeconds,phaseCount:intent.phases.length,armChains:constraints.chains.filter(c=>c.kind==='arm').length,legChains:constraints.chains.filter(c=>c.kind==='leg').length,partialAllowed:count(allowPartial),warnings:intent.warnings.length}})
 return {rigTrace,motionTrace}
}
export type MotionLogTrace=ReturnType<typeof startMotionLog>
export function logMotionPlan(trace:MotionLogTrace,d:OpenBoneDocument,proposal:RigEditProposal,elapsedMs:number){
 logEvent('motion-planner',{...trace,outcome:'ok',stats:{elapsedMs,trackCount:proposal.ops.length,chainCount:proposal.ik.length,phaseCount:proposal.phases.length,parts:proposal.variants.length}})
 for(const op of proposal.ops){
  const keys=op.op==='setKeys'?op.keys:[{time:0,value:op.value}]
  logEvent('motion-plan-track',{...trace,channel:op.property,outcome:'ok',stats:{boneIndex:indexOf(d.skeleton.bones,op.bone),keyCount:keys.length,startSec:keys[0].time,endSec:keys.at(-1)?.time,minValue:Math.min(...keys.map(k=>k.value)),maxValue:Math.max(...keys.map(k=>k.value))}})
 }
 for(const c of proposal.ik)for(const [targetIndex,v] of c.targets.entries())logEvent('motion-plan-ik-target',{...trace,bend:c.bend,outcome:'ok',stats:{upperBoneIndex:indexOf(d.skeleton.bones,c.upper),middleBoneIndex:indexOf(d.skeleton.bones,c.middle),endBoneIndex:indexOf(d.skeleton.bones,c.end),targetIndex,targetCount:c.targets.length,timeSec:v.time,targetX:v.x,targetY:v.y,targetAngle:v.angle??undefined,planted:count(v.planted)}})
}
export function logMotionQA(trace:MotionLogTrace,d:OpenBoneDocument,qa:MotionQA,constraints:MotionConstraints,elapsedMs:number){
 for(const v of qa.ik){
  const c=constraints.chains.find(x=>x.end===v.end),targetError=v.maxError>Math.max(2,Math.max(d.width,d.height)*.002)
  logEvent('motion-ik-chain',{...trace,side:c?.side,limbKind:c?.kind,bend:c?.bend,outcome:v.clamped||v.maxPlantError>1||v.maxPlantAngleError>1||v.anatomyWarning||targetError?'warning':'ok',reason:v.maxPlantError>1||v.maxPlantAngleError>1?'motion-contact-error':targetError?'motion-target-error':undefined,stats:{endBoneIndex:indexOf(d.skeleton.bones,v.end),samples:v.samples,clamped:v.clamped,anatomicalClamped:v.anatomicalClamped,maxErrorPx:v.maxError,maxPlantErrorPx:v.maxPlantError,maxPlantAngleErrorDeg:v.maxPlantAngleError}})
 }
 if(qa.intent)logEvent('motion-intent-qa',{...trace,outcome:qa.intent.blocking.length?'warning':qa.intent.warnings.length||qa.intent.status==='unavailable'?'warning':'ok',reason:qa.intent.blocking.length?'motion-intent-mismatch':qa.intent.status==='unavailable'?'motion-intent-unavailable':undefined,stats:{...qa.intent.metrics,warnings:qa.intent.warnings.length,blocked:qa.intent.blocking.length}})
 const joint=(name:string)=>({'어깨':'shoulder','팔꿈치':'elbow','손목':'wrist','골반':'hip','무릎':'knee','발목':'ankle'} as Record<string,string>)[name]
 if(qa.jointCoverage){const v=qa.jointCoverage;logEvent('motion-seam-coverage',{...trace,outcome:!v.reason&&v.checked<v.total?'warning':v.reason==='motion-seam-no-chain'?'warning':'ok',reason:v.reason,stats:{seamsTotal:v.total,seamsEligible:v.eligible,seamsChecked:v.checked,seamsSkipped:v.total-v.checked}})
  for(const skip of v.skips)logEvent('motion-seam-skipped',{...trace,side:skip.side,limbKind:skip.kind,joint:joint(skip.joint),outcome:'warning',reason:skip.reason,stats:{restGap:skip.restGap}})
 }
 for(const v of qa.jointSeams??[])logEvent('motion-joint-seam',{...trace,side:v.side,limbKind:v.kind,joint:joint(v.joint),outcome:v.warning?'warning':'ok',reason:v.warning?'motion-joint-seam':undefined,stats:{restGap:v.restGap,maxGap:v.maxGap,timeSec:v.time,samples:v.samples,seamSamplesMissing:v.missingSamples}})
 for(const v of qa.meshFolds??[])logEvent('motion-mesh-fold',{...trace,outcome:'warning',reason:'motion-mesh-fold',stats:{slotIndex:indexOf(d.skeleton.slots,v.slot),timeSec:v.time,foldTriangles:v.flips}})
 logEvent('motion-review',{...trace,outcome:qa.warnings.length||qa.intent?.blocking.length?'warning':'ok',stats:{frameCount:qa.times.length,maxChange:qa.maxChange,seam:qa.seam,warnings:qa.warnings.length,blocked:qa.intent?.blocking.length,jointSeams:qa.jointSeams?.length,meshFolds:qa.meshFolds?.length,elapsedMs}})
}
type Decision={project:string;trace:MotionLogTrace;expires:number;blocked:boolean}
const decisions=new Map<string,Decision>()
export function stageMotionDiagnostic(p:Project,trace:MotionLogTrace,blocked:boolean){
 const token=randomUUID();if(decisions.size>=128)decisions.delete(decisions.keys().next().value!)
 decisions.set(token,{project:p.id,trace,expires:Date.now()+30*60_000,blocked})
 return token
}
export function decideMotionDiagnostic(p:Project,input:unknown){
 const q=z.strictObject({id:uid,token:uid,accept:z.boolean()}).parse(input),d=decisions.get(q.token)
 if(!d||d.project!==p.id||d.expires<Date.now()||q.id!==p.id)throw new Problem('모션 진단 만료')
 if(q.accept&&d.blocked)throw new Problem('승인 제한 모션')
 decisions.delete(q.token);logEvent('motion-decision',{...d.trace,outcome:q.accept?'ok':'rejected'})
 return {ok:true}
}
// Restrict error diagnostics to closed, non-content-bearing categories.
export function logMotionFailure(phase:LogPhase,trace:MotionLogTrace,error:unknown,reason:LogDetails['reason'],ms:number){
 // Parse only known internal diagnostic categories and bounded numbers. No
 // original message, IDs, names or provider output enter the record.
 let side:LogDetails['side'],joint:LogDetails['joint'],timeSec:number|undefined,violation:number|undefined
 if(reason==='motion-constraint'&&error instanceof Error){
  const m=error.message
  if(/굽힘 방향/.test(m))reason='motion-bend-reversal'
  else if(/굽힘\/과신전/.test(m))reason='motion-hinge-limit'
  else if(/직계|관절 간격|연결 길이/.test(m))reason='motion-chain-invalid'
  else if(/이동\/스케일 변경/.test(m))reason='motion-limb-transform'
  else if(/회전 범위 초과|말단 각도/.test(m))reason='motion-joint-turn-limit'
  else if(/중복 IK/.test(m))reason='motion-duplicate-chain'
  else if(/0초부터 클립 끝/.test(m))reason='motion-target-time'
  else if(/접지 중/.test(m))reason='motion-target-contact'
  if(/left 팔꿈치|left 무릎/.test(m))side='left'
  else if(/right 팔꿈치|right 무릎/.test(m))side='right'
  if(m.includes('팔꿈치'))joint='elbow';else if(m.includes('무릎'))joint='knee'
  const numbers=/\((\d+(?:\.\d+)?)s, 위반 (\d+(?:\.\d+)?);/.exec(m)
  if(numbers){timeSec=Number(numbers[1]);violation=Number(numbers[2])}
 }
 logEvent(phase,{...trace,outcome:'error',reason,error,side,joint,stats:{elapsedMs:ms,timeSec,violation}})
}
