import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank } from '../packages/schema'
import { applyImportedProperties, inspectAtlas, inspectProperties } from '../packages/we-import'

test('WE import uses compatible property types and values without carrying external paths or code', () => {
  const p = blank('test')
  const source = { general: { properties: {
    wd_clock: { type: 'bool', value: true, condition: 'never copy this' },
    wd_amount: { type: 'slider', value: 45 },
    wd_speed: { type: 'slider', value: 1000 },
    wd_weather: { type: 'combo', value: 'snow' },
    wd_color: { type: 'color', value: '0.2 0.3 1' },
    wd_background: { type: 'file', value: 'C:/private.png' },
    arbitrary: { type: 'textinput', value: 'arbitrary JS' },
  } } }
  const c = inspectProperties(p, source)
  assert.deepEqual(c.filter(v=>v.compatible).map(v=>v.key), ['wd_clock','wd_amount','wd_weather','wd_color'])
  const patch = applyImportedProperties(p, source, c.map(v=>v.key))
  assert.equal(p.effects.clock, false)
  assert.equal(patch.effects?.clock,true)
  assert.equal(patch.effects?.count,45)
  assert.equal(patch.effects?.weather,'snow')
  assert.equal(patch.effects?.tint,'#334dff')
  assert.doesNotMatch(JSON.stringify(patch), /private\.png|arbitrary JS|never copy/)
})

test('Spine atlas summary recognizes pages and regions but never resolves file paths', () => {
  const pages = inspectAtlas('first.png\nsize: 2048,2048\nfilter: Linear,Linear\nhead\n  bounds: 0,0,20,20\narm\n  rotate: 90\n\nsecond.png\nsize: 1024,1024\nbody\n  xy: 0,0\n  size: 40,40')
  assert.deepEqual(pages, [{name:'first.png',regions:['head','arm']},{name:'second.png',regions:['body']}])
})

test('screen fit imports valid editor defaults and refuses unsupported fit and global zoom values',()=>{
  const p=blank('ultrawide')
  const source={general:{properties:{wd_fit:{type:'combo',value:'contain'},wd_scene_scale:{type:'slider',value:75}}}}
  const list=inspectProperties(p,source)
  assert.equal(list[0].compatible,true)
  assert.equal(list[1].compatible,false)
  assert.equal(applyImportedProperties(p,source,['wd_fit']).fit,'contain')
  assert.equal(p.fit,'cover')
  assert.equal(inspectProperties(p,{general:{properties:{wd_fit:{type:'combo',value:'invalid'}}}})[0].compatible,false)
})
