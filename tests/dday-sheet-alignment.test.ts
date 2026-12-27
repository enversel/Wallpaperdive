import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fitSimilarity,warpSimilarity,candidateLandmarksOnArt,type Landmark} from '../packages/dday-sheet-alignment.ts'
const crop={x:100,y:200,width:80,height:80},target={x:115,y:215,width:50,height:50}
const point=(x:number,y:number,dx=0,dy=0):Landmark=>({sourceX:x,sourceY:y,candidateX:x+dx,candidateY:y+dy})
test('native coordinate correspondence calculates exact bounded translation without RGB ownership',()=>{
 const pairs=[point(125,225,3,-2),point(155,225,3,-2),point(125,255,3,-2)]
 const fit=fitSimilarity(pairs,crop,target);assert.equal(fit.status,'adjusted');assert(Math.abs(fit.transform!.dx+3)<1e-8);assert(Math.abs(fit.transform!.dy-2)<1e-8)
 const raw=new Uint8Array(80*80*4)
 // Generated color can be arbitrarily different from original.
 for(let y=23;y<54;y++)for(let x=28;x<59;x++)raw.set([12,200,85,255],(y*80+x)*4)
 assert(candidateLandmarksOnArt(raw,crop,pairs))
 const result=warpSimilarity(raw,crop,fit.transform!);assert(!result.clipped)
 assert.deepEqual([...result.rgba.subarray((25*80+25)*4,(25*80+25)*4+4)],[12,200,85,255])
 assert.equal(result.rgba[(23*80+28)*4+3],0)
 // Unoccluded/occluded pixels are simply the complete generated RGBA.
 assert.equal(result.rgba.filter((_,i)=>i%4===3&&result.rgba[i]>0).length,31*31)
})
test('similarity rotation-scale fit validates residual and rejects large/nonrigid errors',()=>{
 const angle=5*Math.PI/180,a=Math.cos(angle)*1.08,b=Math.sin(angle)*1.08,cx=140,cy=240
 const pairs=[[125,225],[155,225],[125,255],[155,255]].map(([x,y])=>({candidateX:x,candidateY:y,sourceX:a*(x-cx)-b*(y-cy)+cx+1,sourceY:b*(x-cx)+a*(y-cy)+cy-2}))
 const fit=fitSimilarity(pairs,crop,target);assert.equal(fit.status,'adjusted');assert(Math.abs(fit.transform!.scale-1.08)<1e-8);assert(Math.abs(fit.transform!.angle-5)<1e-8)
 assert.equal(fitSimilarity([point(125,225,12,0),point(155,225,12,0)],crop,target).status,'regenerate')
 assert.equal(fitSimilarity([point(125,225),point(155,225),point(125,255,10,0),point(155,255,-10,0)],crop,target).status,'regenerate')
 assert.equal(fitSimilarity([point(125,225)],crop,target).status,'uncertain')
 const raw=new Uint8Array(80*80*4);raw.set([10,20,30,255],0)
 const trans=fitSimilarity([point(125,225,3),point(155,225,3)],crop,target).transform!
 assert(warpSimilarity(raw,crop,trans).clipped,'never silently clip generated art')
})
