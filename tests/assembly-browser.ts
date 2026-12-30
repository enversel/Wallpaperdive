import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import sharp from 'sharp'
const dir=mkdtempSync(join(tmpdir(),'Dive assembly ')),port=process.env.WD_ASSEMBLY_TEST_PORT||'47857',origin='http://127.0.0.1:'+port
const sourcePng=await sharp(Buffer.from('<svg width="100" height="100"><rect x="35" y="25" width="30" height="55" fill="#955544"/><rect x="15" y="42" width="70" height="16" fill="#ddcc88"/></svg>')).png().toBuffer()
// Generated-like sheet with >512 isolated 1/255-alpha specks and a faint bridge.
const sheetRaw=await sharp(Buffer.from('<svg width="130" height="100"><rect x="3" y="3" width="30" height="55" fill="#955544"/><rect x="45" y="3" width="70" height="16" fill="#ddcc88"/></svg>')).ensureAlpha().raw().toBuffer()
for(let y=62;y<100;y+=3)for(let x=0;x<130;x+=3)sheetRaw.set([255,0,45,1],4*(y*130+x))
for(let x=33;x<45;x++)sheetRaw.set([255,0,45,1],4*(10*130+x))
const sheetPng=await sharp(sheetRaw,{raw:{width:130,height:100,channels:4}}).png().toBuffer()
const source=join(dir,'source.png'),sheet=join(dir,'sheet.png');writeFileSync(source,sourcePng);writeFileSync(sheet,sheetPng)
const plan={parts:[
 {id:'torso',name:'Torso',role:'torso',parentId:null,side:'center',zOrder:1,components:[1],target:{x:.35,y:.25,width:.3,height:.55},pivot:[.5,.6],rotation:0},
 {id:'arm',name:'Arm',role:'forearm',parentId:'torso',side:'right',zOrder:2,components:[2],target:{x:.15,y:.42,width:.7,height:.16},pivot:[.5,.5],rotation:0},
],ignored:[]}
const win=process.platform==='win32',target=win?join(dir,'node_modules','@anthropic-ai','claude-code'):dir
mkdirSync(target,{recursive:true});if(win)writeFileSync(join(dir,'claude.cmd'),'exit 1')
writeFileSync(join(target,win?'cli.js':'claude'),`#!${process.execPath}\nconst args=process.argv.slice(2),fs=require('node:fs');if(args[0]==='--version')console.log('Claude fixture 1');else if(args.includes('--help'))console.log('--print --restricted --safe-mode --tools --disallowed-tools --strict-mcp-config --mcp-config --permission-mode --permission-prompts --input-format --output-format --no-session-persistence --disable-slash-commands --max-turns --no-chrome');else if(args[0]==='auth')console.log('{"loggedIn":true}');else{const m=JSON.parse(fs.readFileSync(0,'utf8'));const images=m.message.content.filter(x=>x.type==='image').length;const reviewing=images===3;if(!reviewing&&(images!==2||!m.message.content[0].text.includes('exact supplied component inventory')))throw Error('assembly references missing');console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture-claude'}));const answer=reviewing?{verdict:'needs_revision',findings:[{area:'joints',severity:'major',detail:'관절 위치 확인'}],suggestedPlan:${JSON.stringify({...plan,parts:[plan.parts[0],{...plan.parts[1],target:{...plan.parts[1].target,x:.16}}]})}}:${JSON.stringify(plan)};setTimeout(()=>console.log(JSON.stringify({type:'result',subtype:'success',result:JSON.stringify(answer)})),reviewing?100:1800);}`,{mode:0o755})
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const startServer=()=>spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects'),WALLPAPERDIVE_LOG:'normal'},stdio:['ignore','pipe','inherit']})
let server=startServer()
async function ready(){
 let log='';server.stdout.on('data',v=>log+=String(v));const deadline=Date.now()+20000
 while(!log.includes('Wallpaperdive '+origin)&&Date.now()<deadline){if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))}
 assert(log.includes('Wallpaperdive '+origin))
}
async function stopServer(){server.kill();if(server.exitCode===null&&server.signalCode===null)await once(server,'exit')}
try{
 await ready()
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(10000)
  await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
  await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
  await page.getByLabel('에셋 분류').selectOption('캐릭터')
  await page.getByRole('button',{name:'CLI 연결',exact:true}).first().click();await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="대화 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='claude'&&!(x as HTMLOptionElement).disabled))
  await page.getByLabel('대화 제공자').selectOption('claude')
  await page.locator('.assistant textarea').fill('가려진 몸통과 팔 완전 복원');await page.getByRole('button',{name:'Dive 제작 시작',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'}),state=(name:string)=>dialog.locator('[data-agent-state="'+name+'"]:visible')
  await dialog.locator('[data-agent-target="sheet-start"]').click();await state('sheet-ready').waitFor()
  await dialog.getByLabel('복원 파트 시트 PNG').setInputFiles(sheet);await state('sheet-preview').waitFor()
  await dialog.getByRole('link',{name:'복원 시트 PNG 다운로드'}).waitFor()
  await dialog.locator('[data-agent-target="sheet-approve"]').click();await state('sheet-approved').waitFor()
  await dialog.getByText(/미세 알파 노이즈가 많아 16\/255/).waitFor()
  await dialog.getByRole('link',{name:'복원 시트 PNG 다운로드'}).waitFor()
  const approvedUrl=await dialog.getByRole('link',{name:'복원 시트 PNG 다운로드'}).getAttribute('href')
  assert.deepEqual(await (await page.request.get(origin+approvedUrl)).body(),sheetPng)
  // Cancel a quiet in-flight CLI turn, retain the approved PNG, then retry.
  await dialog.locator('[data-agent-target="sheet-analyze"]').click()
  await dialog.locator('[data-job-elapsed]').filter({hasText:/0:01/}).waitFor()
  await dialog.getByRole('button',{name:'중지',exact:true}).click()
  await dialog.getByRole('alert').getByText('작업 취소됨',{exact:true}).waitFor()
  await state('sheet-approved').waitFor()
  assert.deepEqual(await (await page.request.get(origin+approvedUrl)).body(),sheetPng)
  await page.waitForTimeout(500)
  await dialog.locator('[data-agent-target="sheet-analyze"]').click();await state('sheet-plan').waitFor()
  // The user's duplicate/unassigned error is diagnosed inline, no invalid
  // request ever reaches the server; selecting a component transfers ownership.
  await dialog.getByText('고급 조립 계획 JSON 편집',{exact:true}).click()
  await dialog.getByLabel('조립 계획 JSON').fill(JSON.stringify({...plan,parts:[plan.parts[0],{...plan.parts[1],components:[1]}]}))
  await dialog.getByRole('button',{name:'조립 JSON 계획 적용'}).click()
  const audit=dialog.getByLabel('조각 배정 검수')
  await audit.getByText(/중복 배정: 1.*미배정: 2/).waitFor()
  assert(await dialog.locator('[data-agent-target="sheet-prepare"]').isDisabled())
  await dialog.getByRole('button',{name:'Arm',exact:true}).click()
  await dialog.getByRole('button',{name:'2번 · 미배정',exact:true}).click()
  await dialog.getByRole('button',{name:/^1번 · /}).click()
  await audit.getByText(/조각 배정 검수 통과/).waitFor()
  await dialog.locator('[data-agent-target="sheet-prepare"]').click();await state('sheet-composite').waitFor()
  await dialog.getByText(/동일 픽셀 보존 방식 아님/).waitFor()
  await dialog.locator('[data-agent-target="sheet-review"]').click();await state('sheet-reviewed').waitFor()
  await dialog.getByText('AI 비교 검수: 수정 권장',{exact:true}).waitFor()
  await dialog.getByAltText('원본 비교').waitFor();await dialog.getByAltText('합성 비교').waitFor()
  await dialog.getByRole('button',{name:'검수 수정안으로 계획 다시 열기'}).click();await state('sheet-plan').waitFor()
  const jsonPanel=dialog.getByLabel('조립 계획 JSON')
  if(!await jsonPanel.isVisible())await dialog.getByText('고급 조립 계획 JSON 편집',{exact:true}).click()
  await dialog.getByRole('button',{name:'조립 계획 가져오기'}).click()
  assert.equal(JSON.parse(await jsonPanel.inputValue()).parts[1].target.x,.16)
  await jsonPanel.fill(JSON.stringify(plan));await dialog.getByRole('button',{name:'조립 JSON 계획 적용'}).click()
  await dialog.locator('[data-agent-target="sheet-prepare"]').click();await state('sheet-composite').waitFor()
  const build=async()=>{await dialog.getByRole('button',{name:'OpenBone 자동 리깅 및 프리뷰'}).click();await dialog.getByLabel('OpenBone 반응형 미리보기').waitFor()}
  await build()
  // Reproduce the reported blank screen: exit both living and static previews.
  await dialog.getByRole('button',{name:'모션/복원 다시 편집'}).click()
  await state('sheet-composite').waitFor()
  assert.match((await dialog.getByAltText('분절 미리보기').getAttribute('src'))!,/dive-composite/)
  await dialog.getByRole('button',{name:'계획 수정',exact:true}).click();await state('sheet-plan').waitFor()
  assert.deepEqual(await (await page.request.get(origin+approvedUrl)).body(),sheetPng)
  await dialog.locator('[data-agent-target="sheet-prepare"]').click();await state('sheet-composite').waitFor()
  await build()
  await dialog.getByRole('button',{name:'정지 포즈 검수'}).click();await dialog.getByAltText('OpenBone 정지 포즈').waitFor()
  await dialog.getByRole('button',{name:'모션/복원 다시 편집'}).click();await state('sheet-composite').waitFor()
  assert.match((await dialog.getByAltText('분절 미리보기').getAttribute('src'))!,/dive-composite/)
  // Reload before final registration; the original project remains saved,
  // while the explicitly approved sheet and validated plan can be recovered.
  await stopServer();server=startServer();await ready()
  await page.reload();await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()
  await page.getByRole('button',{name:'Dive 자동 리깅',exact:true}).click();await page.locator('[data-agent-target=legacy-rig]').click()
  await dialog.locator('[data-agent-target="sheet-start"]').click();await state('sheet-ready').waitFor()
  await dialog.getByRole('button',{name:'최근 복원 시트·조립 초안 복구'}).click();await state('sheet-plan').waitFor()
  const recoveredUrl=await dialog.getByRole('link',{name:'복원 시트 PNG 다운로드'}).getAttribute('href')
  assert.deepEqual(await (await page.request.get(origin+recoveredUrl)).body(),sheetPng)
  await dialog.locator('[data-agent-target="sheet-prepare"]').click();await state('sheet-composite').waitFor()
  await build()
  await dialog.getByRole('button',{name:'리깅 승인 및 등록'}).click();await dialog.waitFor({state:'detached'})
  await page.getByText('저장됨',{exact:true}).waitFor()
  const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const call=async(route:string,body:unknown={})=>{const res=await page.request.post(origin+'/'+route,{headers:auth,data:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(route+': '+result.error);return result}
  const id=(await call('list')).projects[0].id,p=(await call('open',{id})).project,rig=p.layers.find((l:any)=>l.boneRig)
  assert(rig?.boneRig.assembly);assert(p.layers.some((v:any)=>v.assetId===rig.assetId&&!v.visible));assert(p.assets.some((x:any)=>x.id===rig.boneRig.assembly.sheetAssetId))
  assert.deepEqual(rig.boneRig.assembly.plan,plan)
  const backup=await call('backup',{id,revision:p.revision}),copy=await call('import',backup);assert.deepEqual(copy.layers,p.layers)
  const out=await call('export',{id,revision:p.revision});assert.doesNotMatch(readFileSync(join(out.dir,'scene.js'),'utf8'),/sheetAssetId|assembly/);assert(out.files.includes('rig-textures.js'))
  await page.reload();await page.getByText(/OpenBone · source/).first().waitFor()
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click();await page.getByRole('button',{name:'Dive 리깅 다시 편집',exact:true}).click();await page.locator('[data-agent-target=legacy-rig]').click();await state('sheet-ready').waitFor()
  await dialog.getByRole('button',{name:'저장된 복원 시트·조립 계획 다시 열기'}).click();await state('sheet-preview').waitFor()
  await dialog.locator('[data-agent-target="sheet-approve"]').click();await state('sheet-plan').waitFor()
  const diagnostic=await call('diagnostic/client-error',{scope:'dive-workshop',name:'TypeError'})
  assert.match(diagnostic.diagnostic,/^[a-f0-9]{8}$/)
  const privateRejected=await page.request.post(origin+'/diagnostic/client-error',{headers:auth,data:JSON.stringify({scope:'dive-workshop',name:'TypeError',stack:'PRIVATE_TEST_STACK'})})
  assert.equal(privateRejected.status(),400)
  const diagnosticText=readFileSync(join(dir,'projects','logs','Wallpaperdive.log'),'utf8'),diagnostics=diagnosticText.trim().split('\n').map(line=>JSON.parse(line))
  const inventory=diagnostics.find(entry=>entry.phase==='sheet-inventory'&&entry.stats?.alphaThreshold===16)
  assert(inventory&&inventory.stats.components===2&&inventory.stats.omittedPixels>512)
  assert(diagnostics.some(entry=>entry.phase==='request-end'&&entry.request===inventory.request&&entry.outcome==='ok'))
  assert(diagnostics.some(x=>x.phase==='sheet-recovery'&&x.outcome==='ok'))
  assert(diagnostics.some(x=>x.phase==='client-error'&&x.reason==='dive-render'&&x.error?.name==='TypeError'))
  assert(!diagnosticText.includes('PRIVATE_TEST_STACK'))
  assert(!diagnosticText.includes('가려진 몸통과 팔 완전 복원')&&!diagnosticText.includes(dir)&&!diagnosticText.includes(auth['X-WD']))
  assert.deepEqual(errors,[]);console.log('Independent sheet browser: import → verified alpha components → non-Codex vision with 2 references → placement approval → real rig approval → live/static re-edit → server restart and exact sheet/plan recovery → source + sheet retained → backup/export → reopen plan passed')
 }finally{await browser.close()}
}finally{await stopServer();rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
