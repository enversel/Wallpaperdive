import {test} from 'node:test'
import assert from 'node:assert/strict'
import {interventionResponse,interventionSnapshot,validatedCorrection} from '../packages/dive-agent'
import type {AssemblyPlan,Component} from '../packages/assembly'
import {registerAssemblyIntervention,getAssemblyIntervention} from '../apps/editor/assembly-intervention'

const plan:AssemblyPlan={parts:[
 {id:'torso',name:'Torso',role:'torso',parentId:null,side:'center',zOrder:1,components:[1],target:{x:.35,y:.25,width:.3,height:.55},pivot:[.5,.6],rotation:0},
 {id:'arm',name:'Arm',role:'forearm',parentId:'torso',side:'right',zOrder:2,components:[2],target:{x:.15,y:.42,width:.7,height:.16},pivot:[.5,.5],rotation:0},
],ignored:[]}
const components:Component[]=[{id:1,box:{x:3,y:3,width:30,height:55},pixels:1650},{id:2,box:{x:45,y:3,width:70,height:16},pixels:1120}]
test('in-flight correction contract accepts incomplete diagnostic drafts but rejects invalid output and unsafe operations',()=>{
 const invalid=structuredClone(plan);invalid.parts[0].components=[1,2]
 assert(interventionSnapshot.safeParse({source:'1'.repeat(64)+'.png',job:'223f23f1-970a-4c1f-af0f-827f021289ad',plan:invalid,components}).success)
 assert.deepEqual(validatedCorrection(plan,components,100,100),plan)
 assert.throws(()=>validatedCorrection(invalid,components,100,100),/조각/)
 assert.throws(()=>validatedCorrection({...plan,parts:plan.parts.map(p=>p.id==='torso'?{...p,parentId:'arm'}:p)},components,100,100))
 assert(interventionResponse.safeParse({answer:'현재 조립 계획이 없습니다.',correction:null}).success)
 assert(!interventionResponse.safeParse({answer:'안 됨',correction:{kind:'shell',command:'test'}}).success)
 assert(!interventionResponse.safeParse({answer:'안 됨',correction:null,attachments:['forged']}).success)
})
test('stale bridge cleanup cannot remove the new mounted assembly editor',()=>{
 const old=registerAssemblyIntervention(()=>undefined,()=>false),oldBridge=getAssemblyIntervention()
 const snapshot={source:'1'.repeat(64)+'.png',job:'223f23f1-970a-4c1f-af0f-827f021289ad',plan,components}
 const dispose=registerAssemblyIntervention(()=>snapshot,()=>true),current=getAssemblyIntervention()
 assert.notEqual(current,oldBridge);old()
 assert.equal(getAssemblyIntervention(),current);assert.equal(current?.snapshot(),snapshot)
 dispose();assert.equal(getAssemblyIntervention(),undefined)
})

test('SAM correction permits bounded positive and negative points, rejects invalid coordinates/labels',()=>{
 const part={id:'tail',name:'tail',role:'tail',side:'center',parentId:null,zOrder:0,pivot:[.5,.5],points:[[.1,.1],[.8,.1],[.8,.8],[.1,.8]],samPoints:[[.2,.4,1],[.9,.4,0]]}
 assert(interventionResponse.safeParse({answer:'correct hints',correction:{kind:'sam_plan',plan:{parts:[part]}}}).success)
 assert(!interventionResponse.safeParse({answer:'invalid',correction:{kind:'sam_plan',plan:{parts:[{...part,samPoints:[[1.1,.2,1]]}]}}}).success)
 assert(!interventionResponse.safeParse({answer:'invalid',correction:{kind:'sam_plan',plan:{parts:[{...part,samPoints:[[.2,.2,3]]}]}}}).success)
})
