import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseAgentPlan} from '../packages/dive-agent.ts'
import {blank,newLayer,type Asset} from '../packages/schema.ts'
import {agentContext} from '../apps/server/dive-agent.ts'
const label='단계',goal='장면 목표'
const plan=(steps:unknown[])=>({goal,answer:'',steps})
test('Dive planner contract allows only bounded in-app operations and terminal questions',()=>{
 assert.equal(parseAgentPlan(plan([{op:'set_layer',label,layer:'selected',patch:{pose:{x:.5,scale:2}}}])).steps.length,1)
 assert.throws(()=>parseAgentPlan(plan([{op:'shell',label,command:'echo no'}])))
 assert.throws(()=>parseAgentPlan(plan([{op:'navigate',label,tab:'assets',selector:'body'}])))
 assert.throws(()=>parseAgentPlan(plan([{op:'set_layer',label,layer:'selected',patch:{pose:{scale:999}}}])))
 assert.throws(()=>parseAgentPlan(plan([{op:'set_layer',label,layer:'selected',patch:{locked:false}}])))
 assert.throws(()=>parseAgentPlan(plan([{op:'set_effects',label,patch:{weather:'stars',count:601}}])))
 assert.throws(()=>parseAgentPlan(plan([{op:'generate_image',label,category:'캐릭터',prompt:'p',reference:'../../x.png'}])))
 assert.throws(()=>parseAgentPlan(plan([{op:'ask',label,question:'질문'},{op:'preview',label}])))
 assert.throws(()=>parseAgentPlan(plan(Array.from({length:13},()=>({op:'preview',label})))))
 assert.equal(parseAgentPlan(plan([{op:'rig_character',label,layer:'selected',brief:'움직임'}])).steps[0].op,'rig_character')
})
test('Dive planner sees bounded project metadata, no provenance paths, image or user credentials',()=>{
 const p=blank('fixture'),id='a'.repeat(64)+'.png'
 const a:Asset={id,name:'캐릭터',source:'C:\\secret\\source.png',width:128,height:128,bytes:300,alpha:true,transparent:true,category:'캐릭터'}
 const l=newLayer(a)
 p.assets=[a];p.layers=[l]
 const ctx=agentContext(p,{selected:l.id,imageProvider:'manual',restoredSheet:true})
 assert.equal(ctx.selected,l.id);assert.equal(ctx.restoredSheet,true);assert.equal(ctx.assets[0].id,id)
 assert(!JSON.stringify(ctx).includes('secret'));assert(!JSON.stringify(ctx).includes('source.png'))
 assert.equal(agentContext(p,{selected:'not-present',imageProvider:'manual'}).selected,undefined)
})

test('planning vision accepts only explicit bounded canvas PNG and selected asset, no arbitrary attachments',async()=>{
 const {agentVision,planningVision}=await import('../apps/server/dive-vision.ts')
 const sharp=(await import('sharp')).default
 const p=blank('vision'),a:Asset={id:'a'.repeat(64)+'.png',name:'selected',source:'private',width:100,height:100,bytes:5,alpha:true}
 const b={...a,id:'b'.repeat(64)+'.png',name:'not selected'}
 p.assets=[a,b];const l=newLayer(a);p.layers=[l,newLayer(b)]
 assert.equal((await planningVision(p,l.id,undefined)).attachments.length,0)
 const png=await sharp({create:{width:32,height:16,channels:4,background:'red'}}).png().toBuffer()
 const scene='data:image/png;base64,'+png.toString('base64')
 assert(!agentVision.safeParse({confirmed:false,scene}).success)
 assert(!agentVision.safeParse({confirmed:true,scene,attachments:[b.id]}).success)
 const v=await planningVision(p,l.id,agentVision.parse({confirmed:true,scene}))
 assert.equal(v.attachments.length,2);assert.equal(v.attachments[0],a.id);assert(!v.attachments.includes(b.id));assert.equal(v.transient.size,1)
 assert.equal(p.assets.length,2,'preview not registered or persisted')
 await assert.rejects(planningVision(p,l.id,agentVision.parse({confirmed:true,scene:'data:image/png;base64,AA=='})),/미리보기/)
})
