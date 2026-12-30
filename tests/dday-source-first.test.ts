import test from 'node:test'
import assert from 'node:assert/strict'
import {assignSourceOwnership,assembleSourceParts,coverage,packSheets,layoutTile,sourceQuality,provisionalContourFit,type SourcePart} from '../packages/dday-source-first.ts'
import type {Tile} from '../packages/parallel-dday.ts'
import {compositeParts,type DecomposedPart} from '../packages/decomposition.ts'
import {cropPart} from '../packages/dday.ts'
const rect=(raw:Uint8Array,w:number,x:number,y:number,bw:number,bh:number,rgba:number[])=>{for(let yy=y;yy<y+bh;yy++)for(let xx=x;xx<x+bw;xx++)raw.set(rgba,(yy*w+xx)*4)}
const tile=(id:string,index:number,w:number,h:number,x=0,y=0,bw=w,bh=h):Tile=>({id,index,nativeMax:Math.max(w,h),crop:{x:0,y:0,width:w,height:h},target:{x,y,width:bw,height:bh},slot:{x:0,y:0,width:512,height:512},frame:{x:24,y:24,width:464,height:464}})
const raw=(w:number,h:number)=>new Uint8Array(w*h*4)
const part=(t:Tile,rgba:Uint8Array,anchors:{x:number;y:number}[],occludedBy?:number[]):SourcePart=>({tile:t,rgba,aligned:true,semantic:true,visibleBox:t.target,fullBox:t.target,anchors,occludedBy})
const pix=(r:Uint8Array,w:number,x:number,y:number)=>Array.from(r.subarray((y*w+x)*4,(y*w+x)*4+4))
test('ECO coverage detects a missing large object before any generated image',()=>{
 const w=60,h=60,s=raw(w,h);rect(s,w,5,5,20,30,[0,0,0,255]);rect(s,w,35,6,20,20,[0,0,0,255])
 const c=coverage(s,w,h,[{x:5,y:5,width:20,height:30}]);assert.equal(c.foreground,1000);assert.equal(c.missing,400);assert.equal(c.largest,400);assert.equal(c.components[0].x,35)
})
test('ECO adaptive packing preserves large face/tail resolution and reports over-budget',()=>{
 const ts=[tile('face',0,500,450),tile('tail',1,760,360),tile('arm',2,170,650),tile('tiny',3,80,100),tile('small',4,120,160)]
 const p=packSheets(ts,['face','tail','arm','other','other'],4)
 assert.equal(p.find(x=>x.indices.includes(0))!.layout,'single')
 for(const g of p)g.indices.forEach((i,j)=>{const t=layoutTile(ts[i],g.layout,j);assert(t.frame.x>=t.slot.x&&t.frame.y>=t.slot.y);assert(t.frame.x+t.frame.width<=t.slot.x+t.slot.width&&t.frame.y+t.frame.height<=t.slot.y+t.slot.height)})
 assert(packSheets(ts,['face','tail','arm','other','other'],1).length>1)
})
test('ECO source RGB is exact independent of generated color; covered rear alpha remains',()=>{
 const w=60,h=60,s=raw(w,h),a=raw(w,h),b=raw(w,h)
 rect(s,w,10,20,40,30,[100,120,140,255]);rect(s,w,20,5,20,33,[15,20,45,255]);rect(s,w,25,14,3,3,[255,255,255,255])
 rect(a,w,20,5,20,33,[200,10,100,255]);rect(b,w,10,20,40,30,[130,200,30,255])
 // A small generated alpha hole inside the logo is not a source pixel deletion.
 rect(a,w,25,14,3,3,[0,0,0,0])
 const f=part(tile('hair',0,w,h,20,5,20,33),a,[{x:22,y:8},{x:37,y:10},{x:23,y:34}],[])
 const back=part(tile('face',1,w,h,10,20,40,30),b,[{x:12,y:42},{x:45,y:43},{x:48,y:24}],[0])
 const own=assignSourceOwnership(s,w,h,[f,back]);assert.equal(own.unassigned,0)
 assert.equal(own.owner[15*w+26],1)
 const out=assembleSourceParts(s,w,h,[f,back],own.owner,own.uncertain)
 assert.deepEqual(pix(out.get(0)!.rgba,w,26,15),[255,255,255,255]);assert.deepEqual(pix(out.get(1)!.rgba,w,30,25),[130,200,30,255],'hidden art is generated, never copy front RGB')
 assert.deepEqual(pix(out.get(1)!.rgba,w,44,44),[100,120,140,255])
 const parts=[...out].map(([i,p])=>cropPart(p.rgba,w,h,'part'+i,'part','other','center',255-i)!).filter(Boolean) as DecomposedPart[]
 assert.equal(sourceQuality(s,compositeParts(w,h,parts)).opaqueMatch,1)
 const b2=b.slice();for(let i=0;i<b2.length;i+=4){b2[i]=255;b2[i+1]=0;b2[i+2]=0}
 assert.deepEqual(assignSourceOwnership(s,w,h,[f,{...back,rgba:b2}]).owner,own.owner,'candidate RGB does not affect owner')
})
test('ECO weak/missing semantics cannot be strong seeds and unassigned stays explicit',()=>{
 const w=32,h=32,s=raw(w,h),r=raw(w,h);rect(s,w,5,5,20,20,[25,40,80,255]);rect(r,w,5,5,20,20,[200,20,80,255])
 const t=tile('face',0,w,h,5,5,20,20),p=part(t,r,[{x:8,y:8},{x:20,y:8},{x:8,y:20}])
 const x=assignSourceOwnership(s,w,h,[{...p,semantic:false}]);assert.notEqual(x.seeds.get(1)!.tier,'strong');assert(x.uncertainCount>0)
 const y=assignSourceOwnership(s,w,h,[{...p,rgba:undefined}]);assert.equal(y.unassigned,400);assert.equal(y.owner[8*w+8],255)
})
test('ECO overgrown hidden pixels remain reason-coded; source-visible and alpha edges stay exact',()=>{
 const w=32,h=32,s=raw(w,h),r=raw(w,h);rect(s,w,5,5,18,18,[25,40,80,255]);rect(r,w,2,2,28,28,[120,20,80,255])
 const p=part(tile('body',0,w,h,5,5,18,18),r,[{x:8,y:8},{x:20,y:8},{x:8,y:20}])
 const owner=assignSourceOwnership(s,w,h,[p]),out=assembleSourceParts(s,w,h,[p],owner.owner,owner.uncertain).get(0)!
 assert(out.metrics.outside>0);assert(out.metrics.issues.includes('outside-source-silhouette'));assert.deepEqual(pix(r,w,3,3),[120,20,80,255],'original candidate untouched')
 assert.equal(owner.seeds.get(1)!.tier,'weak');assert.deepEqual(out.rgba,r,'overgrown unverified art is preserved rather than falsely grafted or clipped')
 const alpha=raw(w,h),rebuild=raw(w,h);rect(alpha,w,4,4,5,5,[10,20,30,127]);rect(rebuild,w,4,4,5,5,[10,20,30,127]);assert.equal(sourceQuality(alpha,rebuild).partialError,0);rebuild[(4*w+4)*4+3]=180;assert(sourceQuality(alpha,rebuild).partialError>0)
})
test('ECO targeted repair locks the unrelated source ownership',()=>{
 const w=32,h=32,s=raw(w,h),a=raw(w,h),b=raw(w,h);rect(s,w,2,2,10,10,[60,40,80,255]);rect(s,w,15,2,10,10,[80,40,60,255]);rect(a,w,2,2,10,10,[60,40,80,255]);rect(b,w,15,2,10,10,[80,40,60,255])
 const p=part(tile('a',0,w,h,2,2,10,10),a,[{x:4,y:4},{x:8,y:4},{x:4,y:8}]),q=part(tile('b',1,w,h,15,2,10,10),b,[{x:17,y:4},{x:21,y:4},{x:17,y:8}])
 const old=assignSourceOwnership(s,w,h,[p,q]);const change=a.slice();rect(change,w,12,2,13,10,[5,5,5,255])
 const next=assignSourceOwnership(s,w,h,[{...p,rgba:change},q],old.owner,new Set([0]))
 for(let i=0;i<old.owner.length;i++)if(old.owner[i]===2)assert.equal(next.owner[i],2)
})

test('ECO unverified layers retain intact curved/hidden RGBA, never a rectangular ownership mask',()=>{
 const w=72,h=72,s=raw(w,h),a=raw(w,h),b=raw(w,h)
 for(let y=8;y<44;y++)for(let x=8;x<44;x++)if((x-26)**2+(y-26)**2<18**2)rect(a,w,x,y,1,1,[50,20,70,255])
 for(let y=16;y<61;y++)for(let x=18;x<58;x++)if((x-38)**2/400+(y-38)**2/500<1)rect(b,w,x,y,1,1,[250,190,155,255])
 for(let i=0;i<s.length;i+=4){const c=a[i+3]?a:b;s.set(c.subarray(i,i+4),i)}
 const front={...part(tile('hair',0,w,h,6,6,42,42),a,[{x:18,y:18},{x:35,y:18},{x:24,y:38}],[]),aligned:false}
 const rear={...part(tile('face',1,w,h,16,14,46,48),b,[{x:20,y:40},{x:40,y:55},{x:52,y:38}],[0]),aligned:false}
 const own=assignSourceOwnership(s,w,h,[front,rear]),out=assembleSourceParts(s,w,h,[front,rear],own.owner,own.uncertain)
 assert.equal(own.assigned,0);assert(own.unassigned>0);assert(own.uncertainCount>0);assert(own.owner.every(x=>x===0||x===255))
 assert.deepEqual(out.get(0)!.rgba,a);assert.deepEqual(out.get(1)!.rgba,b);assert(out.get(1)!.metrics.potentialHidden>100)
 assert.equal(out.get(1)!.metrics.hidden,0);assert.equal(out.get(1)!.metrics.visible,0);assert(out.get(1)!.metrics.issues.includes('ownership-uncertain'))
})
test('ECO unconfirmed predecessor cannot force a verified rear part to lose hidden alpha',()=>{
 const w=60,h=60,s=raw(w,h),a=raw(w,h),b=raw(w,h)
 rect(s,w,8,16,44,34,[220,180,160,254]);rect(s,w,20,8,20,26,[50,40,60,254]);rect(a,w,20,8,20,26,[100,20,40,255]);rect(b,w,8,16,44,34,[140,210,30,255])
 const f={...part(tile('hair',0,w,h,20,8,20,26),a,[{x:22,y:10},{x:38,y:10},{x:24,y:32}],[]),aligned:false}
 const rear=part(tile('face',1,w,h,8,16,44,34),b,[{x:10,y:42},{x:50,y:42},{x:50,y:18}],[0])
 const own=assignSourceOwnership(s,w,h,[f,rear]),out=assembleSourceParts(s,w,h,[f,rear],own.owner,own.uncertain)
 assert.deepEqual(pix(out.get(1)!.rgba,w,25,25),[140,210,30,255]);assert(out.get(1)!.metrics.potentialHidden>0)
})

test('ECO single-slot spill recovery preserves the frame transform, never rescales into the old box',async()=>{
 const {decodeEcoComplete}=await import('../apps/server/parallel-dday.ts')
 const t=layoutTile({...tile('bodice',0,1000,1000,320,320,200,360),crop:{x:300,y:300,width:240,height:400}},'single',0)
 const sheet=Buffer.alloc(1024*1024*4),f=t.frame
 rect(sheet,1024,f.x-36,f.y+80,f.width+46,f.height-160,[118,75,140,255])
 const result=await decodeEcoComplete(sheet,t,1000,1000)
 assert(result.recovered);assert(result.tile.crop.x<t.crop.x);assert(result.tile.crop.width>t.crop.width)
 const b=result.tile.crop
 const sample=(x:number,y:number)=>pix(result.raw,b.width,x-b.x,y-b.y)
 assert.deepEqual(sample(t.crop.x-5,t.crop.y+100),[118,75,140,255]);assert.deepEqual(sample(t.crop.x+80,t.crop.y+100),[118,75,140,255])
 const four=layoutTile(t,'quad',0),bad=Buffer.alloc(1024*1024*4)
 rect(bad,1024,four.slot.x+1,four.slot.y+1,four.slot.width-2,four.slot.height-2,[118,75,140,255])
 await assert.rejects(decodeEcoComplete(bad,four,1000,1000),/투명 여백 침범/)
})

test('ECO sparse contour landmarks offer a bounded provisional correction without declaring semantic ownership',()=>{
 const w=90,h=90,s=raw(w,h),r=raw(w,h),anchors=[]
 for(const [x,y] of [[14,15],[52,20],[24,63],[63,60]]){
  rect(s,w,x,y,10,10,[100,80,160,255]);rect(r,w,x+3,y,10,10,[210,80,130,255])
  anchors.push({id:String(x),label:'left contour',kind:'edge' as const,x:x+.5,y:y+4.5})
 }
 const t=tile('flat',0,w,h,10,10,66,68),fit=provisionalContourFit(s,r,t,anchors)
 assert(fit);assert(Math.abs(fit.transform.dx+3)<.2);assert(Math.abs(fit.transform.dy)<.2)
 assert.equal(provisionalContourFit(s,r,t,anchors.map(p=>({...p,kind:'feature' as const}))),undefined)
})
