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
