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
const size=128,ecoLarge=process.argv.includes('--eco-large'),ecoEmptyRecovery=process.argv.includes('--eco-empty-recovery'),canvasW=ecoLarge?828:size,canvasH=ecoLarge?1472:size
const eeco=process.argv.includes('--eeco')
const eco=eeco||process.argv.includes('--eco'),economy=process.argv.includes('--economy'),quota=process.argv.includes('--quota'),ecoBudget=process.argv.includes('--eco-budget'),ecoMissing=process.argv.includes('--eco-plan-missing'),ecoSemantic=process.argv.includes('--eco-semantic'),ecoSourceAnchor=process.argv.includes('--eco-source-anchor-warning'),ecoCandidateRecovery=process.argv.includes('--eco-candidate-recovery')
const defs=[
 {id:'ribbon',name:'Loose ribbon',role:'cloth',box:[50,12,26,25],color:'#9651aa',reveal:'hair'},
 {id:'hair',name:'Long hair',role:'front_hair',box:[24,20,80,30],color:'#44396a',reveal:'face'},
 {id:'hand',name:'Hand with fitted watch',role:'hand',box:[85,42,28,30],color:'#d9aa8a',detail:'<rect x="91" y="61" width="8" height="5" fill="#404040"/>',reveal:'face'},
 {id:'face',name:'Face',role:'face',box:[36,37,58,42],color:'#f3bc96',reveal:'body'},
 {id:'sleeve',name:'Sleeve',role:'sleeve',box:[80,65,32,30],color:'#507492',reveal:'body'},
 {id:'body',name:'Body with buttons',role:'torso',box:[20,68,96,54],color:'#306e8f',detail:'<rect x="52" y="100" width="5" height="5" fill="#ffcc00"/>'},
]
if((economy||eco)&&!ecoEmptyRecovery&&!process.argv.includes('--opaque')&&!process.argv.includes('--foreground-warning'))defs.push({id:'prop',name:'Isolated fixed prop',role:'accessory',box:ecoMissing?[3,3,16,14]:[3,3,10,8],color:'#7999dd',detail:''})
const rect=(d:typeof defs[number])=>'<rect x="'+d.box[0]+'" y="'+d.box[1]+'" width="'+d.box[2]+'" height="'+d.box[3]+'" fill="'+d.color+'"/>'+(d.detail??'')
const png=(shapes:string)=>sharp(Buffer.from('<svg width="'+canvasW+'" height="'+canvasH+'">'+shapes+'</svg>')).png().toBuffer()
const region=(d:typeof defs[number])=>[d.box[0]/canvasW,d.box[1]/canvasH,(d.box[0]+d.box[2])/canvasW,(d.box[1]+d.box[3])/canvasH]
const plan={parts:defs.filter(d=>!ecoMissing||d.id!=='prop').map(d=>{const lower=defs.find(x=>x.id===d.reveal);return {id:d.id,name:d.name,role:d.role,side:'center',region:region(d),contextRegion:null,revealTarget:lower?{name:lower.name,region:region(lower)}:null,...(eco?{visibleRegion:region(d),description:d.name,excludes:'other fixture layers',occludedBy:defs.slice(0,defs.indexOf(d)).map(x=>x.id),visibleArea:[.05,1],hiddenFraction:[0,.8]}:{})}})}
const source=join(dir,'source.png'),transparentArt=await png(defs.slice().reverse().map(rect).join(''))
const foregroundWarning=process.argv.includes('--foreground-warning'),opaqueMode=process.argv.includes('--opaque')||foregroundWarning
writeFileSync(source,opaqueMode?await png('<rect width="128" height="128" fill="#ff77aa"/><rect x="4" y="4" width="17" height="8" fill="#222222"/>'+defs.slice().reverse().map(rect).join('')):transparentArt)

const fillPng=Object.fromEntries(await Promise.all(defs.map(async d=>[d.id,(await png(rect(d))).toString('base64')])))
const sharpPath=createRequire(import.meta.url).resolve('sharp')
installCli(dir,`const args=process.argv.slice(2),fs=require('node:fs'),assert=require('node:assert/strict'),sharp=require(${JSON.stringify(sharpPath)}),send=x=>console.log(JSON.stringify(x))
const plan=${JSON.stringify(plan)},defs=${JSON.stringify(defs)},fillPng=${JSON.stringify(fillPng)},transparentArt=${JSON.stringify(transparentArt.toString('base64'))}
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
   if(${eco})assert(s.properties.parts.items.properties.visibleRegion&&s.properties.parts.items.properties.description);assert(text.includes('PARALLEL mode'));assert(text.includes('MANDATORY HEAD SEPARATION')&&text.includes('front_hair (bangs)')&&text.includes('side hair')&&text.includes('facial features, face skin (face), and back_hair')&&text.includes('Never merge any of these categories'))
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify(plan)}})
  }else if(text.startsWith('PARALLEL DDAY REMOVE BACKGROUND')){
   const ctx=JSON.parse(text.split('\\n').at(-1));assert.equal(ctx.sourceWidth,${canvasW});assert.equal(ctx.sourceHeight,${canvasH});assert(ctx.sourceToFrame)
   const f=ctx.frame,logFile=${JSON.stringify(join(dir,'requests.log'))},attempt=fs.existsSync(logFile)&&fs.readFileSync(logFile,'utf8').includes('background:start')
   fs.appendFileSync(logFile,'background:start\\n')
   let result
   if(attempt&&${foregroundWarning})assert(text.includes('prior ACTUAL extracted foreground'));
   if(!attempt&&!${foregroundWarning})result=await sharp({create:{width:1024,height:1024,channels:3,background:'#ff77aa'}}).png().toBuffer()
   else{
    const original=Buffer.from(transparentArt,'base64'),raw=await sharp(original).ensureAlpha().raw().toBuffer()
    // Deliberately redraw one opaque RGB pixel. Host must use original RGB.
    raw.set([12,34,56,255],(100*128+52)*4)
    const image=await sharp(raw,{raw:{width:${canvasW},height:${canvasH},channels:4}}).resize(f.width,f.height,{fit:'fill',kernel:'nearest'}).png().toBuffer()
    result=await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).composite([{input:image,left:f.x,top:f.y}]).png().toBuffer()
   }
   const item={id:'background',type:'imageGeneration',status:'completed',result:result.toString('base64')}
   event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item})
  }else if(text.startsWith('PARALLEL DDAY BACKGROUND REVIEW')){
   fs.appendFileSync(${JSON.stringify(join(dir,'requests.log'))},'background:review\\n')
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({pass:!${foregroundWarning},reason:${foregroundWarning}?'fixture halo warning':'fixture source-position foreground'})}})
  }else if(text.startsWith('Select ONLY')){
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({ids:['face']})}})
  }else if(text.startsWith('PARALLEL DDAY SOURCE ANCHORS')){
   const ctx=JSON.parse(text.split('\\n').at(-1))
   if(${ecoEmptyRecovery})fs.appendFileSync(${JSON.stringify(join(dir,'requests.log'))},'anchors\\n')
   assert.equal(ctx.parts.length,defs.length)
   const parts=defs.map(d=>{const [x,y,w,h]=d.box;const anchors=d.id==='face'?[[50,55],[79,55],[50,68],[36.5,58]]:d.id==='hand'?[[92,55],[106,53],[92,65],[85.5,57]]:d.id==='sleeve'?[[84,82],[104,78],[104,90],[80.5,87]]:d.id==='body'?[[44,84],[92,105],[44,112],[20.5,95]]:[[x+w*.25,y+h*.25],[x+w*.75,y+h*.25],[x+w*.25,y+h*.75],[x+.5,y+h*.5]];return {id:d.id,anchors:anchors.map(([x,y],i)=>({id:'anchor'+i,label:'fixture feature '+i,kind:i===3?'edge':'feature',x,y}))}})
   if(${ecoSourceAnchor}){const invalid=parts.find(p=>p.id==='ribbon').anchors[3];invalid.x=0;invalid.y=0}
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({parts,joints:[{id:'wrist',label:'wrist',parts:['hand','sleeve'],x:94,y:68,visible:true}]})}})
  }else if(text.startsWith('PARALLEL DDAY LANDMARK REVIEW')){
   const ctx=JSON.parse(text.split('\\n').at(-1))
   assert.equal(ctx.sourceWidth,${canvasW});assert.equal(ctx.sourceHeight,${canvasH})
   assert(ctx.referenceIndices.source&&ctx.referenceIndices.candidate&&ctx.referenceIndices.overlay&&ctx.referenceIndices.overallOriginalLeftCandidateRight)
   assert.equal(p.outputSchema.additionalProperties,false)
   const log=fs.readFileSync(${JSON.stringify(join(dir,'requests.log'))},'utf8')
   const items=ctx.tiles.map(t=>{
    const badHand=!${eco}&&t.id==='hand'&&!log.includes('start:generate:hand\\n')
    const dx=t.id==='face'?3:badHand?14:0,dy=t.id==='face'?-2:0
    const points=t.fixedAnchors.map(a=>({id:a.id,x:a.x+dx,y:a.y+dy}));if(t.id==='ribbon'&&${process.argv.includes('--bad-landmarks')})points.splice(2)
    const joints=t.sharedJoints.map(a=>({id:a.id,x:a.x+dx,y:a.y+dy}))
    return {id:t.id,verdict:${economy}&&!${quota}&&t.id!=='body'?'regenerate':dx||dy?'adjust':'accept',points,joints,reason:badHand?'손 위치가 크게 어긋남':'fixture native landmarks'}
   })
   fs.appendFileSync(${JSON.stringify(join(dir,'requests.log'))},'align:'+ctx.tiles.map(t=>t.id).join(',')+'\\n')
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({items})}})
  }else if(text.startsWith('PARALLEL DDAY FINAL DETAIL REVIEW')){
   const ctx=JSON.parse(text.split('\\n').at(-1));assert(ctx.referenceIndices.original&&ctx.referenceIndices.composite)
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({items:ctx.tiles.map(t=>({id:t.id,pass:true,reason:'fixture detail verified'}))})}})
  }else if(text.startsWith('PARALLEL DDAY FINAL COMPOSITE REVIEW')){
   const ctx=JSON.parse(text.split('\\n').at(-1));assert(ctx.referenceIndices.original&&ctx.referenceIndices.composite)
   if(${ecoEmptyRecovery})fs.appendFileSync(${JSON.stringify(join(dir,'requests.log'))},'final-review\\n')
   const blocked=${process.argv.includes('--blocked')||ecoSemantic}
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({pass:!blocked,issues:blocked?[{id:'face',reason:'fixture face occlusion mismatch'}]:[],summary:blocked?'fixture mismatch':'fixture final verified'})}})
  }else{
   assert(text.startsWith('PARALLEL DDAY GENERATE SHEET'));const ctx=JSON.parse(text.split('\\n').at(-1)),tiles=ctx.tiles,kind=ctx.stage
   assert(tiles.length<=4&&tiles.length>0);assert.equal(kind,'generate');assert.equal(ctx.sourceWidth,${canvasW});assert.equal(ctx.sourceHeight,${canvasH});assert(tiles.every(t=>t.pixelToSheet&&t.crop&&t.frame&&t.target&&t.fixedAnchors.length===(${ecoSourceAnchor}&&t.id==='ribbon'?3:4)&&Array.isArray(t.sharedJoints)))
   fs.appendFileSync(${JSON.stringify(join(dir,'requests.log'))},'start:'+kind+':'+tiles.map(t=>t.id).join(',')+'\\n')
   if(${ecoEmptyRecovery}&&!fs.existsSync(${JSON.stringify(join(dir,'resume-valid'))})){
    const opaque=await sharp({create:{width:1024,height:1024,channels:3,background:'#fff'}}).png().toBuffer(),item={id:'image',type:'imageGeneration',status:'completed',result:opaque.toString('base64')}
    event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item});event('turn/completed',{turn:{id:turnId,status:'completed'}});return
   }
   if(${quota}&&tiles[0].id==='sleeve'&&!fs.existsSync(${JSON.stringify(join(dir,'quota.once'))})){
    fs.writeFileSync(${JSON.stringify(join(dir,'quota.once'))},'once');await new Promise(r=>setTimeout(r,1200));
    event('item/started',{item:{id:'quota',type:'imageGeneration'}});event('item/completed',{item:{id:'quota',type:'imageGeneration',status:'failed',failure:{type:'usageLimitExceeded'}}});
    event('turn/completed',{turn:{id:turnId,status:'completed'}});return
   }
   await new Promise(r=>setTimeout(r,${process.argv.includes('--resume')}&&kind==='generate'&&tiles[0].id==='sleeve'?5000:800))
   const patches=[]
   for(const t of tiles){
    const b=t.crop,f=t.frame;let raw=Buffer.from(fillPng[t.id],'base64')
    if(t.id==='face'||t.id==='hand'){
     const {data}=await sharp(raw).ensureAlpha().raw().toBuffer({resolveWithObject:true}),out=Buffer.alloc(data.length),dx=t.id==='face'?3:${eco}||ctx.correction.startsWith('Fix ONLY')?0:14,dy=t.id==='face'?-2:0
     for(let y=0;y<${canvasH};y++)for(let x=0;x<${canvasW};x++){const i=(y*${canvasW}+x)*4,nx=x+dx,ny=y+dy;if(!data[i+3]||nx<0||nx>=${canvasW}||ny<0||ny>=${canvasH})continue
      if(t.id==='face'){data[i]=12;data[i+1]=ctx.correction?155:200;data[i+2]=85}
      out.set(data.subarray(i,i+4),(ny*${canvasW}+nx)*4)
     }
     raw=await sharp(out,{raw:{width:${canvasW},height:${canvasH},channels:4}}).png().toBuffer()
    }
    if((${economy}||${eco})&&t.id==='body'){
     const d=await sharp(raw).ensureAlpha().raw().toBuffer();for(let j=0;j<d.length;j+=4)if(d[j+3]===255){d[j]=Math.min(255,d[j]+10);d[j+1]=Math.min(255,d[j+1]+10);d[j+2]=Math.min(255,d[j+2]+10)}raw=await sharp(d,{raw:{width:${canvasW},height:${canvasH},channels:4}}).png().toBuffer()
    }
    const patch=await sharp(raw).extract({left:b.x,top:b.y,width:b.width,height:b.height}).resize(f.width,f.height,{fit:'fill',kernel:'nearest'}).png().toBuffer()
    patches.push({input:patch,left:f.x,top:f.y})
   }
   if(${process.argv.includes('--retry')}&&kind==='generate'&&tiles.length>1&&tiles[0].id==='ribbon'){const bad=await sharp({create:{width:18,height:512,channels:4,background:'#ffffff'}}).png().toBuffer();patches.push({input:bad,left:0,top:0})}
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
  const page=await browser.newPage({viewport:{width:1440,height:900}});let dismissOverride=false,overridePrompts=0;page.on('dialog',d=>{if(d.message().includes('정합 검증 미통과 경고')){overridePrompts++;if(dismissOverride)return d.dismiss()}return d.accept()});page.setDefaultTimeout(30000)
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
   if(eeco)assert.equal(await dialog.getByLabel('DDAY 제작 전략').inputValue(),'eeco')
   else if(eco)await dialog.getByLabel('DDAY 제작 전략').selectOption('source-first')
   if(economy)await dialog.getByLabel('DDAY 제작 전략').selectOption('economy');else if(!eco)await dialog.getByLabel('DDAY 제작 전략').selectOption('legacy');if(ecoBudget)await dialog.getByLabel('ECO 최초 시트 예산').fill('1')
   await target('dday-plan').click()
   if(ecoBudget||ecoMissing){
    await dialog.getByText(ecoBudget?/ECO 최초 시트 예상/:/ECO 계획에 원본 전경/).first().waitFor({timeout:30000})
    assert(!existsSync(join(dir,'requests.log')),'preflight must refuse before ImageGen/align')
    console.log(ecoBudget?'ECO preflight: insufficient total sheet budget rejected before image calls':'ECO preflight: omitted source component rejected before image calls')
   }else{
   if(foregroundWarning){
    await dialog.getByAltText('자동 배경 제거 경고 후보').waitFor({timeout:90000})
    await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
    assert(await dialog.getByText('배경 검수 경고: fixture halo warning',{exact:true}).count())
    assert.equal(readFileSync(join(dir,'requests.log'),'utf8').split('\n').filter(v=>v==='background:start').length,2)
    assert(!readFileSync(join(dir,'requests.log'),'utf8').includes('start:generate:'))
    const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
    const list=await page.request.post(origin+'/list',{headers:auth,data:'{}'}),pid=(await list.json()).projects[0].id
    const project=(await (await page.request.post(origin+'/open',{headers:auth,data:JSON.stringify({id:pid})})).json()).project
    const sourceAsset=project.assets.find((x:any)=>x.name==='source.png')!
    const bad=await page.request.post(origin+'/parallel-dday/start',{headers:auth,data:JSON.stringify({id:pid,revision:project.revision,asset:sourceAsset.id,provider:'codex',model:'test-model',effort:'ultra',confirmed:true,brief:await dialog.getByLabel('병렬 DDAY 제작 목표').inputValue(),maxParts:63,foregroundApproval:'0'.repeat(64)})})
    assert(!bad.ok(),'stale/unverified candidate hash refused')
    await dialog.getByRole('button',{name:'경고 확인 · 현재 전경으로 계속'}).click()
   }
   if(process.argv.includes('--resume')){
    await dialog.getByText(/완성 파츠 생성 4\/6/).waitFor({timeout:90000})
    await dialog.getByRole('button',{name:'중지',exact:true}).click()
    await dialog.getByRole('button',{name:'미완료 파츠 이어서 진행'}).waitFor()
    await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
    await dialog.getByRole('button',{name:'미완료 파츠 이어서 진행'}).click()
   }
   if(quota){
    await dialog.getByText(/계정 사용량 한도 도달/).first().waitFor({timeout:90000});
    await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
    const log=readFileSync(join(dir,'requests.log'),'utf8');assert.equal(log.split('\n').filter(x=>x.startsWith('start:generate:')).length,2);assert(!log.includes('align:'),'no alignment/retry after quota')
    await dialog.getByRole('button',{name:'미완료 파츠 이어서 진행'}).click()
   }
   if(ecoEmptyRecovery){
    await dialog.getByText(/완성 파츠 후보 0개/).waitFor({timeout:90000})
    await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
    const log=join(dir,'requests.log'),metaPath=join(dir,'projects',readdirSync(join(dir,'projects'),{recursive:true}).map(String).find(x=>/parallel-dday-[\da-f-]+\.json$/.test(x)&&!/[a-f0-9]{64}\.json$/.test(x))!)
    const actual=JSON.parse(readFileSync(metaPath,'utf8'));assert.equal(actual.phase,'generate');assert(actual.eco.initialUsed>0);assert(actual.rows.every((r:any)=>!r.layer&&!r.candidate));assert(!readFileSync(log,'utf8').includes('final-review'));assert.equal(actual.eco.repairUsed,0)
    await dialog.getByRole('button',{name:'Dive 닫기'}).click()
    // Emulate exact old-version persisted state: native guide prep failed
    // before any image call, but the old code moved to an empty final review.
    const old={...actual,phase:'review',validationStage:'done',eco:{...actual.eco,initialUsed:0,repairUsed:0,manualImages:0},economy:{autoSheets:2,fallbackSheets:0},rows:actual.rows.map((r:any)=>({...r,retryCount:1})),quality:{status:'blocked',globalIoU:0,blocked:[],fingerprint:'empty-fixture',summary:'empty'}};writeFileSync(metaPath,JSON.stringify(old))
    writeFileSync(join(dir,'resume-valid'),'yes')
    await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click();await target('psd-create').click();await target('dday-entry').click()
    await dialog.getByText(/이전 시트 준비 실패/).waitFor()
    await dialog.getByRole('button',{name:'미완료 파츠 이어서 진행'}).click()
   }
   await page.waitForFunction(()=>!!document.querySelector('[data-agent-target="dday-approve"]')||!!document.querySelector('[data-agent-dday-parallel] [role="alert"]'),{},{timeout:90000});if(await target('dday-approve').count()===0)throw Error(await dialog.innerText())
   await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
   if(eco){
    const files=()=>readdirSync(join(dir,'projects'),{recursive:true}).map(String),metaPath=join(dir,'projects',files().find(x=>/parallel-dday-[\da-f-]+\.json$/.test(x)&&!/[a-f0-9]{64}\.json$/.test(x))!)
    const m=JSON.parse(readFileSync(metaPath,'utf8'));assert.equal(m.pipeline,'source-first-v3');assert(m.eco);assert(m.eco.initialUsed<=m.eco.initialCap&&m.eco.repairUsed<=2&&m.eco.visionUsed<=5);if(quota)assert.equal(m.eco.initialUsed,3,'failed quota attempt counts and successful prior sheet is reused')
    assert(m.ownerFile&&m.ownerHash&&m.ecoAssemblyVersion===2);assert(m.eco.opaqueMatch>=.75,JSON.stringify(m.eco));assert(m.eco.assigned>0);assert(m.rows.every((r:any)=>r.layer&&r.aligned&&r.ecoMetrics))
    if(eeco){
     assert(m.eeco.evidence.locked>0)
     assert(m.rows.some((r:any)=>r.ecoMetrics.locked>0))
     await dialog.getByRole('button',{name:/생성 전 원본 지도 보기/}).click()
     await dialog.getByRole('button',{name:'크게 보기 닫기'}).click()
    }else assert(!m.eeco)
    const face=m.rows.find((r:any)=>r.id==='face'),b=face.placement.crop
    const layer=await sharp(readFileSync(join(dir,'projects',files().find(f=>f.endsWith(face.layer))!))).ensureAlpha().raw().toBuffer()
    const pixel=(x:number,y:number)=>Array.from(layer.subarray(((y-b.y)*b.width+x-b.x)*4,((y-b.y)*b.width+x-b.x)*4+4))
    assert.deepEqual(pixel(50,55),[243,188,150,255],'visible face restored from exact native source despite green generated face')
    assert.deepEqual(pixel(40,40),[12,200,85,255],'hidden face retains generated pixels')
    if(defs.some(d=>d.id==='prop'))assert(m.rows.find((r:any)=>r.id==='prop')?.localOriginal);if(opaqueMode)assert(m.foreground?.hash&&m.eco.backgroundUsed===2&&m.eco.backgroundVision<=2);if(ecoSemantic){assert.equal(m.quality.status,'blocked');assert(m.quality.blocked.some((x:any)=>x.id==='face'&&x.reason.includes('fixture face occlusion mismatch')));assert((await target('dday-approve').innerText()).includes('경고 확인'))}
    if(ecoEmptyRecovery){const requests=readFileSync(join(dir,'requests.log'),'utf8');assert.equal(requests.split('\n').filter(x=>x==='anchors').length,1);assert.equal(requests.split('\n').filter(x=>x==='final-review').length,1);assert.equal(m.sourceWidth,828);assert.equal(m.sourceHeight,1472);assert(m.eco.initialUsed>0);assert(m.rows.every((r:any)=>r.candidate))}
    if(ecoSourceAnchor){assert.equal(m.fixed.parts.find((p:any)=>p.id==='ribbon').anchors.length,3);assert(m.rows.find((r:any)=>r.id==='ribbon').sourceAnchorWarning.includes('1개 제외'));assert(m.rows.filter((r:any)=>r.sourceAnchorWarning).length===1);assert.equal(m.quality.status,'blocked');assert(m.quality.blocked.some((r:any)=>r.id==='ribbon'&&r.reason.includes('기준점')));assert((await target('dday-approve').innerText()).includes('경고 확인'))}
    // Inspector toggles do not issue model calls or change the saved layers.
    await dialog.getByRole('button',{name:'소유권 진단 지도 보기'}).click()
    await dialog.getByRole('button',{name:'원본 합성본 보기'}).click()
    await dialog.getByRole('button',{name:'가림 파츠 숨겨 보기'}).first().click();await dialog.getByRole('button',{name:'크게 보기 닫기'}).click();await dialog.getByRole('button',{name:'소폭 이동 미리보기'}).first().click();await dialog.getByRole('button',{name:'크게 보기 닫기'}).click()
    if(ecoCandidateRecovery){
     const requests=readFileSync(join(dir,'requests.log'),'utf8'),prior=JSON.parse(readFileSync(metaPath,'utf8'))
     delete prior.ecoAssemblyVersion
     for(const row of prior.rows){if(row.localOriginal)continue;row.alignment={status:'uncertain',reason:'fixture previous alignment failed'};delete row.aligned;delete row.alignedHash}
     writeFileSync(metaPath,JSON.stringify(prior))
     await dialog.getByRole('button',{name:'생성 후보 그대로 합성 보기'}).click();await dialog.getByRole('button',{name:'최종 PSD 합성본 보기'}).click()
     await dialog.getByRole('button',{name:'저장 후보로 다시 조립 (AI 호출 없음)'}).click()
     await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
     const rebuilt=JSON.parse(readFileSync(metaPath,'utf8'));assert.equal(rebuilt.ecoAssemblyVersion,2);assert.equal(readFileSync(join(dir,'requests.log'),'utf8'),requests)
     assert.equal(rebuilt.eco.initialUsed,prior.eco.initialUsed);assert.equal(rebuilt.eco.visionUsed,prior.eco.visionUsed);assert(rebuilt.quality.summary.includes('AI 검수 미실행'))
     for(const r of rebuilt.rows){
      assert.equal(r.candidateHash,prior.rows.find((x:any)=>x.id===r.id).candidateHash)
      if(r.localOriginal||r.alignment.status!=='uncertain')continue
      assert.equal(r.ecoMetrics.visible,eeco?r.ecoMetrics.locked:0)
      if(!r.ecoMetrics.visible&&!r.ecoMetrics.suppressed){assert.equal(r.layerHash,r.alignedHash);assert(r.ecoMetrics.preserved>0)}
     }
     // Simulate the previous version rejecting a saved sheet's bodice.
     const missing=rebuilt.rows.find((r:any)=>r.id==='body'),record=rebuilt.sheets.find((s:any)=>s.tiles.some((t:any)=>t.id==='body'))
     assert(record);for(const key of ['candidate','candidateHash','aligned','alignedHash','layer','layerHash','reviewedHash','alignment','ecoMetrics'])delete missing[key];missing.error='fixture gutter rejection'
     writeFileSync(metaPath,JSON.stringify(rebuilt))
     await dialog.getByRole('button',{name:'Dive 닫기'}).click()
     await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click();await target('psd-create').click();await target('dday-entry').click()
     await dialog.getByLabel('회수 대상 파츠').selectOption('body')
     await dialog.getByLabel('회수할 저장 시트').selectOption(record.id)
     await dialog.getByRole('button',{name:'선택한 저장 시트 크게 보기'}).click();await dialog.getByRole('button',{name:'크게 보기 닫기'}).click()
     await dialog.getByRole('button',{name:'선택 시트에서 파츠 회수'}).click()
     await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
     const recovered=JSON.parse(readFileSync(metaPath,'utf8'));assert(recovered.rows.find((r:any)=>r.id==='body').candidate);assert(recovered.rows.every((r:any)=>r.layer));assert.equal(readFileSync(join(dir,'requests.log'),'utf8'),requests)
     if(!eeco){
      await dialog.getByRole('button',{name:/저장 후보로 EECO 전환/}).click()
      await dialog.getByRole('button',{name:/생성 전 원본 지도 보기/}).waitFor()
      const upgraded=JSON.parse(readFileSync(metaPath,'utf8'))
      assert(upgraded.eeco.evidence.locked>0)
      assert.deepEqual(upgraded.rows.map((r:any)=>r.candidateHash),recovered.rows.map((r:any)=>r.candidateHash))
      for(const k of ['initialUsed','repairUsed','visionUsed','manualImages','manualVision'])assert.equal(upgraded.eco[k],recovered.eco[k])
      assert.equal(readFileSync(join(dir,'requests.log'),'utf8'),requests)
      assert.equal(upgraded.quality.status,'blocked')
     }
     console.log('ECO old checkpoint zero-provider candidate reassembly and stored sheet recovery passed')
    }
    if(!quota&&!ecoSemantic&&!ecoSourceAnchor&&!ecoEmptyRecovery&&!ecoCandidateRecovery){
     await dialog.getByRole('checkbox',{name:'Face',exact:true}).check()
     await dialog.getByLabel('병렬 DDAY 수정 요청').fill('Face only: repair hidden forehead')
     await dialog.getByRole('button',{name:'지정 파츠만 다시 복원'}).click()
     await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
     const after=JSON.parse(readFileSync(metaPath,'utf8'));assert(after.eco.manualImages===1,JSON.stringify(after.eco));assert(after.eco.opaqueMatch>=.75)
     for(const r of m.rows)if(r.id!=='face')assert.equal(after.rows.find((x:any)=>x.id===r.id).layerHash,r.layerHash,'unrelated actual PSD layer remains byte-identical')
     const nf=after.rows.find((r:any)=>r.id==='face'),nr=await sharp(readFileSync(join(dir,'projects',files().find(f=>f.endsWith(nf.layer))!))).ensureAlpha().raw().toBuffer(),nb=nf.placement.crop
     const k=((40-nb.y)*nb.width+40-nb.x)*4;assert.deepEqual([...nr.subarray(k,k+4)],[12,155,85,255])
    }
    assert(await target('dday-approve').isEnabled());await target('dday-approve').click();await target('dday-attach').waitFor({timeout:30000})
    const psd=readPsd(readFileSync(join(dir,'projects',files().find(f=>f.endsWith('approved.psd'))!)),{useImageData:true,useRawData:true});assert.equal(psd.children?.length,defs.length)
    await target('dday-attach').click();await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
    if(opaqueMode)assert((await dialog.innerText()).includes('승인 전경 RGBA'))
    await target('rig-build').click();await target('rig-approve').waitFor();await target('rig-approve').click();await dialog.waitFor({state:'hidden'})
    console.log('ECO candidate-first: verified interior source reuse, intact hidden generated pixels, bounded requests, inspection, PSD roundtrip and native rig pass')
   }else if(economy){
    const files=()=>readdirSync(join(dir,'projects'),{recursive:true}).map(String)
    const metaPath=join(dir,'projects',files().find(x=>/parallel-dday-[\da-f-]+\.json$/.test(x)&&!/[a-f0-9]{64}\.json$/.test(x))!)
    const m=JSON.parse(readFileSync(metaPath,'utf8'))
    assert(m.economy);if(opaqueMode){assert(m.foreground?.hash);assert(m.foreground.reviewMode==='verified'||m.foreground.reviewMode==='user-override')}const prop=m.rows.find((r:any)=>r.id==='prop');if(prop)assert(prop.localOriginal&&prop.sourcePixels===80&&prop.candidateHash===prop.layerHash);assert.equal(m.economy.fallbackSheets,2);assert(m.economy.autoSheets<=2);assert(m.rows.every((r:any)=>r.layer&&r.layerHash));assert(!m.ownerFile)
    const requests=readFileSync(join(dir,'requests.log'),'utf8').split('\n')
    const starts=requests.filter(x=>x.startsWith('start:generate:'))
    if(!quota){assert.equal(m.economy.autoSheets,2);assert.equal(starts.length,4);assert(starts.slice(2).some(x=>x.split(',').length===4),'failures rebatched instead of per-part calls')}
    else{assert.equal(starts.filter(x=>x==='start:generate:ribbon,hair,hand,face').length,1,'successful sheet reused after quota');assert.equal(starts.filter(x=>x==='start:generate:sleeve,body').length,2)}
    assert.equal(requests.filter(x=>x.startsWith('align:')).length,2);assert(!starts.some(x=>x.includes('prop')),'isolated prop required no ImageGen call')
    const body=m.rows.find((r:any)=>r.id==='body');assert(body.sourcePixels>100,'original native RGB grafted')
    const layer=await sharp(readFileSync(join(dir,'projects',files().find(f=>f.endsWith(body.layer))!))).ensureAlpha().raw().toBuffer()
    const b=body.placement.crop,pixel=(x:number,y:number)=>Array.from(layer.subarray(((y-b.y)*b.width+x-b.x)*4,((y-b.y)*b.width+x-b.x)*4+4))
    assert.deepEqual(pixel(44,112),[48,110,143,255],'visible torso exactly from original')
    assert.deepEqual(pixel(87,75),[58,120,153,255],'covered torso remains generated')
    assert.equal(m.quality.status,'blocked');assert(await target('dday-approve').isEnabled());await target('dday-approve').click();await target('dday-attach').waitFor({timeout:30000})
    const psd=readPsd(readFileSync(join(dir,'projects',files().find(f=>f.endsWith('approved.psd'))!)),{useImageData:true,useRawData:true});assert.equal(psd.children?.length,defs.length)
    if(prop){const propLayer=psd.children!.find(l=>l.name?.includes('[WD:prop]'))!;assert(propLayer);assert.deepEqual([...getLayerImageData(propLayer)!.data.subarray(0,4)],[121,153,221,255])}
    console.log(quota?'Economy quota: paused without retries, resumed cached successful sheet; native RGB/hidden RGBA and warning PSD export passed':'Economy: 5 rejected parts rebatched in 2 sheets, 2 vision groups total, native RGB/hidden RGBA and warning PSD export passed')
   }else if(process.argv.includes('--blocked')||process.argv.includes('--bad-landmarks')){
    assert(await target('dday-approve').isEnabled());assert((await target('dday-approve').innerText()).includes('경고 확인'))
    const fsPath=join(dir,'projects',readdirSync(join(dir,'projects'),{recursive:true}).map(String).find(x=>/parallel-dday-[\da-f-]+\.json$/.test(x)&&!/[a-f0-9]{64}\.json$/.test(x))!)
    const bad=JSON.parse(readFileSync(fsPath,'utf8'));assert.equal(bad.quality.status,'blocked');assert(bad.quality.blocked.some((x:any)=>x.id===(process.argv.includes('--bad-landmarks')?'ribbon':'face')));if(process.argv.includes('--bad-landmarks'))assert.equal(bad.rows.find((r:any)=>r.id==='ribbon').alignment.status,'regenerate')
    const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
    const list=await page.request.post(origin+'/list',{headers:auth,data:'{}'}),pid=(await list.json()).projects[0].id
    const proj=await page.request.post(origin+'/open',{headers:auth,data:JSON.stringify({id:pid})}),project=(await proj.json()).project
    const rejected=await page.request.post(origin+'/parallel-dday/approve',{headers:auth,data:JSON.stringify({id:pid,revision:project.revision,asset:bad.asset,job:bad.job,version:bad.version,confirmed:true})})
    assert(!rejected.ok(),'server rejects global mismatch despite valid layer candidates')
    assert(!readdirSync(join(dir,'projects'),{recursive:true}).map(String).some(f=>f.endsWith('approved.psd')))
    // A blocked review is not a normal pass, but a real user can knowingly
    // export the existing artwork without any additional model request.
    dismissOverride=true;await target('dday-approve').click();assert.equal(overridePrompts,1)
    assert.equal(JSON.parse(readFileSync(fsPath,'utf8')).phase,'review')
    dismissOverride=false;const requests=readFileSync(join(dir,'requests.log'),'utf8');await target('dday-approve').click()
    await target('dday-attach').waitFor({timeout:30000});assert.equal(overridePrompts,2)
    const final=JSON.parse(readFileSync(fsPath,'utf8'));assert.equal(final.phase,'approved');assert.equal(final.approvalMode,'user-override')
    assert.equal(final.quality.status,'blocked');assert.deepEqual(final.quality,bad.quality)
    assert.deepEqual(final.rows,bad.rows);assert.equal(readFileSync(join(dir,'requests.log'),'utf8'),requests)
    const psdFile=readdirSync(join(dir,'projects'),{recursive:true}).map(String).find(f=>f.endsWith('approved.psd'))!
    const psd=readPsd(readFileSync(join(dir,'projects',psdFile)),{useImageData:true,useRawData:true,skipCompositeImageData:true})
    assert.equal(psd.children?.length,6)
    assert(await dialog.getByText(/사용자 경고 확인 승인 완료/).count())
    await target('dday-attach').click();await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
    console.log('Invalid geometry not a normal approval; explicit user warning approval exports unchanged PSD without more model calls')
   }else{
   assert(await target('dday-approve').isEnabled())
   assert.equal(await dialog.getByRole('img',{name:'픽셀 마스크 지도'}).count(),0);assert.equal(await dialog.getByRole('img',{name:'파츠 합성본'}).count(),1)
   assert.equal(await dialog.getByText('ImageGen 분리 파츠 시트 · 실제 PSD 후보 (6개)').count(),1)
   const files=()=>readdirSync(join(dir,'projects'),{recursive:true}).map(String)
   const metaPath=join(dir,'projects',files().find(x=>/parallel-dday-[\da-f-]+\.json$/.test(x)&&!/[a-f0-9]{64}\.json$/.test(x))!)
   const readMeta=()=>JSON.parse(readFileSync(metaPath,'utf8'))
   const before=readMeta();assert.equal(before.phase,'review');assert.equal(before.rows.length,6);assert.equal(before.pipeline,'generated-v2');assert.equal(before.sourceWidth,128);assert.equal(before.sourceHeight,128);assert(before.rows.every((r:any,i:number)=>r.placement.id===r.id&&r.placement.index===i&&r.placement.crop&&r.placement.frame));assert(!before.ownerFile);assert(before.silhouette>.93);assert.equal(before.quality.status,'pass');assert.equal(before.fixed.parts.length,6);assert(before.fixed.joints.length===1)
   if(opaqueMode){
    assert(before.foreground);assert.equal(readFileSync(join(dir,'requests.log'),'utf8').split('\n').filter(v=>v==='background:start').length,2);assert.equal(readFileSync(join(dir,'requests.log'),'utf8').split('\n').filter(v=>v==='background:review').length,foregroundWarning?2:1);if(foregroundWarning){assert.equal(before.foreground.reviewMode,'user-override');assert.equal(before.foreground.warning,'fixture halo warning')}
    const file=join(dir,'projects',files().find(f=>f.endsWith(before.foreground.file))!)
    const prepared=await sharp(readFileSync(file)).ensureAlpha().raw().toBuffer({resolveWithObject:true})
    assert.equal(prepared.info.width,128);assert.equal(prepared.info.height,128)
    assert.equal(prepared.data[3],0,'background removed');assert.deepEqual([...prepared.data.subarray((100*128+52)*4,(100*128+52)*4+4)],[255,204,0,255],'native RGB is not model repaint')
    const original=await sharp(readFileSync(source)).ensureAlpha().raw().toBuffer()
    assert.equal(original[3],255);assert.equal(before.quality.status,'pass')
    await dialog.getByRole('img',{name:'병렬 DDAY 자동 배경 제거 전경'}).waitFor()
    await dialog.getByRole('button',{name:'원본 배경 보기'}).click();await dialog.getByRole('img',{name:'병렬 DDAY 원본'}).waitFor()
    await dialog.getByRole('button',{name:'자동 전경 보기'}).click()
   }else assert(!before.foreground)
   const face=before.rows.find((r:any)=>r.id==='face');assert.equal(face.alignment.status,'adjusted');assert.equal(face.landmarks.length,4);assert(Math.abs(face.alignment.transform.dx+3)<.01);assert(Math.abs(face.alignment.transform.dy-2)<.01);const hand=before.rows.find((r:any)=>r.id==='hand');assert.equal(hand.retryCount,1);assert.equal(hand.alignment.status,'identity')
   const lines=readFileSync(join(dir,'requests.log'),'utf8').trim().split(/\n/)
   assert.equal(lines.filter(v=>v.startsWith('start:generate:')).length,process.argv.includes('--retry')||process.argv.includes('--resume')?4:3);const generationLines=lines.filter(v=>!v.startsWith('background:'));assert(generationLines[0].startsWith('start:generate:'));assert(generationLines[1].startsWith('start:generate:'));assert(lines.includes('start:generate:hand'));assert(lines.findIndex(v=>v.startsWith('align:'))>lines.findIndex(v=>v.startsWith('end:generate:')))
   assert(!files().some(f=>f.endsWith('approved.psd')))
   if(process.argv.includes('--retry'))assert(lines.includes('start:generate:ribbon'))
   if(process.argv.includes('--resume'))assert.equal(lines.filter(v=>v==='start:generate:ribbon,hair,hand,face').length,1)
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
   assert(!after.ownerFile)
   for(const r of before.rows){const next=after.rows.find((x:any)=>x.id===r.id);if(r.id==='face'){assert.notEqual(next.layer,r.layer);const layerPath=(name:string)=>join(dir,'projects',files().find(f=>f.endsWith(name))!);assert(!readFileSync(layerPath(r.layer)).equals(readFileSync(layerPath(next.layer))))}else assert.deepEqual(next,r)}
   const last=readFileSync(join(dir,'requests.log'),'utf8').trim().split(/\n/).slice(-3);assert.deepEqual(last,['start:generate:face','end:generate:face','align:face'])
   if(!agentMode&&!process.argv.includes('--resume')&&!process.argv.includes('--retry')){
    await dialog.getByLabel('병렬 DDAY 수정 요청').fill('Face only: failed fixture')
    await dialog.getByRole('button',{name:'지정 파츠만 다시 복원'}).click()
    await dialog.getByText(/수정 요청 실패 · 이전 완성 파츠 유지/).waitFor()
    await page.waitForFunction(()=>!!document.querySelector('[data-agent-dday-parallel][data-agent-job="idle"]'))
    const failed=readMeta();assert.equal(failed.rows.find((r:any)=>r.id==='face').layer,after.rows.find((r:any)=>r.id==='face').layer)
    assert(await target('dday-approve').isEnabled())
   }
   await target('dday-approve').click()
   if(!agentMode)await target('dday-attach').waitFor();else await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
   const psdPath=join(dir,'projects',files().find(f=>f.endsWith('approved.psd'))!)
   const psd=readPsd(readFileSync(psdPath),{useImageData:true,useRawData:true,skipCompositeImageData:true})
   assert.equal(psd.width,size);assert.equal(psd.height,size);assert.equal(psd.children?.length,6)
   const faceLayer=psd.children!.find(l=>l.name?.includes('[WD:face]'))!
   assert(faceLayer);assert(Math.abs(faceLayer.left!-36)<=1&&Math.abs(faceLayer.top!-37)<=1,'face bounds '+JSON.stringify({left:faceLayer.left,top:faceLayer.top,right:faceLayer.right,bottom:faceLayer.bottom}))
   const faceImage=getLayerImageData(faceLayer)!,pixel=((40-faceLayer.top!)*faceImage.width+40-faceLayer.left!)*4
   // The face pixel is hidden by bangs in the original source; generated full color AND alpha must survive.
   assert.deepEqual([...faceImage.data.subarray(pixel,pixel+4)],[12,155,85,255])
   for(const l of psd.children??[]){assert(l.left!>=0&&l.top!>=0&&l.right!<=size&&l.bottom!<=size);assert(getLayerImageData(l))}
   if(!agentMode)await target('dday-attach').click()
   await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
   await target('rig-build').click();await target('rig-approve').waitFor();await target('rig-approve').click();await dialog.waitFor({state:'hidden'})
   if(opaqueMode){
    const requestsBefore=readFileSync(join(dir,'requests.log'),'utf8')
    writeFileSync(join(dir,'requests.log'),requestsBefore.split('\n').filter(v=>v.startsWith('background:')).join('\n')+'\n')
    await page.locator('.saved').click();await page.locator('.saved').filter({hasText:'저장됨'}).waitFor()
    const latestProject=(await (await page.request.post(origin+'/open',{headers:auth,data:JSON.stringify({id:pid})})).json()).project
    const retry=await page.request.post(origin+'/parallel-dday/start',{headers:auth,timeout:90000,data:JSON.stringify({id:pid,revision:latestProject.revision,asset:before.asset,provider:'codex',model:'test-model',effort:'ultra',confirmed:true,brief:before.brief,maxParts:63,strategy:'legacy',newCopy:true,...(foregroundWarning?{foregroundApproval:before.foreground.hash}:{})})})
    assert(retry.ok(),await retry.text())
    const newState=await retry.json();assert.equal(newState.foreground.hash,before.foreground.hash);assert.equal(newState.quality.status,'pass')
    const requestsAfter=readFileSync(join(dir,'requests.log'),'utf8')
    assert.equal(requestsAfter.split('\n').filter(v=>v==='background:start').length,requestsBefore.split('\n').filter(v=>v==='background:start').length)
    if(foregroundWarning)console.log('Foreground warning: two visual failures, actual candidate preview, stale hash refusal, explicit approval without background regeneration, PSD/rig pass')
    console.log('Opaque DDAY: automatic retry, alpha-only fixed source, original preserved, foreground reused, PSD rig passed')
   }
   console.log('Parallel DDAY '+(agentMode?'agent':'manual')+': 6 layers, two concurrent complete RGBA sheets, native-point review, numerical shift, large-error targeted retry, final-only approval, protected unrelated layers and PSD reattachment')
   }
   }
  }catch(e){console.error(await dialog.innerText().catch(()=>''));throw e}
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
