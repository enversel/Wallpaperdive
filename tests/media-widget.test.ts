import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {blank,project} from '../packages/schema'
import {defaultMedia,emptyMedia,demoMedia,mediaStyles,mediaEvent,mediaPosition,mediaRect,mediaVisible,drawMediaWidget} from '../packages/media-widget'
import {mediaProperties,merge,scalarValues,propertyGuide} from '../packages/properties'

test('system media events have paused progress, stopped hidden, no missing-duration fake progress, disable and safe thumbnail',()=>{
 const f={...defaultMedia(),enabled:true}
 let s=emptyMedia()
 assert(!mediaVisible(f,s))
 s=mediaEvent(s,{type:'status',enabled:true},0)
 s=mediaEvent(s,{type:'properties',title:'Demo',artist:'Artist'},0)
 s=mediaEvent(s,{type:'playback',state:1},0)
 assert(mediaVisible(f,s));assert.equal(s.duration,0)
 s=mediaEvent(s,{type:'timeline',position:10,duration:40},1000)
 assert.equal(mediaPosition(s,4000),13)
 s=mediaEvent(s,{type:'playback',state:2},4000);assert.equal(mediaPosition(s,9000),13)
 s=mediaEvent(s,{type:'playback',state:1},9000);assert.equal(mediaPosition(s,100000),40)
 s=mediaEvent(s,{type:'thumbnail',thumbnail:'https://example.com/bogus.png'},100000);assert.equal(s.thumbnail,'')
 s=mediaEvent(s,{type:'thumbnail',thumbnail:'data:image/png;base64,abcd=='},100000);assert(s.thumbnail.startsWith('data:image/png'))
 s=mediaEvent(s,{type:'properties',title:'New song',artist:'Artist'},100000);assert.equal(s.duration,0)
 s=mediaEvent(s,{type:'playback',state:0},100000);assert(!mediaVisible(f,s));assert(mediaVisible({...f,hideWhenStopped:false},s))
 s=mediaEvent(s,{type:'status',enabled:false},100000);assert(!mediaVisible({...f,hideWhenStopped:false},s))
})
test('all four media styles draw on canvas, bounded on 21:9, vertical and tiny displays',()=>{
 const states=[demoMedia(0),{...demoMedia(0),playback:2 as const,duration:0}]
 for(const style of mediaStyles)for(const [w,h] of [[2560,1080],[1080,1920],[240,120]]){
  const c=createCanvas(w,h),ctx=c.getContext('2d');ctx.fillStyle='#405060';ctx.fillRect(0,0,w,h)
  const before=c.toBuffer('image/png'), f={...defaultMedia(),enabled:true,style,x:1,y:1,size:.8}
  const a=mediaRect(f,w,h);assert(a.x>=0&&a.y>=0&&a.x+a.w<=w&&a.y+a.h<=h)
  drawMediaWidget(ctx as unknown as CanvasRenderingContext2D,f,states[0],1000,w,h)
  assert.notDeepEqual(c.toBuffer('image/png'),before)
  const after=c.toBuffer('image/png')
  drawMediaWidget(ctx as unknown as CanvasRenderingContext2D,f,states[1],1000,w,h)
  assert.notDeepEqual(c.toBuffer('image/png'),after)
 }
})
test('project schema and native settings retain style, position, color, hide mode; legacy projects remain valid',()=>{
 const p=blank('media');assert(project.safeParse(p).success)
 p.effects.media={...defaultMedia(),enabled:true};p.properties=[...new Set([...p.properties,...mediaProperties])]
 assert(project.safeParse(p).success)
 const values=scalarValues(p,{wd_media_style:{value:'album'},wd_media_size:{value:90},wd_media_x:{value:80},wd_media_y:{value:20},wd_media_color:{value:'0 1 0'},wd_media_hide:{value:false}})
 merge(p,values,()=>assert.fail('no file'))
 assert.deepEqual(p.effects.media,{enabled:true,style:'album',size:.8,x:.8,y:.2,color:'#00ff00',hideWhenStopped:false})
 assert.equal(propertyGuide(p).properties.wd_media_style.condition,'wd_media.value == true')
 assert.equal(propertyGuide(p).localization['en-us'].user_wd_media_style_vinyl,'Vinyl record')
 assert(!project.safeParse({...p,effects:{...p.effects,media:{...p.effects.media,style:'bad'}}}).success)
})
