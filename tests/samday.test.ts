import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditSamMask,canSkipSamdayFill,samdayFill} from '../packages/samday.ts'
import {makeDdayState,cutDday,ddayComposite,fullPart} from '../packages/dday.ts'

const w=20,h=20,n=w*h
const pixel=(raw:Uint8Array,x:number,y:number)=>Array.from(raw.subarray(4*(y*w+x),4*(y*w+x)+4))
function draw(raw:Uint8Array,[l,t,r,b]:number[],color:number[]){for(let y=t;y<b;y++)for(let x=l;x<r;x++)raw.set(color,4*(y*w+x))}
const plan={parts:[{id:'bangs',name:'앞머리',role:'front_hair' as const,side:'center' as const,region:[.1,.1,.9,.4] as [number,number,number,number],samPoints:[[.3,.2,1] as [number,number,1]],revealTarget:{name:'face',region:[.2,.1,.8,.8] as [number,number,number,number]}},{id:'face',name:'얼굴',role:'face' as const,side:'center' as const,region:[.2,.1,.8,.8] as [number,number,number,number]}]}
test('SAMDAY enclosed mask holes preserve original lettering, exclude real transparent/negative points',()=>{
 const rgba=new Uint8Array(n*4);draw(rgba,[2,2,18,12],[19,23,31,255]);draw(rgba,[7,5,8,6],[255,255,255,255]);draw(rgba,[9,5,10,6],[0,0,0,0])
 const mask=new Uint8Array(n);for(let y=2;y<12;y++)for(let x=2;x<18;x++)mask[y*w+x]=255
 mask[5*w+7]=mask[5*w+9]=mask[5*w+11]=0
 const result=auditSamMask(mask,rgba,w,h,{x:2,y:2,width:16,height:10},[[.3,.2,1],[.55,.25,0]],[],.95)
 assert.equal(result.mask[5*w+7],255)
 assert.equal(result.mask[5*w+9],0)
 assert.equal(result.mask[5*w+11],0)
 assert.equal(result.report.closed,1)
})
test('SAMDAY cut preserves exact source and restored hidden+visible semantic area only; no neighboring RGB leak',()=>{
 const raw=new Uint8Array(n*4);draw(raw,[4,2,16,16],[180,120,90,255]);draw(raw,[2,2,18,8],[44,55,66,255]);draw(raw,[1,11,3,14],[0,180,0,255])
 const source=makeDdayState(w,h,raw,plan,'quality'),mask=new Uint8Array(n)
 for(let y=2;y<8;y++)for(let x=2;x<18;x++)mask[y*w+x]=255
 const cut=cutDday(source,mask)
 assert.deepEqual(ddayComposite(cut),raw)
 const draft=new Uint8Array(n*4);draw(draft,[4,2,16,16],[230,180,150,255]);draw(draft,[1,11,3,14],[255,0,255,255]);draw(draft,[2,3,4,4],[0,0,255,255])
 const semantic=new Uint8Array(n);for(let y=2;y<16;y++)for(let x=4;x<16;x++)semantic[y*w+x]=255
 const restored=samdayFill(cut,draft,semantic,true)
 assert.deepEqual(pixel(restored.work,5,5),[230,180,150,255])
 assert.deepEqual(pixel(restored.work,5,10),[230,180,150,255])
 assert.deepEqual(pixel(restored.work,1,12),[0,180,0,255])
 assert.deepEqual(pixel(restored.work,2,3),[0,0,0,0])
 assert.deepEqual(fullPart(restored.layers[0],w,h),fullPart(cut.layers[0],w,h))
 const strict=samdayFill(cut,draft,semantic,false)
 assert.deepEqual(pixel(strict.work,5,10),[180,120,90,255])
 assert.deepEqual(pixel(strict.work,5,5),[230,180,150,255])
 assert.equal(canSkipSamdayFill(cut),false)
 const final=cutDday(restored,Uint8Array.from({length:n},(_,i)=>restored.work[i*4+3]),true)
 assert.equal(final.phase,'done')
})
test('explicit no-restore only skips a geometrically disjoint front piece',()=>{
 const raw=new Uint8Array(n*4);draw(raw,[2,2,5,5],[1,2,3,255]);draw(raw,[12,12,18,18],[4,5,6,255])
 const p={parts:[{...plan.parts[0],region:[.1,.1,.25,.25] as [number,number,number,number],needsRestore:false,revealTarget:undefined},{...plan.parts[1],region:[.6,.6,.9,.9] as [number,number,number,number]}]}
 const s=makeDdayState(w,h,raw,p,'quality'),mask=new Uint8Array(n);for(let y=2;y<5;y++)for(let x=2;x<5;x++)mask[y*w+x]=255
 assert(canSkipSamdayFill(cutDday(s,mask)))
 const overlapping={...s,plan:{parts:[p.parts[0],{...p.parts[1],region:[.1,.1,.9,.9] as [number,number,number,number]}]}}
 assert(!canSkipSamdayFill(cutDday(overlapping,mask)))
})

test('checker pattern warning inspects only candidate hidden paint, never source colors',async()=>{
 const {checkerboardRisk}=await import('../packages/samday.ts')
 const raw=new Uint8Array(40*40*4),mask=new Uint8Array(40*40).fill(255),hole=mask.slice()
 for(let y=0;y<40;y++)for(let x=0;x<40;x++){const v=(Math.floor(x/4)+Math.floor(y/4))%2?180:80;raw.set([v,v,v,255],(y*40+x)*4)}
 assert(checkerboardRisk(raw,mask,hole,40,40,{x:0,y:0,width:40,height:40}))
 assert(!checkerboardRisk(raw,mask,new Uint8Array(40*40),40,40,{x:0,y:0,width:40,height:40}))
})
