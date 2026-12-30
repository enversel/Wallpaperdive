import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {validate,type OpenBoneDocument,type MeshAttachment} from '@openbone/core'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import { CanvasRenderer } from '@openbone/render-canvas'
import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {createRig,type RigPartInput} from '../apps/server/openbone.ts'
import {fixture} from './openbone-fixture.ts'
import {createRigClip} from '../packages/rig-clips.ts'
import {compilePuppetControls,listPuppetParts,derivePuppetAlphaBounds,type PuppetControlRequest} from '../packages/puppet-controls.ts'
import {inspectMeshFolds} from '../apps/server/motion-review.ts'
import type {BoneRig} from '../packages/schema.ts'
import type {Timeline} from '@openbone/core'

type DeformTimeline=Extract<Timeline,{target:'deform'}>
const setup=async()=>{
 const f=await fixture(),assetIds=[...f.pngs.keys()]
 const c=createRigClip(f.document,assetIds,'puppet test',2,'wd_action_puppet')
 const d=c.document,rig:BoneRig={engine:'openbone',engineVersion:'0.6.0',width:120,height:120,assetIds,document:d as unknown as Record<string,unknown>,stateMachine:'Character',enabled:true,parts:f.parts.map(p=>({id:p.id,name:p.name,role:p.role,box:p.box,assetId:p.asset.id,restored:0}))}
 return {...f,d,rig,clip:c.id}
}
const ready=setup()
const req=(part:string,motion:PuppetControlRequest['motion'],region:PuppetControlRequest['region']='all',strength=.8,phase=0):PuppetControlRequest=>({part,motion,region,strength,cycles:1,phase})
const animation=(d:OpenBoneDocument,id:string)=>d.animations.find(a=>a.id===id)!
const deforms=(d:OpenBoneDocument,id:string)=>animation(d,id).timelines.filter((t):t is DeformTimeline=>t.target==='deform')
const meshOf=(d:OpenBoneDocument,slot:string,attachment:string)=>d.skeleton.skins[0].attachments[slot][attachment] as MeshAttachment
function pose(d:OpenBoneDocument,id:string,slot:string,attachment:string,time:number){
 const inst=new OpenBoneInstance(d);try{
  seekAnimation(inst.skeleton,animation(d,id),time)
  return inst.skeleton.attachmentWorldVertices(inst.skeleton.slots.find(s=>s.data.id===slot)!,d.skeleton.skins[0].attachments[slot][attachment])
 }finally{inst.dispose()}
}
async function render(d:OpenBoneDocument,pngs:Map<string,Buffer>,id:string,time:number){
 const imgs=new Map(await Promise.all(d.images.map(async a=>[a.id,await loadImage(pngs.get(a.src)!)] as const)))
 const canvas=createCanvas(d.width,d.height),inst=new OpenBoneInstance(d)
 try{
  seekAnimation(inst.skeleton,animation(d,id),time)
  const renderer=new CanvasRenderer(canvas.getContext('2d') as unknown as CanvasRenderingContext2D,key=>imgs.get(key) as any)
  renderer.render(inst.skeleton,{view:{x:0,y:0,zoom:1},background:null})
  return await sharp(canvas.toBuffer('image/png')).ensureAlpha().raw().toBuffer()
 }finally{inst.dispose()}
}

test('Puppet inventory verifies original slot+texture role and exposes root/mid/tip + independent screen regions',async()=>{
 const {rig,d}=await ready,p=listPuppetParts(rig,d)
 assert.deepEqual(new Set(p.map(x=>x.part)),new Set(['body','hair','tail']))
 assert.equal(p.find(x=>x.part==='hair')!.mesh,'weighted')
 assert.equal(p.find(x=>x.part==='body')!.mesh,'region')
 assert.deepEqual(p.find(x=>x.part==='body')!.motions,['breath'])
 const a=p.find(x=>x.part==='body')!.anchors!
 assert(a.left[0]<a.right[0]);assert(a.root[1]<a.mid[1]&&a.mid[1]<a.tip[1],JSON.stringify(a))
 const corrupted=structuredClone(rig);corrupted.parts.find(x=>x.id==='hair')!.assetId=corrupted.parts.find(x=>x.id==='face')!.assetId
 assert(!listPuppetParts(corrupted,d).some(x=>x.part==='hair'))
})
test('native weighted mesh compiles actual left-only deflection while right-side vertices and rest/other clips stay unchanged',async()=>{
 const {rig,d,clip,pngs}=await ready,old=structuredClone(d),p=listPuppetParts(rig,d).find(x=>x.part==='hair')!
 const r=compilePuppetControls(rig,d,clip,[req('hair','sway','left')])
 assert.deepEqual(d,old)
 assert.deepEqual(r.document.images,d.images)
 assert.deepEqual(r.document.skeleton.bones,d.skeleton.bones)
 assert.deepEqual(r.document.skeleton.slots,d.skeleton.slots)
 assert.deepEqual(r.document.animations.filter(a=>a.id!==clip),d.animations.filter(a=>a.id!==clip))
 assert.equal(r.report.upgraded.length,0);assert(r.report.maxDisplacement>0)
 assert.equal(r.report.samples>=121,true)
 const tracks=deforms(r.document,clip);assert.equal(tracks.length,1);assert.equal(tracks[0].attachment,p.attachment)
 const n=meshOf(d,p.slot,p.attachment).vertices.length
 assert(tracks[0].keys.every(k=>k.value.length===n&&k.curve==='linear'))
 assert(tracks[0].keys[0].value.every(v=>v===0)&&tracks[0].keys.at(-1)!.value.every(v=>v===0))
 assert.equal(tracks[0].keys.at(-1)!.time,animation(d,clip).duration)
 const rest=pose(d,clip,p.slot,p.attachment,0),after=pose(r.document,clip,p.slot,p.attachment,.5)
 const xs=[...rest].filter((_,i)=>i%2===0),mid=(Math.max(...xs)+Math.min(...xs))/2
 let moved=0,stationary=0
 for(let i=0;i<rest.length;i+=2){
  const delta=Math.hypot(after[i]-rest[i],after[i+1]-rest[i+1])
  if(rest[i]>=mid+1e-4){assert(delta<1e-4,'right side moved');stationary++}
  else if(delta>.01)moved++
 }
 assert(moved>0&&stationary>0)
 assert.deepEqual([...pose(r.document,clip,p.slot,p.attachment,0)],[...rest])
 assert.deepEqual(inspectMeshFolds(r.document,clip),[])
 assert(!validate(r.document).some(i=>i.level==='error'))
 const [base,img]=await Promise.all([render(d,pngs,clip,.5),render(r.document,pngs,clip,.5)])
 assert.notDeepEqual(base,img,'real OpenBone CanvasRenderer should move pixels')
})
test('localized breath upgrades identical approved region variants to exact same grid and preserves all other motions',async()=>{
 const f=await ready,d=structuredClone(f.d),p=listPuppetParts(f.rig,d).find(x=>x.part==='body')!,base=d.skeleton.skins[0].attachments[p.slot][p.attachment]
 assert.equal(base.type,'region')
 const alt={...structuredClone(base),name:'alt_body'}
 d.skeleton.skins[0].attachments[p.slot].alt_body=alt
 const idle=animation(d,'Idle')||d.animations.find(a=>a.name==='Idle')!
 idle.timelines.push({target:'slot',id:p.slot,property:'attachment',keys:[{time:0,value:p.attachment,curve:'stepped'},{time:1,value:'alt_body',curve:'stepped'}]})
 const old=structuredClone(d),r=compilePuppetControls(f.rig,d,f.clip,[req('body','breath','all',1)])
 assert.deepEqual(d,old);assert.deepEqual(r.report.upgraded,['body'])
 const atts=r.document.skeleton.skins[0].attachments[p.slot],m=atts[p.attachment],variant=atts.alt_body
 assert.equal(m.type,'mesh');assert.equal(variant.type,'mesh')
 if(m.type==='mesh'&&variant.type==='mesh'){
  assert.deepEqual({...m,name:'alt_body'},variant);assert(m.vertices.length>8)
  const original=pose(d,f.clip,p.slot,p.attachment,0),upgraded=pose(r.document,f.clip,p.slot,p.attachment,0)
  for(const [u,v,index] of [[0,0,0],[1,0,2],[1,1,4],[0,1,6]]){
   const i=m.uvs.findIndex((a,i)=>i%2===0&&a===u&&m.uvs[i+1]===v)
   assert(i>=0);assert(Math.hypot(original[index]-upgraded[i],original[index+1]-upgraded[i+1])<.001)
  }
  assert.deepEqual(r.document.images,d.images)
  const keys=deforms(r.document,f.clip);assert.equal(keys.length,2);assert.deepEqual(keys[0].keys,keys[1].keys)
  const at=pose(r.document,f.clip,p.slot,p.attachment,1),rest=pose(r.document,f.clip,p.slot,p.attachment,0)
  let moved=0,pinned=0
  for(let i=0;i<rest.length;i+=2){
   const delta=Math.hypot(at[i]-rest[i],at[i+1]-rest[i+1])
   if(m.uvs[i+1]===0||m.uvs[i+1]===1){assert(delta<1e-4,'neck/hem anchor should stay fixed');pinned++}
   else if(delta>.05)moved++
  }
  assert(moved>0&&pinned>0)
 }
 assert.deepEqual(r.document.animations.filter(a=>a.id!==f.clip),d.animations.filter(a=>a.id!==f.clip))
 assert.deepEqual(inspectMeshFolds(r.document,f.clip),[])
 const [before,after,animated]=await Promise.all([render(d,f.pngs,f.clip,0),render(r.document,f.pngs,f.clip,0),render(r.document,f.pngs,f.clip,1)])
 assert.notDeepEqual(animated,after)
 // Region and triangle rasterization may differ slightly at antialiased
 // seams; geometry and rest texture must not be replaced or repositioned.
 const delta=before.reduce((n,x,i)=>n+Math.abs(x-after[i]),0)/(before.length*255)
 assert(delta<.025,'rest pixel difference '+delta)
})
test('independently selected control regions and phase delays produce different bakes, and do not overwrite prior unrelated deforms',async()=>{
 const f=await ready,r=compilePuppetControls(f.rig,f.d,f.clip,[req('hair','sway','tip')])
 const r2=compilePuppetControls(f.rig,r.document,f.clip,[req('tail','sway','mid',.8,.2)])
 assert(deforms(r2.document,f.clip).some(t=>t.id===listPuppetParts(f.rig,f.d).find(p=>p.part==='hair')!.slot))
 const r3=compilePuppetControls(f.rig,f.d,f.clip,[req('hair','sway','root',.8,.35)])
 assert.notDeepEqual(deforms(r.document,f.clip)[0].keys,deforms(r3.document,f.clip)[0].keys)
 const idle=f.d.animations.find(a=>a.name==='Idle')!.id
 const r4=compilePuppetControls(f.rig,r2.document,idle,[req('body','breath','all')])
 assert.deepEqual(animation(r4.document,f.clip),animation(r2.document,f.clip))
})
test('reject unverified part, wrong preset, duplicate control and hostile raw offset fields',async()=>{
 const f=await ready
 assert.throws(()=>compilePuppetControls(f.rig,f.d,f.clip,[req('eye','sway')]),/지원 동작/)
 assert.throws(()=>compilePuppetControls(f.rig,f.d,f.clip,[req('hair','breath')]),/지원 동작/)
 assert.throws(()=>compilePuppetControls(f.rig,f.d,f.clip,[req('hair','sway','left'),req('hair','sway','left')]),/중복/)
 assert.throws(()=>compilePuppetControls(f.rig,f.d,f.clip,[{...req('hair','sway'),offsets:[999999]} as unknown as PuppetControlRequest]))
 assert.throws(()=>compilePuppetControls(f.rig,f.d,f.clip,[req('hair','sway','all',1),req('hair','sway','mid',1),req('hair','sway','tip',1)]),/강도 합계/)
})

test('padded See-through topwear uses verified alpha footprint, not 1024 canvas corners, for garment-only breath',async()=>{
 const width=1024,height=1024,alpha=new Uint8Array(width*height),rgba=Buffer.alloc(width*height*4)
 for(let y=290;y<635;y++)for(let x=250;x<630;x++)alpha[y*width+x]=255
 for(const [x,y] of [[0,0],[1023,0],[0,1023],[1023,1023]])alpha[y*width+x]=64
 for(let i=0;i<alpha.length;i++)rgba.set([42,95,130,alpha[i]],i*4)
 const bounds=derivePuppetAlphaBounds(alpha,width,height)!
 assert(bounds.u0>.24&&bounds.u1<.62&&bounds.v0>.28&&bounds.v1<.63)
 assert.equal(derivePuppetAlphaBounds(new Uint8Array(4),2,2),undefined)
 const png=await sharp(rgba,{raw:{width,height,channels:4}}).png().toBuffer(),assetId=createHash('sha256').update(png).digest('hex')+'.png'
 const part:RigPartInput={id:'st_topwear',name:'topwear',role:'cloth',side:'center',parentId:null,zOrder:0,pivot:[.44,.28],box:{x:0,y:0,width,height},asset:{id:assetId,width,height},png}
 const r=await createRig({width,height,parts:[part]}),c=createRigClip(r.document,[assetId],'breath',2,'wd_action_padded'),d=c.document
 const rig:BoneRig={engine:'openbone',engineVersion:'0.6.0',width,height,assetIds:[assetId],document:d as unknown as Record<string,unknown>,stateMachine:'Character',enabled:true,parts:[{id:part.id,name:part.name,role:part.role,box:part.box,assetId,restored:0}]}
 assert.deepEqual(listPuppetParts(rig,d)[0].motions,['sway'])
 const trusted={st_topwear:bounds},inventory=listPuppetParts(rig,d,trusted)[0]
 assert(inventory.garmentOnly&&inventory.motions.includes('breath'))
 for(const [x,y] of Object.values(inventory.anchors!))assert(x>=249&&x<=631&&y>=289&&y<=636,JSON.stringify(inventory.anchors))
 const result=compilePuppetControls(rig,d,c.id,[req('st_topwear','breath')],trusted)
 assert(result.report.warnings.some(x=>x.includes('해부학적 흉곽')))
 assert(result.report.maxDisplacement>0&&result.report.maxDisplacement<=16)
 assert.deepEqual(inspectMeshFolds(result.document,c.id),[])
 assert.deepEqual(result.document.images,d.images)
 assert.deepEqual(result.document.animations.filter(a=>a.id!==c.id),d.animations.filter(a=>a.id!==c.id))
 const [before,after]=await Promise.all([render(d,new Map([[assetId,png]]),c.id,1),render(result.document,new Map([[assetId,png]]),c.id,1)])
 assert.notDeepEqual(before,after,'native garment pixels should breathe')
 const generic=structuredClone(rig);generic.parts[0].name='skirt'
 assert.deepEqual(listPuppetParts(generic,d,trusted)[0].motions,['sway'])
 assert.throws(()=>compilePuppetControls(generic,d,c.id,[req('st_topwear','breath')],trusted),/지원 동작/)
})
