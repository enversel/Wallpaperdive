import assert from 'node:assert/strict'
import test from 'node:test'
import {normalizeOpaqueInterior} from '../packages/alpha-normalize.ts'
test('near-opaque interior derives a separate opaque work image without changing RGB, edge transparency, or source',()=>{
 const w=7,h=7,raw=new Uint8Array(w*h*4)
 for(let y=1;y<6;y++)for(let x=1;x<6;x++){
  const p=(y*w+x)*4
  raw.set([x*20,y*20,30,253],p)
 }
 raw[(2*w+2)*4+3]=252
 const before=new Uint8Array(raw)
 const {rgba,changed}=normalizeOpaqueInterior(raw,w,h)
 assert.equal(changed,9)
 assert.deepEqual(raw,before)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4
  assert.deepEqual(rgba.slice(i,i+3),raw.slice(i,i+3))
  assert.equal(rgba[i+3],x>=2&&x<=4&&y>=2&&y<=4?255:raw[i+3])
 }
})
