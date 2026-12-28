import '../apps/server/psd.ts'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import sharp from 'sharp'
import {readLayeredPsd} from '../apps/server/psd.ts'
import {compositeParts} from '../packages/decomposition.ts'
import {newWpdl} from '../packages/ueco.ts'
import {installCli} from './fakeCodex'
const dir=mkdtempSync(join(tmpdir(),'UECO ')),port=process.env.WD_UECO_TEST_PORT||'47888',origin='http://127.0.0.1:'+port
const w=128,h=128,raw=new Uint8Array(w*h*4)
for(let y=40;y<100;y++)for(let x=40;x<100;x++)raw.set([40,90,170,255],(y*w+x)*4)
for(let y=20;y<60;y++)for(let x=20;x<80;x++)raw.set([180,40,60,255],(y*w+x)*4)
const source=join(dir,'source.png');writeFileSync(source,await sharp(raw,{raw:{width:w,height:h,channels:4}}).png().toBuffer())
const faint=await sharp({create:{width:1024,height:1024,channels:4,background:{r:0,g:255,b:0,alpha:.4}}}).png().toBuffer()
const candidate=await sharp({create:{width:1024,height:1024,channels:4,background:'#00ff00'}}).png().toBuffer()
installCli(dir,`const args=process.argv.slice(2),fs=require('node:fs'),assert=require('node:assert/strict'),sharp=require(${JSON.stringify(createRequire(import.meta.url).resolve('sharp'))}),send=x=>console.log(JSON.stringify(x))
if(args[0]==='--version')console.log('codex-cli 0.180.0')
else if(args.includes('--help'))console.log('--ignore-user-config --json --ephemeral --image --sandbox --skip-git-repo-check')
else if(args[0]==='login')console.error('Logged in using ChatGPT')
else if(args[0]==='app-server'){
 const threadId='223f23f1-970a-4c1f-af0f-827f021289ad',turnId='turn-ueco'
 require('readline').createInterface({input:process.stdin}).on('line',async line=>{
 const {id,method,params:p}=JSON.parse(line),reply=result=>send({id,result}),event=(method,x)=>send({method,params:{threadId,turnId,...x}})
 if(method==='initialize')reply({})
 if(method==='model/list')reply({data:[{model:'test-model',isDefault:true,defaultReasoningEffort:'ultra',supportedReasoningEfforts:[{reasoningEffort:'ultra'}]}]})
 if(method==='skills/list')reply({data:[{skills:[{name:'imagegen',enabled:true}]}]})
 if(method==='experimentalFeature/list')reply({data:[{name:'image_generation',enabled:true}]})
 if(method==='account/read')reply({account:{type:'chatgpt'}})
 if(method==='thread/start')reply({thread:{id:threadId},modelProvider:'openai',model:p.model,approvalPolicy:p.approvalPolicy,cwd:p.cwd,sandbox:{type:p.sandbox==='read-only'?'readOnly':'workspaceWrite',networkAccess:false}})
 if(method==='turn/start'){
  reply({turn:{id:turnId}});const text=p.input[0].text
  if(text.startsWith('UECO MASKED INPAINT')){
   const log=${JSON.stringify(join(dir,'requests.log'))},previous=fs.existsSync(log)?fs.readFileSync(log,'utf8'):'';fs.appendFileSync(log,'restore\\n')
   assert(text.includes('USER hidden region')&&text.includes('nativeCrop')&&text.includes('occluding object is already removed'));const refs=p.input.filter(v=>v.type==='localImage');assert.equal(refs.length,2)
   // Actual attached pixels: the red occluding rectangle is absent from both references.
   for(const ref of refs){const pixels=await sharp(fs.readFileSync(ref.path)).ensureAlpha().raw().toBuffer();let red=0,blue=0;for(let j=0;j<pixels.length;j+=4)if(pixels[j+3]){if(pixels[j]===180&&pixels[j+1]===40&&pixels[j+2]===60)red++;if(pixels[j]===40&&pixels[j+1]===90&&pixels[j+2]===170)blue++}assert.equal(red,0);assert(blue>0)}
   const item={id:'sheet',type:'imageGeneration',status:'completed',result:previous?'${candidate.toString('base64')}':'${faint.toString('base64')}'}
   event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item})
  }else if(text.includes('Infer rigging roles')){
   fs.appendFileSync(${JSON.stringify(join(dir,'requests.log'))},'joints\\n')
   const c=JSON.parse(text.split('\\n').at(-1))
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({parts:c.layers.map(l=>({id:l.id,role:l.role,side:l.side,parentId:l.id==='bangs'?'side_hair_1':null,pivot:l.pivot,joint:null}))})}})
  }else {throw Error('Unexpected AI call: '+text.slice(0,120))}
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
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(30000)
  await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
  await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
  await page.getByLabel('에셋 분류').selectOption('캐릭터')
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click()
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="이미지 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='codex'&&!(x as HTMLOptionElement).disabled))
  await page.getByLabel('대화 제공자').selectOption('codex')
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click();await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'})
  await dialog.getByRole('button',{name:'PSD 만들기',exact:true}).click()
  await dialog.getByText('레이어 · 앞에서 뒤로 (21/30)').waitFor()
  assert.equal(await dialog.locator('.ueco-row').count(),21);assert.equal(await dialog.getByRole('button',{name:/SAM 순차|See-through|이전 Codex/}).count(),0)
  const asset=(await dialog.locator('svg image').first().getAttribute('href'))!.split('/').at(-1)!
  const d=newWpdl(asset,w,h);d.layers=d.layers.slice(0,2)
  const wpdl=join(dir,'fixture.wpdl');writeFileSync(wpdl,JSON.stringify(d))
  await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(wpdl)
  const svg=dialog.getByLabel('UECO 원본 편집 캔버스')
  const coord=async(x:number,y:number)=>svg.evaluate((e,[x,y])=>{const g=e.querySelector('g')!,p=new DOMPoint(x,y).matrixTransform(g.getScreenCTM()!);return {x:p.x,y:p.y}},[x,y])
  async function click(x:number,y:number,button:'left'|'right'='left'){const pos=await coord(x,y);await page.mouse.click(pos.x,pos.y,{button})}
  const center=await coord(64,64);await page.mouse.move(center.x,center.y);await page.mouse.wheel(0,-120);await dialog.getByRole('button',{name:/118% · 초기화/}).waitFor()
  // Pan without creating a lasso point, then draw in zoomed/panned native coordinates.
  await svg.focus();await page.keyboard.down('Space');await page.mouse.move(center.x,center.y);await page.mouse.down();await page.mouse.move(center.x+40,center.y+25);await page.mouse.up();await page.keyboard.up('Space')
  await click(20,20);await click(80,20);await click(80,60);await click(20,60);await click(20,20)
  await dialog.getByText(/올가미 완성됨/).waitFor()
  await click(20,20,'right');await dialog.getByText(/첫 점을 다시 클릭/).waitFor();await click(20,20)
  await dialog.getByRole('button',{name:/옆머리1$/}).first().click()
  await click(40,40);await click(100,40);await click(100,100);await click(40,100);await click(40,40)
  await dialog.getByRole('button',{name:'가려진 부분 브러시',exact:true}).click()
  await dialog.getByText(/상위 올가미와 겹치는 가림 800px 자동 선택/).waitFor()
  const rows=dialog.locator('.ueco-row');await rows.nth(1).dragTo(rows.nth(0));assert((await rows.nth(0).innerText()).includes('옆머리1'))
  await dialog.getByText(/상위 올가미와 겹치는 가림 0px 자동 선택/).waitFor()
  await rows.nth(0).dragTo(rows.nth(1));await dialog.getByText(/상위 올가미와 겹치는 가림 800px 자동 선택/).waitFor()
  // Erase and re-paint interior through real pointer interactions; auto seed remains.
  await dialog.getByLabel('브러시 반경 (원본 px)').selectOption('4')
  await click(50,50,'right');await click(50,50)
  const fileEvent=page.waitForEvent('download');await dialog.getByRole('button',{name:'WPDL 저장'}).click();const saved=join(dir,'saved.wpdl');await (await fileEvent).saveAs(saved)
  const savedDoc=JSON.parse(readFileSync(saved,'utf8'));assert.equal(savedDoc.layers[1].strokes.length,2)
  await dialog.locator('input[type=file][accept*=".wpdl"]').setInputFiles(saved)
  await dialog.getByRole('button',{name:'편집 완료',exact:true}).click()
  await dialog.getByText(/원본 배정 5200\/5200px/).waitFor().catch(async e=>{console.error(await dialog.innerText());throw e})
  assert(!existsSync(join(dir,'requests.log')))
  await dialog.getByRole('button',{name:'이대로 복원 시작'}).click()
  await dialog.getByText(/가림 내부 반투명/).first().waitFor({timeout:90000})
  assert.equal(await dialog.getByRole('button',{name:'이대로 복원 시작'}).count(),0)
  assert.equal(await dialog.getByRole('button',{name:'PSD 승인 · 리깅 첨부'}).count(),0)
  await dialog.getByRole('button',{name:'미완료 파츠 다시 복원'}).click()
  await dialog.getByRole('button',{name:'PSD 승인 · 리깅 첨부'}).waitFor({timeout:90000})
  await dialog.getByLabel('옆머리1 재복원 선택').check();await dialog.getByRole('button',{name:'선택 파츠 다시 복원 (1)'}).click()
  await page.waitForFunction(()=>!document.querySelector('.ueco-workshop[data-agent-job="busy"]'))
  await dialog.getByRole('button',{name:'PSD 승인 · 리깅 첨부'}).waitFor({timeout:90000})
  const event=page.waitForEvent('download');await dialog.getByRole('button',{name:'PSD 승인 · 리깅 첨부'}).click()
  const psd=join(dir,'result.psd');await (await event).saveAs(psd)
  const result=readLayeredPsd(readFileSync(psd),w,h,asset);assert.equal(result.parts.length,2)
  assert.deepEqual(compositeParts(w,h,result.parts),raw)
  const lower=result.parts.find(p=>p.id==='side_hair_1')!,idx=((50-lower.box.y)*lower.box.width+50-lower.box.x)*4;assert.deepEqual([...lower.rgba.slice(idx,idx+4)],[0,255,0,255])
  await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
  await dialog.getByRole('button',{name:'AI 관절·부모 추론'}).click()
  await dialog.getByRole('button',{name:'관절 계획 승인'}).click()
  assert.equal(readFileSync(join(dir,'requests.log'),'utf8').trim(),'restore\nrestore\nrestore\njoints')
  assert.deepEqual(errors,[])
  console.log('UECO browser: manual lasso, auto intersection, brush erase/paint, WPDL download/resume, initial faint candidate blocked, failed and completed part retries, hidden-only sheet, exact source composite, PSD import and AI joint submission')
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
