import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tileFor,ownership,renderTile,tileGuide,ownerMap,extractCrop,alignTile} from '../packages/parallel-dday.ts'
import {type DdayPlan} from '../packages/dday.ts'
const w=40,h=40,plan:DdayPlan={parts:[
 {id:'bangs',name:'Bangs',role:'front_hair',side:'center',region:[.1,.1,.8,.4]},
 {id:'face',name:'Face',role:'face',side:'center',region:[.2,.2,.7,.8]},
 {id:'body',name:'Body',role:'torso',side:'center',region:[.1,.7,.9,.95]},
]}
const paint=(r:Uint8Array,x:number,y:number,ww:number,hh:number,c:number[])=>{for(let yy=y;yy<y+hh;yy++)for(let xx=x;xx<x+ww;xx++)r.set(c,(yy*w+xx)*4)}
test('fixed atlas tiles preserve native crop and never share slots',()=>{
 const tiles=plan.parts.map((p,i)=>tileFor(p,i,w,h,i))
 assert.deepEqual(tiles.map(t=>[t.slot.x,t.slot.y]),[[0,0],[512,0],[0,512]])
 for(const t of tiles){assert(t.frame.x>=t.slot.x+24);assert(t.frame.x+t.frame.width<=t.slot.x+512-24);assert(t.crop.x<=t.target.x);assert(t.crop.y<=t.target.y)}
})
test('single visible ownership and restored alpha only behind opaque foreground',()=>{
 const source=new Uint8Array(w*h*4),face=new Uint8Array(source.length),hair=new Uint8Array(source.length),body=new Uint8Array(source.length)
 paint(face,8,8,20,24,[240,160,120,255]);paint(hair,4,4,28,12,[40,40,75,255]);paint(body,4,28,32,10,[15,90,120,255])
 source.set(body);for(const r of [face,hair])for(let i=0;i<w*h;i++)if(r[i*4+3])source.set(r.subarray(i*4,i*4+4),i*4)
 source[(8*w+12)*4+3]=120
 const tiles=plan.parts.map((p,i)=>tileFor(p,i,w,h,i)),cuts=[hair,face,body].map((r,i)=>({tile:tiles[i],rgba:extractCrop(r,w,tiles[i].crop)}))
 const owner=ownership(source,w,h,cuts)
 assert.equal(owner[10*w+12],1);assert.equal(owner[20*w+12],2);assert.equal(owner[35*w+12],3);assert.equal(owner[0],0)
 const faceTile=tiles[1],guide=tileGuide(source,w,faceTile,owner),candidate=new Uint8Array(guide.visible.length)
 for(let i=0;i<candidate.length;i+=4)candidate.set([250,170,130,255],i)
 const output=renderTile(source,w,faceTile,owner,candidate),b=faceTile.crop
 const at=(x:number,y:number)=>((y-b.y)*b.width+x-b.x)*4
 assert(output.restored>0);assert.equal(output.rgba[at(12,10)+3],255);assert.equal(output.rgba[at(12,8)+3],0)
 assert.equal(output.rgba[at(7,20)+3],0)
 const map=ownerMap(owner,source);assert.equal(map[3],0);assert.equal(map[(8*w+12)*4+3],120)
 const aligned=alignTile(extractCrop(source,w,b),extractCrop(face,w,b),faceTile,plan)
 assert.equal(aligned.rgba.length,b.width*b.height*4)
})
