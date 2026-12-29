import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {createRig,type RigPartInput} from '../apps/server/openbone'
import {fixture} from './openbone-fixture'
import {motionAnatomy,bakeMotionIK,applyMotionSwitches,type MotionExtras} from '../packages/motion-plan'
import {validateRigDocument} from '../packages/openbone-contract'
import {createRigClip} from '../packages/rig-clips'
import {addMotionVariant,decodeVariant} from '../apps/server/motion-variants'
import {inspectMotion} from '../apps/server/motion-review'
import {foregroundFrame} from '../packages/dday-foreground'
const empty:MotionExtras={summary:'',phases:[],ik:[],variants:[],swaps:[],drawOrder:[]}
async function legFixture(){
 const mk=async(id:string,role:RigPartInput['role'],parentId:string|null,box:RigPartInput['box'],pivot:[number,number],color:string,zOrder:number)=>{
  const png=await sharp({create:{width:box.width,height:box.height,channels:4,background:color}}).png().toBuffer()
  return {id,name:id,role,parentId,side:'left' as const,box,pivot,zOrder,asset:{id:createHash('sha256').update(png).digest('hex')+'.png',width:box.width,height:box.height},png}
 }
 const parts=await Promise.all([mk('hips','hips',null,{x:38,y:25,width:35,height:20},[.45,.35],'#353535',0),mk('thigh','thigh','hips',{x:49,y:37,width:16,height:24},[.52,.4],'#aa8899',1),mk('shin','shin','thigh',{x:55,y:57,width:14,height:25},[.61,.59],'#aabb88',2),mk('foot','foot','shin',{x:47,y:78,width:25,height:12},[.57,.81],'#aa33aa',3)])
 const r=await createRig({width:100,height:100,parts,motion:{idleDuration:6,sway:.5,blink:false,reaction:true}})
 const pngs=new Map(parts.map(p=>[p.asset.id,p.png])),custom=createRigClip(r.document,[...pngs.keys()],'step',1,'wd_action_step')
 return {...r,pngs,document:custom.document,clip:custom.id}
}
test('MotionPlan IK reaches world contact across actual OpenBone root movement, preserves other clips',async()=>{
 const f=await legFixture(),d=f.document,ids=f.manifest.roles,upper=ids.find(x=>x.part==='thigh')!.bone,middle=ids.find(x=>x.part==='shin')!.bone,end=ids.find(x=>x.part==='foot')!.bone
 const a=motionAnatomy(d).find(b=>b.id===end)!.artboard,root=d.skeleton.bones.find(b=>!b.parent)!
 const originalOther=structuredClone(d.animations.filter(x=>x.id!==f.clip))
 // Move the body left by 2px back and forth while keeping ankle planted.
 d.animations.find(x=>x.id===f.clip)!.timelines.push({target:'bone',id:root.id,property:'x',keys:[{time:0,value:root.x,curve:'linear'},{time:.5,value:root.x-2,curve:'linear'},{time:1,value:root.x,curve:'linear'}]})
 const chain={upper,middle,end,bend:'rest' as const,targets:[{time:0,x:a[0],y:a[1],planted:true},{time:1,x:a[0],y:a[1],planted:true}]}
 const r=bakeMotionIK(d,f.clip,[chain]),report=r.reports[0]
 assert.equal(report.clamped,0);assert(report.maxPlantError<.2,JSON.stringify(report));assert(report.maxPlantAngleError<.2,JSON.stringify(report))
 const actual=validateRigDocument(r.document,[...f.pngs.keys()])
 assert.deepEqual(actual.animations.filter(x=>x.id!==f.clip),originalOther)
 const pose=new OpenBoneInstance(actual)
 try{seekAnimation(pose.skeleton,actual.animations.find(a=>a.id===f.clip)!,.41);const e=pose.skeleton.bones.find(b=>b.data.id===end)!;assert(Math.hypot(e.worldX+actual.originX-a[0],actual.originY-e.worldY-a[1])<.2)}finally{pose.dispose()}
 // A lying or unreachable target is not reported as success.
 const bad=bakeMotionIK(d,f.clip,[{...chain,targets:chain.targets.map(x=>({...x,y:99}))}]);assert(bad.reports[0].clamped>0);assert(bad.reports[0].maxError>1)
 assert.throws(()=>bakeMotionIK(d,f.clip,[{...chain,middle:end}]),/직계/)
 assert.throws(()=>bakeMotionIK(d,f.clip,[{...chain,targets:[chain.targets[0],{...chain.targets[1],x:a[0]+10}]}]),/접지/)
})
test('Native texture swap and draw order preserve original art; real render sheet detects changed middle',async()=>{
 const f=await fixture(),d=f.document,slot=f.manifest.roles.find(v=>v.role==='eye')!.slot,s=d.skeleton.slots.find(s=>s.id===slot)!,orig=d.skeleton.skins[0].attachments[slot][s.attachment!]
 assert(orig.type==='region')
 const old=d.images.find(a=>a.id===orig.image)!
 const newPng=await sharp({create:{width:old.width,height:old.height,channels:4,background:'#ff00ff'}}).png().toBuffer(),asset={id:createHash('sha256').update(newPng).digest('hex')+'.png',width:old.width,height:old.height}
 const withVariant=addMotionVariant(d,slot,'closed_eye',asset),ids=[...f.pngs.keys(),asset.id],clip=d.animations.find(a=>a.name==='Idle')!,order=d.skeleton.slots.map(s=>s.id)
 const extras={...empty,swaps:[{slot,keys:[{time:0,attachment:s.attachment!},{time:3,attachment:'closed_eye'},{time:6,attachment:s.attachment!}]}],drawOrder:[{time:0,order},{time:3,order:[...order].reverse()},{time:6,order}]}
 const result=validateRigDocument(applyMotionSwitches(withVariant,clip.id,extras),ids)
 const instance=new OpenBoneInstance(result)
 try{const anim=result.animations.find(a=>a.id===clip.id)!;seekAnimation(instance.skeleton,anim,3);assert.equal(instance.skeleton.slots.find(s=>s.data.id===slot)!.attachmentName,'closed_eye');assert.deepEqual(instance.skeleton.drawOrder.map(s=>s.data.id),[...order].reverse());seekAnimation(instance.skeleton,anim,6);assert.equal(instance.skeleton.slots.find(s=>s.data.id===slot)!.attachmentName,s.attachment);assert.deepEqual(instance.skeleton.drawOrder.map(s=>s.data.id),order)}finally{instance.dispose()}
 assert.deepEqual(result.animations.filter(a=>a.id!==clip.id),d.animations.filter(a=>a.id!==clip.id))
 assert.deepEqual(result.skeleton.skins[0].attachments[slot][s.attachment!],orig)
 assert.throws(()=>applyMotionSwitches(withVariant,clip.id,{...empty,drawOrder:[{time:0,order:[slot]}]}),/순열/)
 assert.throws(()=>applyMotionSwitches(withVariant,clip.id,{...empty,swaps:[{slot,keys:[{time:0,attachment:'nonexistent'}]}]}),/교체/)
 const altered=structuredClone(result),v=altered.skeleton.skins[0].attachments[slot].closed_eye;if(v.type==='region')v.x+=9
 assert.throws(()=>validateRigDocument(altered,ids),/기하/)
 const qa=await inspectMotion(d,result,new Map([...f.pngs,[asset.id,newPng]]),clip.id,extras,[])
 assert(qa.qa.maxChange>0);assert.equal(qa.qa.seam,0);assert(qa.qa.times.includes(3));assert(qa.afterSheet.length>500)
})
test('Fixed ImageGen frame decodes controlled alternate art, rejects gutter and opaque fake',async()=>{
 const f=foregroundFrame(30,20,1024,48),png=await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).composite([{input:Buffer.from('<svg width="400" height="200"><ellipse cx="200" cy="100" rx="160" ry="70" fill="#ee5533"/></svg>'),left:312,top:412}]).png().toBuffer()
 assert(f.width>400)
 const decoded=await decodeVariant(png,30,20),meta=await sharp(decoded).metadata();assert.equal(meta.width,30);assert.equal(meta.height,20);assert(meta.hasAlpha)
 const opaque=await sharp({create:{width:1024,height:1024,channels:3,background:'#fff'}}).png().toBuffer()
 await assert.rejects(decodeVariant(opaque,30,20),/투명/)
 const overflow=await sharp(png).composite([{input:Buffer.from('<svg width="180" height="180"><rect width="180" height="180" fill="#f00"/></svg>'),left:0,top:0}]).png().toBuffer()
 await assert.rejects(decodeVariant(overflow,30,20),/여백/)
})

test('Native slot visibility keys hide eye components without new transparent textures, then restore the original',async()=>{
 const f=await fixture(),d=f.document,slot=f.manifest.roles.find(v=>v.role==='eye')!.slot,s=d.skeleton.slots.find(s=>s.id===slot)!,clip=d.animations.find(a=>a.name==='Idle')!
 const extras:MotionExtras={...empty,swaps:[{slot,keys:[{time:0,attachment:s.attachment!},{time:2,attachment:null},{time:2.15,attachment:s.attachment!},{time:clip.duration,attachment:s.attachment!}]}]}
 const result=validateRigDocument(applyMotionSwitches(d,clip.id,extras),[...f.pngs.keys()]),inst=new OpenBoneInstance(result)
 try{const a=result.animations.find(a=>a.id===clip.id)!;seekAnimation(inst.skeleton,a,2.05);assert.equal(inst.skeleton.slots.find(s=>s.data.id===slot)!.attachmentName,null);assert(!inst.skeleton.drawList().some(v=>v.slot.data.id===slot));seekAnimation(inst.skeleton,a,2.15);assert.equal(inst.skeleton.slots.find(s=>s.data.id===slot)!.attachmentName,s.attachment);assert(inst.skeleton.drawList().some(v=>v.slot.data.id===slot));seekAnimation(inst.skeleton,a,0);assert.equal(inst.skeleton.slots.find(s=>s.data.id===slot)!.attachmentName,s.attachment)}finally{inst.dispose()}
 assert.deepEqual(result.skeleton,d.skeleton);assert.deepEqual(result.images,d.images);assert.deepEqual(result.animations.filter(a=>a.id!==clip.id),d.animations.filter(a=>a.id!==clip.id))
 const qa=await inspectMotion(d,result,f.pngs,clip.id,extras,[]);assert(qa.qa.times.includes(2));assert(qa.qa.maxChange>0)
 assert.throws(()=>applyMotionSwitches(d,clip.id,{...empty,swaps:[{slot:'unknown_slot',keys:[{time:0,attachment:null}]}]}),/교체/)
})

test('Facial variant crop enlarges only actual eye area and restores exact texture coordinates',async()=>{
 const {facialVariantBox,insertFacialVariant}=await import('../apps/server/motion-variants.ts')
 const w=256,h=256,raw=Buffer.alloc(w*h*4);for(let y=90;y<115;y++)for(let x=100;x<150;x++)raw.set([20,30,40,255],(y*w+x)*4)
 raw.set([255,0,255,255],0) // preserved outside the crop; noise does not determine zoom
 const src=await sharp(raw,{raw:{width:w,height:h,channels:4}}).png().toBuffer(),box=facialVariantBox(raw,w,h)
 assert(box.x>0&&box.y>0&&box.width<100&&box.height<80)
 const patch=await sharp({create:{width:box.width,height:box.height,channels:4,background:'#887766'}}).png().toBuffer()
 const result=await insertFacialVariant(src,patch,box,w,h),after=await sharp(result).ensureAlpha().raw().toBuffer()
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;if(x<box.x||x>=box.x+box.width||y<box.y||y>=box.y+box.height)assert.deepEqual(after.subarray(i,i+4),raw.subarray(i,i+4));else assert.deepEqual([...after.subarray(i,i+4)],[136,119,102,255])}
})
