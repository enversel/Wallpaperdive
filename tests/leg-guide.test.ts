import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {createRig,renderRigPreview,type RigPartInput} from '../apps/server/openbone.ts'
import {deriveMotionConstraints,validateMotionAnatomy} from '../packages/motion-anatomy.ts'
import {motionAnatomy,bakeMotionIK,type MotionIK} from '../packages/motion-plan.ts'
import {semanticPlan,type SemanticPoint,type LegGuide} from '../packages/decomposition.ts'
import {validateLegGuide} from '../packages/leg-guide.ts'
import {remapRigTextures} from '../packages/rig-textures.ts'
import {boneRig,type Asset} from '../packages/schema.ts'
import {createRigClip} from '../packages/rig-clips.ts'
import {validateRigDocument} from '../packages/openbone-contract.ts'
const w=200,h=200,point=(x:number,y:number):SemanticPoint=>[x/w,y/h]
async function fixture(){
 const parts:RigPartInput[]=[]
 async function add(id:string,name:string,role:RigPartInput['role'],side:RigPartInput['side'],box:RigPartInput['box'],pivot:SemanticPoint,parentId:string|null,guide?:LegGuide){
  const png=await sharp({create:{width:box.width,height:box.height,channels:4,background:{r:45+parts.length*30,g:130,b:175,alpha:1}}}).png().toBuffer()
  parts.push({id,name,role,side,box,pivot,parentId,zOrder:parts.length,asset:{id:createHash('sha256').update(png).digest('hex')+'.png',width:box.width,height:box.height},png,legGuide:guide})
 }
 await add('hips','bottomwear','hips','center',{x:65,y:45,width:70,height:20},point(100,55),null)
 await add('leftleg','Left_legwear','leg','left',{x:54,y:55,width:31,height:110},point(75,60),'hips',{hip:point(75,60),knee:point(65,112),ankle:point(72,160),footPart:'leftfoot'})
 await add('leftfoot','Left_footwear','foot','left',{x:56,y:155,width:26,height:20},point(70,160),'leftleg')
 await add('rightleg','Right_legwear','leg','right',{x:115,y:55,width:31,height:115},point(125,60),'hips',{hip:point(125,60),knee:point(135,112),ankle:point(128,160)})
 const plan=semanticPlan.parse({parts:parts.map(p=>{const b=p.box;return {id:p.id,name:p.name,role:p.role,side:p.side,parentId:p.parentId,zOrder:p.zOrder,pivot:p.pivot,legGuide:p.legGuide,points:[point(b.x,b.y),point(b.x+b.width,b.y),point(b.x+b.width,b.y+b.height),point(b.x,b.y+b.height)]}})})
 const motion={idleDuration:6,sway:0,blink:false,reaction:false}
 const rigged=await createRig({width:w,height:h,parts,motion})
 const prior=await createRig({width:w,height:h,parts:parts.map(p=>({...p,legGuide:undefined})),motion})
 const ids=parts.map(p=>p.asset.id),rig=boneRig.parse({engine:'openbone',engineVersion:'0.6.0',width:w,height:h,assetIds:ids,document:rigged.document,stateMachine:'Character',enabled:true,plan,parts:parts.map(p=>({id:p.id,name:p.name,role:p.role,assetId:p.asset.id,box:p.box,restored:0}))})
 return {parts,rig,rigged,prior,ids}
}
test('manually specified unsplit leg creates weighted hip-knee-ankle with real separate foot and virtual endpoint, preserves original setup, can spread legs',async()=>{
 const f=await fixture(),d=validateRigDocument(f.rig.document,f.ids),c=deriveMotionConstraints(f.rig,d)
 assert.equal(c.chains.filter(v=>v.kind==='leg').length,2,JSON.stringify(c))
 const pixels=async(b:Buffer)=>sharp(b).ensureAlpha().raw().toBuffer()
 // Native raster setup should still match, apart from subpixel triangle edge rasterization.
 const a=await pixels(f.prior.preview),b=await pixels(f.rigged.preview);let diff=0
 for(let i=0;i<a.length;i+=4)if(Math.abs(a[i+3]-b[i+3])>20||a[i+3]>20&&b[i+3]>20&&(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>30))diff++
 assert(diff<150,'rest pixels changed '+diff)
 const created=createRigClip(d,f.ids,'Spread',3,'wd_action_spread'),anatomy=motionAnatomy(created.document)
 const requests:MotionIK[]=c.chains.map(v=>{const n=anatomy.find(a=>a.id===v.end)!.artboard,mid:[number,number]=[n[0]+(v.side==='left'?-6:6),n[1]-2];return {upper:v.upper,middle:v.middle,end:v.end,bend:v.bend==='ambiguous'?(v.side==='left'?'positive':'negative'):'rest',targets:[{time:0,x:n[0],y:n[1],planted:false},{time:1.25,x:mid[0],y:mid[1],planted:false},{time:3,x:n[0],y:n[1],planted:false}]}})
 const motion=bakeMotionIK(created.document,created.id,requests,c)
 assert.equal(motion.reports.length,2);assert(motion.reports.every(r=>r.maxError<1),JSON.stringify(motion.reports))
 assert(validateMotionAnatomy(created.document,motion.document,created.id,c).samples>0)
 const pngs=new Map(f.parts.map(p=>[p.asset.id,p.png]))
 const mid=await renderRigPreview(motion.document,pngs,1.25,created.id),before=await renderRigPreview(motion.document,pngs,0,created.id)
 assert.notDeepEqual(await pixels(mid),await pixels(before))
 assert.throws(()=>validateLegGuide({...f.parts[1].legGuide!,knee:point(5,5)},f.parts[1],f.parts,w,h),/가까워야/)
 const maps=new Map<string,Asset>()
 for(const p of f.parts){const png=await sharp(p.png).resize(p.box.width*4,p.box.height*4).png().toBuffer(),id=createHash('sha256').update(png).digest('hex')+'.png';maps.set(p.asset.id,{id,width:p.box.width*4,height:p.box.height*4,bytes:png.length,name:p.name+'.png',source:'synthetic 4x',alpha:true,transparent:true})}
 const high=remapRigTextures(f.rig,maps,4)
 assert.deepEqual(deriveMotionConstraints(high,validateRigDocument(high.document,high.assetIds)).chains,c.chains)
 const noGuide={...f.rig,plan:{parts:f.rig.plan!.parts.map(p=>({...p,legGuide:undefined}))}}
 assert.equal(deriveMotionConstraints(noGuide,d).chains.filter(v=>v.kind==='leg').length,0)
})
