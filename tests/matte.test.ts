import {test} from 'node:test'
import assert from 'node:assert/strict'
import {keyBackground} from '../packages/matte'
test('chroma key removes connected outer background but preserves separated subject colors and original bytes',()=>{
  const pixels=new Uint8ClampedArray(5*5*4)
  for(let i=0;i<25;i++)pixels.set([255,0,255,255],i*4)
  for(let y=1;y<4;y++)for(let x=1;x<4;x++)pixels.set([20,40,60,255],(y*5+x)*4)
  pixels.set([255,0,255,255],(2*5+2)*4)
  const old=pixels.slice(), result=keyBackground(pixels,5,5,'#ff00ff',0)
  assert.equal(result.removed,16);assert.equal(result.visible,9)
  assert.deepEqual([...result.rgba.slice((2*5+2)*4,(2*5+2)*4+4)],[255,0,255,255])
  assert.deepEqual(pixels,old)
  assert.throws(()=>keyBackground(pixels,5,5,'#ffffff',0))
  assert.throws(()=>keyBackground(new Uint8Array([255,0,255,255]),1,1,'#ff00ff',0))
})
