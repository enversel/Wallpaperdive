import test from 'node:test'
import assert from 'node:assert/strict'
import {applyWholeVisible} from '../apps/server/str-repair.ts'
import type {UMask} from '../packages/ueco.ts'
test('whole redraw changes visible RGB only where supported, retaining native alpha and missing pixels',()=>{
 const mask={visible:Uint8Array.of(1,1,0,0),hidden:Uint8Array.of(0,0,1,0)} as UMask
 const rgba=Uint8Array.of(10,20,30,123,40,50,60,255,70,80,90,255,0,0,0,0)
 const whole=Uint8Array.of(100,110,120,250,8,9,10,0,70,80,90,255,255,0,0,255)
 const result=applyWholeVisible(mask,rgba,whole)
 assert.deepEqual(result,{replaced:1,fallback:1})
 assert.deepEqual([...rgba],[100,110,120,123,40,50,60,255,70,80,90,255,0,0,0,0])
})
