import '../apps/server/psd.ts'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,existsSync,cpSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import sharp from 'sharp'
import {readLayeredPsd,writeLayeredPsd} from '../apps/server/psd.ts'
import {compositeParts,semanticPlan,type DecomposedPart} from '../packages/decomposition.ts'
import {wpdlSchema,layerMask,layerFromMask} from '../packages/ueco.ts'
import {installCli} from './fakeCodex'
import {createHash} from 'node:crypto'
import {blank as blankProject,newLayer,project,type Asset} from '../packages/schema.ts'
import {deriveMotionConstraints} from '../packages/motion-anatomy.ts'
import {validateRigDocument} from '../packages/openbone-contract.ts'
import {facialBrowserFixture} from './facial-browser-fixture.ts'
const dir=mkdtempSync(join(tmpdir(),'STR fixture ')),port=process.env.WD_STR_TEST_PORT||'47889',origin='http://127.0.0.1:'+port
const w=128,h=128,raw=new Uint8Array(w*h*4),expected=new Uint8Array(raw.length),front=new Uint8Array(raw.length),back=new Uint8Array(raw.length),depth=new Uint8Array(w*h).fill(128)
function paint(dst:Uint8Array,x0:number,y0:number,x1:number,y1:number,rgba:number[]){for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)dst.set(rgba,(y*w+x)*4)}
paint(raw,40,40,100,100,[40,90,170,255]);paint(raw,20,20,80,60,[180,40,60,255]);expected.set(raw)
paint(raw,1,1,9,9,[250,250,0,255]) // unassigned opaque background is excluded, not cut into a residual layer
paint(front,20,20,80,60,[220,55,55,255])
paint(back,40,40,100,100,[0,255,0,255]) // generated green candidate; only hidden portion may be used
const toPng=(x:Uint8Array)=>sharp(x,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
const src=join(dir,'source.png'),alphaFront=join(dir,'front.png'),alphaBack=join(dir,'back.png'),depthFile=join(dir,'depth.png'),calls=join(dir,'calls.log'),autoEyeCalls=join(dir,'auto-eye.log')
writeFileSync(src,await toPng(raw));writeFileSync(alphaFront,await toPng(front));writeFileSync(alphaBack,await toPng(back));writeFileSync(depthFile,await sharp(depth,{raw:{width:w,height:h,channels:1}}).png().toBuffer())
mkdirSync(join(dir,'scripts'));cpSync(resolve('dist'),join(dir,'dist'),{recursive:true});cpSync(resolve('samples'),join(dir,'samples'),{recursive:true})
writeFileSync(join(dir,'scripts','segmentation-engine.mjs'),`
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import sharp from ${JSON.stringify(import.meta.resolve('sharp'))}
const args=process.argv.slice(2)
if(args[0]==='list'){console.log(JSON.stringify({selected:'see-through-v3-bf16',engines:[
 {id:'see-through-v3-bf16',name:'See-through BF16',requirements:'fixture',sourceUrl:'https://example.com',downloadBytes:1,installed:true,kind:'see-through',provider:'cuda'},
 {id:'see-through-v3-nf4',name:'See-through NF4',requirements:'fixture',sourceUrl:'https://example.com',downloadBytes:1,installed:false,kind:'see-through'},
 {id:'realesrgan-anime6b',name:'Anime6B',requirements:'fixture',sourceUrl:'https://example.com',downloadBytes:1,installed:true,kind:'upscale',provider:'vulkan'},
 {id:'realcugan-2x',name:'Real-CUGAN 2x',requirements:'fixture',sourceUrl:'https://example.com',downloadBytes:1,installed:true,kind:'upscale',provider:'vulkan'},
 {id:'sam2-1-large',name:'SAM',requirements:'fixture',sourceUrl:'https://example.com',downloadBytes:1,installed:true,kind:'sam'}
]}));process.exit(0)}
if(['anime6b','realcugan'].includes(args[0])){const q=JSON.parse(fs.readFileSync(args[1],'utf8')),dir=path.dirname(args[2]),png=path.join(dir,'input.png'),m=await sharp(png).metadata(),scale=args[0]==='anime6b'?4:2;await sharp(png).resize(m.width*scale,m.height*scale,{kernel:'nearest'}).png().toFile(path.join(dir,'output.png'));fs.writeFileSync(args[2],JSON.stringify({engineId:q.engineId,width:m.width*scale,height:m.height*scale}));process.exit(0)}
assert.equal(args[0],'see-through')
const q=JSON.parse(fs.readFileSync(args[1],'utf8')),out=path.dirname(args[2])
assert.equal(q.engineId,'see-through-v3-bf16');assert.equal(q.resolution,1024);assert.equal(q.groupOffload,true);assert.equal(q.restored,true)
fs.appendFileSync(${JSON.stringify(calls)},'inference\\n')
const parts=[{id:'st_front',name:'front hair',role:'front_hair',rgbaFile:'st_front.png',depthFile:'st_front_depth.png',meanDepth:.2},{id:'st_back',name:'back hair',role:'back_hair',rgbaFile:'st_back.png',depthFile:'st_back_depth.png',meanDepth:.8}]
for(const [i,p] of parts.entries()){fs.copyFileSync(i?${JSON.stringify(alphaBack)}:${JSON.stringify(alphaFront)},path.join(out,p.rgbaFile));fs.copyFileSync(${JSON.stringify(depthFile)},path.join(out,p.depthFile))}
fs.writeFileSync(args[2],JSON.stringify({width:${w},height:${h},engineId:q.engineId,provider:'cuda',parts}));console.log('ok')
`)
const repaired=await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).composite([{input:await sharp({create:{width:896,height:896,channels:4,background:'#00ff00'}}).png().toBuffer(),left:64,top:64}]).png().toBuffer()
const fullRedraw=await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).composite([{input:await sharp({create:{width:896,height:896,channels:4,background:'#d89050'}}).png().toBuffer(),left:64,top:64}]).png().toBuffer()
installCli(dir,`const args=process.argv.slice(2),fs=require('node:fs'),send=x=>console.log(JSON.stringify(x))
if(args[0]==='--version')console.log('codex-cli 0.180.0')
else if(args.includes('--help'))console.log('--ignore-user-config --json --ephemeral --image --sandbox --skip-git-repo-check')
else if(args[0]==='login')console.error('Logged in using ChatGPT')
else if(args[0]==='app-server'){
 const threadId='223f23f1-970a-4c1f-af0f-827f021289ad',turnId='turn-str'
 require('readline').createInterface({input:process.stdin}).on('line',async line=>{
 const {id,method,params:p}=JSON.parse(line),reply=result=>send({id,result}),event=(method,x)=>send({method,params:{threadId,turnId,...x}})
 if(method==='initialize')reply({})
 if(method==='model/list')reply({data:[{model:'test-model',isDefault:true,defaultReasoningEffort:'ultra',supportedReasoningEfforts:[{reasoningEffort:'ultra'}]}]})
 if(method==='skills/list')reply({data:[{skills:[{name:'imagegen',enabled:true}]}]})
 if(method==='experimentalFeature/list')reply({data:[{name:'image_generation',enabled:true}]})
 if(method==='account/read')reply({account:{type:'chatgpt'}})
 if(method==='thread/start')reply({thread:{id:threadId},modelProvider:'openai',model:p.model,approvalPolicy:p.approvalPolicy,cwd:p.cwd,sandbox:{type:p.sandbox==='read-only'?'readOnly':'workspaceWrite',networkAccess:false}})
 if(method==='turn/start'){reply({turn:{id:turnId}});const text=p.input[0].text
 if(text.includes('STR SELECTED WHOLE LAYER REDRAW')){
  const assert=require('node:assert/strict'),refs=p.input.filter(v=>v.type==='localImage'),sharp=(await import(${JSON.stringify(import.meta.resolve('sharp'))})).default
  assert.equal(refs.length,3);assert(text.includes('back hair'))
  const mask=await sharp(refs[1].path).ensureAlpha().raw().toBuffer()
  for(const [x,y] of [[210,210],[810,810]])assert.deepEqual([...mask.subarray((y*1024+x)*4,(y*1024+x)*4+4)],[255,30,145,255])
  fs.appendFileSync(${JSON.stringify(calls)},'full-redraw\\n')
  const item={id:'whole',type:'imageGeneration',status:'completed',result:'${fullRedraw.toString('base64')}'}
  event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item});event('turn/completed',{turn:{id:turnId,status:'completed'}});return
 }
 if(text.includes('STR SELECTED LAYER MASKED INPAINT')){
  const assert=require('node:assert/strict')
  assert.equal(p.input.filter(v=>v.type==='localImage').length,3)
  assert(text.includes('back hair'))
  fs.appendFileSync(${JSON.stringify(calls)},'repair\\n')
  const item={id:'repair',type:'imageGeneration',status:'completed',result:'${repaired.toString('base64')}'}
  event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item})
  event('turn/completed',{turn:{id:turnId,status:'completed'}});return
 }
 if(text.includes('WALLPAPERDIVE PSD EYEBROW REDRAW')){
  const assert=require('node:assert/strict'),c=JSON.parse(text.split('Target: ').at(-1));assert.equal(p.input.filter(v=>v.type==='localImage').length,2);assert(['leftbrow','rightbrow','manual_brow'].includes(c.part))
  const f=c.frame,svg='<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg"><path stroke="#372436" stroke-width="'+(f.height*.23)+'" fill="none" stroke-linecap="round" d="M '+(f.x+f.width*.05)+' '+(f.y+f.height*.60)+' Q '+(f.x+f.width*.50)+' '+(f.y+f.height*.20)+' '+(f.x+f.width*.95)+' '+(f.y+f.height*.55)+'"/></svg>'
  const sharp=(await import(${JSON.stringify(import.meta.resolve('sharp'))})).default,output=await sharp(Buffer.from(svg)).png().toBuffer()
  fs.appendFileSync(c.part==='manual_brow'?${JSON.stringify(autoEyeCalls)}:${JSON.stringify(calls)},'brow-redraw\\n');const item={id:'brow',type:'imageGeneration',status:'completed',result:output.toString('base64')};event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item});event('turn/completed',{turn:{id:turnId,status:'completed'}});return
 }
 if(text.includes('WALLPAPERDIVE PSD CLOSED LASH')){
  const assert=require('node:assert/strict'),c=JSON.parse(text.split('Target: ').at(-1));assert(c.part==='manual_lash');assert.equal(p.input.filter(v=>v.type==='localImage').length,2)
  const f=c.frame,svg='<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg"><g stroke="#302030" stroke-width="'+(f.height*.15)+'" fill="none"><path d="M '+(f.x+f.width*.02)+' '+(f.y+f.height*.4)+' Q '+(f.x+f.width*.18)+' '+(f.y+f.height*.9)+' '+(f.x+f.width*.35)+' '+(f.y+f.height*.4)+' M '+(f.x+f.width*.65)+' '+(f.y+f.height*.4)+' Q '+(f.x+f.width*.83)+' '+(f.y+f.height*.9)+' '+(f.x+f.width*.98)+' '+(f.y+f.height*.4)+'"/></g></svg>'
  const sharp=(await import(${JSON.stringify(import.meta.resolve('sharp'))})).default,output=await sharp(Buffer.from(svg)).png().toBuffer()
  fs.appendFileSync(${JSON.stringify(autoEyeCalls)},'closed-lash\\n');const item={id:'psd-lash',type:'imageGeneration',status:'completed',result:output.toString('base64')};event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item});event('turn/completed',{turn:{id:turnId,status:'completed'}});return
 }
 if(text.includes('WALLPAPERDIVE MOTION VARIANT')){
  const assert=require('node:assert/strict'),c=JSON.parse(text.split('Target: ').at(-1));assert(c.variant==='closed_lash');assert.equal(p.input.filter(v=>v.type==='localImage').length,2)
  const f=c.frame,svg='<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg"><g stroke="#302030" stroke-width="14" fill="none"><path d="M '+(f.x+f.width*.11)+' '+(f.y+f.height*.5)+' Q '+(f.x+f.width*.27)+' '+(f.y+f.height*.8)+' '+(f.x+f.width*.43)+' '+(f.y+f.height*.5)+' M '+(f.x+f.width*.57)+' '+(f.y+f.height*.5)+' Q '+(f.x+f.width*.73)+' '+(f.y+f.height*.8)+' '+(f.x+f.width*.89)+' '+(f.y+f.height*.5)+'"/></g></svg>'
  const sharp=(await import(${JSON.stringify(import.meta.resolve('sharp'))})).default,output=await sharp(Buffer.from(svg)).png().toBuffer()
  fs.appendFileSync(${JSON.stringify(calls)},'closed-lash\\n');const item={id:'closed-lash',type:'imageGeneration',status:'completed',result:output.toString('base64')};event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item});event('turn/completed',{turn:{id:turnId,status:'completed'}});return
 }
 if(text.includes('You are a motion director for an existing OpenBone rig')){
  const assert=require('node:assert/strict'),c=JSON.parse(text.split('\\n').at(-1)),refs=p.input.filter(v=>v.type==='localImage')
  if(c.user.includes('메쉬 웨이브')){
   const a=c.animations[0],p=c.softControls.puppet.find(x=>x.role==='front_hair');assert(p&&c.softControls.puppetExpected.length)
   fs.appendFileSync(${JSON.stringify(calls)},'puppet-plan\\n');event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({ops:[],summary:'front hair independent local sway',phases:[],ik:[],variants:[],swaps:[],drawOrder:[],eyes:[],puppet:[{part:p.part,motion:'sway',region:'left',strength:.35,cycles:2,phase:0},{part:p.part,motion:'sway',region:'right',strength:.35,cycles:2,phase:.3}]})}});event('turn/completed',{turn:{id:turnId,status:'completed'}});return
  }
  if(c.user.includes('깜빡')){
   assert(c.facialIntent);const a=c.animations[0],eye=c.anatomy.find(x=>x.name==='eyelash'),white=c.anatomy.find(x=>x.name==='eyewhite'),iris=c.anatomy.find(x=>x.name==='irides');assert(eye&&white&&iris)
   if(c.softControls?.eyeExpected){const groups=c.softControls.eyeExpected.groups;assert(groups.length===1);const saved=c.softControls.eyes[0].closedVariant;assert(saved==='closed_lash'||!saved&&c.hybrid);fs.appendFileSync(${JSON.stringify(calls)},'continuous-eye\\n');event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({ops:[],summary:'continuous blink reuses closed lash',phases:[],ik:[],variants:saved?[]:[{slot:c.softControls.eyes[0].driver,name:'closed_lash',description:'closed eyes only lash outlines'}],swaps:[],drawOrder:[],puppet:[],eyes:groups.map(group=>({group,keys:[{time:0,openness:1},{time:.85,openness:1},{time:1,openness:.5},{time:1.1,openness:0},{time:1.2,openness:.5},{time:1.35,openness:1},{time:a.duration,openness:1}]}))})}});event('turn/completed',{turn:{id:turnId,status:'completed'}});return}
   const old=eye.attachments[0],closed='closed_lash',exists=eye.attachments.includes(closed),keys=(part,value)=>[{time:0,attachment:part.attachments[0]},{time:1,attachment:value},{time:1.15,attachment:part.attachments[0]},{time:a.duration,attachment:part.attachments[0]}]
   fs.appendFileSync(${JSON.stringify(calls)},'face-plan\\n');event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({ops:[],summary:'눈 감고 뜨기',phases:[{time:0,label:'open'},{time:1,label:'closed'},{time:1.15,label:'open'}],ik:[],variants:exists?[]:[{slot:eye.slot,name:closed,description:'closed eyes, only closed lash outlines'}],swaps:[{slot:eye.slot,keys:keys(eye,closed)},{slot:white.slot,keys:keys(white,null)},{slot:iris.slot,keys:keys(iris,null)}],drawOrder:[]})}});event('turn/completed',{turn:{id:turnId,status:'completed'}});return
  }
  assert.equal(refs.length,1);assert(fs.statSync(refs[0].path).size>0);assert.equal(c.motionIntent.kind,'hair');assert(c.anatomicalConstraints);assert.equal(c.motionIntent.chains.length,0)
  assert.equal(c.anatomy.filter(v=>v.verified).length,2);assert(c.sideConvention.includes('SCREEN'))
  const part=c.anatomy.find(x=>x.role==='front_hair'),bone=c.bones.find(x=>x.id===part.bone),a=c.animations[0]
  assert(part&&bone&&a);const keys=[{time:0,value:bone.rotation,curve:'easeInOut'},{time:a.duration/2,value:bone.rotation+8,curve:'easeInOut'},{time:a.duration,value:bone.rotation,curve:'easeInOut'}]
  fs.appendFileSync(${JSON.stringify(calls)},'motion\\n')
  event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({ops:[{op:'setKeys',animation:a.id,bone:bone.id,property:'rotation',keys}],summary:'fixture hair motion',phases:[{time:0,label:'rest'},{time:a.duration/2,label:'sway'},{time:a.duration,label:'recover'}],ik:[],swaps:[],variants:[],drawOrder:[]})}})
  event('turn/completed',{turn:{id:turnId,status:'completed'}});return
 }
 if(text.includes('WALLPAPERDIVE MOTION RENDER REVIEW')){
  const assert=require('node:assert/strict'),refs=p.input.filter(v=>v.type==='localImage')
  assert.equal(refs.length,2);for(const ref of refs)assert(fs.statSync(ref.path).size>0)
  fs.appendFileSync(${JSON.stringify(calls)},'motion-review\\n')
  event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({status:'pass',findings:[]})}})
  event('turn/completed',{turn:{id:turnId,status:'completed'}});return
 }
 if(!text.includes('Infer rigging roles'))throw Error('Unexpected AI call: '+text.slice(0,120))
 fs.appendFileSync(${JSON.stringify(calls)},'joint\\n')
 const c=JSON.parse(text.split('\\n').at(-1));const assert=require('node:assert/strict')
 assert.equal(p.input.filter(v=>v.type==='localImage').length,5)
 assert.deepEqual(Object.keys(c.imageReferences),['original','composite','parts','depth','masks'])
 assert.equal(c.evidence.sourceWidth,128);assert.equal(c.evidence.sourceHeight,128)
 assert.deepEqual(c.evidence.layers.map(l=>l.id),['st_front','st_back'])
 assert(c.evidence.layers.every(l=>l.depthPixels>0&&Math.abs(l.meanDepth-128/255)<.001))
 assert(c.evidence.relations.some(v=>v.front==='st_front'&&v.back==='st_back'&&v.overlapPixels>=800&&v.contactCenter))
 for(const input of p.input.filter(v=>v.type==='localImage'))assert(fs.statSync(input.path).size>0)
 event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({parts:c.layers.map(l=>({id:l.id,role:l.role,side:l.side,parentId:null,pivot:l.pivot,joint:null}))})}})
 event('turn/completed',{turn:{id:turnId,status:'completed'}})}
 })}`)
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
// Import tsx with an absolute URL, as the isolated cwd holds the mock CLI only.
const server=spawn(process.execPath,['--import',import.meta.resolve('tsx'),resolve('apps/server/index.ts')],{cwd:dir,env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects'),WALLPAPERDIVE_LOG:'normal'},stdio:['ignore','pipe','inherit']})
try{
 let log='';server.stdout.on('data',v=>log+=String(v));const deadline=Date.now()+20000
 while(!log.includes('Wallpaperdive '+origin)&&Date.now()<deadline){if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))};assert(log.includes('Wallpaperdive '+origin))
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox']:[]})
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(30000)
 await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
 await page.locator('.library input[type=file]').first().setInputFiles(src);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
 await page.getByLabel('에셋 분류').selectOption('캐릭터')
 await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="대화 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='codex'&&!(x as HTMLOptionElement).disabled))
 await page.getByLabel('대화 제공자').selectOption('codex')
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="이미지 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='codex'&&!(x as HTMLOptionElement).disabled))
 await page.getByLabel('이미지 제공자').selectOption('codex')
 await page.getByRole('button',{name:'애니메이션',exact:true}).first().click();await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'})
 await dialog.getByRole('button',{name:'만들기',exact:true}).click()
 const model=dialog.getByLabel('See-through 버전')
 await page.waitForFunction(()=>document.querySelector('select[aria-label="See-through 버전"] option[value="see-through-v3-bf16"]'))
 assert.equal(await model.locator('option[value="sam2-1-large"]').count(),0)
 assert(await model.locator('option[value="see-through-v3-nf4"]').isDisabled())
 await model.selectOption('see-through-v3-bf16')
 await dialog.getByLabel('See-through 옵션').selectOption('group_offload')
 await dialog.getByLabel('See-through 해상도').selectOption('1024')
 await dialog.getByLabel('STR 요구사항').fill('원본 위치 유지')
 await dialog.getByRole('button',{name:'See-through 시작',exact:true}).click()
 await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
 assert.equal(await dialog.locator('.ueco-row').count(),2)
 assert.equal(await dialog.getByLabel('경계 보정 폭').inputValue(),'3')
 assert.equal(await dialog.getByRole('button',{name:/ImageGen|복원 시작|ECO|DDAY/}).count(),0)
 const save=page.waitForEvent('download');await dialog.getByRole('button',{name:'WPDL 저장',exact:true}).click()
 const wpdl=join(dir,'initial.wpdl');await (await save).saveAs(wpdl)
 const d=wpdlSchema.parse(JSON.parse(readFileSync(wpdl,'utf8')));assert(d.strJob);assert.equal(d.layers.length,2)
 // The real UECO editor exposes add, selection, WPDL persistence, and deletion.
 const half=dialog.getByLabel('반만 가려짐',{exact:true})
 await half.getByRole('button',{name:'새 필터',exact:true}).click()
 await half.getByLabel('새 반만 가려짐 레이어').selectOption('st_back')
 assert.equal(await half.getByLabel('반만 가려짐 레이어 1').inputValue(),'st_back')
 const savedHalf=page.waitForEvent('download');await dialog.getByRole('button',{name:'WPDL 저장',exact:true}).click()
 const halfWpdl=join(dir,'half-occlusion.wpdl');await (await savedHalf).saveAs(halfWpdl)
 assert.deepEqual(wpdlSchema.parse(JSON.parse(readFileSync(halfWpdl,'utf8'))).layers[0].halfOccludedBy,['st_back'])
 await half.getByLabel('반만 가려짐 필터 1 삭제').click()
 assert.equal(await half.getByLabel('반만 가려짐 레이어 1').count(),0)
 const svg=dialog.getByLabel('STR 원본 편집 캔버스')
 const coord=async(x:number,y:number)=>svg.evaluate((e,[x,y])=>{const g=e.querySelector('g')!,p=new DOMPoint(x,y).matrixTransform(g.getScreenCTM()!);return {x:p.x,y:p.y}},[x,y])
 // Existing node move, edge insertion and right-click deletion; no generation.
 const from=await coord(20,20),to=await coord(17,20)
 await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:5});await page.mouse.up()
 const edge=await coord(50,20),edgeTo=await coord(50,17)
 await page.mouse.move(edge.x,edge.y);await page.mouse.down();await page.mouse.move(edgeTo.x,edgeTo.y,{steps:5});await page.mouse.up()
 assert.equal(await dialog.locator('.ueco-node').count(),5)
 await page.mouse.click(edgeTo.x,edgeTo.y,{button:'right'});assert.equal(await dialog.locator('.ueco-node').count(),4)
 const saveEdited=page.waitForEvent('download');await dialog.getByRole('button',{name:'WPDL 저장',exact:true}).click()
 const edited=join(dir,'edited.wpdl');await (await saveEdited).saveAs(edited);assert.notDeepEqual(JSON.parse(readFileSync(edited,'utf8')).layers[0].points,d.layers[0].points)
 // Knife uses native coordinates, preserves the model candidate, and saves two
 // disjoint masks whose union equals the edited original. Right-click cancels a draft point.
 const preKnife=wpdlSchema.parse(JSON.parse(readFileSync(edited,'utf8')))
 await dialog.getByRole('button',{name:'칼 · 레이어 나누기'}).click()
 for(const [x,y] of [[10,10],[45,10],[45,70],[10,70],[5,70]]){const p=await coord(x,y);await page.mouse.click(p.x,p.y)}
 const last=await coord(5,70);await page.mouse.click(last.x,last.y,{button:'right'})
 assert.equal(await dialog.locator('.ueco-knife-node').count(),4)
 const first=await coord(10,10);await page.mouse.click(first.x,first.y)
 await page.waitForFunction(()=>document.querySelectorAll('.ueco-row').length===3)
 const saveKnife=page.waitForEvent('download');await dialog.getByRole('button',{name:'WPDL 저장',exact:true}).click()
 const knifeFile=join(dir,'knife.wpdl');await (await saveKnife).saveAs(knifeFile)
 const knife=wpdlSchema.parse(JSON.parse(readFileSync(knifeFile,'utf8')))
 assert.equal(knife.layers[0].id,preKnife.layers[0].id)
 assert.equal(knife.layers[1].name,preKnife.layers[0].name+'*1')
 assert.equal(knife.layers[1].strCandidate,preKnife.layers[0].strCandidate)
 const was=layerMask(w,h,preKnife.layers[0]),inside=layerMask(w,h,knife.layers[0]),outside=layerMask(w,h,knife.layers[1])
 for(let j=0;j<was.length;j++)assert.equal(inside[j]+outside[j],was[j])
 await dialog.getByRole('button',{name:'최근 레이어 나누기 취소',exact:true}).click()
 await page.waitForFunction(()=>document.querySelectorAll('.ueco-row').length===2)
 assert.equal(readFileSync(calls,'utf8').trim(),'inference')
 // Multi-contour WPDL: erase a small hole in reverse drag, remove a triangle
 // with one right-click, undo and remove the final outer ring without touching other layers.
 const eraserDoc=wpdlSchema.parse({...d,layers:[{...d.layers[0],rings:[[[40,30],[45,30],[45,35],[40,35]],[[87,20],[93,20],[93,26]]]},d.layers[1]]})
 const eraserFile=join(dir,'eraser.wpdl');writeFileSync(eraserFile,JSON.stringify(eraserDoc))
 await dialog.getByRole('button',{name:'닫기',exact:true}).click()
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(eraserFile)
 await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
 assert.equal(await dialog.locator('.ueco-node').count(),11)
 const eraserToggle=dialog.getByRole('button',{name:'지우개',exact:true})
 await eraserToggle.click();assert.equal(await eraserToggle.getAttribute('aria-pressed'),'true')
 await dialog.getByTitle('줌 인',{exact:true}).click()
 const single=await coord(40,30);await page.mouse.click(single.x,single.y);assert.equal(await dialog.locator('.ueco-node').count(),11)
 
 async function eraseRect(x0:number,y0:number,x1:number,y1:number){const from=await coord(x0,y0),to=await coord(x1,y1);await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:5});await dialog.locator('.ueco-erase-box').waitFor();await page.mouse.up();await dialog.locator('.ueco-erase-box').waitFor({state:'detached'})}
 await eraseRect(46,36,39,29);assert.equal(await dialog.locator('.ueco-node').count(),7)
 await dialog.getByRole('button',{name:/125% · 초기화/}).click()
 // Right-click one vertex of three drops the entire contour.
 await eraserToggle.click();const triangle=await coord(87,20);await page.mouse.click(triangle.x,triangle.y,{button:'right'});assert.equal(await dialog.locator('.ueco-node').count(),4)
 await dialog.getByRole('button',{name:'최근 점 삭제 취소',exact:true}).click();assert.equal(await dialog.locator('.ueco-node').count(),7)
 await eraserToggle.click()
 await eraseRect(15,15,83,64);assert.equal(await dialog.locator('.ueco-node').count(),3)
 // Remaining independent contour is promoted, then an under-three erase clears it.
 await eraseRect(86,19,89,22);assert.equal(await dialog.locator('.ueco-node').count(),0)
 const saveErased=page.waitForEvent('download');await dialog.getByRole('button',{name:'WPDL 저장',exact:true}).click()
 const erasedFile=join(dir,'erased.wpdl');await (await saveErased).saveAs(erasedFile)
 const erased=wpdlSchema.parse(JSON.parse(readFileSync(erasedFile,'utf8')));assert.equal(erased.layers[0].closed,false);assert.deepEqual(erased.layers[0].points,[]);assert.deepEqual(erased.layers[1],d.layers[1])
 assert.equal(readFileSync(calls,'utf8').trim(),'inference')
 // Reopen original WPDL without running physical inference again.
 await dialog.getByRole('button',{name:'닫기',exact:true}).click()
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(wpdl)
 await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByText('02　복원본 검수').waitFor()
 assert.equal(readFileSync(calls,'utf8').trim(),'inference')
 await dialog.getByText(/미지정 배경 64px 제외/).waitFor()
 const eyeCheck=dialog.getByLabel('눈 깜빡임 요건',{exact:true})
 await eyeCheck.getByText(/흰자 \(eyewhite\) 독립 레이어 없음/).waitFor()
 assert(await dialog.getByRole('button',{name:'리깅 시작',exact:true}).isEnabled())
 await eyeCheck.getByRole('button',{name:'눈 레이어 수정하기'}).click()
 await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByText('02　복원본 검수').waitFor()
 assert.equal(readFileSync(calls,'utf8').trim(),'inference')
 // Reopen a user-edited WPDL with independent eye components. The original
 // fixture is flat RGBA; use its opaque source to test the actual exported
 // alpha layout without invoking See-through or ImageGen again.
 const eyeMask=(kind:'iris'|'white'|'lash')=>{
  const mask=new Uint8Array(w*h)
  for(let y=25;y<46;y++)for(let x=22;x<72;x++)for(const cx of [34,60]){
   const dx=x-cx,dy=y-35
   if(kind==='white'?(dx/8)**2+(dy/5)**2<=1:kind==='iris'?(dx/3)**2+(dy/4)**2<=1:Math.abs(dx)<=8&&Math.abs(dy-(-5+dx*dx/20))<=1)mask[y*w+x]=1
  }
  return mask
 }
 const eyeLayer=(id:string,name:string,kind:'iris'|'white'|'lash')=>({id,name,role:'eye' as const,side:'center' as const,strCandidate:'st_front',...layerFromMask(eyeMask(kind),w,h),strokes:[]})
 const iris=eyeLayer('manual_iris','irides','iris'),eyeLash=eyeLayer('manual_lash','eyelash','lash'),white=eyeLayer('manual_white','eyewhite','white')
 const browMask=new Uint8Array(w*h);for(let y=25;y<28;y++)for(const cx of [34,60])for(let x=cx-7;x<=cx+7;x++)browMask[y*w+x]=1
 const browLayer={id:'manual_brow',name:'eyebrow',role:'brow' as const,side:'center' as const,strCandidate:'st_front',...layerFromMask(browMask,w,h),strokes:[]}
 const eyeFile=join(dir,'eyes.wpdl')
 for(const withWhite of [false,true]){
  writeFileSync(eyeFile,JSON.stringify(wpdlSchema.parse({...d,boundaryPx:0,layers:[eyeLash,iris,...(withWhite?[white,browLayer]:[]),...d.layers]})))
  await dialog.getByRole('button',{name:'Dive 닫기',exact:true}).click()
  await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
  await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(eyeFile)
  await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
  const previewResponse=page.waitForResponse(r=>r.url().endsWith('/str/review')&&r.request().method()==='POST')
  await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
  const e=await (await previewResponse).json()
  await dialog.getByText('02　복원본 검수').waitFor()
  assert.equal(e.eyeReadiness.components.find((v:any)=>v.kind==='white').count,withWhite?1:0)
  if(withWhite){assert.equal(e.eyeReadiness.status,'compatible',JSON.stringify(e.eyeReadiness));await dialog.getByLabel('눈 깜빡임 요건').getByText(/기본 눈꺼풀 기하 요건 충족/).waitFor()}
  else {assert.equal(e.eyeReadiness.status,'incomplete');await dialog.getByLabel('눈 깜빡임 요건').getByText(/흰자 \(eyewhite\) 독립 레이어 없음/).waitFor()}
  assert(await dialog.getByRole('button',{name:'리깅 시작',exact:true}).isEnabled())
  if(withWhite){
   // Confirm the restored STR image, then automatic preparation before either
   // upscaler. Both materials require their own explicit acceptance.
   await dialog.getByRole('button',{name:'리깅 시작',exact:true}).click()
   await dialog.getByText('03　리깅 전 텍스처 업스케일 (선택)').waitFor()
   try{await dialog.getByAltText('새 눈썹',{exact:true}).waitFor();await dialog.getByAltText('새 감은 눈 소재',{exact:true}).waitFor()}
   catch(error){console.error(await dialog.innerText());throw error}
   assert.equal(readFileSync(autoEyeCalls,'utf8').trim(),'brow-redraw\nclosed-lash')
   assert(!await dialog.getByRole('button',{name:'업스케일링 없이 진행',exact:true}).isEnabled())
   await dialog.getByRole('button',{name:'눈썹 교체 승인',exact:true}).click()
   await dialog.getByText('1개 눈썹 교체 승인 완료').waitFor()
   await dialog.getByRole('button',{name:'감은 눈 소재 승인',exact:true}).click()
   await dialog.getByText('1개 감은 눈 소재 승인 완료').waitFor()
   const resultFile=join(dir,'prepared-face.psd'),savePrepared=page.waitForEvent('download')
   await dialog.getByRole('button',{name:'표정 소재 포함 PSD 저장',exact:true}).click()
   await (await savePrepared).saveAs(resultFile)
   const prepared=readLayeredPsd(readFileSync(resultFile),w,h,d.asset)
   assert.equal(prepared.closedLashes.length,1)
   assert.equal(prepared.closedLashes[0].partId,'manual_lash')
   assert(prepared.parts.some(v=>v.id==='manual_lash'));assert(prepared.parts.some(v=>v.id==='manual_brow'))
   assert(await dialog.getByRole('button',{name:'업스케일링 없이 진행',exact:true}).isEnabled())
  }
 }
 await dialog.getByRole('button',{name:'Dive 닫기',exact:true}).click()
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(wpdl)
 await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByText('02　복원본 검수').waitFor()
 assert.equal(readFileSync(calls,'utf8').trim(),'inference')

 // Deliberately unlinked candidate: identify missing layer, allow reconnect
 // without rerunning physical inference.
 await dialog.getByRole('button',{name:'레이어·가림 영역 다시 편집'}).click()
 await dialog.locator('.ueco-select').filter({hasText:'back hair'}).click()
 await dialog.getByLabel('복원 후보 연결').selectOption('')
 // Paint unowned background: it must be excluded and disclosed, not lock repair/export.
 await dialog.getByRole('button',{name:'가려진 부분 브러시',exact:true}).click()
 const stray=await coord(10,110);await page.mouse.click(stray.x,stray.y)
 // A narrow erased seam between visible and hidden pixels under front hair.
 await dialog.getByLabel('브러시 반경 (원본 px)').selectOption('2')
 const seam=await coord(58,59);await page.mouse.click(seam.x,seam.y,{button:'right'})
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByText('02　복원본 검수').waitFor()
 await dialog.getByLabel('미복원 파츠 목록').getByRole('button',{name:/back hair.*후보 미연결/}).waitFor()
 await dialog.getByLabel('가림 범위 제외 목록').getByRole('button',{name:/back hair.*범위 밖.*px 제외/}).waitFor()
 assert(await dialog.getByRole('button',{name:'리깅 시작',exact:true}).isEnabled())
 await dialog.getByRole('button',{name:'back hair만 추가 복원 (1회)',exact:true}).click()
 await dialog.getByText('가림 미복원 0px',{exact:true}).waitFor()
 assert(await dialog.getByRole('button',{name:'PSD 저장',exact:true}).isEnabled())
 assert(await dialog.getByRole('button',{name:'리깅 시작',exact:true}).isEnabled())
 assert.equal(readFileSync(calls,'utf8').trim(),'inference\nrepair')
 const saveRepair=page.waitForEvent('download');await dialog.getByRole('button',{name:'WPDL 저장',exact:true}).click()
 const repairedWpdl=join(dir,'repaired.wpdl');await (await saveRepair).saveAs(repairedWpdl)
 const rd=wpdlSchema.parse(JSON.parse(readFileSync(repairedWpdl,'utf8')))
 assert(rd.layers[1].strRepair);assert.equal(rd.layers[1].strCandidate,null);assert.deepEqual(rd.layers.map(x=>x.id),d.layers.map(x=>x.id))
 const saveRepairPsd=page.waitForEvent('download');await dialog.getByRole('button',{name:'PSD 저장',exact:true}).click()
 const repairedPsd=join(dir,'repaired.psd');await (await saveRepairPsd).saveAs(repairedPsd)
 const repairedResult=readLayeredPsd(readFileSync(repairedPsd),w,h,d.asset);assert.deepEqual(compositeParts(w,h,repairedResult.parts),expected)
 const filled=repairedResult.parts.find(p=>p.id==='st_back')!,fi=((50-filled.box.y)*filled.box.width+50-filled.box.x)*4
 assert.deepEqual(Array.from(filled.rgba.subarray(fi,fi+4)),[0,255,0,255])
 // Whole-part restoration is available even after all hidden pixels were filled.
 await dialog.getByRole('button',{name:'back hair 전체 파츠 복원 (1회)',exact:true}).click()
 await dialog.getByRole('button',{name:'전체 복원 취소',exact:true}).waitFor()
 await dialog.getByText(/접합 틈 보정 [1-9][0-9]*px/).waitFor()
 const selectedBytes=async()=>{const url=await dialog.getByAltText('조립본',{exact:true}).getAttribute('src');return sharp(await (await page.request.get(origin+url)).body()).ensureAlpha().raw().toBuffer()}
 const visibleIndex=((90-filled.box.y)*filled.box.width+90-filled.box.x)*4
 assert.deepEqual([... (await selectedBytes()).subarray(visibleIndex,visibleIndex+4)],[216,144,80,255])
 await dialog.getByRole('button',{name:'이전 복원본 비교',exact:true}).click()
 assert.deepEqual([... (await selectedBytes()).subarray(visibleIndex,visibleIndex+4)],[40,90,170,255])
 await dialog.getByRole('button',{name:'전체 복원본 보기',exact:true}).click()
 const wholeWpdl=join(dir,'whole.wpdl'),saveWhole=page.waitForEvent('download')
 await dialog.getByRole('button',{name:'WPDL 저장',exact:true}).click();await (await saveWhole).saveAs(wholeWpdl)
 const wd=wpdlSchema.parse(JSON.parse(readFileSync(wholeWpdl,'utf8')));assert(wd.layers[1].strFullRepair);assert.equal(wd.layers[1].strRepair,rd.layers[1].strRepair)
 const wholePsd=join(dir,'whole.psd'),wholeExport=page.waitForEvent('download')
 await dialog.getByRole('button',{name:'PSD 저장',exact:true}).click();await (await wholeExport).saveAs(wholePsd)
 const wr=readLayeredPsd(readFileSync(wholePsd),w,h,d.asset),wholeBack=wr.parts.find(p=>p.id==='st_back')!
 assert.deepEqual(wholeBack.box,filled.box)
 assert.deepEqual([...wholeBack.rgba.subarray(visibleIndex,visibleIndex+4)],[216,144,80,255])
 assert.deepEqual([...wholeBack.rgba.subarray(fi,fi+4)],[216,144,80,255])
 const bridgeIndex=((59-filled.box.y)*filled.box.width+58-filled.box.x)*4
 assert.equal(filled.rgba[bridgeIndex+3],0)
 assert.deepEqual([...wholeBack.rgba.subarray(bridgeIndex,bridgeIndex+4)],[216,144,80,255])
 assert.deepEqual(wr.parts.find(p=>p.id==='st_front')!.rgba,repairedResult.parts.find(p=>p.id==='st_front')!.rgba)
 await dialog.getByRole('button',{name:'Dive 닫기',exact:true}).click()
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(wholeWpdl)
 await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByRole('button',{name:'전체 복원 취소',exact:true}).waitFor()
 assert.equal(readFileSync(calls,'utf8').trim(),'inference\nrepair\nfull-redraw')
 await dialog.getByRole('button',{name:'전체 복원 취소',exact:true}).click()
 await dialog.getByRole('button',{name:'전체 복원 취소',exact:true}).waitFor({state:'detached'})
 assert.deepEqual([... (await selectedBytes()).subarray(visibleIndex,visibleIndex+4)],[40,90,170,255])
 // Reopen the older WPDL and ensure it does not implicitly mutate.
 await dialog.getByRole('button',{name:'Dive 닫기',exact:true}).click()
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(repairedWpdl)
 await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByText('가림 미복원 0px',{exact:true}).waitFor()
 assert.equal(readFileSync(calls,'utf8').trim(),'inference\nrepair\nfull-redraw')
 await dialog.getByRole('button',{name:'Dive 닫기',exact:true}).click()
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 // Force-proceed an unfinished layer BETWEEN two valid layers, plus a closed
 // empty mask. This also exercises the STR ownership remapping for joint evidence.
 const incomplete=join(dir,'incomplete.wpdl')
 const blank={id:'st_blank',name:'Empty fixture',role:'other',side:'center',points:[[105,105],[120,105],[120,120],[105,120]],closed:true,strokes:[]}
 const unfinished={id:'st_unfinished',name:'Unfinished fixture',role:'other',side:'center',points:[[10,10]],closed:false,strokes:[]}
 writeFileSync(incomplete,JSON.stringify(wpdlSchema.parse({...d,layers:[d.layers[0],unfinished,d.layers[1],blank]})))
 await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(incomplete)
 await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByText('02　복원본 검수').waitFor()
 await dialog.getByText(/빈 레이어.*Empty fixture/).waitFor()
 await dialog.getByText(/미완성 레이어.*Unfinished fixture/).waitFor()
 assert(await dialog.getByRole('button',{name:'리깅 시작',exact:true}).isEnabled())
 await dialog.getByRole('button',{name:'레이어·가림 영역 다시 편집'}).click()
 await dialog.locator('.ueco-select').filter({hasText:'back hair'}).click()
 await dialog.getByLabel('복원 후보 연결').selectOption('st_back')
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByText('02　복원본 검수').waitFor()
 assert.equal(readFileSync(calls,'utf8').trim(),'inference\nrepair\nfull-redraw')
 // Actual browser overflow regression at a short viewport.
 await page.setViewportSize({width:1100,height:620})
 const scroll=dialog.getByLabel('파츠 시트와 조립본 스크롤 영역')
 const dimensions=await scroll.evaluate(e=>({height:e.clientHeight,content:e.scrollHeight,overflow:getComputedStyle(e).overflowY}))
 assert.equal(dimensions.overflow,'auto');assert(dimensions.content>dimensions.height)
 await scroll.hover();await page.mouse.wheel(0,1000)
 await page.waitForFunction(()=>document.querySelector('.str-canvas')!.scrollTop>0)
 const bottom=dialog.locator('.str-sheet figure').last().getByRole('button',{name:'깊이'});await bottom.scrollIntoViewIfNeeded()
 assert(await bottom.isVisible())
 await page.setViewportSize({width:1440,height:900})
 // Generated colors must actually be rendered from the candidate, while the
 // legacy/actual composite and output PSD keep visible source pixels exact.
 async function compositeAt(x:number,y:number){const url=await dialog.getByAltText('조립본',{exact:true}).getAttribute('src');const data=await (await page.request.get(origin+url)).body();const rgba=await sharp(data).ensureAlpha().raw().toBuffer();return Array.from(rgba.subarray((y*w+x)*4,(y*w+x)*4+4))}
 assert.deepEqual(await compositeAt(25,25),[220,55,55,255])
 await dialog.getByRole('button',{name:'실제 PSD 조립본',exact:true}).click()
 assert.deepEqual(await compositeAt(25,25),[180,40,60,255])
 await dialog.getByRole('button',{name:'복원 후보 조립본',exact:true}).click()
 assert.deepEqual(await compositeAt(25,25),[220,55,55,255])

 const psdEvent=page.waitForEvent('download');await dialog.getByRole('button',{name:'PSD 저장',exact:true}).click()
 const psd=join(dir,'result.psd');await (await psdEvent).saveAs(psd)
 const result=readLayeredPsd(readFileSync(psd),w,h,d.asset);assert.equal(result.parts.length,2)
 assert.deepEqual(compositeParts(w,h,result.parts),expected)
 const lower=result.parts.find(p=>p.id==='st_back')!,idx=((50-lower.box.y)*lower.box.width+50-lower.box.x)*4;assert.deepEqual([...lower.rgba.slice(idx,idx+4)],[0,255,0,255])
 // Feed the approved full replacement, not the original-only texture, into
 // the actual rig workflow; keep the unfinished row to verify index remapping.
 const rigWhole=join(dir,'rig-whole.wpdl')
 writeFileSync(rigWhole,JSON.stringify(wpdlSchema.parse({...d,layers:[d.layers[0],unfinished,{...d.layers[1],strFullRepair:wd.layers[1].strFullRepair},blank]})))
 await dialog.getByRole('button',{name:'Dive 닫기',exact:true}).click()
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(rigWhole)
 await dialog.getByText('STR · 원본 좌표 레이어 편집').waitFor()
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByRole('button',{name:'전체 복원 취소',exact:true}).waitFor()
 await dialog.getByRole('button',{name:'실제 PSD 조립본',exact:true}).click()
 assert.deepEqual(await compositeAt(90,90),[216,144,80,255])
 await dialog.getByRole('button',{name:'리깅 시작',exact:true}).click()
 await dialog.getByText('03　리깅 전 텍스처 업스케일 (선택)').waitFor()
 const upscale=dialog.getByLabel('업스케일 모델'),upscaleScale=dialog.getByLabel('업스케일 배율')
 await upscale.locator('option[value="realesrgan-anime6b"]').waitFor({state:"attached"})
 await upscale.selectOption('realesrgan-anime6b')
 await dialog.getByRole('button',{name:'업스케일링 실행',exact:true}).click()
 const compare=dialog.getByLabel('업스케일 좌우 비교')
 await compare.waitFor()
 await dialog.getByText('업스케일 2×',{exact:true}).waitFor()
 await compare.hover();await page.mouse.wheel(0,-120)
 const cbox=await compare.boundingBox();assert(cbox)
 await page.mouse.move(cbox.x+cbox.width/2,cbox.y+cbox.height/2);await page.mouse.down();await page.mouse.move(cbox.x+cbox.width/2+25,cbox.y+cbox.height/2+20);await page.mouse.up()
 await dialog.getByRole('button',{name:'4배로 다시 비교'}).click()
 await dialog.getByText('업스케일 4×',{exact:true}).waitFor()
 const after=dialog.getByAltText('업스케일 복원본')
 assert.equal(await after.evaluate((img:HTMLImageElement)=>img.naturalWidth),w*4)
 await dialog.getByRole('button',{name:'업스케일링 실행 취소'}).click()
 await compare.waitFor({state:'detached'})
 await upscale.selectOption('realcugan-2x')
 await upscaleScale.selectOption('4')
 await dialog.getByRole('button',{name:'업스케일링 실행',exact:true}).click()
 await compare.waitFor()
 await dialog.getByText('업스케일 4×',{exact:true}).waitFor()
 await dialog.getByRole('button',{name:'이대로 진행',exact:true}).click()
 await dialog.getByText('04　PSD 레이어 첨부 완료').waitFor()
 await dialog.getByRole('button',{name:'AI 관절·부모 추론'}).click()
 await dialog.getByRole('button',{name:'관절 계획 승인'}).click()
 await dialog.getByRole('button',{name:'캐릭터 생성 · OpenBone 프리뷰'}).click()
 await dialog.getByText('05　리깅 검수').waitFor()
 await dialog.getByText(/최초 검수는 기본 자세입니다/).waitFor()
 await dialog.getByRole('button',{name:'리깅 승인 및 등록'}).click()
 await dialog.waitFor({state:'detached'});assert.equal(readFileSync(calls,'utf8').trim(),'inference\nrepair\nfull-redraw\njoint')
 await page.getByText('4배 텍스처 적용됨',{exact:true}).waitFor();await page.getByRole('button',{name:'원본 텍스처로 되돌리기'}).click();await page.getByText('4배 텍스처 적용됨',{exact:true}).waitFor({state:'detached'})
 await page.getByRole('button',{name:'현재 리그 진단 · 로그 기록'}).click()
 await page.getByText('확인된 IK 체인: 팔 0 / 다리 0 · 방향 미확정 0',{exact:true}).waitFor()
 assert.equal(readFileSync(calls,'utf8').trim(),'inference\nrepair\nfull-redraw\njoint')
 // Real STR-to-rig UI: one approved planning image and one optional rendered
 // review request. The fake Codex supplies native keys only, never an image.
 await page.getByLabel('OpenBone 모션 요청').fill('앞머리를 부드럽게 살랑이게 해줘')
 await page.getByLabel('현재 자세 관절 지도 + 실제 렌더 시트 AI 비전 검수 (이미지 전송, 계획 1회·검수 1회)',{exact:true}).check()
 await page.getByRole('button',{name:'AI 뼈대·키프레임 제안',exact:true}).click()
 await page.getByText('비전 검수: pass',{exact:true}).waitFor()
 await page.getByText(/동작 의도 검수:/).waitFor()
 assert(await page.getByRole('button',{name:'모션 수정 승인',exact:true}).isEnabled())
 assert.equal(readFileSync(calls,'utf8').trim(),'inference\nrepair\nfull-redraw\njoint\nmotion\nmotion-review')
 await page.getByRole('button',{name:'모션 수정 승인',exact:true}).click()
 await page.getByRole('button',{name:'모션 수정 승인',exact:true}).waitFor({state:'detached'})
 // The same fixture has no legs: a full gait request should fail before
 // the CLI even sees it. No accidental model/image call or partial commit.
 await page.getByLabel('OpenBone 모션 요청').fill('제자리에서 두 걸음 걷기')
 await page.getByRole('button',{name:'AI 뼈대·키프레임 제안',exact:true}).click()
 await page.getByText(/모션 계획 중단.*CLI 호출 없음/).waitFor()
 assert.equal(readFileSync(calls,'utf8').trim(),'inference\nrepair\nfull-redraw\njoint\nmotion\nmotion-review')
 // Facial request on the hair-only model: acknowledged deficiency before any CLI/ImageGen call.
 await page.getByLabel('OpenBone 모션 요청').fill('화면 왼쪽 눈을 윙크하고 기본 자세로 돌아오기')
 await page.getByRole('button',{name:'AI 뼈대·키프레임 제안',exact:true}).click()
 await page.getByText(/표정.*계획 중단.*CLI 호출 없음|모션 계획 중단.*표정.*CLI 호출 없음/).waitFor()
 assert.equal(readFileSync(calls,'utf8').trim(),'inference\nrepair\nfull-redraw\njoint\nmotion\nmotion-review')
 const logfile=join(dir,'projects','logs','Wallpaperdive.log')
 // Decision logging is asynchronous and deliberately cannot block the editor.
 const until=Date.now()+5000;while(!readFileSync(logfile,'utf8').includes('"phase":"motion-decision"')&&Date.now()<until)await new Promise(r=>setTimeout(r,50))
 const logText=readFileSync(logfile,'utf8'),events=logText.trim().split('\n').map(line=>JSON.parse(line))
 const audit=events.find(e=>e.phase==='rig-chain-audit'),rigSource=events.find(e=>e.phase==='rig-source'&&e.rigTrace===audit?.rigTrace),motion=events.find(e=>e.phase==='motion-intent'&&e.motionKind==='hair')
 assert(rigSource?.rigTrace&&audit?.rigTrace===rigSource.rigTrace&&motion?.rigTrace===rigSource.rigTrace)
 assert.equal(audit.stats.armChains,0);assert.equal(audit.stats.legChains,0);assert.equal(audit.stats.boundParts,2)
 for(const phase of ['rig-evidence','rig-evidence-part','rig-joint-proposal-part','rig-joint-accepted-part','rig-part-binding','rig-chain-incomplete','rig-preview-ready','rig-decision','rig-recheck'])assert(events.some(e=>e.phase===phase&&e.rigTrace===rigSource.rigTrace),phase)
 for(const phase of ['motion-planner','motion-plan-track','motion-compile','motion-anatomy','motion-intent-qa','motion-seam-coverage','motion-review','motion-visual-qa','motion-decision'])assert(events.some(e=>e.phase===phase&&e.motionTrace===motion.motionTrace),phase)
 assert(events.some(e=>e.phase==='motion-seam-coverage'&&e.motionTrace===motion.motionTrace&&e.reason==='motion-seam-no-chain'&&e.stats.seamsChecked===0))
 const denied=events.find(e=>e.phase==='motion-preflight'&&e.reason==='motion-missing-chain'&&e.stats.blocked===1)
 assert(denied?.motionTrace);assert(!events.some(e=>e.phase==='motion-planner'&&e.motionTrace===denied.motionTrace))
 assert(!logText.includes(d.asset)&&!logText.includes('st_front')&&!logText.includes('source.png')&&!logText.includes('앞머리를 부드럽게'))
 // Explicit local hair mesh motion uses semantic controls, not old whole bone rotation.
 await page.getByLabel('현재 자세 관절 지도 + 실제 렌더 시트 AI 비전 검수 (이미지 전송, 계획 1회·검수 1회)',{exact:true}).uncheck()
 await page.getByLabel('OpenBone 모션 요청').fill('앞머리 메쉬 웨이브 좌우 독립적으로 흔들리기')
 const puppetResponse=page.waitForResponse(r=>r.url().endsWith('/dive/rig-edit')&&r.request().method()==='POST')
 await page.getByRole('button',{name:'AI 뼈대·키프레임 제안',exact:true}).click()
 const pr=await (await puppetResponse).json();assert(pr.qa?.soft?.puppet?.maxDisplacement>0,JSON.stringify(pr.error??pr.qa));assert(pr.document.animations.find((a:any)=>a.name==='Idle').timelines.some((t:any)=>t.target==='deform'));assert.equal(pr.assets.length,0)
 await page.getByText(/퍼펫 메쉬 · 1개 파츠/).waitFor();assert(await page.getByRole('button',{name:'모션 수정 승인',exact:true}).isEnabled());await page.getByRole('button',{name:'모션 수정 승인',exact:true}).click();await page.getByRole('button',{name:'모션 수정 승인',exact:true}).waitFor({state:'detached'})
 // Native STR browser and Codex broker: create just a closed-lash alternate, persist once, then reuse for Hover with hybrid disabled.
 const facial=await facialBrowserFixture(),backupFile=join(dir,'face-fixture.wallpaperdive');writeFileSync(backupFile,JSON.stringify(facial))
 await page.locator('header button.project').click()
 await page.locator('input[type=file][accept=".wallpaperdive"]').setInputFiles(backupFile)
 await page.locator('header button.project').getByText('STR facial fixture',{exact:true}).waitFor()
 if(await page.locator('.modal').isVisible())await page.keyboard.press('Escape')
 await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()
 await page.getByLabel('OpenBone 모션 요청').waitFor()
 const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
 const call=async(route:string,body:unknown={})=>{const res=await page.request.post(origin+'/'+route,{headers:auth,data:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(route+': '+result.error);return result}
 const projectId=(await call('list')).projects.find((p:any)=>p.title==='STR facial fixture').id
 const readRig=async()=>{const p=(await call('open',{id:projectId})).project;return p.layers.find((l:any)=>l.boneRig).boneRig}
 const originalRig=await readRig()
 await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click();await page.getByLabel('대화 제공자').selectOption('codex');await page.getByLabel('이미지 제공자').selectOption('codex');await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()
 // The explicit material button works without a motion request/timeline edit.
 await page.getByRole('button',{name:'감은 눈 소재 만들기 / 재사용',exact:true}).click()
 await page.getByAltText('감은 눈 소재',{exact:true}).waitFor()
 await page.getByRole('button',{name:'감은 눈 소재 저장',exact:true}).click()
 await page.getByText('저장됨',{exact:true}).waitFor()
 const prepared=await readRig()
 assert.equal(prepared.assetIds.length,originalRig.assetIds.length+1)
 assert.deepEqual(prepared.document.animations,originalRig.document.animations)
 assert.deepEqual(prepared.document.skeleton.slots,originalRig.document.skeleton.slots)
 assert.equal(readFileSync(calls,'utf8').trim().split('\n').filter(x=>x==='closed-lash').length,1)
 await page.getByRole('button',{name:'감은 눈 소재 만들기 / 재사용',exact:true}).click()
 await page.getByText('등록된 교체 소재 재사용',{exact:true}).waitFor()
 await page.getByRole('button',{name:'거절',exact:true}).click()
 assert.equal(readFileSync(calls,'utf8').trim().split('\n').filter(x=>x==='closed-lash').length,1)
 await page.getByLabel('ImageGen 혼합 제작 (새 표정/파츠 그림, 이미지 전송)').check()
 await page.getByLabel('OpenBone 모션 요청').fill('양쪽 눈을 자연스럽게 한 번 깜빡이기')
 await page.getByRole('button',{name:'AI 뼈대·키프레임 제안',exact:true}).click()
 await page.getByText(/표정 의도 검수:/).waitFor();assert(await page.getByRole('button',{name:'모션 수정 승인',exact:true}).isEnabled())
 await page.getByRole('button',{name:'모션 수정 승인',exact:true}).click();await page.getByText('저장됨',{exact:true}).waitFor()
 const firstRig=await readRig();assert.equal(firstRig.assetIds.length,originalRig.assetIds.length+1);assert.deepEqual(firstRig.parts,originalRig.parts)
 const lash=firstRig.document.skeleton.slots.find((s:any)=>s.name==='eye 3');assert(lash);assert(firstRig.document.skeleton.skins[0].attachments[lash.id].closed_lash)
 const firstIdle=firstRig.document.animations.find((a:any)=>a.name==='Idle');assert.equal(firstIdle.timelines.filter((t:any)=>t.property==='attachment'&&!t.id.startsWith('wd_eye_mask_')&&t.keys.some((k:any)=>k.value===null)).length,2)
 assert.equal(readFileSync(calls,'utf8').trim().split('\n').filter(x=>x==='closed-lash').length,1)
 await page.getByLabel('ImageGen 혼합 제작 (새 표정/파츠 그림, 이미지 전송)').uncheck()
 await page.getByLabel('연속 눈꺼풀 · EyeOpen + 클리핑').check()
 await page.getByLabel('대상 애니메이션').selectOption(firstRig.document.animations.find((a:any)=>a.name==='Hover').id)
 await page.getByLabel('OpenBone 모션 요청').fill('양쪽 눈을 자연스럽게 한 번 깜빡이기')
 await page.getByRole('button',{name:'AI 뼈대·키프레임 제안',exact:true}).click();await page.getByText(/표정 의도 검수:/).waitFor();await page.getByAltText('눈꺼풀 확대 검수 시트').waitFor();assert(await page.getByRole('button',{name:'모션 수정 승인',exact:true}).isEnabled())
 await page.getByRole('button',{name:'모션 수정 승인',exact:true}).click();await page.getByText('저장됨',{exact:true}).waitFor()
 const secondRig=await readRig();assert.deepEqual(secondRig.assetIds,firstRig.assetIds);assert.deepEqual(secondRig.document.animations.find((a:any)=>a.name==='Idle'),firstIdle);assert.equal(readFileSync(calls,'utf8').trim().split('\n').filter(x=>x==='closed-lash').length,1);assert(secondRig.document.skeleton.slots.some((s:any)=>s.id.startsWith('wd_eye_mask_')));assert(secondRig.document.animations.find((a:any)=>a.name==='Hover').timelines.some((t:any)=>t.target==='deform'))
 const finalLogs=readFileSync(logfile,'utf8');const faceRows=finalLogs.trim().split('\n').map(line=>JSON.parse(line));assert(faceRows.some(e=>e.phase==='str-eye-preflight'&&e.outcome==='warning'&&e.stats.eyeWhiteCount===0));assert(faceRows.some(e=>e.phase==='str-eye-preflight'&&e.outcome==='ok'&&e.stats.eyeGroups===1));assert(faceRows.some(e=>e.phase==='motion-face-preflight'&&e.faceKind==='wink'&&e.reason==='motion-face-unavailable'));assert(faceRows.filter(e=>e.phase==='motion-eye-qa'&&e.stats.blocked===0).length>=2);assert(faceRows.some(e=>e.phase==='motion-puppet-qa'&&e.stats.maxDisplacement>0));assert(!finalLogs.includes('양쪽 눈을 자연스럽게 한 번'))
 // Reproduce missing complete eye group: normal blink blocks before CLI,
 // but the material-only button must still reach the image provider.
 const incompleteFaceFixture=await facialBrowserFixture(false,true),incompleteFile=join(dir,'incomplete-eye.wallpaperdive');writeFileSync(incompleteFile,JSON.stringify(incompleteFaceFixture))
 await page.locator('header button.project').click()
 await page.locator('input[type=file][accept=".wallpaperdive"]').setInputFiles(incompleteFile)
 await page.locator('header button.project').getByText('STR incomplete eye fixture',{exact:true}).waitFor()
 if(await page.locator('.modal').isVisible())await page.keyboard.press('Escape')
 await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()
 await page.getByLabel('OpenBone 모션 요청').fill('양쪽 눈을 자연스럽게 한 번 깜빡이기')
 const originalIncompleteId=(await call('list')).projects.find((p:any)=>p.title==='STR incomplete eye fixture').id
 const readIncomplete=async()=>((await call('open',{id:originalIncompleteId})).project.layers.find((l:any)=>l.boneRig).boneRig)
 const baseIncomplete=await readIncomplete(),beforeCalls=readFileSync(calls,'utf8')
 const deniedFace=page.waitForResponse(r=>r.url().endsWith('/dive/rig-edit')&&r.request().method()==='POST')
 await page.getByRole('button',{name:'AI 뼈대·키프레임 제안',exact:true}).click()
 assert.equal((await deniedFace).status(),400)
 assert.equal(readFileSync(calls,'utf8'),beforeCalls)
 await page.getByRole('button',{name:'감은 눈 소재 만들기 / 재사용',exact:true}).click()
 await page.getByAltText('감은 눈 소재',{exact:true}).waitFor()
 await page.getByRole('button',{name:'감은 눈 소재 저장',exact:true}).click()
 await page.getByText('저장됨',{exact:true}).waitFor()
 const fixed=await readIncomplete();assert.deepEqual(fixed.document.animations,baseIncomplete.document.animations);assert.deepEqual(fixed.document.skeleton.slots,baseIncomplete.document.skeleton.slots);assert.equal(fixed.assetIds.length,baseIncomplete.assetIds.length+1)
 assert.equal(readFileSync(calls,'utf8').trim().split('\n').filter(x=>x==='closed-lash').length,2)
 assert.deepEqual(errors,[])
 // Real imported PSD → optional pre-upscale leg-guide SVG → persisted
 // plan → manual approval → native rig (no extra CLI required).
 const gw=200,gh=200,gp=(x:number,y:number):[number,number]=>[x/gw,y/gh]
 const defs=[['hips','bottomwear','hips','center',65,45,70,20,null],['leftleg','Left_legwear','leg','left',54,55,31,110,'hips'],['leftfoot','Left_footwear','foot','left',56,155,26,20,'leftleg'],['rightleg','Right_legwear','leg','right',115,55,31,115,'hips'],['leftbrow','Left_eyebrow','brow','left',62,18,27,8,null],['rightbrow','Right_eyebrow','brow','right',111,18,27,8,null]] as const
 const parts:DecomposedPart[]=defs.map(([id,name,role,side,x,y,width,height,parentId],zOrder)=>{
  const rgba=new Uint8Array(width*height*4);for(let i=0;i<rgba.length;i+=4){if(role==='brow'){const x=(i/4)%width,y=Math.floor(i/4/width);if(y>=2&&y<=5)rgba.set(x%6===2?[233,175,172,255]:[62,43,55,255],i)}else rgba.set([60+zOrder*30,125,165,255],i)}
  return {id,name,role,side,parentId,zOrder,pivot:gp(x+width/2,y+height/2),box:{x,y,width,height},rgba,visibleMask:new Uint8Array(width*height).fill(255),repairMask:new Uint8Array(width*height),visiblePixels:width*height,repairPixels:0,repairFilledPixels:0,repairRequestedPixels:0}
 })
 const guidePlan=semanticPlan.parse({parts:parts.map(p=>({...p,rgba:undefined,visibleMask:undefined,repairMask:undefined,visiblePixels:undefined,repairPixels:undefined,repairFilledPixels:undefined,repairRequestedPixels:undefined,box:undefined,points:[gp(p.box.x,p.box.y),gp(p.box.x+p.box.width,p.box.y),gp(p.box.x+p.box.width,p.box.y+p.box.height),gp(p.box.x,p.box.y+p.box.height)]})).map(p=>Object.fromEntries(Object.entries(p).filter(([,v])=>v!==undefined)))})
 const guideSource=await sharp(compositeParts(gw,gh,parts),{raw:{width:gw,height:gh,channels:4}}).png().toBuffer(),guideId=createHash('sha256').update(guideSource).digest('hex')+'.png'
 const guideAsset:Asset={id:guideId,width:gw,height:gh,bytes:guideSource.length,name:'leg source.png',source:'synthetic guide test',alpha:true,transparent:true,category:'캐릭터'}
 const base=blankProject('Leg guide fixture'),guideProject=project.parse({...base,assets:[guideAsset],layers:[newLayer(guideAsset)]}),guideBackup=join(dir,'legs.wallpaperdive'),guidePsd=join(dir,'legs.psd')
 writeFileSync(guideBackup,JSON.stringify({project:guideProject,files:{[guideId]:guideSource.toString('base64')}}))
 writeFileSync(guidePsd,writeLayeredPsd(gw,gh,guideId,guidePlan,parts))
 await page.locator('header button.project').click()
 await page.locator('input[type=file][accept=".wallpaperdive"]').setInputFiles(guideBackup)
 await page.locator('header button.project').getByText('Leg guide fixture',{exact:true}).waitFor()
 if(await page.locator('.modal').isVisible())await page.keyboard.press('Escape')
 await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="이미지 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='codex'&&!(x as HTMLOptionElement).disabled))
 await page.getByLabel('이미지 제공자').selectOption('codex')
 await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 await dialog.locator('input[type=file][accept*=".psd"]').setInputFiles(guidePsd)
 const brow=dialog.getByRole('region',{name:'독립 눈썹 소재 교체'})
 await brow.getByLabel('다시 그릴 눈썹').selectOption('leftbrow')
 await brow.getByRole('button',{name:'눈썹 다시 그리기 (1회)',exact:true}).click()
 await brow.getByAltText('새 눈썹',{exact:true}).waitFor()
 assert(await dialog.getByRole('button',{name:'업스케일링 없이 진행'}).isDisabled())
 await brow.getByRole('button',{name:'눈썹 후보 거절'}).click()
 await brow.getByAltText('새 눈썹',{exact:true}).waitFor({state:'detached'})
 await brow.getByLabel('다시 그릴 눈썹').selectOption('all')
 await brow.getByRole('button',{name:'눈썹 다시 그리기 (2회)',exact:true}).click()
 await brow.getByRole('button',{name:'눈썹 교체 승인'}).waitFor()
 assert.equal(await brow.getByAltText('새 눈썹',{exact:true}).count(),2)
 await brow.getByRole('button',{name:'눈썹 교체 승인'}).click()
 await brow.getByText('2개 눈썹 교체 승인 완료').waitFor()
 const browDownload=page.waitForEvent('download')
 await brow.getByRole('button',{name:'눈썹 교체본 PSD 저장'}).click()
 const browFile=join(dir,'brows.psd');await (await browDownload).saveAs(browFile)
 const browExport=readLayeredPsd(readFileSync(browFile),gw,gh,guideId)
 for(const original of parts){
  const next=browExport.parts.find(v=>v.id===original.id)!
  assert.deepEqual(next.box,original.box);assert.equal(next.role,original.role)
  if(original.role==='brow')assert.notDeepEqual(next.rgba,original.rgba);else assert.deepEqual(next.rgba,original.rgba)
 }
 assert.equal(readFileSync(calls,'utf8').split('\n').filter(v=>v==='brow-redraw').length,3)
 await dialog.getByRole('button',{name:'다리 관절 가이드 편집 (선택)',exact:true}).click()
 const editor=dialog.getByRole('region',{name:'다리 관절 가이드 편집'})
 const guideCanvas=editor.getByLabel('관절 가이드 캔버스')
 const dragGuide=async(k:string,x:number,y:number)=>{
  const el=editor.locator('circle[data-guide-point="'+k+'"]').first()
  const from=await el.boundingBox();assert(from)
  const dest=await guideCanvas.evaluate((e,[x,y])=>{const p=new DOMPoint(x,y).matrixTransform((e as SVGSVGElement).getScreenCTM()!);return {x:p.x,y:p.y}},[x,y])
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(dest.x,dest.y,{steps:5});await page.mouse.up()
 }
 await editor.getByLabel('다리 가이드 파츠').selectOption('leftleg')
 await editor.getByRole('button',{name:'가이드 추가',exact:true}).click()
 await dragGuide('hip',75,60);await dragGuide('knee',65,112);await dragGuide('ankle',72,160)
 await editor.getByLabel('발목에 연결할 발 파츠').selectOption('leftfoot')
 await editor.getByLabel('다리 가이드 파츠').selectOption('rightleg')
 await editor.getByRole('button',{name:'가이드 추가',exact:true}).click()
 // Drag the active right leg circle, not the background left guide.
 const activePoint=async(k:string,x:number,y:number)=>{
  const el=editor.getByRole('button',{name:'Right_legwear '+({hip:'고관절',knee:'무릎',ankle:'발목'} as any)[k]})
  const from=await el.boundingBox();assert(from)
  const dest=await guideCanvas.evaluate((e,[x,y])=>{const p=new DOMPoint(x,y).matrixTransform((e as SVGSVGElement).getScreenCTM()!);return {x:p.x,y:p.y}},[x,y])
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(dest.x,dest.y,{steps:5});await page.mouse.up()
 }
 await activePoint('hip',125,60);await activePoint('knee',135,112);await activePoint('ankle',128,160)
 await editor.getByRole('button',{name:'다리 관절 가이드 저장'}).click();await editor.waitFor({state:'detached'})
 const gd=page.waitForEvent('download');await dialog.getByRole('button',{name:'관절 가이드 포함 PSD 저장'}).click();const savedGuide=join(dir,'legs-with-guide.psd');await (await gd).saveAs(savedGuide)
 const reopenedGuide=readLayeredPsd(readFileSync(savedGuide),gw,gh,guideId).plan
 assert.equal(reopenedGuide.parts.filter(v=>v.legGuide).length,2)
 assert.equal(reopenedGuide.parts.find(p=>p.id==='leftleg')!.legGuide!.footPart,'leftfoot')
 const guideUpscale=dialog.getByLabel('업스케일 모델')
 await guideUpscale.locator('option[value="realcugan-2x"]').waitFor({state:'attached'})
 await guideUpscale.selectOption('realcugan-2x')
 await dialog.getByLabel('업스케일 배율').selectOption('2')
 await dialog.getByRole('button',{name:'업스케일링 실행',exact:true}).click()
 await dialog.getByLabel('업스케일 좌우 비교').waitFor()
 await dialog.getByRole('button',{name:'이대로 진행'}).click()
 await dialog.getByRole('button',{name:'현재 수동 관절 계획 검수 (AI 없이)'}).click()
 await dialog.getByRole('button',{name:'관절 계획 승인'}).click()
 await dialog.getByRole('button',{name:'캐릭터 생성 · OpenBone 프리뷰'}).click()
 await dialog.getByRole('button',{name:'리깅 승인 및 등록'}).waitFor();await dialog.getByRole('button',{name:'리깅 승인 및 등록'}).click();await dialog.waitFor({state:'detached'})
 const gid=(await call('list')).projects.find((p:any)=>p.title==='Leg guide fixture').id
 let gr:any
 for(let i=0;i<60;i++){gr=(await call('open',{id:gid})).project.layers.find((l:any)=>l.boneRig)?.boneRig;if(gr)break;await page.waitForTimeout(100)}
 assert(gr,'manual leg-guide rig not saved')
 assert.equal(gr.textureScale,2)
 const guideSaved=(await call('open',{id:gid})).project
 for(const browPart of browExport.parts.filter(p=>p.role==='brow')){
  const originalPng=await sharp(browPart.rgba,{raw:{width:browPart.box.width,height:browPart.box.height,channels:4}}).png().toBuffer()
  const originalId=createHash('sha256').update(originalPng).digest('hex')+'.png'
  const rigPart=gr.parts.find((p:any)=>p.id===browPart.id),texture=guideSaved.assets.find((a:any)=>a.id===rigPart.assetId)
  assert.equal(texture.derivedFrom,originalId);assert.equal(texture.width,browPart.box.width*2);assert.deepEqual(rigPart.box,browPart.box)
 }
 const constraints=deriveMotionConstraints(gr,validateRigDocument(gr.document,gr.assetIds))
 assert.equal(constraints.chains.filter(c=>c.kind==='leg').length,2,JSON.stringify(constraints))
 // A scene keyframe must not hide size controls for a rendered native rig.
 const button=(name:string)=>page.getByRole('button',{name,exact:true}).first()
 await button('애니메이션').click()
 await button('시작').click()
 await button('키프레임 추가').click()
 await button('0s').click()
 await page.getByRole('spinbutton',{name:'크기',exact:true}).fill('80')
 await button('끝').click()
 await button('키프레임 추가').click()
 const readGuideLayer=async()=>((await call('open',{id:gid})).project.layers.find((l:any)=>l.boneRig))
 await page.getByText('저장됨',{exact:true}).waitFor()
 let beforeScale:any
 for(let i=0;i<60;i++){beforeScale=await readGuideLayer();if(beforeScale.keys.length===2&&beforeScale.keys[0].scale===.8)break;await page.waitForTimeout(100)}
 assert.equal(beforeScale.keys.length,2);assert.equal(beforeScale.keys[0].scale,.8)
 await button('이미지·에셋').click()
 const size=page.getByRole('spinbutton',{name:'전체 크기',exact:true})
 assert.equal(await size.inputValue(),'80')
 await size.fill('40');await size.blur()
 let afterScale:any
 for(let i=0;i<60;i++){afterScale=await readGuideLayer();if(afterScale.keys[0]?.scale===.4)break;await page.waitForTimeout(100)}
 assert.deepEqual(afterScale.keys,beforeScale.keys.map((k:any)=>({...k,scale:k.scale*.5})))
 assert.deepEqual(afterScale.pose,{...beforeScale.pose,scale:beforeScale.pose.scale*.5})
 assert.deepEqual(afterScale.boneRig,beforeScale.boneRig)
 await button('애니메이션').click();await button('0s').click();await button('키프레임 삭제').click()
 let afterDelete:any
 for(let i=0;i<60;i++){afterDelete=await readGuideLayer();if(afterDelete.keys.length===1)break;await page.waitForTimeout(100)}
 assert.deepEqual(afterDelete.keys,[afterScale.keys[1]])
 assert.deepEqual(afterDelete.boneRig,beforeScale.boneRig)
 console.log('STR browser: whole part RGB replacement, mask clipping, rollback, persistence, PSD and rig; BF16 group_offload, disabled unavailable model, masks, native candidate reuse, early eye pixel check before rigging, drag/create/delete node, WPDL reload, exact source composite, background omission, PSD, CLI joints and OpenBone, motion planning + visual QA, no-CLI missing-chain guard correlated privacy-safe rig diagnostics, persistent closed-lash creation and reuse, actual native continuous eyes plus independent puppet deform; manual leg guides on original composite, PSD roundtrip and two verified native leg chains; independent eyebrow rejection/approval, PSD byte preservation and 2× remapped brow textures.')
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
