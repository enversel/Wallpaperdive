import {test} from 'node:test'
import assert from 'node:assert/strict'
import {foregroundFrame,foregroundAlphaStats,applyForegroundAlpha,refineForegroundEdges} from '../packages/dday-foreground.ts'
test('tall foreground native aspect frame and transparent margins',()=>{
 const f=foregroundFrame(1000,2167)
 assert.equal(f.height,976);assert.equal(f.y,24);assert.equal(f.width,450);assert.equal(f.x,287)
})
test('reject opaque, missing and frame-overflow masks; accept true alpha',()=>{
 const w=10,h=10,f={x:2,y:2,width:6,height:6},rgba=new Uint8Array(w*h*4)
 assert(!foregroundAlphaStats(rgba,w,h,f).valid)
 for(let i=3;i<rgba.length;i+=4)rgba[i]=255
 assert(!foregroundAlphaStats(rgba,w,h,f).valid)
 rgba.fill(0);for(let y=3;y<7;y++)for(let x=3;x<7;x++)rgba[(y*w+x)*4+3]=255
 assert(foregroundAlphaStats(rgba,w,h,f).valid)
 for(let x=0;x<10;x++)rgba[x*4+3]=255
 assert(!foregroundAlphaStats(rgba,w,h,f).valid)
})
test('foreground alpha applies to exact original RGB at unchanged source coordinate',()=>{
 const original=Uint8Array.from([220,5,80,255,2,8,12,255,100,101,102,255,4,8,12,128]),mask=Uint8Array.from([1,1,1,0,9,9,9,255,1,1,1,128,9,9,9,128])
 assert.deepEqual([...applyForegroundAlpha(original,mask,2,2)],[0,0,0,0,2,8,12,255,100,101,102,128,4,8,12,64])
 assert.deepEqual([...original.slice(0,4)],[220,5,80,255])
})

test('native edge trim removes clear background-color halo, never expands alpha or alters foreground RGB',()=>{
 const w=12,h=12,original=new Uint8Array(w*h*4),mask=new Uint8Array(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const at=(y*w+x)*4,inside=x>=3&&x<=7&&y>=3&&y<=8
  original.set(inside?[40,50,70,255]:[255,119,170,255],at)
  if(x>=3&&x<=8&&y>=3&&y<=8)mask[at+3]=255
 }
 const r=refineForegroundEdges(original,mask,w,h)
 assert(r.trimmed>0);assert.equal(r.mask[(5*w+8)*4+3],0);assert.equal(r.mask[(5*w+7)*4+3],255)
 assert(r.mask.every((v,i)=>i%4!==3||v<=mask[i]))
 const applied=applyForegroundAlpha(original,r.mask,w,h)
 assert.deepEqual([...applied.subarray((5*w+7)*4,(5*w+7)*4+4)],[40,50,70,255])
 const ambiguous=refineForegroundEdges(new Uint8Array(w*h*4).fill(255),mask,w,h)
 assert.equal(ambiguous.trimmed,0)
})
