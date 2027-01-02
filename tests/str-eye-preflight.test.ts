import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {strEyePreflight} from '../packages/str-eye-preflight'
import type {Box,DecomposedPart} from '../packages/decomposition'
const W=128,H=128
async function part(name:string,box:Box,svg:string,side:DecomposedPart['side']='center',role:DecomposedPart['role']='eye'):Promise<DecomposedPart>{
 const rgba=new Uint8Array(await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+box.width+'" height="'+box.height+'">'+svg+'</svg>')).ensureAlpha().raw().toBuffer())
 const n=box.width*box.height,visibleMask=new Uint8Array(n);let visiblePixels=0
 for(let i=0;i<n;i++)if(rgba[i*4+3]){visibleMask[i]=255;visiblePixels++}
 return {id:name,name,role,side,parentId:null,zOrder:0,pivot:[(box.x+box.width/2)/W,(box.y+box.height/2)/H],box,rgba,visibleMask,repairMask:new Uint8Array(n),visiblePixels,repairPixels:0,repairRequestedPixels:0,repairFilledPixels:0}
}
async function merged(skew=false){
 const b={x:26,y:skew?30:43,width:76,height:skew?88:22},y=skew?68:11
 return Promise.all([
  part('eyewhite',b,'<ellipse cx="14" cy="11" rx="13" ry="9" fill="white"/><ellipse cx="62" cy="'+y+'" rx="13" ry="9" fill="white"/>'),
  part('irides',b,'<ellipse cx="14" cy="11" rx="6" ry="8" fill="red"/><ellipse cx="62" cy="'+y+'" rx="6" ry="8" fill="red"/>'),
  part('eyelash',b,'<path d="M1 11 Q14 -4 27 11 M49 '+y+' Q62 '+(y-15)+' 75 '+y+'" stroke="black" stroke-width="3" fill="none"/>')
 ])
}
test('STR eye check catches missing or misclassified actual whites, while aligned merged eye pixels pass provisional blink readiness',async()=>{
 const p=await merged(),ok=strEyePreflight(W,H,p)
 assert.equal(ok.status,'compatible',JSON.stringify(ok));assert.equal(ok.mode,'merged');assert.equal(ok.groups,1)
 assert(ok.actions.some(x=>x.includes('윙크')))
 const missingRepair=strEyePreflight(W,H,p,p,[{id:'eyewhite',missing:7}]);assert.notEqual(missingRepair.status,'compatible');assert(missingRepair.issues.some(x=>x.includes('7px')))
 const face=await part('face',{x:0,y:0,width:128,height:128},'<rect width="10" height="10" fill="pink"/>','center','face')
 const noSkin=strEyePreflight(W,H,[{...face,zOrder:-1},...p]);assert.notEqual(noSkin.status,'compatible');assert(noSkin.issues.some(x=>x.includes('얼굴 복원 알파 부족')))
 const noWhite=strEyePreflight(W,H,p.slice(1))
 assert.equal(noWhite.status,'incomplete');assert.equal(noWhite.components.find(c=>c.kind==='white')!.count,0)
 assert(noWhite.issues.some(x=>x.includes('흰자')&&x.includes('없음')))
 assert(noWhite.actions.some(x=>x.includes('얼굴(face)')))
 const invalid=strEyePreflight(W,H,p.map(x=>x.name==='eyewhite'?{...x,role:'face'}:x))
 assert.equal(invalid.status,'incomplete');assert(invalid.issues.some(x=>x.includes('역할이 eye')))
 const empty=strEyePreflight(W,H,p.map(x=>x.name==='eyewhite'?{...x,rgba:new Uint8Array(x.rgba.length),visiblePixels:0}:x))
 assert.equal(empty.status,'incomplete');assert(empty.issues.some(x=>x.includes('알파')))
 // Actual alpha, not just matching layer roles/names, must pass the geometry check.
 const skew=strEyePreflight(W,H,await merged(true))
 assert.notEqual(skew.status,'compatible',JSON.stringify(skew));assert(skew.issues.some(x=>/병합|닫힘|투영/.test(x)),JSON.stringify(skew))
})
test('STR eye check verifies both independently labeled eyes, warns about missing screen side or ambiguous duplicate',async()=>{
 const p:DecomposedPart[]=[]
 for(const side of ['left','right'] as const){
  const x=side==='left'?22:78,b={x,y:45,width:28,height:22}
  p.push(await part(side+'_eyewhite',b,'<ellipse cx="14" cy="11" rx="13" ry="9" fill="white"/>',side))
  p.push(await part(side+'_irides',b,'<ellipse cx="14" cy="11" rx="6" ry="8" fill="red"/>',side))
  p.push(await part(side+'_eyelash',b,'<path d="M1 11 Q14 -4 27 11" stroke="black" stroke-width="3" fill="none"/>',side))
 }
 const ok=strEyePreflight(W,H,p);assert.equal(ok.status,'compatible',JSON.stringify(ok));assert.equal(ok.mode,'split');assert.equal(ok.groups,2)
 const absent=strEyePreflight(W,H,p.filter(x=>x.name!=='right_eyewhite'));assert.notEqual(absent.status,'compatible');assert(absent.issues.some(x=>x.includes('오른쪽 흰자')))
 const wrong=strEyePreflight(W,H,p.map(x=>x.name==='left_eyelash'?{...x,side:'center'}:x))
 assert.notEqual(wrong.status,'compatible');assert(wrong.issues.some(x=>x.includes('왼쪽 속눈썹')))
})
