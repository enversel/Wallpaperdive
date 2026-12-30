import assert from 'node:assert/strict'
import {test} from 'node:test'
import {makeDdayState,cutDday,fillDday,ddayQa,ddayComposite,alphaMask,maskFromCandidate,applyMaskStrokes,ddayPlan,ddayPlanErrorDetail,qualityOwnership,connectedReveal,undoLatestDdayCut} from '../packages/dday.ts'
import {writeLayeredPsd,readLayeredPsd} from '../apps/server/psd.ts'
import {ddaySemanticPlan,ddayWorkPart} from '../packages/dday.ts'
import {readPsd,getLayerImageData} from 'ag-psd'
test('DDAY exact original pixels, fixed coordinates, reveal mask, hidden layer and last PSD',()=>{
 const w=8,h=8,src=Buffer.alloc(w*h*4)
 const at=(x:number,y:number)=>(y*w+x)*4
 // face behind a 4-pixel opaque fringe, plus one semitransparent tip.
 for(let y=2;y<=5;y++)for(let x=2;x<=5;x++)src.set([205,160,139,255],at(x,y))
 for(let y=2;y<=3;y++)for(let x=1;x<=6;x++)src.set([28,42,62,255],at(x,y))
 src.set([28,42,62,110],at(1,1))
 const plan=ddayPlan.parse({parts:[{id:'bangs',name:'Bangs',role:'front_hair',side:'center',region:[.1,.1,.9,.5]},{id:'face',name:'Face',role:'face',side:'center',region:[.2,.2,.8,.8]}]})
 const initial=makeDdayState(w,h,src,plan)
 const proposed=new Uint8Array(src.length)
 // deliberately different RGB in generated cutout. Only alpha matters.
 for(let y=2;y<=3;y++)for(let x=1;x<=6;x++)proposed.set([255,0,0,255],at(x,y))
 proposed.set([0,0,0,255],at(1,1))
 let mask=maskFromCandidate(initial,proposed)
 assert.equal(mask.reduce((n,v)=>n+Number(!!v),0),13)
 const offset=maskFromCandidate(initial,proposed,128,1,0)
 assert.notDeepEqual(mask,offset)
 mask=applyMaskStrokes(mask,w,h,[{x:7,y:7,radius:1,add:false}])
 const cut=cutDday(initial,mask)
 assert.equal(cut.phase,'fill');assert.equal(cut.index,0);assert.equal(cut.layers.length,1)
 assert.equal(cut.hole[1*w+1],0,'semtransparent source cannot be restored behind')
 assert.equal(cut.work[at(3,2)+3],0)
 assert.deepEqual(cut.layers[0].box,{x:1,y:1,width:6,height:3})
 assert.equal(ddayQa(cut).rgbaMatchRate,1)
 const face=new Uint8Array(src.length)
 for(let y=2;y<=5;y++)for(let x=2;x<=5;x++)face.set([205,160,139,255],at(x,y))
 face.set([255,0,255,255],at(7,7)) // malicious/invalid changes outside hole must be ignored
 face.set([255,0,255,255],at(1,1))
 const fill=fillDday(cut,face)
 assert.equal(fill.index,1);assert.equal(fill.phase,'cut')
 assert.equal(fill.work[at(7,7)+3],0);assert.equal(fill.work[at(1,1)+3],0)
 assert.deepEqual([...fill.work.slice(at(3,2),at(3,2)+4)],[205,160,139,255])
 assert.equal(ddayQa(fill).maxChannelError,0)
 assert.deepEqual(ddayComposite(fill,['bangs']),fill.work,'removing front reveals face without ghost')
 const source='a'.repeat(64)+'.png'
 const partial=writeLayeredPsd(w,h,source,ddaySemanticPlan(fill),[...fill.layers,ddayWorkPart(fill)!],false,{hiddenIds:['bangs'],metadata:{test:true}})
 const raw=readPsd(partial,{useRawData:true,useImageData:true,skipCompositeImageData:true})
 assert.equal(raw.children?.find(v=>v.name==='[WD:bangs] Bangs')?.hidden,true)
 assert.equal(raw.children?.find(v=>v.name?.startsWith('[WD:dday_work]'))?.hidden,false)
 assert.throws(()=>readLayeredPsd(partial,w,h,source),/작업 중인/)
 assert.throws(()=>cutDday(fill,mask,true),/DDAY/)
 const done=cutDday(fill,alphaMask(fill.work),true)
 assert.equal(done.phase,'done');assert.deepEqual(done.layers[0],cut.layers[0]);assert.equal(ddayQa(done).maxChannelError,0)
 const final=writeLayeredPsd(w,h,source,ddaySemanticPlan(done),done.layers)
 const psd=readPsd(final,{useRawData:true,useImageData:true,skipCompositeImageData:true})
 assert(psd.children?.every(l=>!l.hidden))
 assert.deepEqual(getLayerImageData(psd.children!.at(-1)!)!.data,new Uint8ClampedArray(cut.layers[0].rgba))
 const reopened=readLayeredPsd(final,w,h,source)
 assert.deepEqual(reopened.parts.find(p=>p.id==='bangs')?.box,cut.layers[0].box)
 assert.deepEqual(reopened.parts.find(p=>p.id==='bangs')?.rgba,new Uint8Array(cut.layers[0].rgba))
 assert.deepEqual(new Uint8Array(src),initial.original)
})

test('DDAY keeps generated graded alpha only within fully opaque removed area',()=>{
 const w=8,h=8,src=new Uint8Array(w*h*4);src.set([40,60,80,255],4*(2*w+2));src.set([40,60,80,255],4*(2*w+3));src.set([90,100,120,255],4*(3*w+3));
 const plan=ddayPlan.parse({parts:[{id:'overlay',name:'Overlay',role:'accessory',side:'center',region:[.1,.1,.7,.7]},{id:'back',name:'Back',role:'torso',side:'center',region:[.1,.1,.7,.7]}]});const state=makeDdayState(w,h,src,plan),mask=new Uint8Array(w*h);mask[2*w+2]=255;mask[2*w+3]=255;const cut=cutDday(state,mask),image=new Uint8Array(src.length);image.set([180,120,160,94],4*(2*w+2));image.set([10,20,30,250],4*(3*w+3));const fill=fillDday(cut,image);assert.deepEqual([...fill.work.slice(4*(2*w+2),4*(2*w+2)+4)],[180,120,160,94]);assert.deepEqual([...fill.work.slice(4*(3*w+3),4*(3*w+3)+4)],[90,100,120,255]);assert.equal(ddayQa(fill).maxChannelError,0)
})

test('quality regeneration uses only the approved semantic part, returns excluded skin, and locks other pixels',()=>{
 const w=12,h=12,source=new Uint8Array(w*h*4),at=(x:number,y:number)=>(y*w+x)*4
 const skin=[210,155,130,255],hair=[20,30,40,255],collar=[250,250,250,255],clean=[240,180,160,255]
 for(let y=2;y<10;y++)for(let x=2;x<10;x++)source.set(y<4?hair:y<8?skin:collar,at(x,y))
 const plan=ddayPlan.parse({parts:[
  {id:'hair',name:'Bangs',role:'front_hair',side:'center',region:[0,0,1,.5],revealTarget:{name:'Face',region:[.16,.16,.84,.67]}},
  {id:'face',name:'Face',role:'face',side:'center',region:[.16,.16,.84,.67]},
  {id:'collar',name:'Collar',role:'accessory',side:'center',region:[.16,.66,.84,.84]}]})
 const s=makeDdayState(w,h,source,plan,'quality')
 const cutout=new Uint8Array(source.length)
 for(let y=2;y<4;y++)for(let x=2;x<10;x++)cutout.set([10,20,30,x===2?200:255],at(x,y))
 // The clean cutout excludes original skin that was inside the rough region.
 const cut=cutDday(s,maskFromCandidate(s,cutout),false,cutout)
 assert.deepEqual([...cut.work.slice(at(4,4),at(4,4)+4)],skin)
 assert.equal(cut.layers[0].rgba[3],200)
 assert.deepEqual(undoLatestDdayCut(cut,s).work,s.work)
 const broad=new Uint8Array(source.length)
 for(let y=1;y<11;y++)for(let x=1;x<11;x++)broad.set(clean,at(x,y))
 const proposed=new Uint8Array(w*h).fill(255)
 const fence=qualityOwnership(cut,proposed,{x:0,y:0,width:w,height:h},plan.parts[1],true)
 // A collar pixel is inside the rough bounding rectangle due to rounding;
 // the actual reviewed mask excludes it even if broad draft paints it.
 for(let i=0;i<fence.length;i++)if(Math.floor(i/w)>=8)fence[i]=0
 const fill=fillDday(cut,broad,fence)
 assert.deepEqual([...fill.work.slice(at(5,5),at(5,5)+4)],clean)
 assert.deepEqual([...fill.work.slice(at(5,9),at(5,9)+4)],collar)
 assert.equal(fill.work[at(1,1)+3],0)
 assert.deepEqual(fill.layers[0],cut.layers[0])
 for(let i=0;i<w*h;i++)if(!fence[i]&&!cut.hole[i])assert.deepEqual(fill.work.subarray(i*4,i*4+4),cut.work.subarray(i*4,i*4+4))
 assert(fill.draft[5*w+5]);assert(ddayQa(fill).rgbaMatchRate<1)
 const nextCutout=new Uint8Array(source.length)
 for(let y=2;y<8;y++)for(let x=2;x<10;x++)nextCutout.set([1,2,3,255],at(x,y))
 const second=cutDday(fill,maskFromCandidate(fill,nextCutout),false,nextCutout)
 const b=second.layers[1].box,idx=((5-b.y)*b.width+5-b.x)*4
 assert.deepEqual([...second.layers[1].rgba.slice(idx,idx+4)],clean,'approved coherent interior draft must survive the next cut')
 assert.deepEqual(second.layers[0],cut.layers[0])
 assert.deepEqual([...second.work.slice(at(5,9),at(5,9)+4)],collar)
})
test('quality semantic mask refuses disconnected automatic islands',()=>{
 const mask=new Uint8Array(64),hole=new Uint8Array(64)
 hole[18]=255;mask[18]=255;mask[19]=255;mask[27]=255;mask[61]=255
 const connected=connectedReveal(mask,hole,8,8)
 assert.deepEqual([...connected.entries()].filter(([,v])=>v).map(([i])=>i),[18,19,27])
})


test('DDAY accepts actual structured nullable hints and long semantic descriptions without changing coordinates',()=>{
 const description='가려진 면을 복원한다. '.repeat(20)
 assert(description.length>240)
 const tail={id:'tail',name:'Tail',role:'tail',side:'right',region:[.1,.2,.8,.9],samPoints:[[.3,.4,1],[.7,.5,0]],description,excludes:'chair',contextRegion:null,revealTarget:null,visibleRegion:null,visibleArea:null,hiddenFraction:null,needsRestore:false}
 const other={id:'chair',name:'Chair',role:'other',side:'center',region:[.2,.3,.9,1],contextRegion:null,revealTarget:null}
 const plan=ddayPlan.parse({parts:[tail,other]})
 assert.equal(plan.parts[0].description,description);assert.deepEqual(plan.parts[0].region,tail.region);assert.deepEqual(plan.parts[0].samPoints,tail.samPoints)
 assert.equal(plan.parts[0].contextRegion,undefined);assert.equal(plan.parts[1].revealTarget,undefined)
 const error=ddayPlan.safeParse({parts:[tail,{...other,region:[.9,.3,.2,1]}]})
 assert(!error.success);assert.match(ddayPlanErrorDetail(error.error),/파트 2번.*region/)
 assert(!ddayPlan.safeParse({parts:[tail,{...other,description:'x'.repeat(1001)}]}).success)
 assert(!ddayPlan.safeParse({parts:[tail,{...other,id:'tail'}]}).success)
})
