import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {CanvasRenderer} from '@openbone/render-canvas'
import {createRig,type RigPartInput} from '../apps/server/openbone.ts'
import {createRigClip} from '../packages/rig-clips.ts'
import {addMotionVariant} from '../apps/server/motion-variants.ts'
import {validateRigDocument} from '../packages/openbone-contract.ts'
import {deriveEyeControls,applyEyeControls,inspectEyeControls,type EyeAlphaGeometry} from '../packages/eye-controls.ts'

const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex')+'.png'
async function fixture(split=false,unaligned=false,variant=false,padded=false){
 type P=Omit<RigPartInput,'png'|'asset'>
 const parts:P[]=[{id:'face',name:'face',role:'face',parentId:null,side:'center',box:{x:10,y:10,width:80,height:80},pivot:[.5,.5],zOrder:0}]
 const specs=split?(['left','right'] as const).flatMap(side=>['eyewhite','irides','eyelash'].map(role=>({side,role,id:side+'_'+role,name:side+' '+role}))):['eyewhite','irides','eyelash'].map(role=>({side:'right' as const,role,id:role,name:role}))
 for(const spec of specs)parts.push({id:spec.id,name:spec.name,role:'eye',parentId:'face',side:spec.side,box:split?{x:spec.side==='left'?20:55,y:30,width:25,height:20}:padded?{x:0,y:0,width:100,height:100}:{x:20,y:30,width:60,height:20},pivot:[.5,.4],zOrder:parts.length})
 const buffers=new Map<string,Buffer>(),alphas=new Map<string,Uint8Array>()
 const raw=await Promise.all(parts.map(async p=>{
  const {width:w,height:h}=p.box,rgba=Buffer.alloc(w*h*4),alpha=new Uint8Array(w*h)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const cxs=split?[w/2]:padded?[32,67]:[12,47],cy=padded?40:unaligned&&x>30?16:10
   let on=p.id==='face',color=[238,203,171]
   if(!on)for(const cx of cxs){
    const ell=((x-cx)/10)**2+((y-cy)/6)**2
    if(p.name.includes('white')){on ||= ell<=1;color=[248,248,248]}
    if(p.name.includes('irides')){on ||= (x-cx)**2+(y-cy)**2<=25;color=[200,20,20]}
    if(p.name.includes('lash')){on ||= ell>=.78&&ell<=1.28&&y<=cy+1;color=[15,15,15]}
   }
   if(padded&&p.id!=='face'&&((x===0&&y===0)||(x===w-1&&y===h-1)))on=true
   if(on){const i=(y*w+x)*4;rgba[i]=color[0];rgba[i+1]=color[1];rgba[i+2]=color[2];rgba[i+3]=255;alpha[y*w+x]=255}
  }
  const png=await sharp(rgba,{raw:{width:w,height:h,channels:4}}).png().toBuffer(),asset={id:hash(png),width:w,height:h}
  buffers.set(asset.id,png);alphas.set(p.id,alpha)
  return {...p,png,asset}
 }))
 const r=await createRig({width:100,height:100,parts:raw,motion:{idleDuration:4,sway:0,blink:false,reaction:true}})
 const c=createRigClip(r.document,[...buffers.keys()],'Eye',2,'wd_action_eye')
 const anatomy=raw.map(p=>({...p,...r.manifest.roles.find(r=>r.part===p.id)!,verified:true}))
 const sources:EyeAlphaGeometry[]=anatomy.filter(p=>p.role==='eye').map(p=>({slot:p.slot,width:p.box.width,height:p.box.height,alpha:alphas.get(p.id)!}))
 let d=c.document
 if(variant){
  const lash=anatomy.find(p=>p.name==='eyelash')!,{width:w,height:h}=lash.box,rgba=Buffer.alloc(w*h*4)
  for(let y=10;y<12;y++)for(let x=2;x<w-2;x++)if(x<23||x>36){const i=(y*w+x)*4;rgba[i]=15;rgba[i+1]=15;rgba[i+2]=15;rgba[i+3]=255}
  const png=await sharp(rgba,{raw:{width:w,height:h,channels:4}}).png().toBuffer(),id=hash(png)
  buffers.set(id,png);d=addMotionVariant(d,lash.slot,'closed_lash',{id,width:w,height:h})
 }
 return {d,clip:c.id,other:d.animations.find(a=>a.id!==c.id)!.id,anatomy,sources,buffers}
}
const keys=[{time:0,openness:1},{time:.5,openness:.5},{time:1,openness:0},{time:1.2,openness:0},{time:1.5,openness:.5},{time:2,openness:1}]
async function render(d:Awaited<ReturnType<typeof fixture>>['d'],buffers:Map<string,Buffer>,clip:string,t:number){
 const images=new Map(await Promise.all(d.images.map(async img=>[img.id,await loadImage(buffers.get(img.src)!)] as const)))
 const canvas=createCanvas(d.width,d.height),renderer=new CanvasRenderer(canvas.getContext('2d') as unknown as CanvasRenderingContext2D,id=>images.get(id) as any),inst=new OpenBoneInstance(d)
 try{seekAnimation(inst.skeleton,d.animations.find(a=>a.id===clip)!,t);renderer.render(inst.skeleton,{view:{x:0,y:0,zoom:1},background:null});return canvas.getContext('2d').getImageData(0,0,d.width,d.height).data}
 finally{inst.dispose()}
}
const red=(rgba:Uint8ClampedArray)=>{let n=0;for(let i=0;i<rgba.length;i+=4)if(rgba[i]>150&&rgba[i+1]<70&&rgba[i+2]<70&&rgba[i+3]>100)n++;return n}
const diff=(a:Uint8ClampedArray,b:Uint8ClampedArray)=>a.reduce((s,v,i)=>s+Math.abs(v-b[i]),0)/a.length

test('native rendering: merged eye aperture reduces visible iris without iris mesh shrink, restores open pose, leaves other clip intact',async()=>{
 const f=await fixture(),inventory=deriveEyeControls(f.d,f.anatomy,f.sources)
 assert.equal(inventory.groups.length,1,inventory.warnings.join(';'));assert.equal(inventory.groups[0].side,'both')
 const group=inventory.groups[0],req=[{group:group.id,keys}],d=applyEyeControls(f.d,f.clip,inventory,req)
 validateRigDocument(d,[...f.buffers.keys()])
 const qa=inspectEyeControls(d,f.clip,inventory,req);assert.deepEqual(qa.blocking,[])
 assert.equal(d.images.length,f.d.images.length)
 assert.equal(f.d.skeleton.slots.filter(s=>s.id.startsWith('wd_eye_mask_')).length,0)
 assert(d.animations.find(a=>a.id===f.clip)!.timelines.some(t=>t.target==='deform'&&t.id===group.driver))
 const before=await render(f.d,f.buffers,f.clip,0),open=await render(d,f.buffers,f.clip,0),half=await render(d,f.buffers,f.clip,.5),closed=await render(d,f.buffers,f.clip,1),end=await render(d,f.buffers,f.clip,2)
 assert(diff(before,open)<.5,'rest raster changed');assert(diff(open,end)<.1,'reopened raster changed')
 assert(red(open)>60,'open eye visible');assert(red(half)>0&&red(half)<red(open),'half iris clipped');assert.equal(red(closed),0)
 assert(diff(await render(f.d,f.buffers,f.other,0),await render(d,f.buffers,f.other,0))<.1)
 const iris=f.anatomy.find(p=>p.name==='irides')!.slot,inst=new OpenBoneInstance(d)
 seekAnimation(inst.skeleton,d.animations.find(a=>a.id===f.clip)!,0)
 const verts=inst.skeleton.attachmentWorldVertices(inst.skeleton.slotById_(iris)!,d.skeleton.skins[0].attachments[iris][d.skeleton.slots.find(s=>s.id===iris)!.attachment!])
 seekAnimation(inst.skeleton,d.animations.find(a=>a.id===f.clip)!,.5)
 const halfVerts=inst.skeleton.attachmentWorldVertices(inst.skeleton.slotById_(iris)!,d.skeleton.skins[0].attachments[iris][d.skeleton.slots.find(s=>s.id===iris)!.attachment!])
 assert.deepEqual([...halfVerts],[...verts]);inst.dispose()
})
test('saved closed lash appears exactly at closure; repeated application reuses masks and asset',async()=>{
 const f=await fixture(false,false,true),i=deriveEyeControls(f.d,f.anatomy,f.sources),g=i.groups[0]
 assert.equal(g.closedVariant,'closed_lash')
 const req=[{group:g.id,keys}],d=applyEyeControls(f.d,f.clip,i,req);validateRigDocument(d,[...f.buffers.keys()])
 const inst=new OpenBoneInstance(d),clip=d.animations.find(a=>a.id===f.clip)!
 seekAnimation(inst.skeleton,clip,.5);assert.notEqual(inst.skeleton.slotById_(g.driver)!.attachmentName,'closed_lash')
 seekAnimation(inst.skeleton,clip,1);assert.equal(inst.skeleton.slotById_(g.driver)!.attachmentName,'closed_lash')
 seekAnimation(inst.skeleton,clip,1.5);assert.notEqual(inst.skeleton.slotById_(g.driver)!.attachmentName,'closed_lash');inst.dispose()
 const again=deriveEyeControls(d,f.anatomy,f.sources),doc=applyEyeControls(d,f.clip,again,req)
 assert.equal(doc.skeleton.slots.length,d.skeleton.slots.length);assert.equal(doc.images.length,d.images.length)
 assert.deepEqual(inspectEyeControls(doc,f.clip,again,req).blocking,[])
})
test('split eyes can wink independently, unsafe merged alpha and invalid key values are refused',async()=>{
 const f=await fixture(true),i=deriveEyeControls(f.d,f.anatomy,f.sources);assert.equal(i.groups.length,2,i.warnings.join(';'))
 const left=i.groups.find(g=>g.side==='left')!,right=i.groups.find(g=>g.side==='right')!,d=applyEyeControls(f.d,f.clip,i,[{group:left.id,keys}])
 validateRigDocument(d,[...f.buffers.keys()]);assert(d.skeleton.slots.some(s=>s.id==='wd_eye_mask_'+left.slots[0]));assert(!d.skeleton.slots.some(s=>s.id==='wd_eye_mask_'+right.slots[0]))
 const req=[{group:left.id,keys:keys.map(k=>({...k,openness:1.1}))}];assert.throws(()=>applyEyeControls(f.d,f.clip,i,req))
 const malformed=f.sources.slice(1);assert(deriveEyeControls(f.d,f.anatomy,malformed).groups.length<2)
})

test('full-canvas alpha residues cannot distort eye geometry: mask off at open and localized native lash warp',async()=>{
 const f=await fixture(false,false,false,true),i=deriveEyeControls(f.d,f.anatomy,f.sources)
 assert.equal(i.groups.length,1,i.warnings.join(';'));assert(i.groups[0].geometry.sourceResidue);assert(i.groups[0].geometry.localWarp)
 const req=[{group:i.groups[0].id,keys}],d=applyEyeControls(f.d,f.clip,i,req)
 validateRigDocument(d,[...f.buffers.keys()])
 const mesh=d.skeleton.skins[0].attachments[i.groups[0].driver][d.skeleton.slots.find(s=>s.id===i.groups[0].driver)!.attachment!]
 assert(mesh.type==='mesh'&&mesh.vertices.length>8)
 const inst=new OpenBoneInstance(d),clip=d.animations.find(a=>a.id===f.clip)!
 seekAnimation(inst.skeleton,clip,0);assert.equal(inst.skeleton.slotById_('wd_eye_mask_'+i.groups[0].slots[0])!.attachmentName,null)
 seekAnimation(inst.skeleton,clip,.5);assert.notEqual(inst.skeleton.slotById_('wd_eye_mask_'+i.groups[0].slots[0])!.attachmentName,null)
 const deltas=inst.skeleton.slotById_(i.groups[0].driver)!.deform.get(mesh.name)!
 for(let j=0;j<mesh.uvs.length;j+=2)if((mesh.uvs[j]===0||mesh.uvs[j]===1)&&(mesh.uvs[j+1]===0||mesh.uvs[j+1]===1))assert(Math.abs(deltas[j])+Math.abs(deltas[j+1])<1e-5)
 inst.dispose()
 assert(diff(await render(f.d,f.buffers,f.clip,0),await render(d,f.buffers,f.clip,0))<.5)
 assert.deepEqual(inspectEyeControls(d,f.clip,i,req).blocking,[])
})

test('a single zero knot reserves a real rendered closed-lash frame before reopening',async()=>{
 const f=await fixture(false,false,true),i=deriveEyeControls(f.d,f.anatomy,f.sources),g=i.groups[0],req=[{group:g.id,keys:[{time:0,openness:1},{time:.8,openness:.5},{time:1.001,openness:0},{time:1.2,openness:1},{time:2,openness:1}]}]
 const d=applyEyeControls(f.d,f.clip,i,req),clip=d.animations.find(a=>a.id===f.clip)!,inst=new OpenBoneInstance(d);validateRigDocument(d,[...f.buffers.keys()])
 try{seekAnimation(inst.skeleton,clip,31/30);assert.equal(inst.skeleton.slotById_(g.driver)!.attachmentName,'closed_lash');seekAnimation(inst.skeleton,clip,1.08);assert.notEqual(inst.skeleton.slotById_(g.driver)!.attachmentName,'closed_lash');assert.deepEqual(inspectEyeControls(d,f.clip,i,req).blocking,[])}finally{inst.dispose()}
 const tooFast=[{group:g.id,keys:[{time:0,openness:1},{time:1,openness:0},{time:1.01,openness:1},{time:2,openness:1}]}]
 assert.throws(()=>applyEyeControls(f.d,f.clip,i,tooFast),/30fps/)
})

test('cursor gaze independently clips merged or split iris geometry, preserves native poses and yields to blink/reaction',async()=>{
 const {createGazeController}=await import('../packages/cursor-gaze.ts')
 for(const split of [false,true]){
  const f=await fixture(split),inventory=deriveEyeControls(f.d,f.anatomy,f.sources)
  const d=applyEyeControls(f.d,f.clip,inventory,inventory.groups.map(g=>({group:g.id,keys})))
  const alpha=new Map(d.images.map(image=>[image.id,f.sources.find(v=>v.slot===d.skeleton.slots.find(s=>s.attachment&&d.skeleton.skins[0].attachments[s.id]?.[s.attachment]?.type!=='clipping'&&'image' in d.skeleton.skins[0].attachments[s.id][s.attachment]&&(d.skeleton.skins[0].attachments[s.id][s.attachment] as {image:string}).image===image.id)?.id)]))
  const g=createGazeController(d,id=>alpha.get(id))
  assert.equal(g.count,2,'expected both actual eyes for split='+split)
  const inst=new OpenBoneInstance(d),clip=d.animations.find(a=>a.id===f.clip)!,docBefore=JSON.stringify(d)
  try{
   seekAnimation(inst.skeleton,clip,0)
   const original=inst.skeleton.drawList(),irisIds=new Set(f.anatomy.filter(v=>v.name.includes('irides')).map(v=>v.slot))
   const target={x:100,y:40,config:{enabled:true,strength:1,smoothness:0}}
   const moved=g.decorate(original,target,.1,true),irises=moved.filter(v=>irisIds.has(v.slot.data.id))
   assert.equal(irises.length,2,'merged iris uses two bounded draw items')
   for(const it of irises){const old=original.find(v=>v.slot.data.id===it.slot.data.id)!;assert.ok(it.vertices[0]>old.vertices[0]+.1);assert.ok(it.clip?.indices.length);assert.notEqual(it.vertices,old.vertices)}
   for(const it of moved.filter(v=>!irisIds.has(v.slot.data.id)))assert.equal(it,original.find(v=>v.slot.data.id===it.slot.data.id))
   assert.equal(JSON.stringify(d),docBefore)
   assert.deepEqual(g.decorate(original,null,.1,true),original,'neutral returns exact native draw list')
   assert.deepEqual(g.decorate(original,target,.1,false),original,'reaction has exclusive priority')
   seekAnimation(inst.skeleton,clip,.5);const half=inst.skeleton.drawList()
   assert.deepEqual(g.decorate(half,target,.1,true),half,'native blink clipping preserved')
   seekAnimation(inst.skeleton,clip,1);const closed=inst.skeleton.drawList()
   assert.deepEqual(g.decorate(closed,target,.1,true),closed,'fully hidden iris never reappears')
   // Render both backends' shared native DrawItem contract with the real canvas renderer.
   seekAnimation(inst.skeleton,clip,0)
   const images=new Map(await Promise.all(d.images.map(img=>loadImage(f.buffers.get(img.src)!).then(im=>[img.id,im] as const))))
   const canvas=createCanvas(100,100),ctx=canvas.getContext('2d'),renderer=new CanvasRenderer(ctx as unknown as CanvasRenderingContext2D,id=>images.get(id) as any)
   const frame=inst.skeleton.drawList(),renderFrame=(items:typeof frame)=>{const sk=Object.create(inst.skeleton) as typeof inst.skeleton;sk.drawList=()=>items;renderer.render(sk,{background:null});return ctx.getImageData(0,0,100,100).data}
   const a=renderFrame(frame),b=renderFrame(g.decorate(frame,target,.1,true))
   function centroid(data:Uint8ClampedArray){let sum=0,n=0;for(let i=0;i<data.length/4;i++)if(data[i*4]>150&&data[i*4+1]<70&&data[i*4+2]<70&&data[i*4+3]>100){n++;sum+=i%100}return sum/n}
   assert.ok(centroid(b)>centroid(a)+.1,'visible iris moves right')
   assert.equal(JSON.stringify(d),docBefore)
  }finally{inst.dispose()}
 }
})
