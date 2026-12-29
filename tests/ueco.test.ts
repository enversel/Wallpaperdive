import assert from 'node:assert/strict'
import {test} from 'node:test'
import {newWpdl,wpdlSchema,makeUecoPlan,autoHiddenMask,brushMask,layerFromMask,layerMask,maskContours,boundaryTrimap,uecoRaster,hiddenQuality,type ULayer} from '../packages/ueco.ts'
import {compositeParts} from '../packages/decomposition.ts'
import {writeLayeredPsd,readLayeredPsd} from '../apps/server/psd.ts'
import {ddaySemanticPlan,type DdayState} from '../packages/dday.ts'
const w=32,h=32,asset='a'.repeat(64)+'.png'
const rect=(x:number,y:number,r:number,b:number):ULayer['points']=>[[x,y],[r,y],[r,b],[x,b]]
function fixture(){const d=newWpdl(asset,w,h);d.layers=d.layers.slice(0,2);Object.assign(d.layers[0],{points:rect(3,3,20,14),closed:true});Object.assign(d.layers[1],{points:rect(9,8,26,26),closed:true})
 const src=new Uint8Array(w*h*4)
 for(let y=8;y<26;y++)for(let x=9;x<26;x++)src.set([50,100,150,255],(y*w+x)*4)
 for(let y=3;y<14;y++)for(let x=3;x<20;x++)src.set([230,40,70,255],(y*w+x)*4)
 return {d,src}
}
test('UECO defaults, WPDL roundtrip and exact automatic top/bottom intersection',()=>{
 const {d,src}=fixture();assert.equal(newWpdl(asset,w,h).layers.length,21);assert.deepEqual(wpdlSchema.parse(JSON.parse(JSON.stringify(d))),d)
 const m=autoHiddenMask(d,d.layers[1].id,src);assert.equal(m.reduce((n,v)=>n+v,0),66)
 const plan=makeUecoPlan(d,src);assert.equal(plan.unassigned,0);assert.equal(plan.parts[0].hiddenCount,0);assert.equal(plan.parts[1].hiddenCount,66);assert.equal(plan.groups.length,1)
 const reverse={...d,layers:d.layers.slice().reverse()};const p2=makeUecoPlan(reverse,src)
 assert.equal(p2.parts[0].hiddenCount,0);assert.equal(p2.parts[1].hiddenCount,66)
 d.layers[1].strokes=[{erase:true,radius:2,points:[[14,10]]}];const p3=makeUecoPlan(d,src)
 assert(p3.parts[1].hiddenCount<66);assert.equal(p3.parts[1].visibleCount,plan.parts[1].visibleCount)
 assert.equal(brushMask(w,h,d.layers[1].strokes,m).reduce((n,v)=>n+v,0),p3.parts[1].hiddenCount)
})
test('UECO generated hostile color cannot alter visible RGBA or leak outside brush; PSD roundtrip',()=>{
 const {d,src}=fixture();const p=makeUecoPlan(d,src)
 const parts=p.parts.map((v,i)=>{const c=new Uint8Array(v.box.width*v.box.height*4);for(let j=0;j<c.length;j+=4)c.set([0,255,0,255],j);const result=uecoRaster(src,w,v,p.parts.length-i,{rgba:c,box:v.box});assert.equal(result.missing,0);return result.part})
 assert.deepEqual(compositeParts(w,h,parts),src)
 for(const part of parts)for(let j=0;j<part.visibleMask.length;j++)if(part.visibleMask[j]){const x=part.box.x+j%part.box.width,y=part.box.y+Math.floor(j/part.box.width);assert.deepEqual(part.rgba.slice(j*4,j*4+4),src.slice((y*w+x)*4,(y*w+x)*4+4))}
 const manual=ddaySemanticPlan({width:w,height:h,layers:parts} as DdayState),psd=writeLayeredPsd(w,h,asset,manual,parts,true),again=readLayeredPsd(psd,w,h,asset)
 assert.deepEqual(compositeParts(w,h,again.parts),src);assert.deepEqual(again.parts.map(p=>p.id),[d.layers[1].id,d.layers[0].id])
})
test('UECO near-opaque visible byte copy, invalid brush and explicit omitted background',()=>{
 const {d,src}=fixture();for(let j=3;j<src.length;j+=4)if(src[j])src[j]=253
 d.layers[1].strokes=[{erase:false,radius:2,points:[[30,30]]}];const p=makeUecoPlan(d,src)
 assert(p.parts[1].invalidHidden>0);assert(p.parts[1].partialHidden>0)
 const v=uecoRaster(src,w,p.parts[0],2).part
 assert(v.rgba.some((val,j)=>j%4===3&&val===253))
 d.layers[0].points=[];d.layers[0].closed=false;const q=makeUecoPlan(d,src);assert(q.unassigned>0);assert(q.empty.length)
})

test('UECO distinguishes alpha holes, nearly transparent interiors and textured original occluder imitation',()=>{
 const w=80,h=80,d=newWpdl(asset,w,h);d.layers=d.layers.slice(0,2)
 Object.assign(d.layers[0],{points:rect(2,2,58,58),closed:true});Object.assign(d.layers[1],{points:rect(10,10,72,72),closed:true})
 const src=new Uint8Array(w*h*4)
 for(let y=10;y<72;y++)for(let x=10;x<72;x++)src.set([30,60,90,255],(y*w+x)*4)
 for(let y=2;y<58;y++)for(let x=2;x<58;x++)src.set((x%2)?[240,180,40,255]:[50,30,90,255],(y*w+x)*4)
 const p=makeUecoPlan(d,src).parts[1],b=p.box
 const copy=new Uint8Array(b.width*b.height*4),good=copy.slice(),faint=copy.slice()
 for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){let j=(y*b.width+x)*4,k=((b.y+y)*w+b.x+x)*4;copy.set(src.subarray(k,k+4),j);good.set([0,255,0,253],j);faint.set([0,255,0,100],j)}
 assert(hiddenQuality(src,w,p,copy).copied)
 assert.equal(hiddenQuality(src,w,p,copy).ready,false)
 assert(hiddenQuality(src,w,p,faint).weak>0)
 assert.equal(hiddenQuality(src,w,p,undefined).missing,p.hiddenCount)
 assert.equal(hiddenQuality(src,w,p,good).ready,true)
})

test('STR imported mask is exact: internal holes, disconnected islands and diagonal contact',()=>{
 const w=16,h=16,m=new Uint8Array(w*h),d=newWpdl(asset,w,h)
 for(let y=1;y<12;y++)for(let x=1;x<12;x++)if(!(x>=4&&x<8&&y>=4&&y<8))m[y*w+x]=1
 m[12*w+12]=1;m[13*w+13]=1;m[1*w+14]=1
 Object.assign(d.layers[0],layerFromMask(m,w,h));assert(maskContours(m,w,h).length>=4)
 assert.deepEqual(layerMask(w,h,d.layers[0]),m)
 // Stochastic pixel connectivity regression, incl. pinched vertices.
 let rng=234567
 for(let k=0;k<400;k++){
  const mask=new Uint8Array(36)
  for(let j=0;j<mask.length;j++){rng=(Math.imul(rng,1664525)+1013904223)>>>0;mask[j]=rng>>>31}
  const l={...d.layers[0],...layerFromMask(mask,6,6)}
  assert.deepEqual(layerMask(6,6,l),mask)
 }
})
test('STR boundary trimap snaps only confirmed overlapping narrow source edge, pads hidden support without altering core RGBA',()=>{
 const w=32,h=24,d=newWpdl(asset,w,h);d.layers=d.layers.slice(0,2);d.boundaryPx=3
 Object.assign(d.layers[0],{points:rect(2,2,15,22),closed:true})
 Object.assign(d.layers[1],{points:rect(8,2,28,22),closed:true})
 const src=new Uint8Array(w*h*4)
 for(let y=2;y<22;y++)for(let x=2;x<28;x++)src.set(x<17?[35,25,20,255]:[220,180,130,255],(y*w+x)*4)
 const p=makeUecoPlan(d,src,null),old=makeUecoPlan({...d,boundaryPx:0},src,null)
 assert.equal(old.owner[10*w+16],2);assert.equal(p.owner[10*w+16],1)
 assert.equal(p.owner[10*w+17],2);assert.equal(p.owner[10*w+6],1);assert.equal(p.owner[10*w+24],2);assert.equal(p.owner[0],0)
 const trimap=boundaryTrimap(d,d.layers[0].id,src);assert.equal(trimap[10*w+16],1);assert.equal(trimap[10*w+6],0)
 const lower=p.parts[1],i=(10-lower.box.y)*lower.box.width+6-lower.box.x
 assert.equal(lower.padding?.[i],1);assert.equal(lower.hidden[i],1)
 const auto=autoHiddenMask(d,d.layers[1].id,src);assert.equal(auto[10*w+6],1);assert.equal(auto[10*w+17],0)
 assert.equal(p.groups.length,0)
 const parts=p.parts.map((part,i)=>{const c=new Uint8Array(part.visible.length*4);for(let j=0;j<c.length;j+=4)c.set([0,255,0,255],j);return uecoRaster(src,w,part,p.parts.length-i,{rgba:c,box:part.box}).part})
 assert.deepEqual(compositeParts(w,h,parts),src)
 // Geometry permits editing to override padding.
 d.layers[1].strokes=[{erase:true,radius:1.4,points:[[6.5,10.5]]}]
 const erased=makeUecoPlan(d,src,null).parts[1],e=(10-erased.box.y)*erased.box.width+6-erased.box.x
 assert.equal(erased.hidden[e],0)
})
test('STR WPDL no 30-layer cap or byte-sized ownership overflow',()=>{
 const d=newWpdl(asset,4,4),base=d.layers[0]
 d.layers=Array.from({length:301},(_,i)=>({...base,id:'layer_'+i,points:[],closed:false}))
 Object.assign(d.layers[300],{points:rect(0,0,4,4),closed:true});d.strJob='b'.repeat(64);d.strBrief='test'
 assert.deepEqual(wpdlSchema.parse(JSON.parse(JSON.stringify(d))),d)
 const src=new Uint8Array(4*4*4).fill(255),p=makeUecoPlan(d,src,null)
 assert.equal(p.owner[0],301);assert.equal(p.parts[0].visibleCount,16)
})
