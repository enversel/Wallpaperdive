import assert from 'node:assert/strict'
import {test} from 'node:test'
import {newWpdl,wpdlSchema,makeUecoPlan,autoHiddenMask,brushMask,uecoRaster,hiddenQuality,type ULayer} from '../packages/ueco.ts'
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
