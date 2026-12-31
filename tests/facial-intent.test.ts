import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {createRig,type RigPartInput} from '../apps/server/openbone'
import {createRigClip} from '../packages/rig-clips'
import {addMotionVariant} from '../apps/server/motion-variants'
import {applyMotionSwitches,type MotionExtras} from '../packages/motion-plan'
import {deriveFacialIntent,facialPreflightReason,inspectFacialIntent,closedLashTargets} from '../packages/facial-intent'

async function fixture(split=false){
 const inputs:{name:string;role:RigPartInput['role'];side:RigPartInput['side'];box:RigPartInput['box']}[]=[
  {name:'face',role:'face',side:'center',box:{x:15,y:10,width:70,height:65}},
  {name:'mouth',role:'mouth',side:'center',box:{x:42,y:58,width:16,height:8}},
  ...(split?(['left','right'] as const).flatMap(side=>['irides','eyewhite','eyelash'].map(name=>({name:side+' '+name,role:'eye' as const,side,box:{x:side==='left'?25:55,y:30,width:20,height:12}}))):['irides','eyewhite','eyelash'].map(name=>({name,role:'eye' as const,side:'right' as const,box:{x:25,y:30,width:50,height:12}})))
 ]
 const parts=await Promise.all(inputs.map(async (p,i)=>{
  const png=await sharp({create:{width:p.box.width,height:p.box.height,channels:4,background:{r:40+i*20,g:100,b:150,alpha:1}}}).png().toBuffer()
  return {...p,id:'p'+i,parentId:i?'p0':null,pivot:[(p.box.x+p.box.width/2)/100,(p.box.y+p.box.height/2)/100] as [number,number],zOrder:i,asset:{id:createHash('sha256').update(png).digest('hex')+'.png',width:p.box.width,height:p.box.height},png}
 }))
 const r=await createRig({width:100,height:100,parts,motion:{idleDuration:6,sway:0,blink:false,reaction:true}})
 const clip=createRigClip(r.document,parts.map(p=>p.asset.id),'Face',2,'wd_action_face')
 const anatomy=parts.map(p=>({...p,...r.manifest.roles.find(x=>x.part===p.id)!,verified:true}))
 return {document:clip.document,clip:clip.id,anatomy}
}
const merged=await fixture(),split=await fixture(true)
type F=typeof merged
function add(f:F,d:F['document'],name:string,variant='closed_lash',same=false){
 const a=f.anatomy.find(x=>x.name===name)!
 const s=d.skeleton.slots.find(s=>s.id===a.slot)!,b=d.skeleton.skins[0].attachments[s.id][s.attachment!] as {image:string}
 const img=d.images.find(i=>i.id===b.image)!
 return addMotionVariant(d,s.id,variant,{id:same?img.src:createHash('sha256').update(name+variant).digest('hex')+'.png',width:img.width,height:img.height})
}
function swap(f:F,d:F['document'],names:string[],variant='closed_lash',ignore:string[]=[]){
 const swaps=names.filter(name=>!ignore.includes(name)).map(name=>{
  const a=f.anatomy.find(x=>x.name===name)!,s=d.skeleton.slots.find(s=>s.id===a.slot)!
  return {slot:s.id,keys:[{time:0,attachment:s.attachment!},{time:.9,attachment:name.includes('lash')||name==='mouth'?variant:null},{time:1.05,attachment:s.attachment!},{time:2,attachment:s.attachment!}]}
 })
 return applyMotionSwitches(d,f.clip,{summary:'test',phases:[],ik:[],variants:[],swaps,drawOrder:[]} as MotionExtras)
}
const derive=(f:F,p:string,d=f.document,hybrid=false)=>deriveFacialIntent(p,2,f.anatomy,d,hybrid,'free')
test('merged component eye preflight: blink requires a saved or explicitly generated closed lash; wink unavailable',()=>{
 const a=derive(merged,'양쪽 눈을 자연스럽게 한 번 깜빡이기')
 assert.equal(a.kind,'blink');assert.equal(a.repetitions,1);assert(a.missing.length)
 const b=derive(merged,'blink once',merged.document,true);assert.equal(facialPreflightReason(b),undefined)
 assert.equal(b.requirements[0].groups!.length,1);assert.equal(b.requirements[0].groups![0].hide.length,2)
 assert(facialPreflightReason(derive(merged,'wink',merged.document,true)))
 assert.equal(derive(merged,'눈을 깜빡이지 말고').kind,'free')
 assert.equal(derive(merged,'do not blink').kind,'free')
})
test('native paired blink swaps one lash, synchronously hides whites and iris, then restores the setup',()=>{
 const before=add(merged,merged.document,'eyelash'),intent=derive(merged,'blink once',before)
 assert.equal(intent.missing.length,0)
 const after=swap(merged,before,['eyelash','irides','eyewhite'])
 const qa=inspectFacialIntent(intent,before,after,merged.clip)
 assert.deepEqual(qa.blocking,[]);assert.equal(qa.metrics.completedTargets,1);assert.equal(qa.metrics.state0Events,1)
 const broken=swap(merged,before,['eyelash','irides','eyewhite'],'closed_lash',['irides'])
 assert(inspectFacialIntent(intent,before,broken,merged.clip).blocking.length)
 const fake=swap(merged,before,['irides','eyewhite'])
 assert(inspectFacialIntent(intent,before,fake,merged.clip).blocking.length)
 const newName=add(merged,before,'eyelash','eye_closed')
 assert(inspectFacialIntent(intent,before,swap(merged,newName,['eyelash','irides','eyewhite'],'eye_closed'),merged.clip,{placeholderVariants:[{slot:intent.requirements[0].slots[0],name:'eye_closed'}]}).blocking.some(b=>b.includes('재사용')))
})
test('before ImageGen placeholders are allowed only for validated plan; actual same source cannot count as closed eye',()=>{
 const intent=derive(merged,'blink once',merged.document,true),slot=intent.requirements[0].slots[0],after=swap(merged,add(merged,merged.document,'eyelash','closed_lash',true),['eyelash','irides','eyewhite'])
 assert.deepEqual(inspectFacialIntent(intent,merged.document,after,merged.clip,{placeholderVariants:[{slot,name:'closed_lash'}]}).blocking,[])
 assert(inspectFacialIntent(intent,merged.document,after,merged.clip).blocking.length)
})
test('split component wink distinguishes screen side, and refuses contradictory simultaneous eye closure',()=>{
 const before=add(split,add(split,split.document,'left eyelash'),'right eyelash')
 const a=derive(split,'화면 기준 왼쪽 눈 윙크',before)
 assert.equal(a.side,'left');assert.equal(a.sideBasis,'screen');assert.equal(facialPreflightReason(a),undefined)
 const l=['left eyelash','left irides','left eyewhite'],r=['right eyelash','right irides','right eyewhite']
 assert.deepEqual(inspectFacialIntent(a,before,swap(split,before,l),split.clip).blocking,[])
 assert(inspectFacialIntent(a,before,swap(split,before,r),split.clip).blocking.length)
 assert(inspectFacialIntent(a,before,swap(split,before,[...l,...r]),split.clip).blocking.some(b=>b.includes('두 눈')))
})
test('mouth expressions need dedicated actual texture; face-only plan cannot alter unrelated face body bone or draw order',()=>{
 const before=add(merged,merged.document,'mouth','mouth_smile'),intent=derive(merged,'미소 짓기',before)
 assert.equal(intent.kind,'smile');assert.equal(intent.missing.length,0)
 const after=swap(merged,before,['mouth'],'mouth_smile')
 assert.deepEqual(inspectFacialIntent(intent,before,after,merged.clip).blocking,[])
 const d=structuredClone(after),clip=d.animations.find(c=>c.id===merged.clip)!,root=merged.anatomy.find(x=>x.role==='face')!.bone
 clip.timelines.push({target:'bone',id:root,property:'rotation',keys:[{time:0,value:0,curve:'linear'},{time:1,value:10,curve:'linear'}]})
 assert(inspectFacialIntent(intent,before,d,merged.clip).blocking.some(b=>b.includes('관련 없는')))
})

test('explicit closed-eye hold is distinct from blinking; a blink must return to open setup',()=>{
 const d=add(merged,merged.document,'eyelash'),closed=derive(merged,'눈을 감아줘',d)
 assert.equal(closed.kind,'close-eyes');assert.equal(closed.missing.length,0)
 const blink=derive(merged,'Idle에서 눈 깜빡이기',d);assert(blink.faceOnly)
 const bad=swap(merged,d,['eyelash','irides','eyewhite']);const a=bad.animations.find(a=>a.id===merged.clip)!
 for(const t of a.timelines)if(t.target==='slot'&&t.property==='attachment')t.keys=t.keys.slice(0,2)
 assert(inspectFacialIntent(blink,d,bad,merged.clip).blocking.some(b=>b.includes('처음과 끝')))
})

test('standalone lash texture targets survive incomplete eye groups but reject ambiguous or unverified lash slots',()=>{
 const {anatomy,document}=merged
 const lash=anatomy.find(a=>a.name==='eyelash')!
 const incomplete=anatomy.filter(a=>a.name!=='eyewhite')
 assert(facialPreflightReason(deriveFacialIntent('blink',2,incomplete,document,true,'free')))
 assert.deepEqual(closedLashTargets(incomplete,document),[{slot:lash.slot,setup:document.skeleton.slots.find(s=>s.id===lash.slot)!.attachment,existing:undefined}])
 assert.equal(closedLashTargets(incomplete.map(a=>a===lash?{...a,verified:false}:a),document).length,0)
 assert.equal(closedLashTargets(incomplete.map(a=>a===lash?{...a,name:'eye'}:a),document).length,0)
 const saved=add(merged,document,'eyelash')
 assert.equal(closedLashTargets(incomplete,saved)[0].existing,'closed_lash')
})
