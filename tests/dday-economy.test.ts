import test from 'node:test'
import assert from 'node:assert/strict'
import {registerFeatures,robustSimilarity,preserveSourceSurfaces,isolatedOriginal,AUTO_REPAIR_SHEETS,FALLBACK_REVIEW_SHEETS} from '../packages/dday-economy.ts'
import {warpSimilarity,type Similarity,type Landmark} from '../packages/dday-sheet-alignment.ts'
import type {Tile} from '../packages/parallel-dday.ts'
const tile=(w:number,h:number,index=0,target={x:0,y:0,width:w,height:h}):Tile=>({id:'part'+index,index,nativeMax:Math.max(w,h),target,crop:{x:0,y:0,width:w,height:h},slot:{x:0,y:0,width:512,height:512},frame:{x:0,y:0,width:512,height:512}})
function raster(w:number,h:number){return new Uint8Array(w*h*4)}
function box(raw:Uint8Array,w:number,x:number,y:number,bw:number,bh:number,c:number[]){for(let yy=y;yy<y+bh;yy++)for(let xx=x;xx<x+bw;xx++)raw.set(c,(yy*w+xx)*4)}
const px=(raw:Uint8Array,w:number,x:number,y:number)=>Array.from(raw.subarray((y*w+x)*4,(y*w+x)*4+4))
test('CPU correspondence consensus rejects outliers and recovers a numerical similarity',()=>{
 const t=tile(240,240),a=1.03*Math.cos(.05),b=1.03*Math.sin(.05),tx=3,ty=-5,matches:Landmark[]=[]
 for(let y=30;y<=180;y+=30)for(let x=30;x<=180;x+=30)matches.push({candidateX:x,candidateY:y,sourceX:a*x-b*y+tx,sourceY:b*x+a*y+ty})
 for(let i=0;i<10;i++)matches.push({candidateX:20+i*13,candidateY:50+i*9,sourceX:190-i*9,sourceY:26+i*7})
 const fit=robustSimilarity(matches,t.crop,t.target);assert.equal(fit.alignment.status,'adjusted');assert.equal(fit.inliers,36);assert(Math.abs(fit.alignment.transform!.a-a)<1e-6);assert(Math.abs(fit.alignment.transform!.b-b)<1e-6)
 assert.equal(robustSimilarity(matches.slice(0,8),t.crop,t.target).alignment.status,'uncertain')
})
test('CPU image feature matcher aligns actual shifted textured RGBA (no model)',()=>{
 const w=240,h=240,t=tile(w,h,0,{x:20,y:20,width:200,height:200}),raw=raster(w,h)
 box(raw,w,20,20,200,200,[65,80,100,255]);let seed=12345
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 for(let i=0;i<170;i++){const x=25+Math.floor(rand()*175),y=25+Math.floor(rand()*175),bw=3+Math.floor(rand()*12),bh=3+Math.floor(rand()*12);box(raw,w,x,y,bw,bh,[Math.floor(rand()*255),Math.floor(rand()*255),Math.floor(rand()*255),255])}
 const transform:Similarity={a:1,b:0,tx:5,ty:-4,scale:1,angle:0,dx:5,dy:-4,rmse:0,points:10}
 const shifted=warpSimilarity(raw,t.crop,transform);assert(!shifted.clipped)
 const fit=registerFeatures(raw,shifted.rgba,t)
 assert.equal(fit.alignment.status,'adjusted',JSON.stringify(fit));assert(fit.inliers>=10);assert(Math.abs(fit.alignment.transform!.dx+5)<1.3);assert(Math.abs(fit.alignment.transform!.dy-4)<1.3)
 const theta=.035,scale=1.04,a=scale*Math.cos(theta),b=scale*Math.sin(theta),cx=120,cy=120;const transformed=warpSimilarity(raw,t.crop,{a,b,tx:cx-a*cx+b*cy+3,ty:cy-b*cx-a*cy-2,scale,angle:theta*180/Math.PI,dx:3,dy:-2,rmse:0,points:10});assert(!transformed.clipped);const fit2=registerFeatures(raw,transformed.rgba,t);assert.equal(fit2.alignment.status,'adjusted',JSON.stringify(fit2));assert(Math.abs(fit2.alignment.transform!.scale-1/scale)<.025);assert(Math.abs(fit2.alignment.transform!.angle+theta*180/Math.PI)<1.8)
 const plain=raster(w,h);box(plain,w,20,20,200,200,[100,100,100,255]);assert.equal(registerFeatures(plain,plain,t).alignment.status,'uncertain')
})
test('source graft preserves visible RGB, hidden generated art and every alpha byte',()=>{
 const w=32,h=32,front=tile(w,h,0),back=tile(w,h,1),src=raster(w,h),f=raster(w,h),b=raster(w,h)
 box(src,w,3,3,26,26,[100,120,140,255]);box(src,w,10,10,12,12,[25,30,80,255]);box(src,w,5,5,2,2,[240,220,30,255])
 box(b,w,3,3,26,26,[105,124,130,255]);box(f,w,10,10,12,12,[28,32,77,255]);b[(28*w+28)*4+3]=100
 const got=preserveSourceSurfaces(src,w,h,[{tile:front,rgba:f,trusted:true},{tile:back,rgba:b,trusted:true}],[],new Set([0,1]))
 const backResult=got.get(1)!,frontResult=got.get(0)!
 assert(backResult.copied>100);assert.deepEqual(px(backResult.rgba,w,6,6),[240,220,30,255],'local source lettering restored')
 assert.deepEqual(px(backResult.rgba,w,15,15),px(b,w,15,15),'hidden back surface not contaminated by front')
 assert.deepEqual(px(frontResult.rgba,w,15,15),[25,30,80,255])
 for(let i=3;i<b.length;i+=4){assert.equal(backResult.rgba[i],b[i]);assert.equal(frontResult.rgba[i],f[i])}
 const missing=preserveSourceSurfaces(src,w,h,[{tile:back,rgba:b,trusted:true}],[{...front,target:{x:10,y:10,width:12,height:12}}],new Set([1])).get(1)!
 assert.deepEqual(px(missing.rgba,w,15,15),px(b,w,15,15),'missing occluder protected')
 assert.equal(preserveSourceSurfaces(src,w,h,[{tile:back,rgba:b,trusted:false}],[],new Set([1])).size,0)
 assert.equal(preserveSourceSurfaces(src,w,h,[{tile:front,rgba:f,trusted:true},{tile:back,rgba:b,trusted:true}],[],new Set([0])).has(1),false)
})
test('only isolated original islands bypass model, overlap or border contact refused',()=>{
 const w=32,h=32,src=raster(w,h),t=tile(w,h,0,{x:5,y:5,width:12,height:12});box(src,w,7,7,8,8,[123,45,67,255])
 const exact=isolatedOriginal(src,w,h,t,[]);assert(exact);assert.deepEqual(exact.rgba,src)
 assert.equal(isolatedOriginal(src,w,h,t,[tile(w,h,1,{x:8,y:8,width:5,height:5})]),undefined)
 box(src,w,0,10,7,1,[123,45,67,255]);assert.equal(isolatedOriginal(src,w,h,t,[]),undefined)
 assert.equal(AUTO_REPAIR_SHEETS,2);assert.equal(FALLBACK_REVIEW_SHEETS,2)
})
test('exposed edge antialiasing restores native alpha without erasing hidden art',()=>{
 const w=24,h=24,src=raster(w,h),candidate=raster(w,h),t=tile(w,h)
 box(src,w,4,4,16,16,[90,100,120,255]);box(candidate,w,4,4,16,16,[95,105,125,255])
 src.set([90,100,120,180],(10*w+4)*4);candidate.set([95,105,125,200],(10*w+4)*4)
 const actual=preserveSourceSurfaces(src,w,h,[{tile:t,rgba:candidate,trusted:true}],[],new Set([0])).get(0)!
 assert(actual.edges>=1);assert.deepEqual(px(actual.rgba,w,4,10),[90,100,120,180])
 for(let i=3;i<candidate.length;i+=4)assert.equal(Boolean(actual.rgba[i]),Boolean(candidate[i]),'alpha support unchanged')
})
