import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import sharp from 'sharp'
const dir=mkdtempSync(join(tmpdir(),'Dive anchored ')),port=process.env.WD_ANCHOR_TEST_PORT||'47861',origin='http://127.0.0.1:'+port
const rectangle=(x:number,y:number,w:number,h:number)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const plan={parts:[
 {id:'body',name:'Body',role:'torso',side:'center',parentId:null,zOrder:1,points:rectangle(.3,.2,.4,.6),pivot:[.5,.4]},
 {id:'arm',name:'Arm',role:'forearm',side:'left',parentId:'body',zOrder:2,points:rectangle(.15,.42,.7,.16),pivot:[.5,.5]}
]}
const order={parts:[
 {id:'body',zOrder:1,parentId:null,pivot:[.5,.4],occludedBy:['arm'],repairPoints:rectangle(.3,.42,.4,.16)},
 {id:'arm',zOrder:2,parentId:'body',pivot:[.5,.5]}
]}
const sourcePng=await sharp(Buffer.from('<svg width="100" height="100"><rect width="100" height="100" fill="#f2c1aa"/><rect x="30" y="20" width="40" height="60" fill="#975544"/><rect x="15" y="42" width="70" height="16" fill="#abcdef"/></svg>')).png().toBuffer()
const source=join(dir,'source.png'),repair=join(dir,'repair.png');writeFileSync(source,sourcePng)
writeFileSync(repair,await sharp({create:{width:100,height:100,channels:4,background:{r:151,g:85,b:68,alpha:1}}}).png().toBuffer())
const win=process.platform==='win32',target=win?join(dir,'node_modules','@anthropic-ai','claude-code'):dir
mkdirSync(target,{recursive:true});if(win)writeFileSync(join(dir,'claude.cmd'),'exit 1')
writeFileSync(join(target,win?'cli.js':'claude'),`#!${process.execPath}\nconst args=process.argv.slice(2),fs=require('node:fs');if(args[0]==='--version')console.log('Claude fixture 1');else if(args.includes('--help'))console.log('--print --restricted --safe-mode --tools --disallowed-tools --strict-mcp-config --mcp-config --permission-mode --permission-prompts --input-format --output-format --no-session-persistence --disable-slash-commands --max-turns --no-chrome');else if(args[0]==='auth')console.log('{"loggedIn":true}');else{const m=JSON.parse(fs.readFileSync(0,'utf8')),prompt=m.message.content[0].text,images=m.message.content.filter(x=>x.type==='image');let answer;if(prompt.startsWith('You are Wallpaperdive')){if(images.length)throw Error('planner image leak');answer={goal:'원본 위치 유지',answer:'',steps:[{op:'rig_character',label:'고정 좌표 리깅',layer:'selected',method:'anchored',brief:'보이는 팔과 몸통 원위치 보존'}]}}else if(prompt.includes('ONLY visible source segmentation')){if(images.length!==1)throw Error('visible cut references');answer={plan:${JSON.stringify({parts:[plan.parts[0],{...plan.parts[1],zOrder:1}]})}}}else if(prompt.startsWith('You are a second-stage occlusion')){if(images.length!==2)throw Error('order must compare actual mask map');const png=Buffer.from(images[1].source.data,'base64');if(png.readUInt32BE(16)!==100||png.readUInt32BE(20)!==100)throw Error('mask coordinate mismatch');answer=prompt.includes("previousCandidate")?${JSON.stringify(order)}:${JSON.stringify({parts:[order.parts[0],{...order.parts[1],zOrder:1}]})}}else throw Error('unexpected fixture request');console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture-claude'}));console.log(JSON.stringify({type:'result',subtype:'success',result:JSON.stringify(answer)}));}`,{mode:0o755})
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects'),WALLPAPERDIVE_LOG:'normal'},stdio:['ignore','pipe','inherit']})
try{
 let log='';server.stdout.on('data',v=>log+=String(v));const deadline=Date.now()+20000
 while(!log.includes('Wallpaperdive '+origin)&&Date.now()<deadline){if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))}
 assert(log.includes('Wallpaperdive '+origin))
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(10000)
  await page.addInitScript(()=>{
   const start=OscillatorNode.prototype.start
   ;(window as any).__approvalNotes=0
   OscillatorNode.prototype.start=function(...args:Parameters<OscillatorNode['start']>){(window as any).__approvalNotes++;return start.apply(this,args)}
  })
  const notes=()=>page.evaluate(()=>(window as any).__approvalNotes as number)
  await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
  await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
  await page.getByLabel('에셋 분류').selectOption('캐릭터')
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click();await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="대화 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='claude'&&!(x as HTMLOptionElement).disabled))
  await page.getByLabel('대화 제공자').selectOption('claude')
  const agent=page.getByRole('complementary',{name:'Dive 플로팅 채팅'}),status=agent.getByRole('status')
  await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click();await agent.getByLabel('Dive 비전 계획 및 SAM 수정 이미지 전송').uncheck();await agent.getByLabel('Dive 요청',{exact:true}).fill('원본 위치 고정 분절 및 가려진 영역만 복원');await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'}),state=(name:string)=>dialog.locator('[data-agent-state="'+name+'"]:visible')
  const gate=async(id:string,description:RegExp)=>{await status.getByText(description).waitFor();await dialog.locator('[data-agent-target="'+id+'"]').click()}
  await status.getByText(/보이는 원본 파트 분절 분석 승인/).waitFor()
  await page.waitForFunction(()=>(window as any).__approvalNotes===1)
  await page.waitForTimeout(450);assert.equal(await notes(),1,'no repeated notification while waiting')
  await gate('rig-analyze',/보이는 원본 파트 분절 분석 승인/)
  await dialog.getByRole('alert').filter({hasText:/parts.1.zOrder/}).waitFor()
  const editor=dialog.getByLabel('의미 계획 JSON'),rejected=JSON.parse(await editor.inputValue())
  assert.equal(rejected.parts.length,2);assert.equal(rejected.parts[1].id,'arm');assert.equal(rejected.parts[1].zOrder,1)
  assert(await dialog.locator('[data-agent-target="rig-split"]').isDisabled())
  await editor.fill(JSON.stringify(plan));await dialog.getByRole('button',{name:'JSON 계획 적용'}).click()
  await gate('rig-split',/원본 위치 고정 분절 검수 승인/)
  await state('anchor-cut').waitFor()
  await dialog.getByText(/정지 원본 픽셀 일치 100.00%/).waitFor()
  const foreground=await dialog.getByAltText('원본 좌표 고정 전경 미리보기').getAttribute('src')
  const cut=await (await page.request.get(origin+foreground)).body(),cutPixels=await sharp(cut).ensureAlpha().raw().toBuffer()
  assert.equal(cutPixels[3],0,'opaque poster base excluded from anchored foreground')
  await dialog.getByRole('button',{name:'픽셀 배정 지도'}).click()
  await dialog.getByAltText('픽셀 배정 지도').waitFor()
  const mapUrl=await dialog.getByAltText('픽셀 배정 지도').getAttribute('src')
  const mapPng=await (await page.request.get(origin+mapUrl)).body()
  assert.equal((await sharp(mapPng).metadata()).width,100)
  await dialog.getByRole('button',{name:'고정 전경',exact:true}).click()
  const mute=agent.getByRole('button',{name:'Dive 승인 알림음'})
  await status.getByText(/고정 분절 기준 가림·관절 분석 승인/).waitFor()
  await page.waitForTimeout(400)
  await mute.click();assert.equal(await mute.getAttribute('aria-pressed'),'false')
  const muted=await notes()
  await gate('anchor-order',/고정 분절 기준 가림·관절 분석 승인/)
  await dialog.getByRole('alert').filter({hasText:/parts.1.zOrder/}).waitFor()
  const orderEditor=dialog.getByLabel('가림·관절 계획 JSON')
  assert.equal(JSON.parse(await orderEditor.inputValue()).parts[1].zOrder,1)
  assert.equal(await state('anchor-order-ready').count(),0)
  assert.deepEqual(await (await page.request.get(origin+foreground)).body(),cut,'failed order leaves original cut intact')
  await dialog.getByRole('button',{name:'가림·관절 JSON 검증',exact:true}).click()
  await dialog.getByRole('alert').filter({hasText:/parts.1.zOrder/}).waitFor()
  await dialog.getByRole('button',{name:'AI 가림·관절 계획 수정',exact:true}).click()
  await state('anchor-order-ready').waitFor()
  await status.getByText(/가림 순서와 숨은 영역 마스크 승인/).waitFor()
  await page.waitForTimeout(450);assert.equal(await notes(),muted,'muted gate produces no sound')
  await mute.click();assert.equal(await mute.getAttribute('aria-pressed'),'true')
  await gate('anchor-apply',/가림 순서와 숨은 영역 마스크 승인/)
  await state('anchor-occlusion').waitFor()
  await dialog.getByRole('button',{name:'다음 미복원 부위 선택: Body'}).click()
  await dialog.locator('input[type=file][accept="image/png"]').setInputFiles(repair)
  await dialog.getByText(/미복원 대상 0개/).waitFor()
  await dialog.getByText(/정지 원본 픽셀 일치 100.00%/).waitFor()
  await gate('anchor-finish',/필요한 숨은 영역만 AI 또는 파일로 복원한 뒤 검수 완료 승인/)
  await gate('rig-build',/합성 결과 검수 및 OpenBone 리깅 승인/)
  await gate('rig-approve',/리깅 프리뷰 검토 및 프로젝트 등록 승인/)
  await status.getByText(/계획 실행 완료/).waitFor()
  await page.getByText('저장됨',{exact:true}).waitFor()
  const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const call=async(route:string,body:unknown={})=>{const res=await page.request.post(origin+'/'+route,{headers:auth,data:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(route+': '+result.error);return result}
  const id=(await call('list')).projects[0].id,p=(await call('open',{id})).project,rig=p.layers.find((l:any)=>l.boneRig)
  assert(rig&&!rig.boneRig.parts.some((x:any)=>x.role==='base'))
  assert(p.layers.some((v:any)=>v.assetId===rig.assetId&&!v.visible))
  assert.deepEqual(rig.boneRig.plan.parts.map((x:any)=>x.points),plan.parts.map(x=>x.points))
  const asset=p.assets.find((a:any)=>a.id===rig.assetId);assert.deepEqual(await (await page.request.get(origin+'/image/'+id+'/'+asset.id)).body(),sourcePng)
  await mute.click();await page.reload()
  await mute.waitFor();assert.equal(await mute.getAttribute('aria-pressed'),'false','mute survives reload')
  assert.deepEqual(errors,[])
  console.log('Anchored browser: fixed visible cut (100% source) → mask-based order → hidden-only PNG merge → OpenBone, original preserved and poster background excluded')
 }finally{await browser.close()}
}finally{server.kill();if(server.exitCode===null&&server.signalCode===null)await once(server,'exit');rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
