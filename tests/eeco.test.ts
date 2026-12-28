import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {readPsd,writePsdBuffer} from 'ag-psd'
import {readLayeredPsd,writeLayeredPsd} from '../apps/server/psd.ts'
import {createRig,eyeLine,renderRigPreview} from '../apps/server/openbone.ts'
import {motionDestination} from '../packages/rig-clips.ts'
import {cropPart,ddayPlan,ddaySemanticPlan,type DdayState} from '../packages/dday.ts'
import {type SourceAnchors} from '../packages/dday-quality.ts'
import {assembleSourceParts,assignSourceOwnership,sourceQuality,type SourcePart} from '../packages/dday-source-first.ts'
import {compositeParts} from '../packages/decomposition.ts'
import {addSamEvidence,bindJoints,observeJoint,orderByOcclusion,originalEvidence,samHintPlan,sourceHints,sleeveSeam} from '../packages/eeco.ts'
import {tileFor} from '../packages/parallel-dday.ts'
import {fixture} from './openbone-fixture.ts'

const w=32,h=20,rect={x:0,y:0,width:w,height:h}
const panel=(id:string,role:string,occludedBy:string[]=[])=>({id,name:id,role,side:'center',region:[0,0,1,1],occludedBy})
const sleeve=panel('sleeve','sleeve'),body=panel('body','torso',['sleeve'])
const parse=(...parts:unknown[])=>ddayPlan.parse({parts})
const plan=parse(sleeve,body)
const fixed:SourceAnchors={parts:['sleeve','body'].map((id,i)=>({id,anchors:[4,9].map(y=>({x:4+16*i,y,label:id,id:String(y),kind:'feature'}))})),
 joints:[{id:'shoulder',parts:['body','sleeve'],label:'shoulder',x:12,y:8,visible:true}]}
const hints=sourceHints(plan,fixed,w,h)
const blank=()=>new Uint8Array(w*h*4)
function paint(r:Uint8Array,x0:number,x1:number,c:number,a=253){
 for(let y=2;y<18;y++)for(let x=x0;x<x1;x++)r.set([c,70,90,a],4*(y*w+x))
 return r
}
const src=paint(paint(blank(),2,12,35),12,30,190)
const make=(i:number,rgba:Uint8Array):SourcePart=>({tile:tileFor(plan.parts[i],i,w,h,0),rgba,aligned:false,semantic:false,visibleBox:rect,fullBox:rect,anchors:[],occludedBy:i?[0]:[]})

test('EECO stable order before indexing, useful errors on missing references and cycles',()=>{
 const p=parse(body,sleeve)
 assert.deepEqual(orderByOcclusion(p),plan)
 assert.deepEqual(orderByOcclusion(plan),plan)
 assert.equal(p.parts[0].id,'body')
 assert.throws(()=>orderByOcclusion(parse(body,panel('sleeve','sleeve',['body']))),/순환.*body.*sleeve/)
 assert.throws(()=>orderByOcclusion(parse(body,panel('foot','foot'))),/누락.*sleeve/)
 assert.throws(()=>orderByOcclusion(parse(sleeve,panel('foot','foot',['foot']))),/자기 가림/)
})
test('EECO transfers original pixels without candidate alignment, separates chest from sleeve and retains hidden art',()=>{
 const locks=originalEvidence(src,w,h,hints)
 const front=paint(blank(),2,21,222),rear=paint(blank(),5,27,44)
 const parts=[make(0,front),make(1,rear)]
 const a=assignSourceOwnership(src,w,h,parts,undefined,undefined,locks)
 assert.equal(a.unassigned,0);assert.equal(a.assigned,28*16)
 assert.equal(a.owner[6*w+14],2)
 assert.notEqual(a.seeds.get(2)?.tier,'strong')
 const out=assembleSourceParts(src,w,h,parts,a.owner,a.uncertain,locks)
 assert.equal(out.get(0)!.metrics.suppressed,9*16)
 assert(out.get(1)!.metrics.hidden>0)
 assert.equal(out.get(1)!.rgba[4*(6*w+7)],44)
 assert.equal(front[4*(6*w+14)+3],253)
 assert.equal(out.get(0)!.rgba[4*(6*w+14)+3],0)
 assert.equal(out.get(1)!.rgba[4*(6*w+29)],190)
 const combined=compositeParts(w,h,[...out].map(([i,p])=>cropPart(p.rgba,w,h,'part'+i,'part','other','center',2-i)!))
 const qa=sourceQuality(src,combined)
 assert.equal(qa.opaqueMatch,null);assert.equal(qa.near,28*16);assert(qa.partialError<=2)
 const missing=assignSourceOwnership(src,w,h,[parts[0],{...parts[1],rgba:undefined}],undefined,undefined,locks)
 assert.equal(missing.owner[6*w+14],255)
})
test('EECO abstains on competing seeds, negative points, leaked regions and soft material',()=>{
 const same=paint(blank(),2,30,35)
 assert.equal(originalEvidence(same,w,h,hints)[4*w+12],255)
 const negative=structuredClone(hints)
 negative[0].negative.add(4*w+8)
 assert.equal(originalEvidence(src,w,h,negative)[4*w+4],255)
 const tight=structuredClone(hints)
 tight[0].box.width=10
 assert.equal(originalEvidence(src,w,h,tight)[4*w+4],0)
 assert.equal(originalEvidence(paint(blank(),2,12,35,128),w,h,hints)[4*w+4],0)
})
test('EECO low-alpha fringe does not preempt a supported original layer',()=>{
 const art=paint(blank(),2,30,35,255),noise=blank(),j=5*w+6
 noise[j*4+3]=1
 const parts=[make(0,noise),{...make(1,art),localOriginal:true}]
 const locks=new Uint8Array(w*h)
 const a=assignSourceOwnership(art,w,h,parts,undefined,undefined,locks)
 assert.equal(a.owner[j],2)
 assert.equal(assembleSourceParts(art,w,h,parts,a.owner,a.uncertain,locks).get(0)!.rgba[4*j+3],0)
})
test('EECO only accepts supported local SAM masks, keeps conflicts explicit',()=>{
 const a=structuredClone(hints),map=new Uint8Array(w*h),mask=new Uint8Array(w*h)
 a[0].positive.add(5*w+6)
 a[0].negative.add(5*w+21)
 assert(samHintPlan(plan,a,w,h).parts[0].samPoints?.some(p=>p[2]===0))
 mask.fill(255)
 addSamEvidence(map,src,w,a,0,mask,.99);assert(!map.some(Boolean))
 mask.fill(0)
 for(let y=2;y<18;y++)mask.fill(255,y*w+2,y*w+12)
 addSamEvidence(map,src,w,a,0,mask,.55);assert(!map.some(Boolean))
 map[w*6+7]=2
 addSamEvidence(map,src,w,a,0,mask,.95)
 assert.equal(map[6*w+6],1);assert.equal(map[6*w+7],255)
})
test('EECO PSD carries supported joint/parent and reference, invalidates edited attachments',()=>{
 const parts=[cropPart(paint(blank(),2,16,40),w,h,'sleeve','Sleeve','sleeve','left',2)!,
  cropPart(paint(blank(),9,30,90),w,h,'body','Body','torso','center',1)!]
 const base=ddaySemanticPlan({layers:parts,width:w,height:h} as DdayState)
 assert(!observeJoint(blank(),rect,fixed.joints[0],5))
 const rig=bindJoints(base,fixed,w,h,parts)
 const data=writeLayeredPsd(w,h,'src',rig,parts,true,undefined,'a'.repeat(64))
 const read=readLayeredPsd(data,w,h,'src')
 assert.equal(read.foregroundHash,'a'.repeat(64))
 assert.equal(read.parts[1].parentId,'body')
 assert.deepEqual(read.parts[1].joint,[12/w,8/h])
 const psd=readPsd(data,{useImageData:true})
 psd.children![0].imageData!.data[0]++
 const edited=readLayeredPsd(writePsdBuffer(psd,{noBackground:true}),w,h,'src')
 assert(!edited.parts[1].joint);assert.equal(edited.parts[1].parentId,null);assert(edited.warnings.length)
})
test('EECO tilted eyes close along the measured axis and retain left/right vertical separation',async()=>{
 const alpha=new Uint8Array(w*h),pixels=blank()
 for(let y=0;y<6;y++)for(let x=3;x<10;x++)for(const i of [(y+10)*w+x,(y+4)*w+x+16]){
  alpha[i]=255;pixels.set([50,40,80,255],i*4)
 }
 const axis=eyeLine(alpha,w,h)!
 assert(Math.abs(axis.angle-20.56)<.1)
 const png=await sharp(pixels,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
 const id=createHash('sha256').update(png).digest('hex')+'.png'
 const {document}=await createRig({width:w,height:h,parts:[{id:'eyes',name:'eyes',role:'eye',parentId:null,side:'center',pivot:[.5,.5],zOrder:1,box:rect,png,asset:{id,width:w,height:h}}]})
 const centers=async(time:number)=>{
  const im=await renderRigPreview(document,new Map([[id,png]]),time,'Idle')
  const {data,info}=await sharp(im).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const mass=[0,0],cy=[0,0]
  for(let i=0;i<info.width*info.height;i++){
   const k=Number(i%info.width>=info.width/2),a=data[4*i+3]
   mass[k]+=a;cy[k]+=a*(Math.floor(i/info.width)+.5)
  }
  return cy.map((v,i)=>v/mass[i])
 }
 const open=await centers(0),closed=await centers(6*.73+.1)
 assert(Math.abs(open[0]-13)<.6&&Math.abs(open[1]-7)<.6,JSON.stringify(open))
 assert(closed[0]-closed[1]>4,JSON.stringify(closed))
})
test('motion duration conflict creates a distinct action and leaves built-in loops untouched',async()=>{
 const {document}=await fixture()
 const action=motionDestination(document,'React',2.5)
 assert(!action.existing);assert.notEqual(action.name,'React')
 assert.equal(motionDestination(document,'react',.65).existing?.duration,.65)
 assert.equal(motionDestination(document,'Idle',2.5).existing?.duration,6)
})
test('opposing sleeve cuts are flagged only when backed by a body surface',()=>{
 const a=cropPart(paint(blank(),2,15,55),w,h,'a','a','sleeve','right',3)!
 const b=cropPart(paint(blank(),17,30,55),w,h,'b','b','sleeve','left',2)!
 const panel=cropPart(paint(blank(),3,28,90),w,h,'bodice','bodice','torso','center',1)!
 assert(!sleeveSeam([a,b]))
 const seam=sleeveSeam([b,panel,a])!
 assert.deepEqual([seam.x0,seam.x1,seam.y,seam.length],[14,17,2,16])
 const layerPlan=ddaySemanticPlan({layers:[a,b,panel],width:w,height:h} as DdayState)
 const data=writeLayeredPsd(w,h,'src',layerPlan,[a,b,panel])
 assert(readLayeredPsd(data,w,h,'src').warnings.includes(seam.message))
 b.box.x+=5
 assert(!sleeveSeam([a,b,panel]))
})
