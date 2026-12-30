import '../apps/server/psd.ts'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import sharp from 'sharp'
import {readPsd,getLayerImageData} from 'ag-psd'
import {installCli} from './fakeCodex'
const dir=mkdtempSync(join(tmpdir(),'DDAY ')),port=process.env.WD_DDAY_TEST_PORT||'47870',origin='http://127.0.0.1:'+port
const source=join(dir,'source.png'),quality=process.argv.includes('--quality')
const png=(shapes:string)=>sharp(Buffer.from('<svg width="100" height="100">'+shapes+'</svg>')).png().toBuffer()
const face='<rect x="30" y="20" width="40" height="60" fill="#975544"/>',hair='<rect x="25" y="20" width="50" height="20" fill="#abcdef"/>'
const collar='<rect x="18" y="55" width="10" height="10" fill="#00aa55"/>'
writeFileSync(source,await png(face+hair+(quality?collar:'')))
async function frame(data:Buffer,b:{x:number;y:number;width:number;height:number}){
 const ratio=944/Math.max(b.width,b.height),w=Math.round(b.width*ratio),h=Math.round(b.height*ratio),left=Math.floor((1024-w)/2),top=Math.floor((1024-h)/2)
 const resized=await sharp(data).extract({left:b.x,top:b.y,width:b.width,height:b.height}).resize(w,h,{fit:'fill',kernel:'nearest'}).png().toBuffer()
 return sharp(resized).extend({left,right:1024-w-left,top,bottom:1024-h-top-h+h,background:'#00000000'}).png().toBuffer()
}
const plan={parts:[{id:'hair',name:'Bangs',role:'front_hair',side:'center',region:[.25,.2,.75,.4],...(quality?{revealTarget:{name:'Face',region:[.29,.19,.71,.81]}}:{})},{id:'face',name:'Face',role:'face',side:'center',region:[.3,.2,.7,.8]}]}
const cut=await frame(await png(hair),{x:0,y:0,width:100,height:68})
const cleanFace=face.replace('#975544','#ffc0a0')
const restored=await frame(await png(quality?cleanFace+collar.replace('#00aa55','#ff00ff')+'<rect x="5" y="55" width="5" height="5" fill="#ff00ff"/>':face),{x:0,y:0,width:100,height:quality?100:68})
const semantic=await frame(await png(cleanFace),{x:0,y:0,width:100,height:100})
installCli(dir, `const args=process.argv.slice(2),fs=require('node:fs'),assert=require('node:assert'),send=x=>console.log(JSON.stringify(x))
if(args[0]==='--version')console.log('codex-cli 0.180.0')
else if(args.includes('--help'))console.log('--ignore-user-config --json --ephemeral --image --sandbox --skip-git-repo-check')
else if(args[0]==='login')console.error('Logged in using ChatGPT')
else if(args[0]==='app-server'){
 const threadId='223f23f1-970a-4c1f-af0f-827f021289ad',turnId='turn-dday'
 require('readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id,method,params:p}=JSON.parse(line),reply=result=>send({id,result}),event=(method,x)=>send({method,params:{threadId,turnId,...x}})
 if(method==='initialize')reply({})
 if(method==='model/list')reply({data:[{model:'test-model',isDefault:true,defaultReasoningEffort:'ultra',supportedReasoningEfforts:[{reasoningEffort:'ultra'}]}]})
 if(method==='skills/list')reply({data:[{skills:[{name:'imagegen',enabled:true}]}]})
 if(method==='experimentalFeature/list')reply({data:[{name:'image_generation',enabled:true}]})
 if(method==='account/read')reply({account:{type:'chatgpt'}})
 if(method==='thread/start')reply({thread:{id:threadId},modelProvider:'openai',model:p.model,approvalPolicy:p.approvalPolicy,cwd:p.cwd,sandbox:{type:p.sandbox==='read-only'?'readOnly':'workspaceWrite',networkAccess:false}})
 if(method==='turn/start'){
  reply({turn:{id:turnId}})
  const text=p.input[0].text
  if(text.startsWith('You are a motion director')){
   const ctx=JSON.parse(text.slice(text.lastIndexOf('\\n')+1)),part=ctx.anatomy.find(v=>v.role==='front_hair'),a=ctx.animations[0],schema=p.outputSchema,op=schema.properties.ops.items
   assert.equal(p.input.length,1);assert.equal(ctx.animations.length,1);assert.equal(a.name,'Idle')
   assert(part&&part.bone&&part.tipBones.length===1);assert.equal(schema.additionalProperties,false);assert.equal(op.additionalProperties,false)
   assert.deepEqual(op.properties.op.enum,['setKeys']);assert.deepEqual(op.properties.animation.enum,[a.id]);assert(op.properties.bone.enum.includes(part.tipBones[0]))
   assert.equal(op.properties.keys.items.properties.time.maximum,a.duration);assert(op.properties.keys.items.properties.curve.enum.includes('easeInOut'));assert(!JSON.stringify(schema).includes('prefixItems'))
   const answer=ctx.user.includes('형식 오류 시험')?'No valid JSON motion proposal was returned.':JSON.stringify({ops:[part.bone,...part.tipBones].map((id,i)=>{const b=ctx.bones.find(v=>v.id===id);return {op:'setKeys',bone:id,animation:a.id,property:'rotation',keys:[{time:0,value:b.rotation,curve:'easeInOut'},{time:a.duration*(i?.35:.25),value:b.rotation+5+i*4,curve:'easeInOut'},{time:a.duration*.75,value:b.rotation-5-i*4,curve:'easeInOut'},{time:a.duration,value:b.rotation,curve:'easeInOut'}]}})})
   event('item/completed',{item:{type:'agentMessage',text:answer}})
  }else if(text.includes('DDAY SEMANTIC OWNERSHIP')){
   fs.appendFileSync(require('node:path').join(${JSON.stringify(dir)},'requests.log'),'semantic\\n')
   const item={id:'semantic-image',type:'imageGeneration',status:'completed',result:'${semantic.toString('base64')}'}
   event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item})
  }else if(text.includes('DDAY CUTOUT')||text.includes('DDAY REVEAL')){
   const fill=text.includes('DDAY REVEAL')
   assert(text.includes('ACTUAL REMAINING ART'))
   assert(p.input.length===(fill?5:3))
   fs.appendFileSync(require('node:path').join(${JSON.stringify(dir)},'requests.log'),(fill?'fill':'cut')+'\\n')
   const item={id:'image',type:'imageGeneration',status:'completed',result:fill?'${restored.toString('base64')}':'${cut.toString('base64')}'}
   event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item})
  }else{
   const answer=text.includes('in-app production planner')?(text.includes('앞머리가 바람에')||text.includes('형식 오류 시험')?{goal:'Idle 모션 수정',answer:'앞머리만 부드럽게 흔들기',steps:[{op:'create_motion',label:'앞머리 흔들림',layer:'selected',name:'Idle',duration:6,brief:text.includes('형식 오류 시험')?'형식 오류 시험':'앞머리가 바람에 살랑이듯 흔들리게 해'}]}:{goal:'DDAY PSD 제작',answer:'제자리 순차 분리',steps:[{op:'rig_character',label:'DDAY',layer:'selected',brief:'DDAY 두 파트 시험',method:'dday'}]}):${JSON.stringify(plan)}
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify(answer)}})
  }
  event('turn/completed',{turn:{id:turnId,status:'completed'}})
 }
 })}`)
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const launch=()=>spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects'),WALLPAPERDIVE_LOG:'normal'},stdio:['ignore','pipe','inherit']})
let server=launch()
async function waitServer(){let log='';server.stdout.on('data',v=>log+=String(v));const deadline=Date.now()+20000;while(!log.includes('Wallpaperdive '+origin)&&Date.now()<deadline){if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))};assert(log.includes('Wallpaperdive '+origin))}
const agentMode=process.argv.includes('--agent')
try{
 await waitServer()
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox']:[]})
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[]
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(20000)
 await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
 await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
 await page.getByLabel('에셋 분류').selectOption('캐릭터')
 await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="이미지 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='codex'&&!(x as HTMLOptionElement).disabled))
 await page.getByLabel('대화 제공자').selectOption('codex')
 const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'}),target=(id:string)=>dialog.locator('[data-agent-target="'+id+'"]')
 if(agentMode){
  const agent=page.getByRole('complementary',{name:'Dive 플로팅 채팅'})
  await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click();await agent.getByLabel('Dive 요청',{exact:true}).fill('DDAY 두 파트 시험');await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
 }else{
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click();await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
  await target('psd-create').click();await target('dday-old-entry').click()
 }
 try{
 await dialog.getByLabel('DDAY 제작 방식').selectOption(quality?'quality':'strict');await target('dday-plan').click();await target('dday-start').click()
 await target('dday-generate').waitFor();await dialog.getByText(/정지 원본 RGBA 일치 100.00%/).waitFor()
 await target('dday-generate').click();await target('dday-approve').waitFor()
 await dialog.getByRole('button',{name:'분리 후 남은 그림'}).click()
 if(!agentMode){
  await dialog.getByRole('button',{name:'후보 거절 · 저장된 후보 유지'}).click()
  await dialog.getByRole('button',{name:'이 후보 다시 검수'}).click()
  await target('dday-approve').waitFor()
  assert.deepEqual(readFileSync(join(dir,'requests.log'),'utf8').trim().split(/\n/),['cut'])
  await dialog.getByLabel('마스크 X 보정(px)').fill('1');assert(await target('dday-approve').isDisabled());await dialog.getByRole('button',{name:'마스크 수정 미리보기 적용'}).click();await target('dday-approve').waitFor();await dialog.getByLabel('마스크 X 보정(px)').fill('0');await dialog.getByRole('button',{name:'마스크 수정 미리보기 적용'}).click();await target('dday-approve').waitFor()
 }
 await target('dday-approve').click();await dialog.getByText(/가림 뒤 허용된 가림 영역|가림 영역 .*픽셀 복원/).waitFor()
 const psdFiles=readdirSync(join(dir,'projects'),{recursive:true}).map(String).filter(x=>/dday-[\da-f-]+\.psd$/.test(x))
 assert.equal(psdFiles.length,1);const file=join(dir,'projects',psdFiles[0])
 const read=()=>readPsd(readFileSync(file),{useRawData:true,useImageData:true,skipCompositeImageData:true})
 const first=read().children!.find(v=>v.name==='[WD:hair] Bangs')!
 assert(first.hidden);assert.equal(first.left,25);assert.equal(first.top,20);assert.equal(first.right,75);assert.equal(first.bottom,40)
 const firstBytes=getLayerImageData(first)!.data
 assert(read().children?.find(v=>v.name?.startsWith('[WD:dday_hole]'))?.hidden)
 if(!agentMode){
  await dialog.getByRole('button',{name:'현재 앞 파츠 분리 되돌리기 · 마스크 수정'}).click()
  await target('dday-approve').waitFor()
  assert(read().children?.every(v=>!v.name?.includes('[WD:hair]')))
  assert.deepEqual(readFileSync(join(dir,'requests.log'),'utf8').trim().split(/\n/),['cut'])
  await target('dday-approve').click();await dialog.getByText(/가림 영역 .*픽셀 복원/).waitFor()
  assert.deepEqual(getLayerImageData(read().children!.find(v=>v.name==='[WD:hair] Bangs')!)!.data,firstBytes)
  await dialog.getByRole('button',{name:'Dive 닫기'}).click()
  server.kill();await once(server,'exit');server=launch();await waitServer();await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()
  await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click();await target('psd-create').click();await target('dday-old-entry').click()
  await dialog.getByText(/가림 영역 .*픽셀 복원/).waitFor()
 }
 await target('dday-generate').click();await target('dday-approve').waitFor()
 if(!agentMode){
  await dialog.getByRole('button',{name:'ImageGen 실제 출력',exact:true}).click()
  const rawView=dialog.getByRole('img',{name:'DDAY 작업 미리보기'}),rawUrl=await rawView.getAttribute('src');assert(rawUrl?.includes('/raw?'))
  const rawResponse=await page.request.get(origin+rawUrl);assert(rawResponse.ok());assert.deepEqual(await rawResponse.body(),restored)
  await dialog.getByLabel('복원 X 보정(px)').fill('1');assert(await target('dday-approve').isDisabled());await dialog.getByRole('button',{name:quality?'마스크 수정 미리보기 적용':'복원 위치 수정 미리보기 적용'}).click();await target('dday-approve').waitFor()
  await dialog.getByRole('button',{name:'Dive 닫기'}).click();server.kill();await once(server,'exit');server=launch();await waitServer();await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click();await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click();await target('psd-create').click();await target('dday-old-entry').click()
  await target('dday-approve').waitFor()
  assert.equal(await dialog.getByLabel('복원 X 보정(px)').inputValue(),'1')
  await dialog.getByRole('button',{name:'보정 없음으로 초기화'}).click()
  await target('dday-approve').waitFor()
  assert.deepEqual(readFileSync(join(dir,'requests.log'),'utf8').trim().split(/\n/),quality?['cut','fill','semantic']:['cut','fill'])
 }
 if(quality){
  await dialog.getByRole('button',{name:'재생성 의미 마스크 편집'}).click()
  await dialog.getByRole('button',{name:'복원 적용 후보'}).click()
  await page.waitForFunction(()=>!(document.querySelector('[data-agent-target="dday-approve"]') as HTMLButtonElement)?.disabled)
  const preview=dialog.getByRole('img',{name:'DDAY 작업 미리보기'})
  await dialog.getByRole('button',{name:'전체 캔버스로 보기'}).click()
  const full=await preview.getAttribute('src'),data=await sharp(await (await page.request.get(origin+full)).body()).ensureAlpha().raw().toBuffer()
  assert.deepEqual([...data.subarray((60*100+22)*4,(60*100+22)*4+4)],[0,170,85,255],'non-target collar protected despite broad ImageGen color change')
  assert.deepEqual([...data.subarray((60*100+50)*4,(60*100+50)*4+4)],[255,192,160,255],'coherent face visible pixels actually replaced')
  assert.equal(data[(57*100+7)*4+3],0,'new exterior pixels blocked')
  const baseUrl=(await preview.getAttribute('src'))!.replace('/restored?','/work?')
  const base=await sharp(await (await page.request.get(origin+baseUrl)).body()).ensureAlpha().raw().toBuffer()
  for(let y=0;y<100;y++)for(let x=0;x<100;x++){
   if(y>=20&&y<40&&x>=25&&x<75||x>=29&&x<71&&y>=19&&y<81)continue
   const i=(y*100+x)*4;assert.deepEqual(data.subarray(i,i+4),base.subarray(i,i+4),'all protected pixels byte-identical')
  }
 }
 await target('dday-approve').click();await target('dday-final').waitFor()
 await target('dday-final').click();await target('dday-attach').waitFor()
 const completed=read()
 assert.deepEqual(completed.children!.map(v=>v.name),['[WD:face] Face','[WD:hair] Bangs'])
 assert(completed.children!.every(v=>!v.hidden))
 assert.deepEqual(getLayerImageData(completed.children!.at(-1)!)!.data,firstBytes)
 if(quality){
  const layer=completed.children![0],data=getLayerImageData(layer)!.data
  const index=((60-layer.top!)*(layer.right!-layer.left!)+22-layer.left!)*4
  assert.deepEqual([...data.subarray(index,index+4)],[0,170,85,255])
 }
 assert.deepEqual(readFileSync(join(dir,'requests.log'),'utf8').trim().split(/\n/),quality?['cut','fill','semantic']:['cut','fill'])
 await dialog.getByRole('button',{name:'눈 끄기'}).first().click();const preview=dialog.getByRole('img',{name:'DDAY 작업 미리보기'});await preview.waitFor();const src=await preview.getAttribute('src');assert(src?.includes('hide-hair'));const response=await page.request.get(origin+src);assert(response.ok());const raw=await sharp(await response.body()).ensureAlpha().raw().toBuffer();assert.deepEqual([...raw.subarray((25*100+35)*4,(25*100+35)*4+4)],quality?[255,192,160,255]:[151,85,68,255]);assert.equal(raw[(25*100+26)*4+3],0,'no duplicate front hair outside face')
 await target('dday-attach').click();await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
 await target('rig-build').click();await target('rig-approve').waitFor();await target('rig-approve').click()
 await dialog.waitFor({state:'hidden'})
 if(quality){
  const agent=page.getByRole('complementary',{name:'Dive 플로팅 채팅'}),status=agent.getByRole('status')
  const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const call=async(route:string,body:unknown={})=>{const res=await page.request.post(origin+'/'+route,{headers:auth,data:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(route+': '+result.error);return result}
  const pid=(await call('list')).projects[0].id
  const saved=async()=>(await call('open',{id:pid})).project.layers.find((l:any)=>l.boneRig)?.boneRig
  let original=await saved()
  for(let wait=0;!original&&wait<20;wait++){await page.waitForTimeout(100);original=await saved()}
  assert(original)
  const send=async(text:string)=>{
   if(await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).count())await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click()
   await agent.getByLabel('Dive 비전 계획 및 SAM 수정 이미지 전송').uncheck()
   await agent.getByLabel('Dive 요청',{exact:true}).fill(text);await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
   await agent.getByText(/기존 Idle 애니메이션 수정 요청/).last().waitFor()
   await page.locator('[data-agent-target="agent-approve"]').click()
  }
  await send('형식 오류 시험')
  await status.getByText(/AI가 리깅 명령 JSON을 반환하지 않았습니다/).waitFor()
  assert.deepEqual((await saved()).document,original.document,'malformed answer never mutates prior rig')
  await send('Idle 모션 수정해줘. 앞머리가 바람에 살랑이듯 흔들려야 해')
  await agent.getByAltText('수정 포즈').waitFor()
  assert.notEqual(await agent.getByAltText('수정 포즈').getAttribute('src'),await agent.getByAltText('기존 포즈').getAttribute('src'))
  await page.locator('[data-agent-target="agent-approve"]').click()
  await status.getByText(/계획 실행 완료/).waitFor()
  let edited=await saved()
  for(let wait=0;JSON.stringify(edited.document)===JSON.stringify(original.document)&&wait<20;wait++){await page.waitForTimeout(100);edited=await saved()}
  const ai=original.document.animations.find((a:any)=>a.name==='Idle'),bi=edited.document.animations.find((a:any)=>a.name==='Idle')
  assert.equal(ai.duration,bi.duration);assert.notDeepEqual(ai.timelines,bi.timelines)
  assert.deepEqual(original.document.skeleton,edited.document.skeleton)
  assert.deepEqual(original.document.animations.filter((a:any)=>a.id!==ai.id),edited.document.animations.filter((a:any)=>a.id!==bi.id))
  const hairIndex=original.parts.findIndex((p:any)=>p.role==='front_hair'),hairBone=original.document.skeleton.slots.find((v:any)=>v.id==='slot_part_'+hairIndex).bone
  const related=[hairBone,...original.document.skeleton.bones.filter((b:any)=>b.parent===hairBone&&b.name.endsWith('_tip')).map((b:any)=>b.id)]
  assert.deepEqual(ai.timelines.filter((t:any)=>!related.includes(t.id)),bi.timelines.filter((t:any)=>!related.includes(t.id)))
  console.log('DDAY Idle: malformed reply rejected, constrained Codex schema, existing 6s hair main/tip easing, approved preview and unrelated tracks preserved')
 }
 assert.deepEqual(errors,[])
 console.log('DDAY browser: '+(quality?'quality ownership':agentMode?'Dive agent':'manual')+' wider reference, original output, saved candidate reuse, scoped rollback, fill adjustment, same PSD, '+(quality?'protected pixels and regenerated face':'exact QA')+', final rig')
 }catch(e){console.error(await page.locator('body').innerText());throw e}
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
