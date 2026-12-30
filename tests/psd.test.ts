import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readPsd,writePsdBuffer} from 'ag-psd'
import {writeLayeredPsd,readLayeredPsd} from '../apps/server/psd.ts'
import {semanticPlan,compositeParts,type DecomposedPart,type SemanticPart} from '../packages/decomposition.ts'
const w=8,h=6
function p(id:string,role:SemanticPart['role'],zOrder:number,x:number,y:number,color:number[]):{plan:SemanticPart;part:DecomposedPart}{
 const box={x,y,width:3,height:3},rgba=new Uint8Array(36)
 for(let i=0;i<9;i++)rgba.set(color,i*4)
 const plan:SemanticPart={id,name:id,role,side:'center',parentId:null,zOrder,points:[[x/w,y/h],[(x+3)/w,y/h],[(x+3)/w,(y+3)/h],[x/w,(y+3)/h]],pivot:[(x+1)/w,(y+1)/h]}
 return {plan,part:{...plan,box,rgba,visibleMask:new Uint8Array(9).fill(255),repairMask:new Uint8Array(9),visiblePixels:9,repairPixels:0,repairFilledPixels:0,repairRequestedPixels:0}}
}
test('real PSD roundtrip retains source offsets, top/bottom raster order, alpha, metadata and exact RGBA',()=>{
 const back=p('torso','torso',1,1,1,[20,30,40,255]),front=p('hand','hand',2,2,2,[200,40,30,128])
 front.plan.parentId='torso';front.part.parentId='torso'
 const plan=semanticPlan.parse({parts:[back.plan,front.plan]}),parts=[back.part,front.part]
 const file=writeLayeredPsd(w,h,'source-id',plan,parts)
 assert.equal(file.toString('ascii',0,4),'8BPS')
 const decoded=readPsd(file,{useImageData:true,skipThumbnail:true})
 assert.deepEqual(decoded.children?.map(l=>l.name),['[WD:torso] torso','[WD:hand] hand'])
 const preview=new Uint8Array(decoded.imageData!.data),expected=compositeParts(w,h,parts)
 // PSD merged preview uses white-matte encoding; semi-transparent pixels may round by one. Actual layer data must remain byte-exact.
 assert(preview.every((v,i)=>Math.abs(v-expected[i])<=(i%4!==3&&expected[i-i%4+3]<255?1:0)))
 const imported=readLayeredPsd(file,w,h,'source-id')
 assert.deepEqual(imported.parts.map(v=>[v.id,v.box,v.role,v.parentId,v.pivot]),parts.map(v=>[v.id,v.box,v.role,v.parentId,v.pivot]))
 for(let i=0;i<2;i++)assert.deepEqual(imported.parts[i].rgba,parts[i].rgba)
 assert.throws(()=>readLayeredPsd(file,w,h,'other source'),/원본 이미지/)
 assert.throws(()=>readLayeredPsd(writeLayeredPsd(w,h,'source-id',plan,[front.part],false),w,h,'source-id'),/작업 중/)
 assert.throws(()=>readLayeredPsd(file,w+1,h,'source-id'),/해상도/)
})
test('external PSD accepts named normal raster groups, preserves opacity, rejects unsupported effects',()=>{
 const pixel=new Uint8ClampedArray(4*4).fill(255)
 const raw={width:2,height:2,data:pixel}
 const file=writePsdBuffer({width:w,height:h,children:[{name:'Hair',left:2,top:1,imageData:raw,opacity:.5},{name:'Hidden',left:0,top:0,imageData:raw,hidden:true}]},{noBackground:true})
 const result=readLayeredPsd(file,w,h,'source')
 assert.equal(result.parts.length,1);assert.equal(result.parts[0].role,'hair')
 assert.equal(result.parts[0].rgba[3],128)
 assert.match(result.warnings.join(' '),/숨겨진/)
 const bad=writePsdBuffer({width:w,height:h,children:[{name:'Multiply',left:2,top:1,imageData:raw,blendMode:'multiply'}]})
 assert.throws(()=>readLayeredPsd(bad,w,h,'source'),/혼합 모드/)
})
