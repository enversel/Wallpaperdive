import test from 'node:test'
import assert from 'node:assert/strict'
import {wholeSeamMask,extendWholeMask,fillWholeSeams} from '../packages/str-whole-seam.ts'
import type {UMask} from '../packages/ueco.ts'

test('whole redraw bridges only an opposed visible/hidden crack under opaque upper owner',()=>{
 const w=16,h=7,n=w*h,visible=new Uint8Array(n),hidden=new Uint8Array(n),owner=new Uint32Array(n),source=new Uint8Array(n*4).fill(255)
 const pixel=(x:number,y:number)=>y*w+x
 for(let y=1;y<=5;y++){
  for(let x=1;x<=3;x++){visible[pixel(x,y)]=1;owner[pixel(x,y)]=2}
  for(let x=6;x<=8;x++){hidden[pixel(x,y)]=1;owner[pixel(x,y)]=1}
 }
 for(const x of [4,5]){owner[pixel(x,1)]=1;owner[pixel(x,2)]=3;owner[pixel(x,3)]=0;owner[pixel(x,4)]=1;source[pixel(x,4)*4+3]=128;owner[pixel(x,5)]=1}
 const part={box:{x:0,y:0,width:w,height:h},visible,hidden,visibleCount:15,hiddenCount:15} as UMask
 const bridge=wholeSeamMask(part,owner,source,w,2)
 assert.deepEqual([...bridge.entries()].filter(([,v])=>v).map(([i])=>i),[pixel(4,1),pixel(5,1),pixel(4,5),pixel(5,5)])
 const mask=extendWholeMask(part,bridge)
 assert.equal(mask.hiddenCount,19);assert.equal(mask.padding![pixel(5,1)],1);assert.equal(part.hidden[pixel(5,1)],0);assert.deepEqual(mask.visible,visible)
 const whole=new Uint8Array(n*4)
 for(let i=0;i<n;i++){if(visible[i])whole.set([200,100,80,255],i*4);if(hidden[i])whole.set([220,160,100,255],i*4)}
 whole.set([12,23,34,255],pixel(4,1)*4)
 const result=fillWholeSeams(part,whole,bridge);assert.equal(result.filled,3);assert.equal(result.generated,1)
 assert.deepEqual([...result.rgba.subarray(pixel(4,1)*4,pixel(4,1)*4+4)],[12,23,34,255])
 assert.deepEqual([...result.rgba.subarray(pixel(5,1)*4,pixel(5,1)*4+4)],[213,140,93,255])
 assert.equal(result.rgba[pixel(4,2)*4+3],0);assert.equal(result.rgba[pixel(4,3)*4+3],0);assert.equal(result.rgba[pixel(4,4)*4+3],0)
 assert.equal(whole[pixel(5,1)*4+3],0)
 const missing=new Uint8Array(whole);for(let i=0;i<n;i++)if(hidden[i])missing.fill(0,i*4,i*4+4)
 assert.equal(fillWholeSeams(part,missing,bridge).filled,0)
 assert.equal(wholeSeamMask({...part,hiddenCount:0},owner,source,w,2).some(Boolean),false)
})
