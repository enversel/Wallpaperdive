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

const dir=mkdtempSync(join(tmpdir(),'DDAY multi ')),port=process.env.WD_DDAY_MULTI_TEST_PORT||'47873',origin='http://127.0.0.1:'+port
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
const cutPng=Object.fromEntries(await Promise.all(defs.map(async d=>[d.id,(await png(rect(d))).toString('base64')])))
const fillPng=Object.fromEntries(await Promise.all(defs.slice(0,-1).map(async(d,i)=>[d.id,(await png(defs.slice(i+1).reverse().map(rect).join(''))).toString('base64')])))
const sharpPath=createRequire(import.meta.url).resolve('sharp')
installCli(dir,`const args=process.argv.slice(2),fs=require('node:fs'),assert=require('node:assert/strict'),sharp=require(${JSON.stringify(sharpPath)}),send=x=>console.log(JSON.stringify(x))
const plan=${JSON.stringify(plan)},cutPng=${JSON.stringify(cutPng)},fillPng=${JSON.stringify(fillPng)}
const frame=async(data,b,f)=>{
 const patch=await sharp(Buffer.from(data,'base64')).extract({left:b.x,top:b.y,width:b.width,height:b.height}).resize(f.width,f.height,{fit:'fill',kernel:'nearest'}).png().toBuffer()
 return (await sharp(patch).extend({left:f.left,right:1024-f.left-f.width,top:f.top,bottom:1024-f.top-f.height,background:'#00000000'}).png().toBuffer()).toString('base64')
}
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
  if(text.startsWith('DDAY ORDER ONLY')){
   const s=p.outputSchema
   assert.equal(s.properties.parts.maxItems,64);assert.equal(s.additionalProperties,false)
   assert(!JSON.stringify(s).includes('prefixItems'))
   assert(text.includes('SMALLEST SUFFICIENT')&&text.includes('watch on wrist')&&text.includes('hanging cords')&&text.includes('NEVER a target'))
   assert(text.includes('MANDATORY HEAD SEPARATION')&&text.includes('front_hair (bangs)')&&text.includes('side hair')&&text.includes('facial features, face skin (face), and back_hair')&&text.includes('Never merge any of these categories'))
   event('item/completed',{item:{type:'agentMessage',text:JSON.stringify(plan)}})
  }else{
   let data,b,f,kind,front
   if(text.startsWith('DDAY SEMANTIC OWNERSHIP')){
    const ctx=JSON.parse(text.slice(text.lastIndexOf('{"front":')))
    front=ctx.front.id;b=ctx.sourceCrop;f=ctx.frame
    const target=plan.parts.find(v=>v.name===ctx.front.revealTarget?.name)||ctx.next
    data=cutPng[target.id];kind='semantic'
   }else{
    const pieces=text.split('\\n'),ctx=JSON.parse(pieces.at(-1))
    const geometry=JSON.parse(pieces.at(-2).split('Coordinates of the source crop and frame: ')[1])
    front=ctx.front.id;b=geometry.sourceCrop;f=geometry.frame;kind=text.startsWith('DDAY CUTOUT')?'cut':'fill';data=kind==='cut'?cutPng[front]:fillPng[front]
   }
   assert(data&&b&&f);fs.appendFileSync(${JSON.stringify(join(dir,'requests.log'))},kind+':'+front+'\\n')
   const item={id:'image',type:'imageGeneration',status:'completed',result:await frame(data,b,f)}
   event('item/started',{item:{id:item.id,type:item.type}});event('item/completed',{item})
  }
  event('turn/completed',{turn:{id:turnId,status:'completed'}})
 }
 })}`)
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
   await target('psd-create').click();await target('dday-old-entry').click()
   assert.equal(await dialog.getByLabel('DDAY 최대 파트 수').inputValue(),'64')
   await dialog.getByLabel('DDAY 제작 목표').fill('독립 관절과 리본 흔들림을 만들고 단추와 손목시계는 부모에 포함')
   await target('dday-plan').click();await dialog.getByText('추천 6개 독립 파츠 · 앞 → 뒤').waitFor()
   await target('dday-start').click()
   const locked=new Map<string,{box:number[];data:Uint8Array}>()
   const file=()=>join(dir,'projects',readdirSync(join(dir,'projects'),{recursive:true}).map(String).find(x=>/dday-[\da-f-]+\.psd$/.test(x))!)
   const read=()=>readPsd(readFileSync(file()),{useRawData:true,useImageData:true,skipCompositeImageData:true})
   for(const d of defs.slice(0,-1)){
    await target('dday-generate').click();await target('dday-approve').waitFor();await target('dday-approve').click()
    await dialog.locator('[data-agent-dday-phase="fill"][data-agent-dday-candidate="no"]').waitFor()
    const layer=read().children!.find(l=>l.name?.startsWith('[WD:'+d.id+']'))!
    assert(layer.hidden);locked.set(d.id,{box:[layer.left!,layer.top!,layer.right!,layer.bottom!],data:new Uint8Array(getLayerImageData(layer)!.data)})
    await target('dday-generate').click();await dialog.getByRole('button',{name:'재생성 의미 마스크 편집'}).click();await dialog.getByRole('button',{name:'복원 적용 후보'}).click()
    await page.waitForFunction(()=>{const e=document.querySelector('[data-agent-target="dday-approve"]') as HTMLButtonElement;return e&&!e.disabled})
    await target('dday-approve').click();await dialog.locator('[data-agent-dday-phase="cut"][data-agent-dday-candidate="no"]').waitFor()
   }
   await target('dday-final').click();await target('dday-attach').waitFor()
   const complete=read()
   assert.deepEqual(complete.children!.map(x=>x.name),defs.slice().reverse().map(d=>'[WD:'+d.id+'] '+d.name))
   for(const [id,entry] of locked){
    const l=complete.children!.find(x=>x.name?.startsWith('[WD:'+id+']'))!
    assert.deepEqual([l.left,l.top,l.right,l.bottom],entry.box);assert.deepEqual(new Uint8Array(getLayerImageData(l)!.data),entry.data)
   }
   function pixel(id:string,x:number,y:number){
    const l=complete.children!.find(v=>v.name?.startsWith('[WD:'+id+']'))!,a=getLayerImageData(l)!,i=((y-l.top!)*a.width+x-l.left!)*4
    return [...a.data.subarray(i,i+4)]
   }
   const near=(actual:number[],expected:number[])=>assert(actual.every((v,i)=>Math.abs(v-expected[i])<8),'rigid detail stays in its parent at original coordinate: '+actual)
   near(pixel('hand',94,63),[64,64,64,255]);near(pixel('body',54,101),[255,204,0,255])
   assert.deepEqual(readFileSync(join(dir,'requests.log'),'utf8').trim().split(/\n/),defs.slice(0,-1).flatMap(d=>['cut:'+d.id,'fill:'+d.id,'semantic:'+d.id]))
   await target('dday-attach').click();await dialog.getByText('PSD 레이어 첨부 완료',{exact:true}).waitFor()
   await target('rig-build').click();await target('rig-approve').waitFor();await target('rig-approve').click();await dialog.waitFor({state:'hidden'})
   console.log('DDAY multi-layer: default 64 cap, six meaningful parts, 15 ordered ImageGen outputs, fixed previous layers, grouped watch/button pixels, completed PSD and native rig')
  }catch(e){console.error(await page.locator('body').innerText());throw e}
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100})}
