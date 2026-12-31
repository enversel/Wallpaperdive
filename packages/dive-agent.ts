import { z } from 'zod'
import { category, hash, uid, layer, pose, effects } from './schema'

// No selectors, arbitrary scripts, file paths, shell commands, or tool calls
// are accepted from the model. The editor provides a closed typed adapter.
const title=z.string().trim().min(1).max(80)
const brief=z.string().trim().min(1).max(4000)
const target=z.union([uid,z.literal('selected')])
const clipId=z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).refine(s=>!['__proto__','prototype','constructor'].includes(s))
const label=z.string().trim().min(1).max(160)
const layerPatch=z.strictObject({
 pose:pose.pick({x:true,y:true,scale:true,rotation:true,opacity:true}).partial().optional(),
 motion:layer.shape.motion.optional(),amplitude:layer.shape.amplitude.optional(),
 trigger:layer.shape.trigger.optional(),action:layer.shape.action.optional(),
 follow:layer.shape.follow.optional(),visible:layer.shape.visible.optional(),
})
const info={label}
export const diveAgentStep=z.discriminatedUnion('op',[
 z.strictObject({op:z.literal('navigate'),...info,tab:z.enum(['assets','animation','interaction','effects','export','connection'])}),
 z.strictObject({op:z.literal('select_layer'),...info,layer:uid}),
 z.strictObject({op:z.literal('add_asset'),...info,asset:hash}),
 z.strictObject({op:z.literal('set_layer'),...info,layer:target,patch:layerPatch}),
 z.strictObject({op:z.literal('set_effects'),...info,patch:effects.partial()}),
 z.strictObject({op:z.literal('generate_image'),...info,category,prompt:brief,reference:hash.optional(),transparent:z.boolean().optional()}),
 z.strictObject({op:z.literal('rig_character'),...info,layer:target,brief,method:z.enum(['str','outline','restored_sheet','anchored','sam','layerd','dday','eco','samday']).default('str')}),
 z.strictObject({op:z.literal('create_motion'),...info,layer:target,name:title,duration:z.number().min(.2).max(12),brief}),
 z.strictObject({op:z.literal('edit_motion'),...info,layer:target,clip:clipId,duration:z.number().min(.2).max(12).optional(),brief}),
 z.strictObject({op:z.literal('assign_click'),...info,layer:target,animation:title,part:title,name:title,cooldown:z.number().min(0).max(30).default(.4)}),
 z.strictObject({op:z.literal('preview'),...info}),
 z.strictObject({op:z.literal('export_review'),...info}),
 z.strictObject({op:z.literal('ask'),...info,question:z.string().trim().min(1).max(400)}),
])
export const diveAgentPlan=z.strictObject({
 goal:z.string().trim().min(1).max(400),answer:z.string().max(1500),steps:z.array(diveAgentStep).max(12),
})
export type AgentStep=z.infer<typeof diveAgentStep>
export type AgentPlan=z.infer<typeof diveAgentPlan>
export type AgentMotionStep=Extract<AgentStep,{op:'create_motion'|'edit_motion'}>
/** Existing animation edits are addressed by stable ID, never fuzzy labels or a new clip. */
export function resolveAgentMotionClip<T extends {id:string;name:string}>(clips:readonly T[],step:AgentMotionStep):T|undefined{
 if(step.op==='edit_motion'){
  const clip=clips.find(c=>c.id===step.clip)
  if(!clip)throw Error('요청한 기존 애니메이션 ID를 찾을 수 없습니다. 다시 선택해 주세요.')
  return clip
 }
 // Compatibility for creation directly after a newly approved rig: its built-in
 // Idle is not in the planner snapshot. Refuse ambiguous same-name matches.
 const matches=clips.filter(c=>c.name.toLowerCase()===step.name.toLowerCase())
 if(matches.length>1)throw Error('이름이 같은 애니메이션이 여러 개입니다. 정확한 ID를 선택해 주세요.')
 return matches[0]
}
export function parseAgentPlan(raw:unknown):AgentPlan {
 const p=diveAgentPlan.parse(raw)
 const question=p.steps.findIndex(s=>s.op==='ask')
 if(question!==-1&&question!==p.steps.length-1)throw Error('질문 이후 자동 실행 단계는 허용하지 않습니다.')
 return p
}

// Interventions are deliberately narrower than a normal production plan. A
// mid-job response can explain the blockage or propose a replacement of the
// currently staged assembly plan; it cannot replay prior jobs or click UI.
import {assemblyPlan,validateAssembly,type Component} from './assembly'
import {semanticPlan} from './decomposition'
const component=z.strictObject({id:z.int().min(1).max(512),box:z.strictObject({x:z.int().min(0).max(4095),y:z.int().min(0).max(4095),width:z.int().min(1).max(4096),height:z.int().min(1).max(4096)}),pixels:z.int().positive().max(12_000_000)})
export const interventionSnapshot=z.strictObject({
 source:hash,job:uid,
 // Incomplete manual drafts are useful diagnostic data. The result, in
 // contrast, must pass the full schema and component ownership checks.
 plan:z.unknown().refine(v=>!!v&&typeof v==='object'&&!Array.isArray(v)&&JSON.stringify(v).length<=100_000),
 components:z.array(component).min(2).max(512).refine(v=>new Set(v.map(c=>c.id)).size===v.length),
})
export const interventionResponse=z.strictObject({
 answer:z.string().trim().min(1).max(2000),
 correction:z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('assembly_plan'),plan:assemblyPlan}),z.strictObject({kind:z.literal('sam_plan'),plan:semanticPlan})]).nullable(),
})
export type InterventionResponse=z.infer<typeof interventionResponse>
/** Shared validation of corrective plans using inventory metadata only. The
 * actual sheet bytes and ownership are checked again by the prepare endpoint. */
export function validatedCorrection(raw:unknown,components:Component[],width:number,height:number){
 const inventory={width:Math.max(...components.map(c=>c.box.x+c.box.width)),height:Math.max(...components.map(c=>c.box.y+c.box.height)),components,labels:new Uint16Array(0)}
 return validateAssembly(raw,inventory,width,height).plan
}
