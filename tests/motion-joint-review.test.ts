import test from 'node:test'
import assert from 'node:assert/strict'
import {alphaGap} from '../apps/server/motion-joint-review.ts'
test('joint alpha gap ignores color, distinguishes overlap, touch and separated seam',()=>{
 const w=12,h=12,a=new Uint8Array(w*h*4),b=new Uint8Array(w*h*4)
 const fill=(dst:Uint8Array,x:number,y:number,alpha:number)=>dst.set([60,20,200,alpha],(y*w+x)*4)
 fill(a,3,5,255)
 assert.equal(alphaGap(a,b,w,h),undefined)
 fill(b,3,5,255);assert.equal(alphaGap(a,b,w,h),0)
 b.fill(0);fill(b,4,6,255);assert.equal(alphaGap(a,b,w,h),1)
 b.fill(0);fill(b,8,8,255);assert.equal(alphaGap(a,b,w,h),5)
 b.fill(0);fill(b,3,5,5);assert.equal(alphaGap(a,b,w,h),undefined)
})
