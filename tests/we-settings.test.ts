import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blank,project} from '../packages/schema'
import {defaultView,merge,propertyGuide,scalarValues,recommendedProperties,mediaProperties,definitions} from '../packages/properties'
import {patchWeProject} from '../packages/we-settings'
import {weLocales,resolveWeLocale} from '../packages/wallpaper-i18n'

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

test('all Wallpaper Engine languages have stable complete property and option tokens; user translations survive',()=>{
  const p=blank('자작 배경')
  p.properties=[...new Set([...recommendedProperties,...mediaProperties,'wd_caption','wd_opacity','wd_background','wd_folder'] as const)]
  p.effects.caption='내 문구'
  const snapshot=structuredClone(p)
  const g=propertyGuide(p),codes=['ko-kr','en-us','zh-chs','ja-jp','ru-ru','es-419','es-es','pt-br','pt-pt','de-de','fr-fr','pl-pl']
  assert.deepEqual(Object.keys(g.localization).sort(),codes.sort())
  for(const code of codes){
    assert.deepEqual(Object.keys(g.localization[code]).sort(),Object.keys(g.localization['en-us']).sort())
    for(const t of Object.values(g.localization[code]))assert(t.trim())
    assert.equal(g.properties.wd_caption.value,'내 문구')
  }
  for(const [code,locale] of Object.entries(weLocales))assert.equal(resolveWeLocale(code),locale)
  assert.equal(resolveWeLocale('zh-cht'),'en-US');assert.equal(resolveWeLocale('xx'),'en-US')
  assert.equal(g.localization['ja-jp'].user_wd_clock,'時計を表示')
  assert.equal(g.localization['de-de'].user_wd_weather_rain,'Regen')
  assert.deepEqual(g.localization['es-es'],g.localization['es-419'])
  assert.deepEqual(g.localization['pt-pt'],g.localization['pt-br'])
  const old={file:'index.html',workshopid:'123',general:{properties:{schemecolor:{},wd_clock:{type:'bool',value:false}},localization:{'ja-jp':{user_wd_clock:'custom'},'xx-xx':{custom:'existing'}}}}
  const result=patchWeProject(old,p) as any
  assert.equal(result.general.localization['ja-jp'].user_wd_clock,'custom')
  assert.equal(result.general.localization['xx-xx'].custom,'existing')
  assert.equal(result.workshopid,'123')
  assert.deepEqual(p,snapshot)
  assert.equal(definitions(p,'zh-CN').wd_fit[2].options[0].value,'cover')
  assert.equal(definitions(p,'zh-CN').wd_fit[2].options[0].label,'填充（可能裁剪）')
})
