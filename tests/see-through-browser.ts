import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,existsSync,cpSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import sharp from 'sharp'
const dir=mkdtempSync(join(tmpdir(),'Dive See-through ')),port=process.env.WD_SEE_TEST_PORT||'47865',origin='http://127.0.0.1:'+port
const rectangle=(x:number,y:number,w:number,h:number)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const sourcePng=await sharp(Buffer.from('<svg width="100" height="100"><rect width="100" height="100" fill="#f2c1aa"/><rect x="30" y="20" width="40" height="60" fill="#975544"/><rect x="15" y="42" width="70" height="16" fill="#abcdef"/><rect x="35" y="80" width="10" height="15" fill="#765432"/><rect x="55" y="80" width="10" height="15" fill="#765432"/></svg>')).png().toBuffer()
const source=join(dir,'source.png'),repair=join(dir,'repair.png');writeFileSync(source,sourcePng)
writeFileSync(repair,await sharp({create:{width:100,height:100,channels:4,background:{r:151,g:85,b:68,alpha:1}}}).png().toBuffer())
const win=process.platform==='win32',target=win?join(dir,'node_modules','@anthropic-ai','claude-code'):dir;mkdirSync(target,{recursive:true});if(win)writeFileSync(join(dir,'claude.cmd'),'exit 1')
const newLegs=[
 {id:'left_thigh',name:'Left leg',role:'thigh',side:'left',parentId:null,zOrder:10,points:rectangle(.34,.78,.12,.18),pivot:[.4,.8]},
 {id:'right_thigh',name:'Right leg',role:'thigh',side:'right',parentId:null,zOrder:11,points:rectangle(.54,.78,.12,.18),pivot:[.6,.8]},
]
writeFileSync(join(target,win?'cli.js':'claude'),`#!${process.execPath}\nconst args=process.argv.slice(2),fs=require('node:fs');if(args[0]==='--version')console.log('Claude fixture 1');else if(args.includes('--help'))console.log('--print --restricted --safe-mode --tools --disallowed-tools --strict-mcp-config --mcp-config --permission-mode --permission-prompts --input-format --output-format --no-session-persistence --disable-slash-commands --max-turns --no-chrome');else if(args[0]==='auth')console.log('{"loggedIn":true}');else{const m=JSON.parse(fs.readFileSync(0,'utf8')),prompt=m.message.content[0].text,images=m.message.content.filter(x=>x.type==='image');let answer;
if(prompt.startsWith('You are Wallpaperdive’s in-app production planner')){answer={goal:'원본 위치 유지',answer:'',steps:[{op:'rig_character',label:'See-through 로컬 추출',layer:'selected',method:'sam',brief:'가림 복원'}]}}
else if(prompt.startsWith('You are Wallpaperdive’s SAM visual correction assistant')){const q=JSON.parse(prompt.slice(prompt.lastIndexOf('\\n')+1));if(q.refineScope!=='st_legwear'||q.audit.kind!=='see-through'||images.length!==3)throw Error('wrong refine evidence');answer={answer:'선택한 다리만 추가 분절합니다.',correction:{kind:'sam_plan',plan:{parts:[...q.plan.parts,...${JSON.stringify(newLegs)}]}}}}
else if(prompt.startsWith('You are a second-stage occlusion')){const q=JSON.parse(prompt.slice(prompt.lastIndexOf('\\n')+1));if(images.length!==3||q.visiblePlan.parts.some(p=>p.id==='st_legwear')||q.visiblePlan.parts.length!==4||!prompt.includes('Attachment 3'))throw Error('wrong depth evidence');answer={parts:q.visiblePlan.parts.map((p,i)=>({id:p.id,parentId:p.id==='st_topwear'||p.id==='st_objects'?null:'st_topwear',zOrder:p.id==='st_objects'?20:i,pivot:p.pivot,...(p.id==='st_topwear'?{occludedBy:['st_objects'],repairPoints:[[.3,.42],[.7,.42],[.7,.58],[.3,.58]]}:{})}))}}
else throw Error('unexpected fixture request: '+prompt.slice(0,90));console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture-claude'}));console.log(JSON.stringify({type:'result',subtype:'success',result:JSON.stringify(answer)}));}`,{mode:0o755})
const mockCwd=join(dir,'app');mkdirSync(join(mockCwd,'scripts'),{recursive:true});cpSync(resolve('dist'),join(mockCwd,'dist'),{recursive:true});cpSync(resolve('samples'),join(mockCwd,'samples'),{recursive:true})
const masks=join(mockCwd,'masks');mkdirSync(masks)
const ownership=Buffer.alloc(10000),depth=Buffer.alloc(40000)
for(let y=0;y<100;y++)for(let x=0;x<100;x++){
 const owner=y>=42&&y<58&&x>=15&&x<85?2:x>=30&&x<70&&y>=20&&y<80?1:y>=80&&y<95&&(x>=35&&x<45||x>=55&&x<65)?3:0
 const i=y*100+x,d=owner===1?190:owner===2?40:owner===3?140:255
 ownership[i]=owner;depth.set([d,d,d,owner?255:0],i*4)
}
const parts=[{id:'st_topwear',name:'topwear',role:'cloth',box:[30,20,70,80],pixels:40*(60-16),depth:190/255},{id:'st_objects',name:'objects',role:'accessory',box:[15,42,85,58],pixels:70*16,depth:40/255},{id:'st_legwear',name:'legwear',role:'leg',box:[35,80,65,95],pixels:20*15,depth:140/255}]
writeFileSync(join(masks,'ownership.png'),await sharp(ownership,{raw:{width:100,height:100,channels:1}}).png().toBuffer())
writeFileSync(join(masks,'depth.png'),await sharp(depth,{raw:{width:100,height:100,channels:4}}).png().toBuffer())
for(const id of ['left_thigh','right_thigh']){
 const mask=Buffer.alloc(10000);for(let y=20;y<100;y++)for(let x=id==='left_thigh'?0:50;x<(id==='left_thigh'?50:100);x++)mask[y*100+x]=255
 writeFileSync(join(masks,id+'.png'),await sharp(mask,{raw:{width:100,height:100,channels:1}}).png().toBuffer())
}
writeFileSync(join(mockCwd,'scripts','segmentation-engine.mjs'),`import fs from 'node:fs';import path from 'node:path';const [op,req,resp]=process.argv.slice(2);const id='see-through-v3-nf4',sam='efficientsam-ti';if(op==='list')console.log(JSON.stringify({selected:id,engines:[{id,name:'Fixture See-through',requirements:'CUDA',sourceUrl:'https://example.invalid',downloadBytes:1,installed:true,kind:'see-through',provider:'cuda'},{id:sam,name:'Fixture SAM',requirements:'CPU',sourceUrl:'https://example.invalid',downloadBytes:1,installed:true,kind:'sam'}]}));else if(op==='see-through'){const input=JSON.parse(fs.readFileSync(req,'utf8'));if(input.engineId!==id||input.resolution!==1280)throw Error('invalid See-through request');for(const f of ['ownership.png','depth.png'])fs.copyFileSync(path.join('masks',f),path.join(path.dirname(resp),f));fs.writeFileSync(resp,JSON.stringify({width:100,height:100,parts:${JSON.stringify(parts)},engineId:id,provider:'cuda',overlapPixels:640,unassignedPixels:${10000-parts.reduce((n,p)=>n+p.pixels,0)},ownerFile:'ownership.png',depthFile:'depth.png'}));fs.appendFileSync('calls.log','see\\n')}else if(op==='predict'){const input=JSON.parse(fs.readFileSync(req,'utf8'));if(input.engineId!==sam||input.parts.length!==2||input.parts.some(p=>!['left_thigh','right_thigh'].includes(p.id)))throw Error('SAM touched unchanged parts');const parts=input.parts.map(p=>{const maskPath=path.join(path.dirname(resp),p.id+'.png');fs.copyFileSync(path.join('masks',p.id+'.png'),maskPath);return {id:p.id,maskPath,score:.95}});fs.writeFileSync(resp,JSON.stringify({width:100,height:100,parts,engineId:sam,provider:'cpu'}));fs.appendFileSync('calls.log','sam\\n')}else throw Error('unsupported')`)
const require=createRequire(import.meta.url)
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const server=spawn(process.execPath,['--import',pathToFileURL(require.resolve('tsx')).href,resolve('apps/server/index.ts')],{cwd:mockCwd,env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects'),WALLPAPERDIVE_LOG:'normal'},stdio:['ignore','pipe','inherit']})
try{
 let log='';server.stdout.on('data',v=>log+=String(v));const deadline=Date.now()+20000
 while(!log.includes('Wallpaperdive '+origin)&&Date.now()<deadline){if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))}
 assert(log.includes('Wallpaperdive '+origin))
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(15000)
  await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
  await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
  await page.getByLabel('에셋 분류').selectOption('캐릭터')
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click();await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="대화 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='claude'&&!(x as HTMLOptionElement).disabled))
  await page.getByLabel('대화 제공자').selectOption('claude')
  const agent=page.getByRole('complementary',{name:'Dive 플로팅 채팅'}),status=agent.getByRole('status')
  await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click();await agent.getByLabel('Dive 요청',{exact:true}).fill('See-through로 분절하고 가려진 영역만 복원');await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'}),state=(name:string)=>dialog.locator('[data-agent-state="'+name+'"]:visible')
  const gate=async(id:string,description:RegExp)=>{await status.getByText(description).waitFor();await dialog.locator('[data-agent-target="'+id+'"]').click()}
  await status.getByText(/보이는 원본 파트 분절 분석 승인/).waitFor()
  await page.waitForFunction(()=>document.querySelector<HTMLSelectElement>('select[aria-label="로컬 SAM 엔진"]')?.value==='see-through-v3-nf4')
  assert.equal(existsSync(join(mockCwd,'calls.log')),false,'no local extraction before approval')
  await gate('rig-analyze',/보이는 원본 파트 분절 분석 승인/)
  await state('anchor-cut').waitFor().catch(async e=>{console.error(await dialog.innerText());throw e})
  await dialog.getByText(/실제 로컬 See-through: Fixture See-through/).waitFor()
  await dialog.getByRole('button',{name:'상대 깊이 지도'}).click()
  const depthURL=await dialog.getByAltText(/See-through 상대 깊이 지도/).getAttribute('src')
  assert.equal((await sharp(await (await page.request.get(origin+depthURL)).body()).metadata()).width,100)
  await dialog.getByRole('button',{name:'고정 전경',exact:true}).click()
  const fgURL=await dialog.getByAltText('원본 좌표 고정 전경 미리보기').getAttribute('src')
  const before=await (await page.request.get(origin+fgURL)).body()
  await dialog.getByLabel('See-through 세분화 범위').selectOption('st_legwear')
  await dialog.getByLabel('See-through 추가 분절 요청').fill('좌우 다리로 나눠줘')
  await dialog.getByRole('button',{name:'선택 영역 AI 분절 힌트 제안'}).click()
  await dialog.getByRole('button',{name:'승인 · 선택 영역 SAM 분절'}).waitFor()
  await dialog.getByRole('button',{name:'승인 · 선택 영역 SAM 분절'}).click()
  await dialog.getByRole('region',{name:'분리 파트 미리보기'}).locator('[data-part-id=left_thigh]').waitFor()
  assert.equal(await dialog.getByRole('region',{name:'분리 파트 미리보기'}).locator('[data-part-id=st_legwear]').count(),0)
  await dialog.getByRole('button',{name:'고정 전경',exact:true}).click()
  const nextURL=await dialog.getByAltText('원본 좌표 고정 전경 미리보기').getAttribute('src')
  assert.deepEqual(await (await page.request.get(origin+nextURL)).body(),before,'scoped SAM preserves every foreground source pixel')
  await gate('anchor-order',/See-through 마스크·깊이 검수 및 가림·관절 분석 승인/)
  await state('anchor-order-ready').waitFor()
  await gate('anchor-apply',/가림 순서와 숨은 영역 마스크 승인/)
  await state('anchor-occlusion').waitFor()
  await dialog.getByRole('button',{name:'다음 미복원 부위 선택: topwear'}).click()
  await dialog.locator('input[type=file][accept="image/png"]').setInputFiles(repair)
  await dialog.getByText(/미복원 대상 0개/).waitFor()
  await gate('anchor-finish',/필요한 숨은 영역만 AI 또는 파일로 복원한 뒤 검수 완료 승인/)
  await gate('rig-build',/합성 결과 검수 및 OpenBone 리깅 승인/)
  await gate('rig-approve',/리깅 프리뷰 검토 및 프로젝트 등록 승인/)
  await status.getByText(/계획 실행 완료/).waitFor()
  assert.deepEqual(errors,[])
  console.log('See-through browser: local semantic/depth, approved scope-only SAM, preserved source, hidden mask repair, OpenBone')
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
