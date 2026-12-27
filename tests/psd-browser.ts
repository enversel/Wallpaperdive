import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import sharp from 'sharp'
import {readPsd} from 'ag-psd'
import {installCli} from './fakeCodex'
const dir=mkdtempSync(join(tmpdir(),'Dive PSD ')),port=process.env.WD_PSD_TEST_PORT||'47869',origin='http://127.0.0.1:'+port
const agentMode=process.argv.includes('--agent')
const source=join(dir,'source.png')
writeFileSync(source,await sharp(Buffer.from('<svg width="100" height="100"><rect x="30" y="20" width="40" height="60" fill="#975544"/><rect x="15" y="42" width="70" height="16" fill="#abcdef"/></svg>')).png().toBuffer())
const repair=await sharp({create:{width:1536,height:1024,channels:4,background:'#975544ff'}}).png().toBuffer()
const plan={parts:[{id:'body',name:'Body',role:'torso',side:'center',zOrder:1,points:[[.3,.2],[.7,.2],[.7,.8],[.3,.8]],holes:[],samPoints:[]},{id:'arm',name:'Arm',role:'forearm',side:'left',zOrder:2,points:[[.15,.42],[.85,.42],[.85,.58],[.15,.58]],holes:[],samPoints:[]}]}
const order={parts:[{id:'body',parentId:null,pivot:[.5,.4],joint:null,zOrder:1,occludedBy:['arm'],repairPoints:[[.3,.42],[.7,.42],[.7,.58],[.3,.58]],repairHoles:[]},{id:'arm',parentId:'body',pivot:[.5,.5],joint:null,zOrder:2,occludedBy:[],repairPoints:null,repairHoles:[]}]}
installCli(dir, `const args=process.argv.slice(2),fs=require('node:fs'),assert=require('node:assert'),send=x=>console.log(JSON.stringify(x))
if(args[0]==='--version')console.log('codex-cli 0.180.0')
else if(args.includes('--help'))console.log('--ignore-user-config --json --ephemeral --image --sandbox --skip-git-repo-check')
else if(args[0]==='login')console.error('Logged in using ChatGPT')
else if(args[0]==='app-server'){
 const threadId='223f23f1-970a-4c1f-af0f-827f021289ad',turnId='turn-psd'
 require('readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id,method,params:p}=JSON.parse(line),reply=result=>send({id,result}), event=(method,x)=>send({method,params:{threadId,turnId,...x}})
 if(method==='initialize')reply({})
 if(method==='model/list')reply({data:[{model:'test-model',isDefault:true,defaultReasoningEffort:'ultra',supportedReasoningEfforts:[{reasoningEffort:'ultra'}]}]})
 if(method==='skills/list')reply({data:[{skills:[{name:'imagegen',enabled:true}]}]})
 if(method==='experimentalFeature/list')reply({data:[{name:'image_generation',enabled:true}]})
 if(method==='account/read')reply({account:{type:'chatgpt'}})
 if(method==='thread/start')reply({thread:{id:threadId},modelProvider:'openai',model:p.model,approvalPolicy:p.approvalPolicy,cwd:p.cwd,sandbox:{type:p.sandbox==='read-only'?'readOnly':'workspaceWrite',networkAccess:false}})
 if(method==='turn/start'){
  reply({turn:{id:turnId}})
  const text=p.input[0].text
  if(text.includes('LAYERD FRONT-TO-BACK')){
   assert(p.input.length>=4&&p.input.length<=5)
   assert(text.includes('remaining original-coordinate canvas'))
   fs.appendFileSync(require('node:path').join(${JSON.stringify(dir)},'peel-requests.log'),'one\\n')
   const item={id:'image',type:'imageGeneration',status:'completed',result:'${repair.toString('base64')}'}
   event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item})
  }else{
   const answer=text.includes('in-app production planner')?{goal:'LayerD PSD 제작',answer:'앞에서 뒤로 복원',steps:[{op:'rig_character',label:'Codex PSD 제작',layer:'selected',brief:'앞에서 뒤로 복원',method:'layerd'}]}:text.includes('second-stage occlusion')?${JSON.stringify(order)}:${JSON.stringify(plan)}
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify(answer)}})
  }
  event('turn/completed',{turn:{id:turnId,status:'completed'}})
 }
 })}`)
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects'),WALLPAPERDIVE_LOG:'normal'},stdio:['ignore','pipe','inherit']})
try{
 let log='';server.stdout.on('data',v=>log+=String(v));const deadline=Date.now()+20000
 while(!log.includes('Wallpaperdive '+origin)&&Date.now()<deadline){if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))}
 assert(log.includes('Wallpaperdive '+origin))
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)})
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[]
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(15000)
 await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
 await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
 await page.getByLabel('에셋 분류').selectOption('캐릭터')
 await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="이미지 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='codex'&&!(x as HTMLOptionElement).disabled))
 if(agentMode){
  await page.getByLabel('대화 제공자').selectOption('codex')
  const agent=page.getByRole('complementary',{name:'Dive 플로팅 채팅'}),status=agent.getByRole('status')
  await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click()
  await agent.getByLabel('Dive 요청',{exact:true}).fill('Codex로 앞에서 뒤로 PSD 레이어 제작 및 리깅');await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'}),target=(id:string)=>dialog.locator('[data-agent-target="'+id+'"]')
  const gate=async(id:string,description:RegExp)=>{await status.getByText(description).waitFor().catch(async e=>{console.error(await agent.innerText());console.error(await page.locator('body').innerText());throw e});await target(id).click()}
  await gate('rig-analyze',/보이는 원본 파트 분절 분석 승인/)
  await gate('rig-split',/원본 위치 고정 분절 검수 승인/)
  await gate('anchor-order',/고정 분절 기준 가림/);await gate('anchor-apply',/가림 순서와 숨은 영역/)
  await dialog.getByText(/앞에서 뒤로 저장 1\/2개/).waitFor()
  await target('anchor-repair-start').click();await target('anchor-repair-approve').waitFor();await target('anchor-repair-approve').click()
  await gate('anchor-finish',/필요한 숨은 영역/)
  await gate('rig-build',/합성 결과 검수/);await gate('rig-approve',/리깅 프리뷰 검토/)
  await status.getByText(/계획 실행 완료/).waitFor()
  assert.deepEqual(errors,[])
  console.log('PSD agent: complete approved Codex LayerD flow through internal PSD roundtrip and character creation')
 }else{
 await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'}),target=(id:string)=>dialog.locator('[data-agent-target="'+id+'"]')
 await target('psd-import').waitFor();await target('psd-create').click()
 await dialog.getByRole('button',{name:/^SAM · 미설치/}).waitFor()
 assert(await dialog.getByRole('button',{name:/^SAM · 미설치/}).isDisabled())
 assert(await dialog.getByRole('button',{name:/^See-through · 미설치/}).isDisabled())
 await target('layerd-start').click()
 await target('rig-analyze').click();await dialog.getByText(/codex 비전 제안/).waitFor()
 await target('rig-split').click();await dialog.getByText(/앞에서 뒤로 저장/).waitFor()
 await target('anchor-order').click();await target('anchor-apply').waitFor();await target('anchor-apply').click()
 await dialog.getByText(/앞에서 뒤로 저장 1\/2개/).waitFor()
 assert(await target('psd-export').isDisabled())
 await target('anchor-repair-start').click();await target('anchor-repair-approve').waitFor()
 await target('anchor-repair-approve').click();await dialog.getByText(/앞에서 뒤로 저장 2\/2개/).waitFor().catch(async e=>{console.error(await dialog.innerText());throw e})
 await target('anchor-finish').click()
 const downloadEvent=page.waitForEvent('download');await target('psd-export').click()
 const download=await downloadEvent,psdPath=join(dir,'output.psd');await download.saveAs(psdPath)
 const psd=readPsd(readFileSync(psdPath),{useRawData:true,skipCompositeImageData:true,skipThumbnail:true})
 assert.deepEqual(psd.children?.map(l=>l.name),['[WD:body] Body','[WD:arm] Arm'])
 assert.equal(readFileSync(join(dir,'peel-requests.log'),'utf8').trim(),'one')
 await dialog.waitFor({state:'hidden'})
 await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
 await dialog.locator('input[type=file][accept*=".psd"]').setInputFiles(psdPath)
 await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
 await target('rig-build').click();await target('rig-approve').waitFor();await target('rig-approve').click()
 await dialog.waitFor({state:'hidden'})
 await page.getByText('OpenBone 2D 리깅',{exact:true}).waitFor()
 assert.deepEqual(errors,[])
 console.log('PSD browser: optional engines, Codex front-to-back approval and real PSD download, reattach, static character rig')
 }
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
