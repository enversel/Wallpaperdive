import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import sharp from 'sharp'
import {installFake} from './fakeCodex'
const dir=mkdtempSync(join(tmpdir(),'Dive assembly ')),port=process.env.WD_AGENT_SHEET_TEST_PORT||'47858',origin='http://127.0.0.1:'+port
const sourcePng=await sharp(Buffer.from('<svg width="100" height="100"><rect x="35" y="25" width="30" height="55" fill="#955544"/><rect x="15" y="42" width="70" height="16" fill="#ddcc88"/></svg>')).png().toBuffer()
const sheetPng=await sharp(Buffer.from('<svg width="130" height="100"><rect x="3" y="3" width="30" height="55" fill="#955544"/><rect x="45" y="3" width="70" height="16" fill="#ddcc88"/></svg>')).png().toBuffer()
const source=join(dir,'source.png');writeFileSync(source,sourcePng);installFake(dir,sheetPng)
const plan={parts:[
 {id:'torso',name:'Torso',role:'torso',parentId:null,side:'center',zOrder:1,components:[1],target:{x:.35,y:.25,width:.3,height:.55},pivot:[.5,.6],rotation:0},
 {id:'arm',name:'Arm',role:'forearm',parentId:'torso',side:'right',zOrder:2,components:[2],target:{x:.15,y:.42,width:.7,height:.16},pivot:[.5,.5],rotation:0},
],ignored:[]}
const win=process.platform==='win32',target=win?join(dir,'node_modules','@anthropic-ai','claude-code'):dir
mkdirSync(target,{recursive:true});if(win)writeFileSync(join(dir,'claude.cmd'),'exit 1')
writeFileSync(join(target,win?'cli.js':'claude'),`#!${process.execPath}\nconst args=process.argv.slice(2),fs=require('node:fs');if(args[0]==='--version')console.log('Claude fixture 1');else if(args.includes('--help'))console.log('--print --restricted --safe-mode --tools --disallowed-tools --strict-mcp-config --mcp-config --permission-mode --permission-prompts --input-format --output-format --no-session-persistence --disable-slash-commands --max-turns --no-chrome');else if(args[0]==='auth')console.log('{"loggedIn":true}');else{const m=JSON.parse(fs.readFileSync(0,'utf8'));const prompt=m.message.content[0].text;let answer;if(prompt.startsWith('You are Wallpaperdive')){if(m.message.content.length!==1)throw Error('planner cannot have images');const q=JSON.parse(prompt.slice(prompt.lastIndexOf('\\n')+1));if(q.context.imageProvider!=='codex'||!q.context.restoredSheet)throw Error('sheet workflow unavailable');answer={goal:'복원하고 조립',answer:'',steps:[{op:'rig_character',label:'복원 시트 기반 제작',layer:'selected',method:'restored_sheet',brief:'가려진 몸통과 팔을 만들어 원본 자세에 조립'},{op:'create_motion',label:'Idle 조정',layer:'selected',name:'Idle',duration:6,brief:'편안한 기본 자세'},{op:'create_motion',label:'Reaction 제작',layer:'selected',name:'Reaction',duration:2,brief:'팔을 흔들고 돌아오기'},{op:'assign_click',label:'캐릭터 전체 클릭',layer:'selected',name:'전체 캐릭터',animation:'Reaction',part:'whole_character'}]};}else if(prompt.startsWith('You are a motion director')){const ctx=JSON.parse(prompt.slice(prompt.lastIndexOf('\\n')+1)),a=ctx.animations[0],b=ctx.bones.find(x=>x.slots.some(s=>s.startsWith('forearm')))||ctx.bones[1];answer={ops:[{op:'setKeys',bone:b.id,animation:a.id,property:'rotation',keys:[{time:0,value:b.rotation},{time:a.duration/2,value:b.rotation+12},{time:a.duration,value:b.rotation}]}]};}else{if(m.message.content.filter(x=>x.type==='image').length!==2||!prompt.includes('exact supplied component inventory'))throw Error('assembly references missing');answer=${JSON.stringify(plan)}};console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture-claude'}));const complete=()=>console.log(JSON.stringify({type:'result',subtype:'success',result:JSON.stringify(answer)}));if(prompt.includes('exact supplied component inventory'))setTimeout(complete,1800);else complete();}`,{mode:0o755})
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects')},stdio:['ignore','pipe','inherit']})
try{
 let log='';server.stdout.on('data',v=>log+=String(v));const deadline=Date.now()+20000
 while(!log.includes('Wallpaperdive '+origin)&&Date.now()<deadline){if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))}
 assert(log.includes('Wallpaperdive '+origin))
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(10000)
  await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
  await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
  await page.getByLabel('에셋 분류').selectOption('캐릭터')
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click();await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="대화 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='claude'&&!(x as HTMLOptionElement).disabled))
  await page.getByLabel('대화 제공자').selectOption('claude')

  await page.getByLabel('이미지 제공자').selectOption('codex')
  const agent=page.getByRole('complementary',{name:'Dive 플로팅 채팅'}),status=agent.getByRole('status')
  await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click();await agent.getByLabel('Dive 요청',{exact:true}).fill('가려진 파트까지 복원하고 조립해 주세요');await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'}),state=(name:string)=>dialog.locator('[data-agent-state="'+name+'"]:visible')
  const gate=async(id:string,description:RegExp)=>{
   await status.getByText(description).waitFor()
   await page.locator('.dive-agent-pointer').waitFor()
   await dialog.locator('[data-agent-target="'+id+'"]').click()
  }
  // No manual sheet start, prompt entry, or rig build. Every AI call and
  // significant result approval uses the existing explicit UI gate.
  await state('sheet-ready').waitFor()
  assert.equal(await dialog.getByLabel('Dive 제작 요청').inputValue(),'가려진 몸통과 팔을 만들어 원본 자세에 조립')
  await gate('sheet-generate',/복원 파트 시트 이미지 생성 승인/)
  await state('sheet-preview').waitFor()
  await gate('sheet-approve',/투명 파트 시트 검수 및 승인/)
  await state('sheet-approved').waitFor()
  await gate('sheet-analyze',/원본과 시트를 선택한 비전 모델에 전송 승인/)
  await dialog.locator('.dive-workshop[data-agent-job="busy"]').waitFor()
  // Simulate a quiet 16-minute turn at the browser clock without consuming
  // real wall time or a live account. The old 15-minute gate would fail.
  await page.evaluate(()=>{const w=window as any;w.originalDateNow=Date.now;Date.now=()=>w.originalDateNow()+16*60_000})
  await state('sheet-plan').waitFor()
  await page.evaluate(()=>{const w=window as any;Date.now=w.originalDateNow;delete w.originalDateNow})
  await gate('sheet-prepare',/파트 위치·가림·관절 계획 합성 승인/)
  await gate('rig-build',/합성 결과 검수 및 OpenBone 리깅 승인/)
  await gate('rig-approve',/리깅 프리뷰 검토 및 프로젝트 등록 승인/)
  const approveMotion=async(desc:RegExp)=>{await status.getByText(desc).waitFor({timeout:30_000});await agent.locator('[data-agent-target="agent-approve"]').click()}
  await approveMotion(/기존 Idle 애니메이션 수정 요청/)
  await approveMotion(/Idle 애니메이션 제안을 승인/)
  await approveMotion(/새 애니메이션 제작 요청/)
  await approveMotion(/Reaction 애니메이션 제안을 승인/)
  await status.getByText(/계획 실행 완료/).waitFor()
  await page.getByText('저장됨',{exact:true}).waitFor()
  const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const call=async(route:string,body:unknown={})=>{const res=await page.request.post(origin+'/'+route,{headers:auth,data:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(route+': '+result.error);return result}
  const id=(await call('list')).projects[0].id,p=(await call('open',{id})).project,rig=p.layers.find((l:any)=>l.boneRig)
  assert(rig?.boneRig.assembly);assert(p.layers.some((v:any)=>v.assetId===rig.assetId&&!v.visible));assert(p.assets.some((x:any)=>x.id===rig.boneRig.assembly.sheetAssetId))
  assert.deepEqual(rig.boneRig.assembly.plan,plan)
  const idle=rig.boneRig.document.animations.filter((a:any)=>a.name==='Idle'),reaction=rig.boneRig.document.animations.find((a:any)=>a.name==='Reaction')
  assert.equal(idle.length,1);assert(reaction?.timelines.length)
  const zone=rig.rigClickRegions[0];assert.equal(zone.animation,reaction.id);assert.equal(zone.area,'rect')
  assert(Math.abs(zone.hw-.7)<.001&&Math.abs(zone.hh-.55)<.001,'whole character bounds')
  const backup=await call('backup',{id,revision:p.revision}),copy=await call('import',backup);assert.deepEqual(copy.layers,p.layers)
  const out=await call('export',{id,revision:p.revision});assert.doesNotMatch(readFileSync(join(out.dir,'scene.js'),'utf8'),/sheetAssetId|assembly/);assert(out.files.includes('rig-textures.js'))
  await page.reload();await page.getByText(/OpenBone · source/).first().waitFor()
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click();await page.getByRole('button',{name:'Dive 리깅 다시 편집',exact:true}).click();await state('sheet-ready').waitFor()
  await dialog.getByRole('button',{name:'저장된 복원 시트·조립 계획 다시 열기'}).click();await state('sheet-preview').waitFor()
  await dialog.locator('[data-agent-target="sheet-approve"]').click();await state('sheet-plan').waitFor()
  assert.deepEqual(errors,[]);console.log('Dive floating restored-sheet browser: Claude plan → Codex ImageGen fixture approved → non-Codex vision with two references approved → placement → auto-rig → project approval, preservation and export passed')
 }finally{await browser.close()}
}finally{server.kill();if(server.exitCode===null&&server.signalCode===null)await once(server,'exit');rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
