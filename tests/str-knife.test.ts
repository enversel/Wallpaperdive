import test from 'node:test'
import assert from 'node:assert/strict'
import {brushMask,layerFromMask,layerMask,makeUecoPlan,polygonMask,splitUecoLayer,wpdlSchema,type Wpdl,type UPoint,type ULayer} from '../packages/ueco.ts'
const w=32,h=32,src=new Uint8Array(w*h*4).fill(255)
const rect=(x:number,y:number,r:number,b:number):UPoint[]=>[[x,y],[r,y],[r,b],[x,b]]
const cut=rect(0,0,15,32)
const layer=(id:string,points:UPoint[]):ULayer=>({id,name:id,role:'forearm',side:'right',points,closed:true,strokes:[]})
const doc=(layers:ULayer[],boundaryPx=0):Wpdl=>wpdlSchema.parse({format:'WPDL',version:1,asset:'a'.repeat(64)+'.png',width:w,height:h,excludeUnassigned:true,boundaryPx,layers})
const global=(p:ReturnType<typeof makeUecoPlan>['parts'][number],key:'visible'|'hidden')=>{
 const out=new Uint8Array(w*h)
 for(let y=0;y<p.box.height;y++)out.set(p[key].subarray(y*p.box.width,(y+1)*p.box.width),(p.box.y+y)*w+p.box.x)
 return out
}
test('knife partitions pixel masks exactly including holes and disconnected islands, metadata and WPDL roundtrip',()=>{
 const m=polygonMask(w,h,rect(2,2,23,25))
 for(let y=6;y<11;y++)for(let x=5;x<18;x++)m[y*w+x]=0
 for(let y=27;y<31;y++)for(let x=27;x<31;x++)m[y*w+x]=1
 const a={...layer('arm',[]),...layerFromMask(m,w,h),strCandidate:'candidate'}
 const other={...layer('other',rect(2,2,5,5)),name:'arm*1'}
 const d=doc([a,other]),next=splitUecoLayer(d,a.id,cut,'part')
 assert.deepEqual(next.layers.map(l=>l.name),['arm','arm*2','arm*1'])
 assert.deepEqual(next.layers.map(l=>l.id),['arm','part','other'])
 const parsed=wpdlSchema.parse(JSON.parse(JSON.stringify(next)))
 for(const l of parsed.layers.slice(0,2)){assert.equal(l.role,a.role);assert.equal(l.side,a.side);assert.equal(l.strCandidate,'candidate')}
 const keep=layerMask(w,h,parsed.layers[0]),rest=layerMask(w,h,parsed.layers[1]),cm=polygonMask(w,h,cut)
 for(let j=0;j<m.length;j++){assert.equal(keep[j],m[j]&cm[j]);assert.equal(rest[j],m[j]&(1-cm[j]))}
 assert.equal(d.layers.length,2)
 assert.throws(()=>splitUecoLayer(d,a.id,rect(0,0,32,32),'part'),/안팎/)
 assert.throws(()=>splitUecoLayer(d,a.id,rect(24,0,32,2),'part'),/안팎/)
})
test('knife partitions existing hidden brush adds/erasures and automatic padding, including outside the original lasso',()=>{
 const front=layer('front',rect(0,0,32,15))
 const a={...layer('arm',rect(4,5,26,27)),strokes:[
  {erase:false,radius:2,points:[[2,3],[28,3]] as UPoint[]},
  {erase:true,radius:2,points:[[10,8],[22,8]] as UPoint[]}
 ]}
 const d=doc([front,a],3),before=makeUecoPlan(d,src,null),after=splitUecoLayer(d,a.id,cut,'part'),plan=makeUecoPlan(after,src,null)
 assert.equal(after.layers[1].strCandidate,'arm');assert.equal(after.layers[2].strCandidate,'arm')
 const cm=polygonMask(w,h,cut)
 for(const field of ['visible','hidden'] as const){
  const orig=global(before.parts[1],field),keep=global(plan.parts[1],field),rest=global(plan.parts[2],field)
  for(let j=0;j<orig.length;j++){assert.equal(keep[j],orig[j]&cm[j],field+' keep '+j);assert.equal(rest[j],orig[j]&(1-cm[j]),field+' rest '+j)}
 }
 const l=after.layers[1]
 // New strokes after the cut are unconstrained.
 l.strokes.push({erase:false,radius:2,points:[[25.5,2.5]]})
 assert.equal(brushMask(w,h,l.strokes,undefined,l.knifeCuts)[2*w+25],1)
 // A further split partitions this new stroke as well, without losing original erase order.
 const two=splitUecoLayer(after,l.id,rect(0,0,32,15),'third')
 assert.equal(two.layers[2].strCandidate,'arm')
 assert(wpdlSchema.safeParse(two).success)
})
