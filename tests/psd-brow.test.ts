import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {isPsdBrow} from '../packages/brow-material.ts'
import {foregroundFrame} from '../packages/dday-foreground.ts'
import {semanticPlan,compositeParts,type DecomposedPart} from '../packages/decomposition.ts'
const dir=mkdtempSync(join(tmpdir(),'wd-brow-test-'))
process.env.WALLPAPERDIVE_HOME=dir
const {decodePsdBrow}=await import('../apps/server/psd-brow.ts')
const {writeLayeredPsd,readLayeredPsd}=await import('../apps/server/psd.ts')

const w=70,h=18,f=foregroundFrame(w,h,1024,48)
async function framed(color:string,variant:'line'|'opaque'|'displaced'='line'){
 const path=variant==='opaque'?'<rect x="'+f.x+'" y="'+f.y+'" width="'+f.width+'" height="'+f.height+'" fill="'+color+'"/>':'<path d="M '+(f.x+f.width*.05)+' '+(f.y+f.height*.56)+' Q '+(f.x+f.width*.5)+' '+(f.y+f.height*.19)+' '+(f.x+f.width*.95)+' '+(f.y+f.height*.59)+'" stroke="'+color+'" stroke-width="'+f.height*.23+'" fill="none"/>'
 return sharp(Buffer.from('<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg"><g transform="translate('+(variant==='displaced'?120:0)+' 0)">'+path+'</g></svg>')).png().toBuffer()
}
test('eyebrow redraw uses the closed-lash fixed frame; rejects non-brow targets, empty, displaced and solid output',async()=>{
 assert(isPsdBrow({role:'brow',name:'Left_eyebrow'}))
 assert(!isPsdBrow({role:'brow',name:'Left_eyelash'}));assert(!isPsdBrow({role:'brow',name:'속눈썹'}));assert(!isPsdBrow({role:'eye',name:'eye'}))
 const original=await sharp(Buffer.from('<svg width="70" height="18"><path d="M2 11 Q35 4 68 11" stroke="#705050" stroke-width="4" fill="none"/><rect x="31" y="7" width="6" height="5" fill="#ffeecc"/></svg>')).png().toBuffer()
 const clean=await decodePsdBrow(await framed('#302030'),original,w,h),meta=await sharp(clean).metadata()
 assert.equal(meta.width,w);assert.equal(meta.height,h);assert(meta.hasAlpha)
 await assert.rejects(decodePsdBrow(await framed('#302030','opaque'),original,w,h))
 await assert.rejects(decodePsdBrow(await framed('#302030','displaced'),original,w,h))
 await assert.rejects(decodePsdBrow(await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).png().toBuffer(),original,w,h))
})
test('approved PSD brow textures retain original part and all other raster/coordinates; reject non-brow mutation',async t=>{
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const db=await import('../apps/server/storage.ts'),decomp=await import('../apps/server/decomposition.ts')
 const W=100,H=100
 const mk=(id:string,name:string,role:DecomposedPart['role'],x:number,y:number,width:number,height:number,zOrder:number)=>{
  const rgba=new Uint8Array(width*height*4),visibleMask=new Uint8Array(width*height);let visiblePixels=0
  for(let i=0;i<visibleMask.length;i++){const yy=Math.floor(i/width);if(role==='brow'&&(yy<2||yy>height-3))continue;rgba.set([55,85,95,255],i*4);visibleMask[i]=255;visiblePixels++}
  return {id,name,role,side:'center' as const,parentId:null,zOrder,pivot:[(x+width/2)/W,(y+height/2)/H] as [number,number],box:{x,y,width,height},rgba,visibleMask,repairMask:new Uint8Array(width*height),visiblePixels,repairPixels:0,repairFilledPixels:0,repairRequestedPixels:0}
 }
 const parts=[mk('hair','front hair','front_hair',10,10,80,60,1),mk('lash','eyelash','eye',15,50,28,6,2),mk('brow','Left_eyebrow','brow',15,35,28,8,3)]
 const raw=compositeParts(W,H,parts),src=await sharp(raw,{raw:{width:W,height:H,channels:4}}).png().toBuffer(),base=await db.create('brow fixture',false),asset=await db.store(base.id,src,'source.png')
 const p=db.save({...base,assets:[asset]})
 const plan=semanticPlan.parse({parts:parts.map(({id,name,role,side,parentId,zOrder,pivot,box:b})=>({id,name,role,side,parentId,zOrder,pivot,points:[[b.x/W,b.y/H],[(b.x+b.width)/W,b.y/H],[(b.x+b.width)/W,(b.y+b.height)/H],[b.x/W,(b.y+b.height)/H]]}))})
 const d=await decomp.importDecompositionPsd(p,{id:p.id,revision:p.revision,asset:asset.id,confirmed:true},writeLayeredPsd(W,H,asset.id,plan,parts))
 const initial=d.parts.find(v=>v.id==='brow')!,original=decomp.decompositionBytes(p.id,d.job,'brow')
 const clean=await sharp(Buffer.from('<svg width="28" height="8"><path d="M1 5 Q14 1 27 5" stroke="#302030" stroke-width="2" fill="none"/></svg>')).png().toBuffer()
 await assert.rejects(decomp.applyPsdBrowTextures(p,d.job,[{id:'lash',original:d.parts.find(x=>x.id==='lash')!.asset.id,png:clean}]))
 assert.deepEqual(decomp.decompositionBytes(p.id,d.job,'brow'),original)
 const updated=await decomp.applyPsdBrowTextures(p,d.job,[{id:'brow',original:initial.asset.id,png:clean}])
 assert.deepEqual(updated.redrawnBrows,['brow']);assert.deepEqual(d.plan,updated.plan)
 assert.deepEqual(decomp.originalPsdBrowBytes(p.id,d.job,'brow'),original)
 const psd=decomp.exportDecompositionPsd(p,{id:p.id,revision:p.revision,job:d.job,confirmed:true})
 const out=readLayeredPsd(psd,W,H,asset.id)
 for(const old of parts){const v=out.parts.find(x=>x.id===old.id)!;assert.deepEqual(v.box,old.box);if(old.role==='brow')assert.notDeepEqual(v.rgba,old.rgba);else assert.deepEqual(v.rgba,old.rgba)}
 await assert.rejects(decomp.applyPsdBrowTextures(p,d.job,[{id:'brow',original:initial.asset.id,png:clean}]))
 await decomp.finishDecomposition(p,d.job,false)
})

test('approved redraw refreshes only affected STR ownership while retaining other original depth',async()=>{
 const {refreshRedrawnBrowEvidence}=await import('../apps/server/rig-evidence.ts')
 const brow={id:'brow',box:{x:1,y:1,width:2,height:1},rgba:new Uint8Array([30,20,30,255,0,0,0,0]),visible:new Uint8Array([1,0]),hidden:new Uint8Array(2),depth:new Uint8Array([7,9]),depthValid:new Uint8Array([1,0]),candidateId:'st_eyebrow'}
 const hair={id:'hair',box:{x:0,y:0,width:4,height:3},rgba:new Uint8Array(48).fill(255),visible:new Uint8Array(12).fill(1),hidden:new Uint8Array(12),depth:new Uint8Array(12).fill(84),depthValid:new Uint8Array(12).fill(1),candidateId:'st_front_hair'}
 hair.visible[5]=0;hair.hidden[5]=1
 const oldHairDepth=hair.depth.slice(),owner=new Uint32Array(12).fill(2);owner[5]=1
 const r={layers:[brow,hair],owner},updated={...brow,rgba:new Uint8Array([0,0,0,0,50,20,40,255])}
 refreshRedrawnBrowEvidence(4,3,r,[updated,hair],new Set(['brow']))
 assert.equal(r.owner[5],2);assert.equal(r.owner[6],1)
 assert.deepEqual([...r.owner.slice(0,5)],[2,2,2,2,2])
 assert.deepEqual([...brow.visible],[0,1]);assert.equal(hair.visible[5],1);assert.equal(hair.hidden[6],1)
 assert.equal(brow.depth,undefined);assert.deepEqual(hair.depth,oldHairDepth);assert.equal(hair.candidateId,'st_front_hair')
})
