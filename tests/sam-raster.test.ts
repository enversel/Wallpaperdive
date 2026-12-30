import {test} from 'node:test'
import assert from 'node:assert/strict'
import {splitSemantic,compositeParts,type SemanticPart,type RasterOwnership} from '../packages/decomposition.ts'
import {roughSamPrompts} from '../apps/server/sam.ts'
const parts:SemanticPart[]=[
 {id:'thigh',name:'Thigh',role:'thigh',side:'left',parentId:null,zOrder:1,points:[[.2,.2],[.6,.2],[.6,.6],[.2,.6]],pivot:[.4,.4]},
 {id:'shin',name:'Shin',role:'shin',side:'left',parentId:'thigh',zOrder:2,points:[[.4,.4],[.8,.4],[.8,.8],[.4,.8]],pivot:[.5,.5]}
]
test('SAM ownership consumes actual source-space raster, not VLM polygon hints; locks visible RGBA through depth reorder',()=>{
 const w=6,h=6,src=new Uint8Array(w*h*4)
 for(let i=0;i<w*h;i++)src.set([i,72,123,253],4*i)
 src[3]=0
 const owners=new Uint8Array(w*h)
 owners[1]=1;owners[2]=2;owners[8]=1;owners[21]=2;owners[35]=2
 const raster:RasterOwnership={ids:['thigh','shin'],owners,overlapPixels:1}
 const d=splitSemantic(src,w,h,{parts},undefined,raster)
 assert.equal(d.qa.rgbaMatchRate,1)
 assert.equal(d.qa.fallbackVisiblePixels,30)
 assert.equal(d.qa.overlapPixels,1)
 const thigh=d.parts.find(p=>p.id==='thigh')!
 assert.equal(thigh.box.y,0)
 assert.equal(thigh.visiblePixels,2)
 assert.deepEqual([...thigh.rgba.slice(0,4)],[1,72,123,253])
 const fore=d.parts.find(p=>p.id==='shin')!
 assert.equal(fore.visiblePixels,3)
 assert.equal(fore.box.x,2)
 assert.equal(fore.box.y,0)
 const reordered=splitSemantic(src,w,h,{parts:parts.map(p=>({...p,zOrder:3-p.zOrder}))},{parts},raster)
 for(const p of d.parts){const q=reordered.parts.find(v=>v.id===p.id)!;assert.deepEqual(q.rgba,p.rgba);assert.deepEqual(q.visibleMask,p.visibleMask);assert.deepEqual(q.box,p.box)}
 const composed=compositeParts(w,h,reordered.parts)
 for(let i=1;i<w*h;i++)assert.deepEqual(composed.slice(i*4,i*4+4),src.slice(i*4,i*4+4))
 assert.throws(()=>splitSemantic(src,w,h,{parts},undefined,{...raster,ids:['thigh','thigh']}),/SAM/)
 const invalid=owners.slice();invalid[0]=1
 assert.throws(()=>splitSemantic(src,w,h,{parts},undefined,{...raster,owners:invalid}),/SAM/)
})
test('SAM hints use original image dimensions and independent lower limb parts',()=>{
 const prompt=roughSamPrompts({parts},100,200)
 assert.deepEqual(prompt.map(p=>p.id),['thigh','shin'])
 assert.deepEqual(prompt[0].box,[20,40,59,119])
 assert.ok(prompt[0].points.every(([x,y,label])=>x>=20&&x<=59&&y>=40&&y<=119&&label===1))
})

test('near-opaque source occluder cannot be filled without changing exact RGBA',()=>{
 const w=6,h=6,src=new Uint8Array(w*h*4)
 for(let i=0;i<w*h;i++)src.set([i,72,123,253],4*i)
 const owners=new Uint8Array(w*h);owners[7]=1;owners[14]=2
 const raster:RasterOwnership={ids:['thigh','shin'],owners,overlapPixels:0}
 const plan={parts:[{...parts[0],occludedBy:['shin'],repairPoints:[[.2,.2],[.8,.2],[.8,.8],[.2,.8]]},parts[1]]}
 const d=splitSemantic(src,w,h,plan,undefined,raster)
 assert.equal(d.parts.find(p=>p.id==='thigh')!.repairPixels,0)
 assert.equal(d.qa.rgbaMatchRate,1)
 assert.ok(d.qa.warnings.some(v=>v.includes('불투명')))
})
