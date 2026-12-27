import '../apps/server/psd.ts'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import sharp from 'sharp'
import {readPsd,getLayerImageData} from 'ag-psd'
import {installCli} from './fakeCodex'

const dir=mkdtempSync(join(tmpdir(),'Parallel DDAY ')),port=process.env.WD_PARALLEL_DDAY_TEST_PORT||'47879',origin='http://127.0.0.1:'+port
const size=128
const defs=[
 {id:'ribbon',name:'Loose ribbon',role:'cloth',box:[50,12,26,25],color:'#9651aa',reveal:'hair'},
 {id:'hair',name:'Long hair',role:'front_hair',box:[24,20,80,30],color:'#44396a',reveal:'face'},
 {id:'hand',name:'Hand with fitted watch',role:'hand',box:[85,42,28,30],color:'#d9aa8a',detail:'<rect x="91" y="61" width="8" height="5" fill="#404040"/>',reveal:'face'},
 {id:'face',name:'Face',role:'face',box:[36,37,58,42],color:'#f3bc96',reveal:'body'},
 {id:'sleeve',name:'Sleeve',role:'sleeve',box:[80,65,32,30],color:'#507492',reveal:'body'},
 {id:'body',name:'Body with buttons',role:'torso',box:[20,68,96,54],color:'#306e8f',detail:'<rect x="52" y="100" width="5" height="5" fill="#ffcc00"/>'},
]
const rect=(d:typeof defs[number])=>'<rect x="'+d.box[0]+'" y="'+d.box[1]+'" width="'+d.box[2]+'" height="'+d.box[3]+'" fill="'+d.color+'"/>'+(d.detail??'')
const png=(shapes:string)=>sharp(Buffer.from('<svg width="128" height="128">'+shapes+'</svg>')).png().toBuffer()
const region=(d:typeof defs[number])=>[d.box[0]/size,d.box[1]/size,(d.box[0]+d.box[2])/size,(d.box[1]+d.box[3])/size]
const plan={parts:defs.map(d=>{const lower=defs.find(x=>x.id===d.reveal);return {id:d.id,name:d.name,role:d.role,side:'center',region:region(d),contextRegion:null,revealTarget:lower?{name:lower.name,region:region(lower)}:null}})}
const source=join(dir,'source.png')
writeFileSync(source,await png(defs.slice().reverse().map(rect).join('')))

const fulls=await Promise.all(defs.map(async d=>new Uint8Array(await sharp(await png(rect(d))).ensureAlpha().raw().toBuffer())))
const used=new Uint8Array(size*size),cutPng:Record<string,string>={},fillPng:Record<string,string>={}
for(let i=0;i<defs.length;i++){
 const r=fulls[i],visible=r.slice()
 for(let j=0;j<used.length;j++){if(used[j])visible.fill(0,j*4,j*4+4);else if(r[j*4+3])used[j]=1}
 const encode=(raw:Uint8Array)=>sharp(raw,{raw:{width:size,height:size,channels:4}}).png().toBuffer()
 cutPng[defs[i].id]=(await encode(visible)).toString('base64')
 fillPng[defs[i].id]=(await encode(r)).toString('base64')
}
const sharpPath=createRequire(import.meta.url).resolve('sharp')
installCli(dir,`const args=process.argv.slice(2),fs=require('node:fs'),assert=require('node:assert/strict'),sharp=require(${JSON.stringify(sharpPath)}),send=x=>console.log(JSON.stringify(x))
const plan=${JSON.stringify(plan)},cutPng=${JSON.stringify(cutPng)},fillPng=${JSON.stringify(fillPng)}
if(args[0]==='--version')console.log('codex-cli 0.180.0')
else if(args.includes('--help'))console.log('--ignore-user-config --json --ephemeral --image --sandbox --skip-git-repo-check')
else if(args[0]==='login')console.error('Logged in using ChatGPT')
else if(args[0]==='app-server'){
 const threadId='223f23f1-970a-4c1f-af0f-827f021289ad',turnId='turn-dday-multi'
 require('readline').createInterface({input:process.stdin}).on('line',async line=>{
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
  if(text.includes('in-app production planner')){event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({goal:'병렬 DDAY',answer:'일괄 작업',steps:[{op:'rig_character',label:'DDAY',layer:'selected',brief:'6 파츠',method:'dday'}]})}})}else if(text.startsWith('DDAY ORDER ONLY')){
   const s=p.outputSchema
   assert.equal(s.properties.parts.maxItems,63);assert.equal(s.additionalProperties,false)
   assert(!JSON.stringify(s).includes('prefixItems'))
   assert(text.includes('SMALLEST SUFFICIENT')&&text.includes('watch on wrist')&&text.includes('hanging cords')&&text.includes('NEVER a target'))
   assert(text.includes('PARALLEL mode'));assert(text.includes('MANDATORY HEAD SEPARATION')&&text.includes('front_hair (bangs)')&&text.includes('side hair')&&text.includes('facial features, face skin (face), and back_hair')&&text.includes('Never merge any of these categories'))
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify(plan)}})
  }else if(text.startsWith('Select ONLY')){
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({ids:['face']})}})
  }else{
   assert(text.startsWith('PARALLEL DDAY '));const ctx=JSON.parse(text.split('\\n').at(-1)),tiles=ctx.tiles,kind=ctx.stage
   assert(tiles.length<=4&&tiles.length>0)
   fs.appendFileSync(${JSON.stringify(join(dir,'requests.log'))},'start:'+kind+':'+tiles.map(t=>t.id).join(',')+'\\n')
   await new Promise(r=>setTimeout(r,${process.argv.includes('--resume')}&&kind==='cut'&&tiles[0].id==='sleeve'?5000:800))
   const patches=[]
   for(const t of tiles){
    const b=t.crop,f=t.frame;let raw=Buffer.from((kind==='cut'?cutPng:fillPng)[t.id],'base64');if(ctx.correction&&t.id==='face'){const {data,info}=await sharp(raw).ensureAlpha().raw().toBuffer({resolveWithObject:true});for(let k=0;k<data.length;k+=4)if(data[k+3])data[k+1]=Math.max(0,data[k+1]-25);raw=await sharp(data,{raw:{width:info.width,height:info.height,channels:4}}).png().toBuffer()}
    const patch=await sharp(raw).extract({left:b.x,top:b.y,width:b.width,height:b.height}).resize(f.width,f.height,{fit:'fill',kernel:'nearest'}).png().toBuffer()
    patches.push({input:patch,left:f.x,top:f.y})
   }
   if(${process.argv.includes('--retry')}&&kind==='cut'&&tiles.length>1&&tiles[0].id==='ribbon'){const bad=await sharp({create:{width:18,height:512,channels:4,background:'#ffffff'}}).png().toBuffer();patches.push({input:bad,left:0,top:0})}
   const result=ctx.correction.includes('failed fixture')?await sharp({create:{width:1024,height:1024,channels:3,background:'#ffffff'}}).png().toBuffer():await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).composite(patches).png().toBuffer()
   fs.appendFileSync(${JSON.stringify(join(dir,'requests.log'))},'end:'+kind+':'+tiles.map(t=>t.id).join(',')+'\\n')
   const item={id:'image',type:'imageGeneration',status:'completed',result:result.toString('base64')}
   event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item})
  }
  event('turn/completed',{turn:{id:turnId,status:'completed'}})
 }
 })}
`)
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects'),WALLPAPERDIVE_LOG:'normal'},stdio:['ignore','pipe','inherit']})
try{
 let log='';server.stdout.on('data',v=>log+=String(v));const deadline=Date.now()+20000
 while(!log.includes('Wallpaperdive '+origin)&&Date.now()<deadline){if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))};assert(log.includes('Wallpaperdive '+origin))
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox']:[]})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('dialog',d=>d.accept());page.setDefaultTimeout(30000)
  await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
  await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
  await page.getByLabel('에셋 분류').selectOption('캐릭터')
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="이미지 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='codex'&&!(x as HTMLOptionElement).disabled))
  await page.getByLabel('대화 제공자').selectOption('codex')
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click();await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'}),target=(id:string)=>dialog.locator('[data-agent-target="'+id+'"]')
  try{
   const agentMode=process.argv.includes('--agent')
   if(agentMode){
    // The UI is already in a workshop; open the agent from the main editor instead.
    await page.getByRole('button',{name:'Dive 닫기'}).click()
    const agent=page.getByRole('complementary',{name:'Dive 플로팅 채팅'})
    await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click()
    await agent.getByLabel('Dive 요청',{exact:true}).fill('병렬 DDAY 6개 파츠 제작')
    await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
   }else{await target('psd-create').click();await target('dday-entry').click()}
   await target('dday-plan').click()
   if(process.argv.includes('--resume')){
    await dialog.getByText(/분절 4\/6/).waitFor({timeout:90000})
    await dialog.getByRole('button',{name:'중지',exact:true}).click()
    await dialog.getByRole('button',{name:'미완료 파츠 이어서 진행'}).waitFor()
    await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
    await dialog.getByRole('button',{name:'미완료 파츠 이어서 진행'}).click()
   }
   await target('dday-approve').waitFor({timeout:90000})
   await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]')&&!document.querySelector('[data-agent-target="dday-approve"]')?.matches(':disabled'))
   assert.equal(await dialog.getByRole('img',{name:'픽셀 마스크 지도'}).count(),1)
   assert.equal(await dialog.getByText('ImageGen 복원 파츠 시트 · 실제 PSD 후보 (6개)').count(),1)
   const files=()=>readdirSync(join(dir,'projects'),{recursive:true}).map(String)
   const metaPath=join(dir,'projects',files().find(x=>/parallel-dday-[\da-f-]+\.json$/.test(x)&&!/[a-f0-9]{64}\.json$/.test(x))!)
   const readMeta=()=>JSON.parse(readFileSync(metaPath,'utf8'))
   const before=readMeta();assert.equal(before.phase,'review');assert.equal(before.rows.length,6);assert.equal(before.residual,0);assert.equal(before.silhouette,1)
   assert(before.rows.find((r:any)=>r.id==='face').restored>0)
   const lines=readFileSync(join(dir,'requests.log'),'utf8').trim().split(/\n/)
   assert.equal(lines.filter(v=>v.startsWith('start:cut:')).length,process.argv.includes('--retry')||process.argv.includes('--resume')?3:2);assert(lines[0].startsWith('start:cut:'));assert(lines[1].startsWith('start:cut:'))
   assert(!files().some(f=>f.endsWith('approved.psd')))
   if(process.argv.includes('--retry'))assert(lines.includes('start:cut:ribbon'))
   if(process.argv.includes('--resume'))assert.equal(lines.filter(v=>v==='start:cut:ribbon,hair,hand,face').length,1)
   const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
   const list=await page.request.post(origin+'/list',{headers:auth,data:'{}'}),pid=(await list.json()).projects[0].id
   const proj=await page.request.post(origin+'/open',{headers:auth,data:JSON.stringify({id:pid})}),project=(await proj.json()).project
   const forbidden=await page.request.post(origin+'/parallel-dday/export',{headers:auth,data:JSON.stringify({id:pid,revision:project.revision,asset:before.asset,job:before.job,version:before.version,confirmed:true})})
   assert(!forbidden.ok(),'PSD export blocked before final review')
   // Request natural-language correction (ID resolved with structured output).
   await dialog.getByLabel('병렬 DDAY 수정 요청').fill('Face only: smooth the forehead')
   await dialog.getByRole('button',{name:'지정 파츠만 다시 복원'}).click()
   await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]')&&!document.querySelector('[data-agent-target="dday-approve"]')?.matches(':disabled'))
   const after=readMeta();assert(after.version>before.version)
   assert.equal(after.ownerFile,before.ownerFile)
   for(const r of before.rows){const next=after.rows.find((x:any)=>x.id===r.id);if(r.id==='face'){assert.notEqual(next.layer,r.layer);const layerPath=(name:string)=>join(dir,'projects',files().find(f=>f.endsWith(name))!);assert(!readFileSync(layerPath(r.layer)).equals(readFileSync(layerPath(next.layer))))}else assert.deepEqual(next,r)}
   const last=readFileSync(join(dir,'requests.log'),'utf8').trim().split(/\n/).slice(-2);assert.deepEqual(last,['start:restore:face','end:restore:face'])
   if(!agentMode&&!process.argv.includes('--resume')&&!process.argv.includes('--retry')){
    await dialog.getByLabel('병렬 DDAY 수정 요청').fill('Face only: failed fixture')
    await dialog.getByRole('button',{name:'지정 파츠만 다시 복원'}).click()
    await dialog.getByText(/수정 요청 실패 · 이전 복원 후보 유지/).waitFor()
    await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
    const failed=readMeta();assert.equal(failed.rows.find((r:any)=>r.id==='face').layer,after.rows.find((r:any)=>r.id==='face').layer)
    assert(await target('dday-approve').isEnabled())
   }
   await target('dday-approve').click()
   if(!agentMode)await target('dday-attach').waitFor();else await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
   const psdPath=join(dir,'projects',files().find(f=>f.endsWith('approved.psd'))!)
   const psd=readPsd(readFileSync(psdPath),{useImageData:true,useRawData:true,skipCompositeImageData:true})
   assert.equal(psd.width,size);assert.equal(psd.height,size);assert.equal(psd.children?.length,6)
   for(const l of psd.children??[]){assert(l.left!>=0&&l.top!>=0&&l.right!<=size&&l.bottom!<=size);assert(getLayerImageData(l))}
   if(!agentMode)await target('dday-attach').click()
   await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
   await target('rig-build').click();await target('rig-approve').waitFor();await target('rig-approve').click();await dialog.waitFor({state:'hidden'})
   console.log('Parallel DDAY '+(agentMode?'agent':'manual')+': 6 layers, two concurrent cut sheets, final-only approval, selected correction, fixed coordinates and PSD reattachment')
  }catch(e){console.error(await dialog.innerText().catch(()=>''));throw e}
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
