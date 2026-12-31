// Real editor/storage regression; deterministic provider and rig-edit proposal
// responses isolate Dive Chat's approval, target and persistence adapter.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {mkdtempSync,mkdirSync,rmSync,existsSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {installCli} from './fakeCodex'
import {facialBrowserFixture} from './facial-browser-fixture'
import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {addMotionVariant} from '../apps/server/motion-variants'
import {OpenBoneInstance,seekAnimation} from '@openbone/runtime'
import {validateRigDocument} from '../packages/openbone-contract'
const dir=mkdtempSync(join(tmpdir(),'Dive motion fixture ')),port=process.env.WD_DIVE_MOTION_PORT||'47897',origin='http://127.0.0.1:'+port,home=join(dir,'data')
mkdirSync(home)
const fixture=await facialBrowserFixture(true,false,true,true,true),file=join(dir,'fixture.wallpaperdive')
// Simulate a user who already approved a successful closed-lash ImageGen.
fixture.project.assets.find(a=>a.name==='eyebrow.png')!.name='eyebrow-2x.png'
const fr=fixture.project.layers[0].boneRig!,fd=validateRigDocument(fr.document,fr.assetIds),lashIndex=fr.parts.findIndex(p=>p.name==='eyelash'),lashSlot='slot_part_'+lashIndex,lb=fr.parts[lashIndex].box
const closed=await sharp(Buffer.from('<svg width="'+lb.width+'" height="'+lb.height+'" xmlns="http://www.w3.org/2000/svg"><path d="M1 11 Q14 17 27 11 M49 11 Q62 17 75 11" stroke="#302030" stroke-width="3" fill="none"/></svg>')).png().toBuffer()
const closedId=createHash('sha256').update(closed).digest('hex')+'.png'
fixture.files[closedId]=closed.toString('base64')
fixture.project.assets.push({id:closedId,name:'closed lash.png',source:'fixture closed lash',width:lb.width,height:lb.height,bytes:closed.length,alpha:true,transparent:true})
fr.document=addMotionVariant(fd,lashSlot,'closed_lash',{id:closedId,width:lb.width,height:lb.height}) as unknown as Record<string,unknown>
fr.assetIds.push(closedId)
writeFileSync(file,JSON.stringify(fixture))
// Actual rig-edit planner transport, with synthetic Codex output. Verify the
// new duration is reflected in the model context before any keys are emitted.
const plannerCalls=join(dir,'planner.log')
installCli(dir,`const args=process.argv.slice(2),send=x=>console.log(JSON.stringify(x)),assert=require('node:assert/strict'),fs=require('node:fs')
if(args[0]==='--version')console.log('codex-cli 0.180.0')
else if(args.includes('--help'))console.log('--ignore-user-config --json --ephemeral --image --sandbox --skip-git-repo-check')
else if(args[0]==='login')console.error('Logged in using ChatGPT')
else if(args[0]==='app-server'){
 const threadId='223f23f1-970a-4c1f-af0f-827f021289ad',turnId='turn-react'
 require('readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id,method,params:p}=JSON.parse(line),reply=result=>send({id,result}),event=(method,x)=>send({method,params:{threadId,turnId,...x}})
 if(method==='initialize')reply({})
 if(method==='model/list')reply({data:[{model:'codex-fixture',isDefault:true,defaultReasoningEffort:'standard',supportedReasoningEfforts:[{reasoningEffort:'standard'}]}]})
 if(method==='skills/list')reply({data:[{skills:[]}]})
 if(method==='experimentalFeature/list')reply({data:[]})
 if(method==='account/read')reply({account:{type:'chatgpt'}})
 if(method==='thread/start')reply({thread:{id:threadId},modelProvider:'openai',model:p.model,approvalPolicy:p.approvalPolicy,cwd:p.cwd,sandbox:{type:p.sandbox==='read-only'?'readOnly':'workspaceWrite',networkAccess:false}})
 if(method==='turn/start'){
  reply({turn:{id:turnId}})
  fs.appendFileSync(${JSON.stringify(plannerCalls)},'plan\\n')
  const c=JSON.parse(p.input[0].text.split('\\n').at(-1)),a=c.animations[0]
  if(a.name==='Idle'){
   if(!c.user.includes('topwear 오른쪽 부분'))assert(p.input[0].text.includes(c.preserveBlink?'Existing blink is explicitly locked':'The host supplies the exact periodic native blink'))
   const torso=c.anatomy.find(x=>x.role==='torso'||x.name==='topwear'),b=c.bones.find(x=>x.id===torso.bone)
   const output={ops:[{op:'setKeys',animation:a.id,bone:b.id,property:'scaleY',keys:[{time:0,value:b.scaleY,curve:'linear'},{time:3,value:b.scaleY*1.02,curve:'linear'},{time:6,value:b.scaleY,curve:'linear'}]}],summary:'body only',phases:[],ik:[],variants:[],swaps:[],drawOrder:[],eyes:[],puppet:[]}
   if(c.user.includes('topwear 오른쪽 부분')){
    const breath=c.softControls.puppetExpected.find(p=>p.motion==='breath'),sway=c.softControls.puppetExpected.find(p=>p.motion==='sway')
    assert.equal(breath.region,'right');assert.equal(sway.region,undefined);assert.equal(sway.parts.length,3);assert(c.partialMotionAllowed)
    const ctrl=(part,motion,region)=>({part,motion,region,strength:.65,cycles:1,phase:0})
    output.puppet=[ctrl(breath.parts[0],'breath','left'),...sway.parts.map(x=>ctrl(x,'sway','all')),ctrl(breath.parts[0],'sway','all')]
   }
   if(c.preserveBlink){
    const eye=c.anatomy.find(x=>x.name==='eyelash'),eb=c.bones.find(x=>x.id===eye.bone)
    output.ops.push({op:'setKeys',animation:a.id,bone:eb.id,property:'scaleY',keys:[{time:0,value:eb.scaleY*.5,curve:'linear'},{time:6,value:eb.scaleY,curve:'linear'}]})
    output.variants.push({slot:eye.slot,name:'unwanted_lash',description:'wrong generation'})
    output.swaps.push({slot:eye.slot,keys:[{time:0,attachment:null},{time:6,attachment:eye.attachments[0]}]})
   }
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify(output)}});event('turn/completed',{turn:{id:turnId,status:'completed'}});return
  }
  assert.equal(a.name,'React');assert.equal(a.duration,3)
  const brow=c.anatomy.find(x=>x.name==='eyebrow'),arm=c.anatomy.find(x=>x.name==='Left_arm')
  assert.equal(brow.textureName,'eyebrow-2x.png');assert.equal(arm.side,'left')
  const b=c.bones.find(x=>x.id===brow.bone),r=c.bones.find(x=>x.id===arm.bone)
  const keys=(times,values)=>times.map((time,i)=>({time,value:values[i],curve:'linear'}))
  const output={ops:[{op:'setKeys',animation:a.id,bone:b.id,property:'y',keys:keys([0,1.5,2.3,3],[b.y+3,b.y-3,b.y,b.y])},{op:'setKeys',animation:a.id,bone:r.id,property:'rotation',keys:keys([0,1.5,2.3,3],[r.rotation+15,r.rotation+15,r.rotation,r.rotation])}],summary:'3s reaction',phases:[{time:0,label:'start'},{time:1.5,label:'down'},{time:2.3,label:'return'}],ik:[],variants:[],swaps:[],drawOrder:[],eyes:[],puppet:[]}
  event('item/completed',{item:{type:'agentMessage',text:JSON.stringify(output)}});event('turn/completed',{turn:{id:turnId,status:'completed'}})
 }
 if(method==='thread/archive')reply({})
 })
}
`)
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/(KEY|TOKEN|SECRET|PASSWORD|^PATH$)/i.test(k)))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...env,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:home},stdio:['ignore','pipe','inherit']})
try{
 let output='';server.stdout.on('data',c=>output+=String(c))
 let ready=false
 for(const until=Date.now()+20_000;Date.now()<until&&server.exitCode===null;){
  try{if((await fetch(origin,{signal:AbortSignal.timeout(1000)})).ok){ready=true;break}}catch{}
  await new Promise(r=>setTimeout(r,150))
 }
 assert(ready,output||'server unavailable')
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox']:[]})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(15000)
  const caps={text:'ready',imageInput:'ready',structuredOutput:'ready',nativeImageGenerate:'unavailable',referenceImageEdit:'unavailable',cancellation:'ready',modelCatalog:'ready',effortOptions:'ready'}
  await page.route(origin+'/detect',r=>r.fulfill({json:{providers:['claude','codex'].map(id=>({id,found:true,ready:true,authentication:'authenticated',status:'fixture',models:[{model:id+'-fixture',isDefault:true,defaultReasoningEffort:'standard',supportedReasoningEfforts:[{reasoningEffort:'standard'}]}],capabilities:caps})),imageProviders:[{id:'manual',ready:true,status:'fixture',resolutions:[],capabilities:{generate:'unavailable',referenceImageEdit:'unavailable',transparentOutput:'unknown'}},{id:'codex',ready:true,status:'fixture',resolutions:[],capabilities:{generate:'ready',referenceImageEdit:'ready',transparentOutput:'ready'}}],ready:true,subscription:false,status:'fixture',diagnostic:'',feature:false,skill:false}}))
  await page.goto(origin)
  await page.locator('header button.project').click()
  await page.locator('input[type=file][accept=".wallpaperdive"]').setInputFiles(file)
  await page.locator('header button.project').getByText('STR facial fixture',{exact:true}).waitFor()
  if(await page.locator('.modal').isVisible())await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
  await page.getByLabel('대화 제공자').selectOption('claude')
  const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const call=async(route:string,body:unknown={})=>{const res=await page.request.post(origin+'/'+route,{headers:auth,data:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(route+': '+result.error);return result}
  const id=(await call('list')).projects.find((p:any)=>p.title==='STR facial fixture').id
  const read=async()=>{const p=(await call('open',{id})).project;return p.layers.find((l:any)=>l.boneRig)}
  const original=await read(),rig=original.boneRig,d=validateRigDocument(rig.document,rig.assetIds),clip=d.animations.find(a=>a.name==='Idle')!
  // Interaction tracking UI, actual renderer gaze readiness, persisted settings.
  await page.getByRole('button',{name:'상호작용',exact:true}).first().click()
  const tracking=page.getByRole('region',{name:'마우스 추적'})
  await tracking.getByRole('checkbox',{name:'카메라 추적',exact:true}).check()
  await tracking.getByRole('spinbutton',{name:'좌우 이동 범위'}).fill('8')
  await tracking.getByRole('spinbutton',{name:'상하 이동 범위'}).fill('6')
  await tracking.getByRole('spinbutton',{name:'카메라 부드러움'}).fill('15')
  await tracking.getByRole('checkbox',{name:'커서 시선 눈동자 추적'}).check()
  await page.locator('canvas[data-agent-scene]').hover({position:{x:100,y:100}})
  await tracking.getByText('확인된 눈 2개 · 추적 가능').waitFor()
  let tracked:any
  for(let i=0;i<60;i++){tracked=(await call('open',{id})).project;if(tracked.effects.cameraTracking?.x===.08&&tracked.layers.find((l:any)=>l.boneRig)?.gaze?.enabled)break;await page.waitForTimeout(100)}
  assert.deepEqual(tracked.effects.cameraTracking,{enabled:true,x:.08,y:.06,smoothness:.15})
  assert.deepEqual(tracked.layers.find((l:any)=>l.boneRig).boneRig.document,rig.document)
  const exported=await call('export',tracked),sceneText=readFileSync(join(exported.dir,'scene.js'),'utf8')
  const exportedScene=JSON.parse(sceneText.slice('window.scene='.length,-1))
  assert.deepEqual(exportedScene.effects.cameraTracking,tracked.effects.cameraTracking)
  assert.deepEqual(exportedScene.layers.find((l:any)=>l.boneRig).gaze,tracked.layers.find((l:any)=>l.boneRig).gaze)

  await tracking.getByRole('checkbox',{name:'카메라 추적',exact:true}).uncheck()
  await tracking.getByRole('checkbox',{name:'커서 시선 눈동자 추적'}).uncheck()
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
  const next=structuredClone(d),edited=next.animations.find(a=>a.id===clip.id)!
  // A known-valid native motion response, no simulated eye/puppet runtime.
  const bone=next.skeleton.bones.find(b=>b.parent!==null)!
  edited.timelines=[...edited.timelines.filter(t=>!(t.target==='bone'&&t.id===bone.id&&t.property==='rotation')),{target:'bone',id:bone.id,property:'rotation',keys:[{time:0,value:0,curve:'linear'},{time:clip.duration/2,value:3,curve:'linear'},{time:clip.duration,value:0,curve:'linear'}]}]
  validateRigDocument(next,rig.assetIds)
  let target=clip.id
  const requests:any[]=[],brief='Idle에서 양쪽 눈을 천천히 감았다 뜨고 얼굴을 살짝 국소 변형'
  const png=Object.values(fixture.files)[0]
  await page.route(origin+'/dive/agent-plan',r=>r.fulfill({json:{model:'claude-fixture',plan:{goal:brief,answer:'fixture plan',steps:[{op:'edit_motion',label:'기존 모션 수정',layer:original.id,clip:target,brief}]}}}))
  await page.route(origin+'/dive/rig-edit',r=>{requests.push(r.request().postDataJSON());return r.fulfill({json:{document:next,assetIds:rig.assetIds,original:png,preview:png,time:1,beforeSheet:png,afterSheet:png,qa:{warnings:[],intent:{blocking:[]}}}})})
  const agent=page.getByRole('complementary',{name:'Dive 플로팅 채팅'})
  await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click()
  await agent.getByLabel('Dive 비전 계획 및 SAM 수정 이미지 전송').uncheck()
  const gate=agent.locator('.dive-agent-confirm'),approve=gate.getByRole('button',{name:'승인 · 진행'}),reject=gate.getByRole('button',{name:'거절',exact:true})
  const send=async()=>{await agent.getByLabel('Dive 요청',{exact:true}).fill(brief);await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()}
  await send();await gate.getByText(/기존 Idle 애니메이션 수정 요청/).waitFor()
  assert((await gate.innerText()).includes(original.name));assert((await gate.innerText()).includes(brief));assert.equal(requests.length,0)
  await reject.click();await gate.waitFor({state:'hidden'});assert.deepEqual((await read()).boneRig.document,rig.document)
  await agent.getByText(/사용자가 작업 또는 승인을 거절했습니다/).first().waitFor()
  await send();await approve.waitFor();await approve.click()
  await gate.getByAltText('수정 포즈').waitFor()
  assert.equal(requests.length,1);assert.deepEqual([requests[0].layer,requests[0].animation,requests[0].prompt,requests[0].provider,requests[0].confirmed,requests[0].visual,requests[0].hybrid],[original.id,clip.id,brief,'claude',true,false,undefined])
  assert.deepEqual((await read()).boneRig.document,rig.document)
  await reject.click();await gate.waitFor({state:'hidden'});assert.deepEqual((await read()).boneRig.document,rig.document)
  await agent.getByRole('button',{name:'Dive 요청 보내기'}).waitFor()
  await send();await approve.waitFor();await approve.click();await gate.getByAltText('수정 포즈').waitFor()
  await approve.click();await gate.waitFor({state:'hidden'})
  await page.waitForFunction(()=>document.body.textContent?.includes('저장됨'))
  for(let i=0;i<30;i++){if(JSON.stringify((await read()).boneRig.document)===JSON.stringify(next))break;await page.waitForTimeout(100)}
  assert.deepEqual((await read()).boneRig.document,next)
  assert.deepEqual(next.animations.filter(a=>a.id!==clip.id),d.animations.filter(a=>a.id!==clip.id))
  target='missing_clip';await send();await agent.getByText(/요청한 기존 애니메이션 ID를 찾을 수 없습니다/).first().waitFor()
  assert.equal(requests.length,2);assert.deepEqual((await read()).boneRig.document,next);assert.deepEqual(errors,[])
  // Real /dive/agent-plan AND /dive/rig-edit, not intercepted proposals.
  await page.unroute(origin+'/dive/agent-plan');await page.unroute(origin+'/dive/rig-edit')
  let generic=0;await page.route(origin+'/generate',r=>{generic++;return r.abort()})
  const actualRequests:any[]=[];await page.route(origin+'/dive/rig-edit',r=>{actualRequests.push(r.request().postDataJSON());return r.continue()})
  const phrase='Idle을 유지하며 3초마다 눈 깜빡이기'
  // Select a mock-ready image provider to prove an existing texture is reused
  // even when hybrid is allowed. Actual provider subprocess is not installed.
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
  const imageSelect=page.getByLabel('이미지 제공자',{exact:true})
  await imageSelect.selectOption('codex')
  await agent.getByLabel('모션 ImageGen 혼합').check()
  await agent.getByLabel('Dive 요청',{exact:true}).fill(phrase);await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await gate.getByText(/기존 Idle 애니메이션 수정 요청/).waitFor()
  assert.equal(generic,0);assert.equal(actualRequests.length,0)
  await approve.click();await gate.getByAltText('수정 포즈').waitFor()
  assert.equal(actualRequests.length,1);assert.equal(actualRequests[0].hybrid.provider,'codex');assert.equal(actualRequests[0].prompt,phrase)
  assert.deepEqual((await read()).boneRig.document,next)
  await approve.click();await gate.waitFor({state:'hidden'})
  let actual=next
  for(let i=0;i<60;i++){actual=validateRigDocument((await read()).boneRig.document,rig.assetIds);if(actual.skeleton.slots.some(s=>s.id.startsWith('wd_eye_mask_')))break;await page.waitForTimeout(100)}
  assert(actual.skeleton.slots.some(s=>s.id.startsWith('wd_eye_mask_')));assert.deepEqual(actual.images,next.images)
  assert.deepEqual(actual.animations.filter(a=>a.id!==clip.id),next.animations.filter(a=>a.id!==clip.id))
  const inst=new OpenBoneInstance(actual);const anim=actual.animations.find(a=>a.id===clip.id)!
  try{for(const time of [0,1.5,2,4.5,5.9]){seekAnimation(inst.skeleton,anim,time);const isClosed=time===1.5||time===4.5;assert.equal(inst.skeleton.slotById_(lashSlot)!.attachmentName==='closed_lash',isClosed)}}finally{inst.dispose()}
  assert.equal(generic,0);assert.deepEqual(errors,[])
  // Same real routes for a combined Idle: exact schedule, independent native
  // sways + breathing, explicit incomplete contact/gravity warnings.
  const compound=`6초짜리 Idle 루프를 만들어줘.
 - 몸 전체가 같이 딸려 움직이지 않고, 자연스럽게 수행
 - 퍼펫 메쉬 제어로 뒷머리 부분은 흔들리면서도 중력방향 유지
 - 3초마다 눈을 깜빡여줘.
 Idle:
 - 앞머리와 옆머리, 뒷 머리카락 끝이 부드럽게 바람에 살랑임
 - 흉곽이 눈에 띄게 팽창·수축하며 호흡(심호흡하며 가슴이 오르내리는 것 표현, 메쉬와 리깅 둘 다 사용해도 좋음)
 - 발 끝점만 고정되고, 나머지 몸은 살아있는 것 처럼 다른 간격과 방향으로 생생하게 움직인다`
  await agent.getByLabel('Dive 요청',{exact:true}).fill(compound);await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await gate.getByText(/기존 Idle 애니메이션 수정 요청/).waitFor()
  const compoundReply=page.waitForResponse(r=>r.url().endsWith('/dive/rig-edit')&&r.request().method()==='POST')
  await approve.click();const compoundResponse=await compoundReply,compoundBody=await compoundResponse.json();assert.equal(compoundResponse.status(),200,JSON.stringify(compoundBody.error))
  assert.equal(compoundBody.plannerMode,'local-compound')
  assert.equal(compoundBody.qa.soft.puppet.parts.length,4)
  assert.equal(compoundBody.qa.soft.eye.blocking.length,0)
  assert.equal(compoundBody.qa.intent.blocking.length,0)
  assert(compoundBody.qa.warnings.some((w:string)=>w.includes('접지')))
  assert.equal(compoundBody.assets.length,0)
  await gate.getByAltText('수정 포즈').waitFor()
  await approve.click();await gate.waitFor({state:'hidden'})
  for(let i=0;i<60;i++){const check=validateRigDocument((await read()).boneRig.document,rig.assetIds);if(JSON.stringify(check)===JSON.stringify(compoundBody.document)){actual=check;break}await page.waitForTimeout(100)}
  assert.deepEqual(actual,compoundBody.document)
  assert.equal(generic,0)
  assert(!existsSync(plannerCalls))
  // Reproduce user follow-up after the successful native blink was saved.
  const keep=compound.replace('3초마다 눈을 깜빡여줘.','눈 깜빡임 현재대로 유지').replace('발 끝점만 고정되고, ','')
  const eyeSlots=new Set(rig.parts.flatMap((p:any,i:number)=>p.role==='eye'?['slot_part_'+i]:[]))
  const eyeTracks=(doc:any)=>doc.animations.find((a:any)=>a.id===clip.id).timelines.filter((t:any)=>eyeSlots.has(t.id)||t.id.startsWith('wd_eye_mask_'))
  const existingEye=eyeTracks(actual);assert(existingEye.length>3)
  await agent.getByLabel('Dive 요청',{exact:true}).fill(keep);await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await gate.getByText(/기존 Idle 애니메이션 수정 요청/).waitFor()
  const keepReply=page.waitForResponse(r=>r.url().endsWith('/dive/rig-edit')&&r.request().method()==='POST')
  await approve.click();const keepResponse=await keepReply,keepBody=await keepResponse.json();assert.equal(keepResponse.status(),200,JSON.stringify(keepBody.error))
  assert.equal(keepBody.plannerMode,'local-compound')
  assert.equal(keepBody.qa.soft.puppet.parts.length,4)
  assert.equal(keepBody.qa.soft.eye,undefined)
  assert.deepEqual(keepBody.proposal.eyes,[]);assert.deepEqual(keepBody.proposal.variants,[])
  assert.deepEqual(eyeTracks(keepBody.document),existingEye)
  assert(keepBody.qa.warnings.some((w:string)=>w.includes('기존 눈 깜빡임 키')))
  assert.equal(keepBody.assets.length,0)
  await gate.getByAltText('수정 포즈').waitFor();await approve.click();await gate.waitFor({state:'hidden'})
  for(let i=0;i<60;i++){const check=validateRigDocument((await read()).boneRig.document,rig.assetIds);if(JSON.stringify(check)===JSON.stringify(keepBody.document)){actual=check;break}await page.waitForTimeout(100)}
  assert.deepEqual(eyeTracks(actual),existingEye);assert(!existsSync(plannerCalls))
  // The user's simple game-idle request uses verified native controls and
  // leaves the already saved eye motion unchanged, with no planner call.
  const game='기존 눈 깜빡임은 그대로 유지하고, 자연스러운 게임 캐릭터의 Idle 모션을 만들어줘. 머리카락은 살랑이고 가슴은 호흡하며, 몸 전체가 한꺼번에 흔들리지 않게 해줘.'
  await agent.getByLabel('Dive 요청',{exact:true}).fill(game);await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await gate.getByText(/기존 Idle 애니메이션 수정 요청/).waitFor()
  const gameReply=page.waitForResponse(r=>r.url().endsWith('/dive/rig-edit')&&r.request().method()==='POST')
  await approve.click();const gameResponse=await gameReply,gameBody=await gameResponse.json();assert.equal(gameResponse.status(),200,JSON.stringify(gameBody.error))
  assert.equal(gameBody.plannerMode,'local-game-idle')
  assert.deepEqual(eyeTracks(gameBody.document),existingEye)
  assert.equal(gameBody.qa.soft.puppet.parts.length,4)
  await gate.getByAltText('수정 포즈').waitFor();await approve.click();await gate.waitFor({state:'hidden'})
  for(let i=0;i<60;i++){const check=validateRigDocument((await read()).boneRig.document,rig.assetIds);if(JSON.stringify(check)===JSON.stringify(gameBody.document)){actual=check;break}await page.waitForTimeout(100)}
  assert.deepEqual(actual,gameBody.document);assert(!existsSync(plannerCalls))
  // Non-template mixed brief still uses provider for the remaining motion;
  // an omitted eyes array must not discard the explicit interval.
  const mixed='Idle 호흡을 부드럽게 해줘.\n3초마다 눈을 깜빡여줘.'
  assert((await call("detect")).providers.some((p:any)=>p.id==="codex"&&p.ready))
  const savedProject=(await call('open',{id})).project
  const mixedResult=await call('dive/rig-edit',{id:savedProject.id,revision:savedProject.revision,layer:original.id,provider:'codex',model:'codex-fixture',effort:'standard',animation:clip.id,prompt:mixed,confirmed:true,continuousEyes:true,puppetControls:true})
  assert.equal(mixedResult.plannerMode,'provider',JSON.stringify({keys:Object.keys(mixedResult),error:mixedResult.error,proposal:mixedResult.proposal}))
  const starts=mixedResult.proposal.eyes[0].keys.filter((k:any,i:number,a:any[])=>k.openness===0&&a[i-1]?.openness>0)
  assert.equal(starts.length,2);assert(Math.abs(starts[1].time-starts[0].time-3)<1e-6)
  assert.equal(mixedResult.proposal.ops.length,1)
  assert.equal(mixedResult.qa.soft.eye.blocking.length,0)
  assert.deepEqual((await read()).boneRig.document,actual)
  // Provider proposes unwanted eye bone/swap/variant despite preserve request.
  // Server removes those changes before rendering or generating any asset.
  const keepGeneric=await call('dive/rig-edit',{id:savedProject.id,revision:savedProject.revision,layer:original.id,provider:'codex',model:'codex-fixture',effort:'standard',animation:clip.id,prompt:'Idle 호흡을 부드럽게 해줘.\n눈 깜빡임 현재대로 유지',confirmed:true,continuousEyes:true,puppetControls:true})
  assert.equal(keepGeneric.plannerMode,'provider',keepGeneric.error)
  assert.equal(keepGeneric.proposal.ops.length,1)
  assert.deepEqual(keepGeneric.proposal.variants,[]);assert.deepEqual(keepGeneric.proposal.swaps,[])
  assert.equal(keepGeneric.assets.length,0)
  assert.deepEqual(eyeTracks(keepGeneric.document),existingEye)
  assert(keepGeneric.qa.warnings.some((w:string)=>w.includes('눈/그리기 순서 변경을 제외')))
  assert.deepEqual((await read()).boneRig.document,actual)
  const localArea='현재 Idle 루프 수정 :\n- 유효하지 않은 경우 무시하고 나머지만 수행\nIdle:\n- 앞머리와 옆머리, 뒷 머리카락 끝이 부드럽게 바람에 살랑임\n- 흉곽(topwear 오른쪽 부분)이 눈에 띄게 많이 팽창·수축하며 호흡(심호흡하며 가슴이 오르내리는 것 표현, 메쉬와 리깅 둘 다 사용해도 좋음)\n- 나머지 몸은 살아있는 것 처럼 다른 간격과 방향으로 생생하게 움직인다'
  const regionResult=await call('dive/rig-edit',{id:savedProject.id,revision:savedProject.revision,layer:original.id,provider:'codex',model:'codex-fixture',effort:'standard',animation:clip.id,prompt:localArea,confirmed:true,continuousEyes:true,puppetControls:true})
  assert.equal(regionResult.plannerMode,'provider',regionResult.error)
  assert.equal(regionResult.proposal.puppet.length,4)
  assert.equal(regionResult.proposal.puppet.find((v:any)=>v.motion==='breath').region,'right')
  assert.equal(regionResult.qa.soft.puppet.parts.length,4)
  assert(regionResult.qa.warnings.some((w:string)=>w.includes('영역으로 메쉬 제어')))
  assert.deepEqual(eyeTracks(regionResult.document),existingEye)
  // STR starts with disabled React. A 3-second edit plus whole-character click
  // must work with the actual server and approval, without replacing the clip.
  const react=actual.animations.find(a=>a.name==='React')!
  assert.equal(react.duration,.65)
  const detected=await call('detect');assert(detected.providers.some((p:any)=>p.id==='codex'&&p.ready),JSON.stringify(detected.providers))
  const requested='React 3초: 0초 eyebrow-2x 위, 화면 왼쪽 팔 반시계 15도. 1.5초 눈썹 아래, 2.3초 복귀'
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
  await page.getByLabel('대화 제공자').selectOption('codex')
  await agent.getByLabel('모션 ImageGen 혼합').uncheck()
  await page.route(origin+'/dive/agent-plan',r=>r.fulfill({json:{model:'codex-fixture',plan:{goal:requested,answer:'React 수정 후 클릭 연결',steps:[{op:'edit_motion',label:'React 3초 수정',layer:original.id,clip:react.id,duration:3,brief:requested},{op:'assign_click',label:'클릭 연결',layer:original.id,animation:react.id,part:'whole_character',name:'React 캐릭터 클릭',cooldown:.4}]}}}))
  await agent.getByLabel('Dive 요청',{exact:true}).fill(requested);await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await gate.getByText(/기존 React 애니메이션 수정 요청/).waitFor()
  assert((await gate.innerText()).includes('3초'));assert((await gate.innerText()).includes('0.65초'))
  const reply=page.waitForResponse(r=>r.url().endsWith('/dive/rig-edit')&&r.request().method()==='POST');await approve.click();const generated=await reply;assert.equal(generated.status(),200,JSON.stringify(await generated.json()));await gate.getByAltText('수정 포즈').waitFor()
  assert.equal(actualRequests.at(-1).duration,3)
  assert.deepEqual((await read()).boneRig.document,actual)
  await approve.click();await gate.waitFor({state:'hidden'})
  let finalLayer=await read()
  for(let i=0;i<60;i++){finalLayer=await read();if(finalLayer.rigClickRegions?.length)break;await page.waitForTimeout(100)}
  const finalDoc=validateRigDocument(finalLayer.boneRig.document,rig.assetIds),changedClip=finalDoc.animations.find(a=>a.id===react.id)!
  assert.equal(changedClip.duration,3)
  assert(changedClip.timelines.some(t=>t.property==='rotation'&&t.keys.some(k=>k.time===2.3)))
  assert(changedClip.timelines.some(t=>t.property==='y'&&t.keys.some(k=>k.time===1.5)))
  assert.deepEqual(finalDoc.animations.filter(a=>a.id!==react.id),actual.animations.filter(a=>a.id!==react.id))
  assert.equal(finalLayer.rigClickRegions[0].animation,react.id);assert.equal(finalLayer.rigClickRegions[0].area,'rect')
  assert.deepEqual(errors,[])
  // Reproduce the user's separate newly created Reaction clip in the normal
  // editor: exact timed Korean instructions should not invoke the planner.
  const callsBefore=readFileSync(plannerCalls,'utf8')
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()
  await page.getByLabel('새 애니메이션 이름').fill('Reaction')
  await page.getByLabel('새 애니메이션 길이').fill('3')
  await page.getByRole('button',{name:'+ 애니메이션 추가',exact:true}).click()
  const text='React 애니메이션 생성 :\n목표 시간 : 3초\n내용 :\n0초 : eyebrow-2x를 위로 올림, 왼쪽 팔을 반시계 방향으로 15도 회전\n1.5초 : eyebrow-2x를 아래로 내림\n2.3초 이후 : 복귀'
  await page.getByLabel('OpenBone 모션 요청').fill(text)
  const localReply=page.waitForResponse(r=>r.url().endsWith('/dive/rig-edit')&&r.request().method()==='POST')
  await page.getByRole('button',{name:'AI 뼈대·키프레임 제안',exact:true}).click()
  const localResponse=await localReply,localBody=await localResponse.json();assert.equal(localResponse.status(),200,JSON.stringify(localBody.error))
  assert.equal(readFileSync(plannerCalls,'utf8'),callsBefore)
  assert(localBody.proposal.summary.includes('로컬 명시 키프레임'))
  const localClip=localBody.document.animations.find((a:any)=>a.name==='Reaction')
  assert.equal(localClip.duration,3);assert(localClip.timelines.some((t:any)=>t.property==='rotation'&&t.keys.some((k:any)=>k.time===2.3)))
  assert(localBody.qa.warnings.some((w:string)=>w.includes('이동 거리 미지정')))
  await page.getByRole('button',{name:'모션 수정 승인',exact:true}).click()
  await page.getByText('저장됨',{exact:true}).waitFor()
  const savedLocal=await read();assert.equal(savedLocal.boneRig.document.animations.find((a:any)=>a.name==='Reaction').duration,3)
  assert(savedLocal.boneRig.document.animations.find((a:any)=>a.name==='Reaction').timelines.length>0)
  assert.deepEqual(errors,[])
  console.log('Dive Chat motion browser: exact clip and layer, explicit Claude proposal, both approval/rejection gates, no implicit ImageGen, stale ID rejected, persisted only approved clip; real periodic EyeOpen route, 3s interval and saved closed-lash reuse with hybrid enabled; combined hair/breath/eyes local proposal and mixed-provider omitted-eye recovery; existing blink preservation through a real second local compound request and provider conflict filtering; no-CLI natural game Idle; topwear-right and all hair roles with invalid mesh filtering; actual Codex fixture React 0.65 → 3 seconds, exact brow and arm keys, approved whole-character click binding; direct editor timed Korean keys without a CLI planning call.')
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
