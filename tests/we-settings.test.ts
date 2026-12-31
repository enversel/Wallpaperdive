import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,project} from '../packages/schema'
import {defaultView,merge,propertyGuide,scalarValues,recommendedProperties} from '../packages/properties'
import {patchWeProject} from '../packages/we-settings'

test('native property patch preserves editor-owned data, old properties and translations; keeps stable keys',()=>{
  const p=blank('example')
  const old={type:'web',file:'index.html',title:'existing',workshopid:'123',workshopurl:'https://example.invalid',preview:'preview.gif',version:7,tags:['Anime'],ratingsex:'none',ratingviolence:'none',contentrating:'Everyone',general:{supportsaudioprocessing:true,properties:{schemecolor:{type:'color',value:'1 1 1'},wd_clock:{type:'bool',value:false,order:100},unrelated:{type:'bool',value:true,order:101}},localization:{'en-us':{user_existing:'Existing'}}}}
  const before=structuredClone(old)
  const result=patchWeProject(old,p) as typeof old
  assert.deepEqual(old,before)
  assert.deepEqual({...result,general:old.general},old)
  assert.deepEqual(result.general.properties.schemecolor,old.general.properties.schemecolor)
  assert.deepEqual(result.general.properties.wd_clock,old.general.properties.wd_clock)
  assert.deepEqual(result.general.properties.unrelated,old.general.properties.unrelated)
  assert.equal(result.general.supportsaudioprocessing,true)
  assert.equal(result.general.localization['en-us'].user_existing,'Existing')
  const added=Object.entries(result.general.properties).filter(([key])=>!Object.hasOwn(old.general.properties,key))
  assert.equal(added.length,p.properties.length-1)
  // Applying the patch twice is idempotent.
  assert.deepEqual(patchWeProject(result,p),result)
  assert.throws(()=>patchWeProject({type:'web',file:'wrong.html',general:old.general},p))
  assert.throws(()=>patchWeProject({...old,general:{properties:{schemecolor:{},wd_clock:{type:'slider'}}}},p),/충돌/)
  const guide=propertyGuide(p)
  assert.equal(guide.properties.wd_clock_style.condition,'wd_clock.value == true')
  assert.equal(guide.localization['en-us'].user_wd_clock_style_bold,'Bold digital')
  assert(project.safeParse({...p,properties:recommendedProperties}).success)
})
test('validated scalar settings update shared canvas effects and subject without permitting file paths or invalid data',()=>{
  const p=blank('test'),view=defaultView()
  const values=scalarValues(p,{wd_fit:{value:'contain'},wd_scene_scale:{value:75},wd_clock:{value:true},wd_clock_size:{value:1000},wd_clock_color:{value:'0 1 0'},wd_clock_style:{value:'roman'},wd_clock_x:{value:64},wd_motion_speed:{value:150},wd_subject_scale:{value:90},wd_subject_rotation:{value:-30},wd_subject_x:{value:5},wd_reactions:{value:false},wd_background:{value:'C%3A/private.png'},wd_amount:{value:NaN},wd_weather:{value:'invalid'}})
  merge(p,values,()=>assert.fail('no path'),undefined,view)
  assert.equal(p.fit,'contain');assert.equal(p.effects.clock,true);assert.equal(p.effects.clockColor,'#00ff00');assert.equal(p.effects.clockSize,.25)
  assert.equal(p.effects.clockStyle,'roman');assert.equal(p.effects.cx,.64);assert.equal(p.effects.count,80)
  assert.deepEqual(view,{scale:90,x:5,y:0,rotation:-30,reactions:false,motionSpeed:150,sceneScale:75})
  assert(!('wd_background' in values));assert(!('wd_weather' in values))
})
