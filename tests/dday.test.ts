import assert from 'node:assert/strict'
import {test} from 'node:test'
import {makeDdayState,cutDday,fillDday,ddayQa,ddayComposite,alphaMask,maskFromCandidate,applyMaskStrokes,ddayPlan} from '../packages/dday.ts'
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
