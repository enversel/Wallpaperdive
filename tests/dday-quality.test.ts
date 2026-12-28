import {test} from 'node:test'
import assert from 'node:assert/strict'
import {filterSourceGeometry,verifiedFit,checkJoint,silhouetteScore,distributed,edgeSupport,hitArtificialBorder,anchorVisibility} from '../packages/dday-quality.ts'
const crop={x:0,y:0,width:100,height:100},target={x:10,y:10,width:60,height:60}
const point=(x:number,y:number,dx=0,dy=0)=>({sourceX:x,sourceY:y,candidateX:x+dx,candidateY:y+dy})
test('locked coordinates require three independent non-collinear landmarks',()=>{
 assert.equal(verifiedFit([point(15,15),point(55,15)],crop,target).status,'uncertain')
 assert.equal(verifiedFit([point(15,15),point(35,15),point(55,15)],crop,target).status,'uncertain')
 assert(!distributed([{x:10,y:10},{x:10,y:10},{x:10,y:10}],60))
 assert.equal(verifiedFit([point(15,15,2),point(55,15,2),point(15,55,2)],crop,target).status,'adjusted')
 assert.equal(verifiedFit([point(15,15,25),point(55,15,25),point(15,55,25)],crop,target).status,'regenerate')
})
test('joint must physically be in both aligned RGBA footprints at locked coordinates',()=>{
 const raw=new Uint8Array(100*100*4)
 for(let y=20;y<40;y++)for(let x=20;x<40;x++)raw[(y*100+x)*4+3]=255
 assert(checkJoint({x:30,y:30},{x:30,y:30},raw,crop,target))
 assert(!checkJoint({x:30,y:30},{x:35,y:30},raw,crop,target))
 assert(!checkJoint({x:60,y:60},{x:60,y:60},raw,crop,target))
})
test('whole alpha comparison exposes large outline miss without RGB ownership',()=>{
 const a=new Uint8Array(100*100*4),b=a.slice()
 for(let y=20;y<60;y++)for(let x=20;x<60;x++){
  a.set([200,50,30,255],(y*100+x)*4);b.set([30,20,200,255],(y*100+x+20)*4)
 }
 const score=silhouetteScore(a,b,100,100);assert(Math.abs(score.iou-1/3)<1e-6);assert.equal(score.missing,800);assert.equal(score.extra,800)
 const c=a.slice();c[20*100*4+20*4]=0;assert.equal(silhouetteScore(a,c,100,100).iou,1)
})

test('natural contour anchors and artificial crop edge cuts are independently verified',()=>{
 const raw=new Uint8Array(100*100*4),box={x:20,y:20,width:100,height:100}
 for(let y=20;y<60;y++)for(let x=20;x<60;x++)raw[(y*100+x)*4+3]=255
 assert(edgeSupport(raw,box,{x:40.5,y:60},3))
 assert(!edgeSupport(raw,box,{x:60,y:60},3))
 assert(!hitArtificialBorder(raw,box,150,150))
 for(let y=20;y<40;y++)raw[y*100*4+3]=255
 assert(hitArtificialBorder(raw,box,150,150))
 assert(!hitArtificialBorder(raw,{...box,x:0},150,150),'actual source canvas border is allowed')
})

import {cropPart} from '../packages/dday.ts'
test('opaque front layer cannot hide source-visible anchor despite unchanged total silhouette',()=>{
 const w=20,h=20,base=new Uint8Array(w*h*4),hair=base.slice()
 for(let y=2;y<18;y++)for(let x=2;x<18;x++)base[(y*w+x)*4+3]=255
 for(let y=5;y<15;y++)for(let x=5;x<15;x++)hair[(y*w+x)*4+3]=255
 const face=cropPart(base,w,h,'face','Face','face','center',1)!,front=cropPart(hair,w,h,'hair','Hair','front_hair','center',2)!
 assert(anchorVisibility([face],'face',{x:10,y:10},2).visible)
 assert.deepEqual(anchorVisibility([face,front],'face',{x:10,y:10},2),{visible:false,occluder:'hair'})
 assert(anchorVisibility([face,front],'face',{x:3,y:3},2).visible)
})


test('ECO excludes unsupported source anchors and joints without relocating or dropping good parts',()=>{
 const w=100,raw=new Uint8Array(w*w*4)
 for(let y=20;y<80;y++)for(let x=20;x<80;x++)raw[(y*w+x)*4+3]=255
 const a=(id:string,x:number,y:number)=>({id,label:id,kind:'feature' as const,x,y})
 const fixed={parts:[{id:'face',anchors:[a('valid',30,30),a('out',95,95),a('blank',10,10)]},{id:'hair',anchors:[a('valid2',40,40)]}],joints:[{id:'validJ',label:'valid',parts:['face','hair'] as [string,string],x:35,y:35,visible:true},{id:'blankJ',label:'invalid',parts:['face','hair'] as [string,string],x:12,y:12,visible:true}]}
 const crops=new Map([['face',{x:0,y:0,width:60,height:60}],['hair',{x:0,y:0,width:70,height:70}]])
 const result=filterSourceGeometry(fixed,raw,crop,crops)
 assert.deepEqual(result.fixed.parts[0].anchors,[fixed.parts[0].anchors[0]])
 assert.deepEqual(result.fixed.parts[1],fixed.parts[1]);assert.deepEqual(result.fixed.joints,[fixed.joints[0]])
 assert.deepEqual(result.issues.get('face'),{anchors:2,joints:1});assert.deepEqual(result.issues.get('hair'),{anchors:0,joints:1})
 assert.equal(fixed.parts[0].anchors.length,3)
})
