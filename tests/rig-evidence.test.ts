import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {buildRigEvidence,type RigEvidenceLayer} from '../apps/server/rig-evidence.ts'

test('rig evidence uses native coordinates, exact mask relations and only supported depth',async()=>{
 const front:RigEvidenceLayer={id:'front',box:{x:0,y:0,width:2,height:2},rgba:Uint8Array.from([255,0,0,255,255,0,0,255,255,0,0,255,255,0,0,255]),visible:new Uint8Array(4).fill(1),hidden:new Uint8Array(4),depth:new Uint8Array([10,20,30,40]),depthValid:new Uint8Array([1,1,0,0]),candidateId:'st_front'}
 const back:RigEvidenceLayer={id:'back',box:{x:1,y:0,width:2,height:2},rgba:Uint8Array.from([0,255,0,255,0,255,0,255,0,0,0,0,0,255,0,255]),visible:new Uint8Array([0,1,0,1]),hidden:new Uint8Array([1,0,1,0]),depth:new Uint8Array([90,120,150,180]),depthValid:new Uint8Array([1,0,0,1]),candidateId:'st_back'}
 const owner=new Uint32Array([1,1,2,1,1,2]),signal=new AbortController().signal
 const result=await buildRigEvidence(3,2,[front,back],owner,signal)
 assert.deepEqual(result.images.map(v=>v.kind),['parts','depth','masks'])
 const info=result.metadata.layers
 assert.equal(info[0].depthPixels,2);assert.equal(info[0].meanDepth,Math.round(15/255*1000000)/1000000)
 assert.equal(info[1].missingHiddenPixels,1);assert.equal(info[1].hiddenPixels,2)
 assert.deepEqual(result.metadata.relations,[{front:'front',back:'back',overlapPixels:2,overlapCenter:[.5,.5],boundaryContacts:2,contactCenter:[.666667,.5]}])
 const mask=result.images.find(v=>v.kind==='masks')!,meta=info[1].sheetTile
 const raw=await sharp(mask.data).ensureAlpha().raw().toBuffer({resolveWithObject:true})
 const pixel=(x:number,y:number)=>Array.from(raw.data.subarray((y*raw.info.width+x)*4,(y*raw.info.width+x)*4+4))
 assert.deepEqual(pixel(meta.x+Math.floor(meta.width/4),meta.y+Math.floor(meta.height/4)),[241,70,182,255])
 assert.deepEqual(pixel(meta.x+Math.floor(meta.width/4),meta.y+Math.floor(meta.height*3/4)),[255,155,35,255])
 const noDepth=await buildRigEvidence(3,2,[{...front,depth:undefined,depthValid:undefined},{...back,depth:undefined,depthValid:undefined}],owner,signal)
 assert.deepEqual(noDepth.images.map(v=>v.kind),['parts','masks']);assert(noDepth.metadata.layers.every(l=>l.meanDepth===null))
})
