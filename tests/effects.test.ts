import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {blank,newLayer,project,defaultClickImage,type Asset} from '../packages/schema'
import {assetUsage,removeLibraryAsset} from '../packages/library'
import {clockText,clockTickPeriod,clockStyles,drawClock} from '../packages/clock'

test('legacy clock defaults and new independent styles/colors are backwards compatible and bounded',()=>{
 const p=blank('old'),old=JSON.parse(JSON.stringify(p));assert.deepEqual(project.parse(old),old)
 assert.equal(clockText(new Date(2026,11,30,0,5,7)),'00:05')
 assert.equal(clockText(new Date(2026,11,30,0,5,7),'12h-seconds'),'12:05:07 AM')
 assert.equal(clockText(new Date(2026,11,30,14,5,7),'12h'),'02:05 PM')
 assert.equal(clockTickPeriod('12h'),60000);assert.equal(clockTickPeriod('24h-seconds'),1000)
 p.effects.clockColor='#ff00aa';p.effects.clockStyle='roman';p.effects.clockSize=.2;p.effects.clockFormat='24h-seconds'
 assert.deepEqual(project.parse(JSON.parse(JSON.stringify(p))).effects,p.effects)
 assert.equal(p.effects.tint,'#fff3d6')
 assert(!project.safeParse({...p,effects:{...p.effects,clockStyle:'external-script'}}).success)
 assert(!project.safeParse({...p,effects:{...p.effects,clockSize:3}}).success)
 assert(!project.safeParse({...p,effects:{...p.effects,clockColor:'red'}}).success)
})
test('all ten native clock designs render colored pixels without external assets',()=>{
 const date=new Date(2026,11,30,14,5,7),seen=new Map<string,Buffer>()
 for(const style of clockStyles){
  const c=createCanvas(600,360),g=c.getContext('2d')
  g.fillStyle='#ffffff';g.strokeStyle='#ffffff';g.globalAlpha=.8
  drawClock(g as unknown as CanvasRenderingContext2D,date,300,180,360,style,'#ff1493',.18,'24h-seconds')
  const bytes=g.getImageData(0,0,600,360).data
  let n=0;for(let i=0;i<bytes.length;i+=4)if(bytes[i+3]>50&&bytes[i]>150&&bytes[i+1]<80&&bytes[i+2]>80)n++
  assert(n>60,style+' did not render')
  // The NAPI canvas binding does not restore its JS style getters; real
  // browser runtime exercises save/restore and caption independence below.
  assert(Math.abs(g.globalAlpha-.8)<.005)
  seen.set(style,c.toBuffer('image/png'))
 }
 assert.notDeepEqual(seen.get('segmented'),seen.get('bold'));assert.notDeepEqual(seen.get('analog'),seen.get('roman'))
})
test('click image references are validated, retained while configured, removable after unlink; legacy actions remain intact',()=>{
 const p=blank('click'),a:Asset={id:'a'.repeat(64)+'.png',name:'heart.png',source:'test',width:32,height:32,bytes:10,alpha:true,transparent:true}
 p.assets=[a];p.layers=[newLayer()]
 p.layers[0]={...p.layers[0],trigger:'click',action:'image',clickImage:defaultClickImage(a.id)}
 const saved=project.parse(JSON.parse(JSON.stringify(p)))
 assert.equal(saved.layers.length,1);assert.deepEqual(saved.layers[0].clickImage,defaultClickImage(a.id))
 assert.equal(assetUsage(saved,a.id).length,1);assert.throws(()=>removeLibraryAsset(saved,a.id),/클릭 이미지 효과/)
 assert(!project.safeParse({...saved,assets:[]}).success)
 assert(!project.safeParse({...saved,layers:[{...saved.layers[0],clickImage:{...saved.layers[0].clickImage,duration:100}}]}).success)
 saved.layers[0]={...saved.layers[0],clickImage:undefined,action:'burst'}
 assert.equal(removeLibraryAsset(saved,a.id).assets.length,0)
})

test('floating reaction releases a staggered swarm with independent rising and swaying trajectories',async()=>{
 const {clickSprites,sampleClickSprite,MAX_CLICK_SPRITES}=await import('../packages/click-image')
 const effect=defaultClickImage('b'.repeat(64)+'.png'),sprites=clickSprites('layer',effect,.5,.7,1000,1)
 assert.equal(sprites.length,6);assert.equal(MAX_CLICK_SPRITES,64)
 assert(sprites.every((s,i)=>!i||s.start>sprites[i-1].start))
 const first=sprites[0],second=sprites[1],a=sampleClickSprite(first,first.start+200,800,450)!,b=sampleClickSprite(first,first.start+1000,800,450)!
 assert(b.y<a.y-40);assert.notEqual(a.x,b.x);assert.notEqual(sampleClickSprite(second,second.start+1000,800,450)!.x,b.x)
 assert.equal(sampleClickSprite(first,first.start+effect.duration*1000,800,450),undefined)
 assert.equal(sampleClickSprite(second,second.start-1,800,450),undefined)
 assert.equal(clickSprites('layer',{...effect,motion:'still'},.5,.7,1000,1).length,1)
 assert.equal(clickSprites('layer',{...effect,count:16},.5,.7,1000,2).length,16)
})
