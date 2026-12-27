import assert from 'node:assert/strict'
import test from 'node:test'
import {ddayContext,registerDday,shiftDday} from '../packages/dday-registration.ts'
import {makeDdayState,cutDday,fillDday,undoLatestDdayCut,ddayQa} from '../packages/dday.ts'
const plan={parts:[{id:'hair',name:'Bangs',role:'front_hair' as const,side:'center' as const,region:[.37,.1,.63,.3] as [number,number,number,number]},{id:'face',name:'Face',role:'face' as const,side:'center' as const,region:[.2,.1,.8,.8] as [number,number,number,number]}]}
function patterned(w:number,h:number){
 const raw=new Uint8Array(w*h*4)
 // Deterministic textured target with distinct diagonal and horizontal edges,
 // deliberately not a single periodic pattern.
 for(let y=15;y<h-15;y++)for(let x=15;x<w-15;x++){
  const r=(Math.floor((x+2*y)/11)*31+Math.floor((3*x-y+300)/19)*17)%210+25
  const g=(Math.floor((x*x/70+y)/17)*43+Math.floor(y/9)*9)%210+25
  const b=(Math.floor((y*y/100+x)/13)*29+Math.floor(x/23)*15)%210+25
  raw.set([r,g,b,255],(y*w+x)*4)
 }
 return raw
}
test('DDAY context includes full lower face, not just the hole',()=>{
 const w=1086,h=1448,raw=new Uint8Array(w*h*4),mask=new Uint8Array(w*h)
 for(let y=100;y<400;y++)for(let x=450;x<680;x++){raw.set([120,90,70,255],(y*w+x)*4);if(y>=131&&y<245&&x>=496&&x<624)mask[y*w+x]=255}
 const cut=cutDday(makeDdayState(w,h,raw,plan),mask)
 const b=ddayContext(cut);assert(b.width>184);assert(b.height>170);assert(b.y+b.height>=350);assert(b.x<496&&b.x+b.width>624)
})
test('CPU translation registration finds known candidate drift independently of hole color and exact PSD QA remains unchanged',()=>{
 const w=256,h=240,raw=patterned(w,h),mask=new Uint8Array(w*h)
 for(let y=45;y<91;y++)for(let x=93;x<151;x++)mask[y*w+x]=255
 const state=cutDday(makeDdayState(w,h,raw,plan),mask)
 const b=ddayContext(state)
 const image=shiftDday(raw,w,h,4,-3)
 const solution=registerDday(state,image,b)
 console.log('DDAY test registration',solution)
 assert.equal(solution.status,'confident')
 assert.equal(solution.dx,-4);assert.equal(solution.dy,3);assert(solution.after<solution.before)
 const result=fillDday(state,shiftDday(image,w,h,solution.dx,solution.dy))
 assert.equal(ddayQa(result).rgbaMatchRate,1)
 assert.deepEqual(result.layers[0].rgba,state.layers[0].rgba)
 const identity=registerDday(state,raw,b);assert.equal(identity.dx,0);assert.equal(identity.dy,0)
 const flat=new Uint8Array(raw.length)
 for(let i=0;i<flat.length;i+=4)if(raw[i+3])flat.set([100,100,100,255],i)
 const ambiguous=registerDday(state,flat,b);assert.equal(ambiguous.status,'insufficient')
})
test('last cut rollback exactly restores the work, without moving any earlier locked layer',()=>{
 const w=100,h=100,raw=patterned(w,h),mask=new Uint8Array(w*h)
 for(let y=20;y<40;y++)for(let x=25;x<75;x++)mask[y*w+x]=255
 const initial=makeDdayState(w,h,raw,plan),cut=cutDday(initial,mask),undo=undoLatestDdayCut(cut)
 assert.equal(undo.phase,'cut');assert.equal(undo.version,cut.version+1);assert.deepEqual(undo.work,initial.work);assert.deepEqual(undo.layers,[])
 assert.equal(ddayQa(undo).maxChannelError,0)
 assert.throws(()=>undoLatestDdayCut(undo),/승인 전/)
})
test('a tiny earring gets surrounding skin/ear context without broadening its cut mask',()=>{
 const w=1086,h=1448,raw=new Uint8Array(w*h*4)
 for(let y=220;y<340;y++)for(let x=550;x<640;x++)raw.set([110,80,60,255],(y*w+x)*4)
 const plan={parts:[{id:'earring',name:'Earring',role:'accessory' as const,side:'right' as const,region:[.53,.19,.545,.207] as [number,number,number,number]},{id:'rest',name:'Rest',role:'face' as const,side:'center' as const,region:[.4,.1,.7,.35] as [number,number,number,number]}]}
 const state=makeDdayState(w,h,raw,plan),context=ddayContext(state)
 assert(context.width>110&&context.height>110)
 const cut=new Uint8Array(w*h);cut[285*w+580]=255
 const next=cutDday(state,cut)
 assert.equal(next.layers[0].visiblePixels,1)
 assert.equal(next.hole.reduce((n,x)=>n+Number(!!x),0),1)
 assert.equal(ddayQa(next).rgbaMatchRate,1)
})
test('rolling back the second cut keeps earlier approved RGBA and original coordinates locked',()=>{
 const w=100,h=100,raw=patterned(w,h)
 const three={parts:[...plan.parts.slice(0,1),{id:'sleeve',name:'Sleeve',role:'sleeve' as const,side:'left' as const,region:[.15,.35,.4,.65] as [number,number,number,number]},...plan.parts.slice(1)]}
 const firstMask=new Uint8Array(w*h);for(let y=20;y<40;y++)for(let x=25;x<75;x++)firstMask[y*w+x]=255
 const first=cutDday(makeDdayState(w,h,raw,three),firstMask),filled=fillDday(first,new Uint8Array(raw.length)),secondMask=new Uint8Array(w*h)
 for(let y=42;y<60;y++)for(let x=20;x<40;x++)secondMask[y*w+x]=255
 const second=cutDday(filled,secondMask),undo=undoLatestDdayCut(second)
 assert.deepEqual(undo.layers,filled.layers);assert.deepEqual(undo.work,filled.work);assert.equal(ddayQa(undo).maxChannelError,0)
})
