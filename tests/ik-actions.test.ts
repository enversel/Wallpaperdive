// Synthetic original layered figure, exercising the same native rig creator,
// solver, validator and renderer as STR. This is a planar geometry regression,
// not an aesthetic or live Codex-quality claim.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import type {OpenBoneDocument} from '@openbone/core'
import {createRig,type RigPartInput,renderRigPreview} from '../apps/server/openbone.ts'
import {validateRigDocument} from '../packages/openbone-contract.ts'
import {bakeMotionIK,motionAnatomy,type MotionIK,type MotionExtras} from '../packages/motion-plan.ts'
import {createRigClip} from '../packages/rig-clips.ts'
import {deriveMotionConstraints,validateMotionAnatomy} from '../packages/motion-anatomy.ts'
import {deriveMotionIntent,inspectMotionIntent} from '../packages/motion-intent.ts'
import {inspectMotion,renderMotionReference,inspectMeshFolds} from '../apps/server/motion-review.ts'
import {reviewJointSeams} from '../apps/server/motion-joint-review.ts'
import {applyRigProposal} from '../apps/server/rig-edit.ts'
import {semanticPlan} from '../packages/decomposition.ts'
import type {BoneRig} from '../packages/schema.ts'

const width=240,height=300
type Point=[number,number]
type Limb='arm'|'leg'
type Side='left'|'right'
type PSpec={id:string;role:RigPartInput['role'];side:RigPartInput['side'];parentId:string|null;a:Point;b:Point;radius:number;color:string}
const specs:PSpec[]=[
 {id:'hips',role:'hips',side:'center',parentId:null,a:[120,130],b:[120,146],radius:19,color:'#4680a8'},
 {id:'torso',role:'torso',side:'center',parentId:'hips',a:[120,132],b:[120,78],radius:24,color:'#4c8e98'},
 {id:'head',role:'face',side:'center',parentId:'torso',a:[120,68],b:[120,38],radius:17,color:'#d1a98f'}
]
for(const side of ['left','right'] as const){
 const mirror=(x:number,y:number):Point=>[side==='left'?x:width-x,y]
 const limb=(role:RigPartInput['role'],id:string,parentId:string,a:Point,b:Point,radius:number,color:string)=>specs.push({id:side+'_'+id,role,side,parentId,a:mirror(...a),b:mirror(...b),radius,color})
 limb('thigh','thigh','hips',[108,143],[100,184],12,side==='left'?'#38506d':'#5b7294')
 limb('shin','shin',side+'_thigh',[100,184],[106,232],10,side==='left'?'#51617b':'#7488a0')
 limb('foot','foot',side+'_shin',[106,232],[89,240],7,side==='left'?'#45414a':'#67616a')
 limb('upper_arm','upper_arm','torso',[94,75],[75,107],9,side==='left'?'#b9a874':'#a7b5d3')
 limb('forearm','forearm',side+'_upper_arm',[75,107],[47,130],7,side==='left'?'#d3be86':'#b9cae8')
 limb('hand','hand',side+'_forearm',[47,130],[37,138],6,side==='left'?'#deac83':'#f2c4a8')
}
const unit=([x,y]:Point):Point=>[x/width,y/height]
async function part(s:PSpec,zOrder:number):Promise<RigPartInput>{
 const [ax,ay]=s.a,[bx,by]=s.b,r=s.radius
 const x=Math.floor(Math.min(ax,bx)-r-2),y=Math.floor(Math.min(ay,by)-r-2)
 const w=Math.ceil(Math.max(ax,bx)+r+2)-x,h=Math.ceil(Math.max(ay,by)+r+2)-y
 // Capsules intentionally overlap at shared pivots so fixture can reveal disconnection.
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><line x1="'+(ax-x)+'" y1="'+(ay-y)+'" x2="'+(bx-x)+'" y2="'+(by-y)+'" stroke="'+s.color+'" stroke-width="'+(2*r)+'" stroke-linecap="round"/></svg>'
 const png=await sharp(Buffer.from(svg)).png().toBuffer()
 return {id:s.id,name:s.id,role:s.role,side:s.side,parentId:s.parentId,box:{x,y,width:w,height:h},pivot:unit(s.a),joint:unit(s.a),zOrder,asset:{id:createHash('sha256').update(png).digest('hex')+'.png',width:w,height:h},png}
}
const extras=(ik:MotionIK[],phases:MotionExtras['phases']=[]):MotionExtras=>({summary:'',phases,ik,variants:[],swaps:[],drawOrder:[]})
async function figure(name:string,duration:number){
 const parts=await Promise.all(specs.map(part))
 const made=await createRig({width,height,parts,motion:{idleDuration:6,sway:0,blink:false,reaction:false}})
 const pngs=new Map(parts.map(p=>[p.asset.id,p.png])),custom=createRigClip(made.document,[...pngs.keys()],name,duration,'wd_action_'+name)
 const plan=semanticPlan.parse({parts:parts.map(p=>({id:p.id,name:p.name,role:p.role,side:p.side,parentId:p.parentId,zOrder:p.zOrder,pivot:p.pivot,joint:p.joint,points:[unit([p.box.x,p.box.y]),unit([p.box.x+p.box.width,p.box.y]),unit([p.box.x+p.box.width,p.box.y+p.box.height]),unit([p.box.x,p.box.y+p.box.height])]}))})
 const rig:BoneRig={engine:'openbone',engineVersion:'0.6.0',width,height,assetIds:[...pngs.keys()],stateMachine:'Character',enabled:true,document:custom.document as unknown as Record<string,unknown>,plan,parts:parts.map(p=>({id:p.id,name:p.name,role:p.role,assetId:p.asset.id,box:p.box,restored:0}))}
 const id=(s:string)=>made.manifest.roles.find(r=>r.part===s)!.bone
 const points=new Map(motionAnatomy(custom.document).map(b=>[b.id,b.artboard as Point]))
 const chain=(side:Side,limb:Limb)=>{
  const [up,mid,end]=limb==='leg'?['thigh','shin','foot']:['upper_arm','forearm','hand']
  return {upper:id(side+'_'+up),middle:id(side+'_'+mid),end:id(side+'_'+end),bend:'rest' as const}
 }
 const anatomy=parts.map(p=>({id:p.id,name:p.name,role:p.role,side:p.side,bone:id(p.id)}))
 return {document:custom.document,pngs,rig,clip:custom.id,id,points,chain,duration,anatomy}
}
function trajectory(d:OpenBoneDocument,clip:string,ids:string[],times:number[]){
 const i=new OpenBoneInstance(d)
 try{
  const a=d.animations.find(a=>a.id===clip)!
  return times.map(time=>{
   seekAnimation(i.skeleton,a,time)
   return ids.map(id=>{const b=i.skeleton.bones.find(b=>b.data.id===id)!;return [b.worldX+d.originX,d.originY-b.worldY] as Point})
  })
 }finally{i.dispose()}
}
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const assertClose=(a:Point,b:Point,tolerance=.45)=>assert(distance(a,b)<tolerance,JSON.stringify({a,b,tolerance}))
function flex(upper:Point,middle:Point,end:Point){
 const a=[middle[0]-upper[0],middle[1]-upper[1]],b=[end[0]-middle[0],end[1]-middle[1]]
 return Math.atan2(a[0]*b[1]-a[1]*b[0],a[0]*b[0]+a[1]*b[1])*180/Math.PI
}
function invariant(before:OpenBoneDocument,after:OpenBoneDocument,clip:string){
 assert.deepEqual(after.skeleton,before.skeleton,'setup geometry and original artwork must not change')
 assert.deepEqual(after.images,before.images)
 assert.deepEqual(after.stateMachines,before.stateMachines)
 assert.deepEqual(after.animations.filter(a=>a.id!==clip),before.animations.filter(a=>a.id!==clip),'other clips must not change')
}
function chainGeometry(f:Awaited<ReturnType<typeof figure>>,d:OpenBoneDocument,chain:Pick<MotionIK,'upper'|'middle'|'end'>,times:number[]){
 const p=trajectory(d,f.clip,[chain.upper,chain.middle,chain.end],times)
 const u=f.points.get(chain.upper)!,m=f.points.get(chain.middle)!,e=f.points.get(chain.end)!
 for(const [a,b,c] of p){
  assert(Math.abs(distance(a,b)-distance(u,m))<.05,'upper limb length must remain fixed')
  assert(Math.abs(distance(b,c)-distance(m,e))<.05,'lower limb length must remain fixed')
  const bend=flex(a,b,c)
  assert(Math.abs(bend)<150,'no implausible folding')
  assert(Math.sign(bend)===Math.sign(flex(u,m,e))||Math.abs(bend)<.1,'no reversal of resting hinge direction')
 }
 return p
}
async function renderChecks(f:Awaited<ReturnType<typeof figure>>,d:OpenBoneDocument,ik:MotionIK[],reports:ReturnType<typeof bakeMotionIK>['reports'],time:number){
 const clip=f.clip
 const [start,end,mid]=await Promise.all([renderRigPreview(d,f.pngs,0,clip),renderRigPreview(d,f.pngs,f.duration,clip),renderRigPreview(d,f.pngs,time,clip)])
 const rgba=async(png:Buffer)=>sharp(png).ensureAlpha().raw().toBuffer()
 assert.deepEqual(await rgba(start),await rgba(end),'one-shot must return to its initial pose')
 assert.notDeepEqual(await rgba(start),await rgba(mid),'motion must change actual pixels')
 const q=await inspectMotion(f.document,d,f.pngs,clip,extras(ik,[{time,label:'peak'}]),reports)
 assert(q.qa.maxChange>.01)
 assert(q.qa.times.includes(time))
 assert(q.afterSheet.length>1000)
 assert(q.qa.seam<.005)
 assert.equal(q.qa.warnings.length,0,JSON.stringify(q.qa))
 const constraints=deriveMotionConstraints(f.rig,f.document),seams=await reviewJointSeams(d,f.pngs,clip,q.qa.times,constraints)
 assert(seams.reports.length>=8,JSON.stringify(seams));assert(seams.reports.every(v=>!v.warning),JSON.stringify(seams));assert.equal(seams.coverage.total,12);assert(seams.coverage.checked>=8)
 assert.equal(inspectMeshFolds(d,clip).length,0)
 const planning=await renderMotionReference(f.document,f.pngs,clip,constraints);assert(planning.length>1000);assert.equal((await sharp(planning).metadata()).height,height+36)
}

test('full-body grounded down/up with two mirrored leg chains: fixed lengths, planted feet and native render',async()=>{
 const f=await figure('squat',3),baseline=structuredClone(f.document),root=f.document.skeleton.bones.find(b=>!b.parent)!
 const hipsBefore=f.points.get(f.id('hips'))!
 const d=structuredClone(f.document),clip=d.animations.find(a=>a.id===f.clip)!
 clip.timelines.push({target:'bone',id:root.id,property:'y',keys:[{time:0,value:root.y,curve:'linear'},{time:1,value:root.y-24,curve:'linear'},{time:2,value:root.y-24,curve:'linear'},{time:3,value:root.y,curve:'linear'}]})
 const ik:MotionIK[]=(['left','right'] as const).map(side=>{const c=f.chain(side,'leg'),[x,y]=f.points.get(c.end)!;return {...c,targets:[{time:0,x,y,planted:true},{time:f.duration,x,y,planted:true}]}})
 const profile=deriveMotionConstraints(f.rig,f.document)
 assert.equal(profile.chains.length,4);assert.deepEqual(profile.warnings,[])
 const result=bakeMotionIK(d,f.clip,ik,profile),out=validateRigDocument(result.document,f.rig.assetIds)
 assert(validateMotionAnatomy(f.document,out,f.clip,profile).samples>=180)
 invariant(baseline,out,f.clip)
 assert.deepEqual(f.document,baseline)
 for(const report of result.reports){assert.equal(report.clamped,0);assert(report.maxPlantError<.45&&report.maxPlantAngleError<.45,JSON.stringify(report))}
 const times=Array.from({length:61},(_,i)=>i/20)
 for(const c of ik){
  const p=chainGeometry(f,out,c,times),e=f.points.get(c.end)!
  for(const [, , foot] of p)assertClose(foot,e)
  assert(Math.abs(flex(...p[30] as [Point,Point,Point]))>Math.abs(flex(...p[0] as [Point,Point,Point]))+25,'knees must actually bend during down phase')
 }
 const [[hip]]=trajectory(out,f.clip,[f.id('hips')],[1.5])
 assertClose(hip,[hipsBefore[0],hipsBefore[1]+24])
 const intent=deriveMotionIntent('앉아서 1초 유지하고 다시 일어서기',f.duration,f.anatomy,f.document)
 assert.equal(intent.kind,'sit')
 const qa=inspectMotionIntent(intent,f.document,out,f.clip,{ik})
 assert.equal(qa.status,'pass',JSON.stringify(qa));assert(qa.metrics.pelvisTravelRelativeFeetPx>23)
 assert(qa.metrics.estimatedHoldSeconds>=.95)
 await renderChecks(f,out,ik,result.reports,1.5)
})

test('full-body alternating steps: each planted leg stays on floor while opposite foot lifts',async()=>{
 const f=await figure('steps',3),baseline=structuredClone(f.document)
 const ik:MotionIK[]=(['left','right'] as const).map(side=>{
  const c=f.chain(side,'leg'),[x,y]=f.points.get(c.end)!
  // Stationary contact ends at lift-off and resumes at touchdown. Targets
  // between those endpoints have planted=false. No unsupported claim of 3D walking.
  const lift=side==='left'?.25:1.65,peak=lift+.55,land=lift+1.1
  return {...c,targets:[{time:0,x,y,planted:true},{time:lift,x,y,planted:true},{time:peak,x,y:y-15,planted:false},{time:land,x,y,planted:true},{time:3,x,y,planted:true}]}
 })
 const profile=deriveMotionConstraints(f.rig,f.document)
 const r=bakeMotionIK(f.document,f.clip,ik,profile),out=validateRigDocument(r.document,f.rig.assetIds)
 assert.deepEqual(applyRigProposal(f.rig,{ops:[],ik},f.clip),out)
 assert(validateMotionAnatomy(f.document,out,f.clip,profile).samples>=180)
 invariant(baseline,out,f.clip)
 for(const report of r.reports){assert.equal(report.clamped,0);assert(report.maxPlantError<.45&&report.maxError<.45,JSON.stringify(report))}
 const left=f.points.get(ik[0].end)!,right=f.points.get(ik[1].end)!
 const [a,b,c]=trajectory(out,f.clip,[ik[0].end,ik[1].end],[.8,2.2,3])
 assertClose(a[0],[left[0],left[1]-15]);assertClose(a[1],right)
 assertClose(b[0],left);assertClose(b[1],[right[0],right[1]-15])
 assertClose(c[0],left);assertClose(c[1],right)
 for(const chain of ik)chainGeometry(f,out,chain,Array.from({length:91},(_,i)=>i/30))
 const intent=deriveMotionIntent('제자리에서 두 걸음 걷기',f.duration,f.anatomy,f.document)
 assert.equal(intent.kind,'walk')
 const qa=inspectMotionIntent(intent,f.document,out,f.clip,{ik})
 assert.equal(qa.status,'pass',JSON.stringify(qa));assert.equal(qa.metrics.estimatedSteps,2)
 const still=inspectMotionIntent(intent,f.document,f.document,f.clip,{ik:[]})
 assert.equal(still.status,'warn');assert(still.blocking.length>0)
 const missing=deriveMotionIntent('제자리에서 두 걸음 걷기',f.duration,f.anatomy.filter(p=>p.role!=='shin'),f.document)
 assert.equal(missing.chains.filter(c=>c.kind==='leg').length,0);assert(missing.warnings.length)
 assert.equal(inspectMotionIntent(missing,f.document,out,f.clip,{ik}).status,'warn')
 await renderChecks(f,out,ik,r.reports,.8)
})

test('screen-left wave: repeated hand oscillation while screen-right arm remains stationary',async()=>{
 const f=await figure('wave',3),baseline=structuredClone(f.document),c=f.chain('left','arm'),e=f.points.get(c.end)!
 const targets:[number,Point][]=[[0,e],[.5,[50,70]],[.8,[45,62]],[1.1,[54,81]],[1.4,[45,62]],[1.7,[54,81]],[2,[50,70]],[3,e]]
 const ik:MotionIK[]=[{...c,targets:targets.map(([time,[x,y]])=>({time,x,y,planted:false}))}]
 const profile=deriveMotionConstraints(f.rig,f.document)
 const r=bakeMotionIK(f.document,f.clip,ik,profile),out=validateRigDocument(r.document,f.rig.assetIds)
 assert.deepEqual(applyRigProposal(f.rig,{ops:[],ik},f.clip),out)
 assert(validateMotionAnatomy(f.document,out,f.clip,profile).samples>=180)
 invariant(baseline,out,f.clip)
 assert.equal(r.reports[0].clamped,0)
 assert(r.reports[0].maxError<.6,JSON.stringify(r.reports))
 const right=f.chain('right','arm'),rpoint=f.points.get(right.end)!
 for(const row of trajectory(out,f.clip,[right.end],[0,.5,.8,1.1,1.4,1.7,2,3]))assertClose(row[0],rpoint)
 const samples=trajectory(out,f.clip,[c.end],[.8,1.1,1.4,1.7])
 assert(samples[0][0][1]<samples[1][0][1]-12)
 assert(samples[2][0][1]<samples[3][0][1]-12)
 chainGeometry(f,out,c,Array.from({length:91},(_,i)=>i/30))
 const intent=deriveMotionIntent('화면 왼쪽 손을 두 번 흔들어',f.duration,f.anatomy,f.document)
 assert.equal(intent.kind,'wave');assert.equal(intent.side,'left');assert.equal(intent.sideBasis,'screen')
 const qa=inspectMotionIntent(intent,f.document,out,f.clip,{ik})
 assert.equal(qa.status,'pass',JSON.stringify(qa));assert(qa.metrics.leftWaveReversals>=2)
 const wrong=deriveMotionIntent('화면 오른쪽 손을 두 번 흔들어',f.duration,f.anatomy,f.document)
 const rejected=inspectMotionIntent(wrong,f.document,out,f.clip,{ik})
 assert.equal(rejected.status,'warn');assert(rejected.blocking.some(w=>w.includes('반대 팔')))
 await renderChecks(f,out,ik,r.reports,.8)
 // A different existing bone is still an invalid chain if it's not the direct descendant.
 assert.throws(()=>bakeMotionIK(f.document,f.clip,[{...ik[0],end:right.end}],profile),/직계/)
 assert.throws(()=>applyRigProposal(f.rig,{ops:[],ik:[{...ik[0],end:right.end}]},f.clip),/직계/)
 const hinge=profile.chains.find(z=>z.upper===c.upper)!
 assert.throws(()=>bakeMotionIK(f.document,f.clip,[{...ik[0],bend:hinge.bend==='positive'?'negative':'positive'}],profile),/굽힘 방향/)
})
