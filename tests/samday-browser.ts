import '../apps/server/psd.ts'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,mkdirSync,cpSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import sharp from 'sharp'
import {readPsd,getLayerImageData} from 'ag-psd'
import {installCli} from './fakeCodex'
const dir=mkdtempSync(join(tmpdir(),'SAMDAY ')),port=process.env.WD_SAMDAY_TEST_PORT||'47877',origin='http://127.0.0.1:'+port
const mockCwd=join(dir,'app');mkdirSync(join(mockCwd,'scripts'),{recursive:true})
cpSync(resolve('dist'),join(mockCwd,'dist'),{recursive:true});cpSync(resolve('samples'),join(mockCwd,'samples'),{recursive:true})
const opaque=process.argv.includes('--opaque')
const source=join(dir,'source.png'),log=join(dir,'requests.log'),samLog=join(dir,'sam.log')
const png=(shapes:string)=>sharp(Buffer.from('<svg width="100" height="100">'+shapes+'</svg>')).png().toBuffer()
const face='<rect x="30" y="20" width="40" height="60" fill="#975544"/>',hair='<rect x="25" y="20" width="50" height="20" fill="#abcdef"/>',collar='<rect x="18" y="55" width="10" height="10" fill="#00aa55"/>'
writeFileSync(source,await png((opaque?'<rect width="100" height="100" fill="#ffffff"/>':'')+face+hair+collar))
const region=[.3,.2,.7,.8],plan={parts:[
 {id:'hair',name:'Bangs',role:'front_hair',side:'center',region:[.25,.2,.75,.4],samPoints:[[.5,.25,1],[.2,.6,0]],needsRestore:true,revealTarget:{name:'Face',region,samPoints:[[.5,.3,1],[.5,.6,1],[.2,.6,0]]}},
 {id:'collar',name:'Collar',role:'accessory',side:'center',region:[.18,.55,.28,.65],samPoints:[[.23,.6,1],[.5,.6,0]],needsRestore:false},
 {id:'face',name:'Face',role:'face',side:'center',region,samPoints:[[.5,.6,1]],needsRestore:false,occludedBy:['hair']}
]}
for(const p of plan.parts)Object.assign(p,{visibleRegion:p.region,contextRegion:null,description:'Retain the source texture and the original coordinates. '.repeat(6)})
Object.assign(plan.parts[1],{revealTarget:null})
Object.assign(plan.parts[2],{revealTarget:null,hiddenFraction:null})
const restored=await sharp(await png(face.replace('#975544','#ffc0a0')+collar.replace('#00aa55','#ff00ff')+'<rect x="25" y="22" width="5" height="5" fill="#334455"/>')).resize(944,944,{fit:'fill',kernel:'nearest'}).extend({left:40,right:40,top:40,bottom:40,background:'#00000000'}).png().toBuffer()
installCli(dir,`const fs=require('node:fs'),assert=require('node:assert'),send=x=>console.log(JSON.stringify(x)),args=process.argv.slice(2)
if(args[0]==='--version')console.log('codex-cli 0.180.0')
else if(args.includes('--help'))console.log('--ignore-user-config --json --ephemeral --image --sandbox --skip-git-repo-check')
else if(args[0]==='login')console.error('Logged in using ChatGPT')
else if(args[0]==='app-server'){
 const threadId='223f23f1-970a-4c1f-af0f-827f021289ad',turnId='turn-samday'
 require('readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id,method,params:p}=JSON.parse(line),reply=result=>send({id,result}),event=(method,x)=>send({method,params:{threadId,turnId,...x}})
 if(method==='initialize')reply({})
 if(method==='model/list')reply({data:[{model:'test-model',isDefault:true,defaultReasoningEffort:'ultra',supportedReasoningEfforts:[{reasoningEffort:'ultra'}]}]})
 if(method==='skills/list')reply({data:[{skills:[{name:'imagegen',enabled:true}]}]})
 if(method==='experimentalFeature/list')reply({data:[{name:'image_generation',enabled:true}]})
 if(method==='account/read')reply({account:{type:'chatgpt'}})
 if(method==='thread/start')reply({thread:{id:threadId},modelProvider:'openai',model:p.model,approvalPolicy:p.approvalPolicy,cwd:p.cwd,sandbox:{type:p.sandbox==='read-only'?'readOnly':'workspaceWrite',networkAccess:false}})
 if(method==='turn/start'){
 reply({turn:{id:turnId}});const prompt=p.input[0].text
 if(prompt.includes('DDAY REVEAL')){fs.appendFileSync(${JSON.stringify(log)},'fill\\n');assert(prompt.includes('ACTUAL REMAINING ART'));const item={id:'image',type:'imageGeneration',status:'completed',result:'${restored.toString('base64')}'};event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item})}
 else if(prompt.includes('SAMDAY FINAL REVIEW')){fs.appendFileSync(${JSON.stringify(log)},'review\\n');event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({pass:true,reason:'fixture',parts:[]})}})}
 else if(prompt.includes('DDAY CUTOUT')||prompt.includes('DDAY SEMANTIC OWNERSHIP'))throw Error('Unnecessary ImageGen request')
 else {assert(prompt.includes('SAMDAY'));fs.appendFileSync(${JSON.stringify(log)},'plan\\n');event('item/completed',{item:{type:'agentMessage',text:JSON.stringify(${JSON.stringify(plan)})}})}
 event('turn/completed',{turn:{id:turnId,status:'completed'}})
 }
 })}`)
const masks=join(mockCwd,'masks');mkdirSync(masks)
for(const [id,[x0,y0,x1,y1]] of Object.entries({hair:[25,20,75,40],collar:[18,55,28,65],face:[30,20,70,80],reveal_surface:[30,20,70,80]})){
 const b=Buffer.alloc(10000);for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)b[y*100+x]=255
 if(id==='hair')b[30*100+40]=0
 writeFileSync(join(masks,id+'.png'),await sharp(b,{raw:{width:100,height:100,channels:1}}).png().toBuffer())
}
const foreground=Buffer.alloc(10000)
for(let y=0;y<100;y++)for(let x=0;x<100;x++)if(x>=25&&x<75&&y>=20&&y<40||x>=30&&x<70&&y>=20&&y<80||x>=18&&x<28&&y>=55&&y<65)foreground[y*100+x]=255
writeFileSync(join(masks,'samday_foreground.png'),await sharp(foreground,{raw:{width:100,height:100,channels:1}}).png().toBuffer())
writeFileSync(join(mockCwd,'scripts','segmentation-engine.mjs'),`import fs from 'node:fs';import path from 'node:path';const [op,req,resp]=process.argv.slice(2);const id='efficientsam-ti';if(op==='list')console.log(JSON.stringify({engines:[{id,name:'Fixture SAM',requirements:'CPU',sourceUrl:'https://example.invalid',downloadBytes:0,installed:true}],selected:id}));else if(op==='predict'){const input=JSON.parse(fs.readFileSync(req,'utf8'));if(input.engineId!==id||input.parts.length!==1)throw Error('one part only');const parts=input.parts.map(p=>{fs.appendFileSync(${JSON.stringify(samLog)},p.id+'\\n');const maskPath=path.join(path.dirname(resp),p.id+'.png');fs.copyFileSync(path.join('masks',p.id+'.png'),maskPath);return {id:p.id,maskPath,score:.95}});fs.writeFileSync(resp,JSON.stringify({width:100,height:100,parts,engineId:id,provider:'cpu'}))}else throw Error('unsupported')`)
const require=createRequire(import.meta.url)
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const launch=()=>spawn(process.execPath,['--import',pathToFileURL(require.resolve('tsx')).href,resolve('apps/server/index.ts')],{cwd:mockCwd,env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects'),WALLPAPERDIVE_LOG:'normal'},stdio:['ignore','pipe','inherit']})
let server=launch()
async function waitServer(){
 let startup='';server.stdout.on('data',v=>startup+=String(v));const until=Date.now()+25000
 while(!startup.includes('Wallpaperdive '+origin)&&Date.now()<until){if(server.exitCode!==null)throw Error(startup);await new Promise(r=>setTimeout(r,100))}
 assert(startup.includes('Wallpaperdive '+origin))
}
try{
 await waitServer()
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox']:[]})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('dialog',d=>d.accept());const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000)
  await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
  await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
  await page.getByLabel('에셋 분류').selectOption('캐릭터')
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="대화 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='codex'&&!(x as HTMLOptionElement).disabled))
  await page.getByLabel('대화 제공자').selectOption('codex')
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click();await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'}),target=(id:string)=>dialog.locator('[data-agent-target="'+id+'"]')
  await target('psd-create').click();assert(await target('dday-entry').isVisible());await target('samday-entry').click()
  await dialog.getByLabel('SAMDAY 엔진').selectOption('efficientsam-ti')
  await dialog.getByLabel('SAMDAY ImageGen 예산').fill('1')
  await target('dday-plan').click();await target('dday-start').click()
  if(opaque){await dialog.getByRole('button',{name:'전경 검수 승인 · 순차 분절로'}).waitFor();assert.deepEqual(readFileSync(log,'utf8').trim().split('\n'),['plan']);await dialog.getByRole('button',{name:'전경 검수 승인 · 순차 분절로'}).click()}
  await dialog.getByText(/정합 기준점 부족 또는 불확정/).first().waitFor({timeout:40000})
  assert.deepEqual(readFileSync(log,'utf8').trim().split('\n'),['plan','fill'])
  assert.deepEqual(readFileSync(samLog,'utf8').trim().split('\n'),[...(opaque?['samday_foreground']:[]),'hair','reveal_surface'])
  await dialog.getByText(/ImageGen 복원 호출 1\/1/).waitFor()
  // Reopen the persisted doc; the active restoration and usage cap remain.
  await dialog.getByRole('button',{name:'Dive 닫기'}).click()
  if(!opaque){server.kill();if(server.exitCode===null)await once(server,'exit');server=launch();await waitServer();await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6);await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()}
  await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click();await target('psd-create').click();await target('samday-entry').click()
  await dialog.getByText(/ImageGen 복원 호출 1\/1/).waitFor()
  // Retry mask using persisted paid PNG without another image call.
  await dialog.getByRole('button',{name:'저장 후보를 SAM으로 다시 분리 · ImageGen 없음'}).click()
  await dialog.getByText(/정합 기준점 부족 또는 불확정/).first().waitFor()
  await dialog.getByRole('button',{name:'재생성 의미 마스크 편집'}).click();await dialog.getByRole('button',{name:'복원 적용 후보'}).click()
  await target('dday-approve').click()
  await dialog.getByRole('button',{name:'검증된 단계 자동 순차 진행'}).click()
  await target('dday-attach').waitFor({timeout:30000})
  await dialog.getByText(/확정 3\/3개/).waitFor()
  assert.deepEqual(readFileSync(log,'utf8').trim().split('\n'),['plan','fill'])
  assert.deepEqual(readFileSync(samLog,'utf8').trim().split('\n'),[...(opaque?['samday_foreground']:[]),'hair','reveal_surface','reveal_surface','collar'])
  const downloadPromise=page.waitForEvent('download');await dialog.getByRole('button',{name:'완성 PSD 다운로드'}).click();const download=await downloadPromise;const path=await download.path();assert(path)
  const psd=readPsd(readFileSync(path),{useRawData:true,useImageData:true,skipCompositeImageData:true});assert.equal(psd.width,100);assert.equal(psd.height,100);assert.equal(psd.children?.length,3)
  const layer=(id:string)=>psd.children!.find(x=>x.name?.includes('[WD:'+id+']'))!
  const px=(id:string,x:number,y:number)=>{const l=layer(id),img=getLayerImageData(l)!;const i=((y-(l.top??0))*img.width+x-(l.left??0))*4;return [...img.data.subarray(i,i+4)]}
  assert.deepEqual(px('hair',40,30),[171,205,239,255],'enclosed SAM hole restored from original')
  assert.deepEqual(px('collar',23,60),[0,170,85,255],'neighbor RGB untouched')
  assert.deepEqual(px('face',49,25),[255,192,160,255],'hidden face restored')
  assert.deepEqual(px('face',49,50),[255,192,160,255],'visible face redrawn inside SAM scope')
  await dialog.getByRole('button',{name:'최종 AI 검수 · 별도 비전 1회 (재생성 없음)'}).click();await dialog.getByText(/최종 검수 통과/).waitFor();assert.deepEqual(readFileSync(log,'utf8').trim().split('\n'),['plan','fill','review']);
  await target('dday-attach').click();await target('rig-build').waitFor()
  await target('rig-build').click();await target('rig-approve').waitFor()
  assert.deepEqual(errors,[])
  console.log('SAMDAY: one paid restoration, 3 original-coordinate layers, cached remask, hole/neighbor/skin checks, PSD import and native rig passed')
 }finally{await browser.close()}
}finally{server.kill();if(server.exitCode===null)await once(server,'exit');rmSync(dir,{recursive:true,force:true})}
