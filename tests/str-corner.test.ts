import {test} from 'node:test'
import assert from 'node:assert/strict'
import {strCornerGuard,pruneStrCornerMask,cleanStrCornerDocument} from '../packages/str-corner.ts'
import {layerFromMask,layerMask,type Wpdl,type ULayer} from '../packages/ueco.ts'
const w=256,h=256,n=w*h
function rect(m:Uint8Array,x:number,y:number,ww:number,hh:number){for(let j=y;j<y+hh;j++)m.fill(1,j*w+x,j*w+x+ww)}
function fixture(){const body=new Uint8Array(n);rect(body,90,40,100,180);return body}
const total=(m:Uint8Array)=>m.reduce((a,b)=>a+b,0)
test('small four-corner residues removed without altering original immutable mask or nearby eyes',()=>{
 const body=fixture(),candidate=new Uint8Array(n)
 rect(candidate,0,0,3,3);rect(candidate,253,0,3,2);rect(candidate,0,253,2,3);rect(candidate,254,254,2,2)
 rect(candidate,100,70,2,3);rect(candidate,120,70,2,3)
 const clean=candidate.slice(),guard=strCornerGuard([body,candidate],w,h)
 assert.equal(pruneStrCornerMask(clean,w,h,guard),25)
 assert.equal(total(clean),12)
 assert.equal(total(candidate),37)
 assert.ok(clean[70*w+100])
 assert.ok(clean[70*w+120])
})
test('keep real edge art, nearby isolated corner accessory, oversized islands and connected fringe',()=>{
 const body=fixture();rect(body,0,22,40,80)
 const candidate=new Uint8Array(n)
 rect(candidate,0,0,2,2) // near foreground of another layer
 rect(candidate,244,0,12,12) // substantial corner part
 // real foreground at bottom left extends beyond corner box, including diagonal connection
 for(let k=0;k<20;k++)candidate[(h-1-k)*w+k]=1
 rect(candidate,0,h-1,1,1)
 const saved=candidate.slice(),guard=strCornerGuard([body,candidate],w,h)
 assert.equal(pruneStrCornerMask(candidate,w,h,guard),0)
 assert.deepEqual(candidate,saved)
})
test('skip cleanup when central support cannot establish a reliable foreground',()=>{
 const candidate=new Uint8Array(n);rect(candidate,0,0,3,3)
 assert.equal(pruneStrCornerMask(candidate,w,h,strCornerGuard([candidate],w,h)),0)
})
test('existing WPDL action cleans untouched candidate mask exactly and preserves manual and brushed layers',()=>{
 const body=fixture(),noise=new Uint8Array(n);rect(noise,0,0,2,3);rect(noise,90,60,5,5)
 const cornerOnly=new Uint8Array(n);rect(cornerOnly,254,254,2,2)
 function layer(id:string,mask:Uint8Array,candidate:string|null,strokes:ULayer['strokes']=[]):ULayer{return {id,name:id,role:'accessory',side:'center',...layerFromMask(mask,w,h),strCandidate:candidate,strokes}}
 const d:Wpdl={format:'WPDL',version:1,asset:'a'.repeat(64)+'.png',width:w,height:h,excludeUnassigned:true,initialCap:11,strJob:'b'.repeat(64),layers:[layer('body',body,'body'),layer('auto',noise,'auto'),layer('manual',noise,null),layer('brush',noise,'brush',[{erase:false,radius:1,points:[[90,60]]}]),layer('noise',cornerOnly,'noise')]}
 const snapshot=JSON.stringify(d),result=cleanStrCornerDocument(d)
 assert.equal(result.removedPixels,10);assert.equal(result.removedLayers,1)
 assert.equal(result.document.layers.length,4)
 const expected=noise.slice();for(let y=0;y<3;y++)expected.fill(0,y*w,y*w+2)
 assert.deepEqual(layerMask(w,h,result.document.layers[1]),expected)
 assert.strictEqual(result.document.layers[0],d.layers[0])
 assert.strictEqual(result.document.layers[2],d.layers[2])
 assert.strictEqual(result.document.layers[3],d.layers[3])
 assert.equal(JSON.stringify(d),snapshot)
})
test('STR initial document cleans masks before contour tracing and preserves RGBA and Marigold bytes',async()=>{
 const {strInitialDocument}=await import('../apps/server/str.ts')
 const {asset}=await import('../packages/schema.ts')
 const a=asset.parse({id:'a'.repeat(64)+'.png',name:'fixture',source:'fixture.png',width:w,height:h,alpha:true,bytes:1})
 const rgba=Buffer.alloc(n*4),depth=Buffer.alloc(n,128),main=fixture()
 rect(main,0,0,3,3)
 for(let i=0;i<n;i++)if(main[i])rgba.set([170,150,130,255],4*i)
 rgba.set([170,150,130,5],4*(40*w+89)) // attached antialias fringe
 const original=Buffer.from(rgba),originalDepth=Buffer.from(depth)
 const d=strInitialDocument(a,'b'.repeat(64),'',[{id:'st_body',name:'body',role:'torso',rgba,depth,meanDepth:.5}])
 const mask=layerMask(w,h,d.layers[0])
 assert.equal(total(mask),18001)
 assert.equal(mask[0],0)
 assert.equal(mask[40*w+89],1)
 assert.deepEqual(rgba,original)
 assert.deepEqual(depth,originalDepth)
})

test('STR semantic eye/brow class never acquires an invented screen side from pair centroid',async()=>{
 const {strInitialDocument}=await import('../apps/server/str.ts'),{asset}=await import('../packages/schema.ts')
 const a=asset.parse({id:'a'.repeat(64)+'.png',name:'fixture',source:'fixture.png',width:w,height:h,alpha:true,bytes:1})
 const mask=new Uint8Array(n);rect(mask,95,62,14,9);rect(mask,150,68,25,12)
 const rgba=Buffer.alloc(n*4);for(let i=0;i<n;i++)if(mask[i])rgba.set([40,40,40,255],4*i)
 const depth=Buffer.alloc(n,128),d=strInitialDocument(a,'b'.repeat(64),'',[{id:'st_eyelash',name:'eyelash',role:'eye',rgba,depth,meanDepth:.5},{id:'st_eyebrow',name:'eyebrow',role:'brow',rgba,depth,meanDepth:.5}])
 assert(d.layers.every(l=>l.side==='center'));for(const l of d.layers)assert.deepEqual(layerMask(w,h,l),mask)
})
