// Real editor/storage regression; deterministic provider and rig-edit proposal
// responses isolate Dive Chat's approval, target and persistence adapter.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {mkdtempSync,mkdirSync,rmSync,existsSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {facialBrowserFixture} from './facial-browser-fixture'
import {validateRigDocument} from '../packages/openbone-contract'
const dir=mkdtempSync(join(tmpdir(),'Dive motion fixture ')),port=process.env.WD_DIVE_MOTION_PORT||'47897',origin='http://127.0.0.1:'+port,home=join(dir,'data')
mkdirSync(home)
const fixture=await facialBrowserFixture(),file=join(dir,'fixture.wallpaperdive')
writeFileSync(file,JSON.stringify(fixture))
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
  await page.route(origin+'/detect',r=>r.fulfill({json:{providers:['claude','codex'].map(id=>({id,found:true,ready:true,authentication:'authenticated',status:'fixture',models:[{model:id+'-fixture',isDefault:true,defaultReasoningEffort:'standard',supportedReasoningEfforts:[{reasoningEffort:'standard'}]}],capabilities:caps})),imageProviders:[{id:'manual',ready:true,status:'fixture',resolutions:[],capabilities:{generate:'unavailable',referenceImageEdit:'unavailable',transparentOutput:'unknown'}}],ready:true,subscription:false,status:'fixture',diagnostic:'',feature:false,skill:false}}))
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
  console.log('Dive Chat motion browser: exact clip and layer, explicit Claude proposal, both approval/rejection gates, no implicit ImageGen, stale ID rejected, persisted only approved clip.')
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
