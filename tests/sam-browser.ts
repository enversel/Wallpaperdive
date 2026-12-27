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
const dir=mkdtempSync(join(tmpdir(),'Dive SAM ')),port=process.env.WD_SAM_TEST_PORT||'47862',origin='http://127.0.0.1:'+port
const rectangle=(x:number,y:number,w:number,h:number)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const plan={parts:[
 {id:'body',name:'Body',role:'torso',side:'center',parentId:null,zOrder:1,points:rectangle(.3,.2,.4,.6),pivot:[.5,.4]},
 {id:'arm',name:'Arm',role:'forearm',side:'left',parentId:'body',zOrder:2,points:rectangle(.15,.42,.7,.16),pivot:[.5,.5]}
]}
const initialPlan={parts:[...plan.parts,{id:'hidden_trim',name:'Hidden trim',role:'accessory',side:'center',parentId:null,zOrder:0,points:rectangle(.47,.46,.06,.06),pivot:[.5,.5]},{id:'hidden_brow',name:'Hidden brow',role:'brow',side:'center',parentId:null,zOrder:3,points:rectangle(.35,.22,.06,.02),pivot:[.38,.23]}]}
const order={parts:[
 {id:'body',zOrder:1,parentId:null,pivot:[.5,.4],occludedBy:['arm'],repairPoints:rectangle(.3,.42,.4,.16)},
 {id:'arm',zOrder:2,parentId:'body',pivot:[.5,.5]}
]}
const sourcePng=await sharp(Buffer.from('<svg width="100" height="100"><rect width="100" height="100" fill="#f2c1aa"/><rect x="30" y="20" width="40" height="60" fill="#975544"/><rect x="15" y="42" width="70" height="16" fill="#abcdef"/></svg>')).png().toBuffer()
const source=join(dir,'source.png'),repair=join(dir,'repair.png');writeFileSync(source,sourcePng)
writeFileSync(repair,await sharp({create:{width:100,height:100,channels:4,background:{r:151,g:85,b:68,alpha:1}}}).png().toBuffer())
const win=process.platform==='win32',target=win?join(dir,'node_modules','@anthropic-ai','claude-code'):dir
mkdirSync(target,{recursive:true});if(win)writeFileSync(join(dir,'claude.cmd'),'exit 1')
writeFileSync(join(target,win?'cli.js':'claude'),`#!${process.execPath}\nconst args=process.argv.slice(2),fs=require('node:fs');if(args[0]==='--version')console.log('Claude fixture 1');else if(args.includes('--help'))console.log('--print --restricted --safe-mode --tools --disallowed-tools --strict-mcp-config --mcp-config --permission-mode --permission-prompts --input-format --output-format --no-session-persistence --disable-slash-commands --max-turns --no-chrome');else if(args[0]==='auth')console.log('{"loggedIn":true}');else{const m=JSON.parse(fs.readFileSync(0,'utf8')),prompt=m.message.content[0].text,images=m.message.content.filter(x=>x.type==='image');let answer;if(prompt.startsWith('You are Wallpaperdive’s in-app production planner')){if(images.length!==2)throw Error('planner needs source and current canvas');if(Buffer.from(images[0].source.data,'base64').readUInt32BE(16)!==100)throw Error('wrong selected source');answer={goal:'원본 위치 유지',answer:'',steps:[{op:'rig_character',label:'고정 좌표 리깅',layer:'selected',method:'sam',brief:'보이는 팔과 몸통 원위치 보존'}]}}else if(prompt.includes('ONLY visible source segmentation')){if(images.length!==1)throw Error('visible cut references');answer={plan:${JSON.stringify({parts:[plan.parts[0],{...plan.parts[1],zOrder:1}]})}}}else if(prompt.startsWith('You are Wallpaperdive’s SAM visual correction assistant')){const q=JSON.parse(prompt.slice(prompt.lastIndexOf('\\n')+1));if(q.request==='가려진 장식을 제외해줘'){if(images.length!==2||q.audit||q.plan.parts.length!==4||!q.error.includes('hidden_trim: 앞쪽 파트와 완전히 겹침'))throw Error('initial hint evidence missing');answer={answer:'보이지 않는 장식만 제외합니다.',correction:{kind:'sam_plan',plan:{parts:q.plan.parts.filter(p=>p.id!=='hidden_trim')}}}}else if(q.request==='가려진 눈썹도 제외해줘'){if(images.length!==2||q.audit||q.plan.parts.length!==3||!q.error.includes('hidden_brow: 원본 유효 픽셀 없음')||q.plan.parts.some(p=>p.id==='hidden_trim'))throw Error('latest failed correction not retained');answer={answer:'보이지 않는 눈썹도 제외합니다.',correction:{kind:'sam_plan',plan:{parts:q.plan.parts.filter(p=>p.id!=='hidden_brow')}}}}else{if(images.length!==3||!['몸통의 빠진 부분을 추가해줘','가림 분석 전에 몸통 주변을 다시 확인해줘'].includes(q.request)||q.audit.unassignedPixels<1)throw Error('correction evidence missing');q.plan.parts.find(p=>p.id==='body').samPoints=q.request.startsWith('가림')?[[.35,.25,1],[.01,.01,0],[.02,.02,0]]:[[.35,.25,1],[.01,.01,0]];answer={answer:'몸통 누락 위치를 양성 힌트로 보완합니다.',correction:{kind:'sam_plan',plan:q.plan}}}}else if(prompt.startsWith('You are a second-stage occlusion')){if(images.length!==2)throw Error('order must compare actual mask map');const png=Buffer.from(images[1].source.data,'base64');if(png.readUInt32BE(16)!==100||png.readUInt32BE(20)!==100)throw Error('mask coordinate mismatch');answer=${JSON.stringify(order)}}else throw Error('unexpected fixture request');console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture-claude'}));console.log(JSON.stringify({type:'result',subtype:'success',result:JSON.stringify(answer)}));}`,{mode:0o755})
const mockCwd=join(dir,'app');mkdirSync(join(mockCwd,'scripts'),{recursive:true})
cpSync(resolve('dist'),join(mockCwd,'dist'),{recursive:true});cpSync(resolve('samples'),join(mockCwd,'samples'),{recursive:true})
const fixtureMasks=join(mockCwd,'masks');mkdirSync(fixtureMasks)
const hidden=Buffer.alloc(100*100);for(let y=46;y<52;y++)for(let x=47;x<53;x++)hidden[y*100+x]=255
writeFileSync(join(fixtureMasks,'hidden_trim.png'),await sharp(hidden,{raw:{width:100,height:100,channels:1}}).png().toBuffer())
writeFileSync(join(fixtureMasks,'hidden_brow.png'),await sharp(Buffer.alloc(100*100),{raw:{width:100,height:100,channels:1}}).png().toBuffer())
for(const id of ['body','arm']){
 const mask=Buffer.alloc(100*100)
 for(let y=0;y<100;y++)for(let x=0;x<100;x++)if(id==='body'?x>=30&&x<70&&y>=20&&y<80:x>=15&&x<85&&y>=42&&y<58)mask[y*100+x]=255
 if(id==='body'){mask[19*100+50]=255;mask[25*100+35]=0}
 writeFileSync(join(fixtureMasks,id+'.png'),await sharp(mask,{raw:{width:100,height:100,channels:1}}).png().toBuffer())
 if(id==='body'){mask[25*100+35]=255;writeFileSync(join(fixtureMasks,'body-fixed.png'),await sharp(mask,{raw:{width:100,height:100,channels:1}}).png().toBuffer())}
}
writeFileSync(join(mockCwd,'scripts','segmentation-engine.mjs'),`import fs from 'node:fs';import path from 'node:path';const [op,req,resp]=process.argv.slice(2);const id='efficientsam-ti';if(op==='list')console.log(JSON.stringify({engines:[{id,name:'Fixture SAM',requirements:'CPU',sourceUrl:'https://example.invalid',downloadBytes:0,installed:!fs.existsSync('not-installed')}],selected:id}));else if(op==='predict'){const input=JSON.parse(fs.readFileSync(req,'utf8'));if(input.engineId!==id||![2,3,4].includes(input.parts.length)||input.parts.some(p=>p.box.some(x=>x<0||x>99)))throw Error('invalid source coordinates');const parts=input.parts.map(p=>{const maskPath=path.join(path.dirname(resp),p.id+'.png');fs.copyFileSync(path.join('masks',p.id==='body'&&p.points.some(v=>v[0]===35&&v[1]===25&&v[2]===1)?'body-fixed.png':p.id+'.png'),maskPath);return {id:p.id,maskPath,score:.95}});fs.writeFileSync(resp,JSON.stringify({width:100,height:100,parts,engineId:id,provider:'cpu'}))}else throw Error('unsupported')`)
const require=createRequire(import.meta.url)
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const server=spawn(process.execPath,['--import',pathToFileURL(require.resolve('tsx')).href,resolve('apps/server/index.ts')],{cwd:mockCwd,env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects'),WALLPAPERDIVE_LOG:'normal'},stdio:['ignore','pipe','inherit']})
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
  await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click();await agent.getByLabel('Dive 요청',{exact:true}).fill('원본 위치 고정 분절 및 가려진 영역만 복원');await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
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
  await editor.fill(JSON.stringify(initialPlan).replace('0.3','0.৩'));await dialog.getByRole('button',{name:'JSON 계획 적용'}).click()
  await gate('rig-split',/원본 위치 고정 분절 검수 승인/)
  await dialog.getByRole('alert').filter({hasText:/hidden_trim: 앞쪽 파트와 완전히 겹침/}).waitFor()
  await status.getByText(/막힘/).waitFor()
  if(await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).count())await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click()
  await agent.getByLabel('Dive 요청',{exact:true}).fill('가려진 장식을 제외해줘')
  await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await agent.getByRole('button',{name:'수정안 승인'}).waitFor()
  assert.equal(await state('anchor-cut').count(),0,'no SAM draft until correction approved')
  await agent.getByRole('button',{name:'수정안 승인'}).click()
  await agent.getByText(/승인한 새 위치 힌트를 유지합니다/).waitFor()
  await dialog.getByRole('alert').filter({hasText:/hidden_brow: 원본 유효 픽셀 없음/}).waitFor()
  await agent.getByLabel('Dive 요청',{exact:true}).fill('가려진 눈썹도 제외해줘')
  await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await agent.getByRole('button',{name:'수정안 승인'}).click()
  await state('anchor-cut').waitFor()
  await dialog.getByText(/정지 원본 픽셀 일치 100.00%/).waitFor()
  await dialog.getByText(/실제 로컬 SAM: Fixture SAM/).waitFor()
  await dialog.getByRole('button',{name:'고정 전경',exact:true}).click()
  const foreground=await dialog.getByAltText('원본 좌표 고정 전경 미리보기').getAttribute('src')
  const cut=await (await page.request.get(origin+foreground)).body(),cutPixels=await sharp(cut).ensureAlpha().raw().toBuffer()
  assert.equal(cutPixels[3],0,'opaque poster base excluded from anchored foreground')
  assert.equal(cutPixels[4*(19*100+50)+3],255,'SAM pixel outside rough polygon retained')
  assert.equal(cutPixels[4*(25*100+35)+3],0,'SAM hole inside rough polygon remains unassigned')
  const authCut={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const readApi=async(route:string,body:unknown={})=>{const r=await page.request.post(origin+'/'+route,{headers:authCut,data:JSON.stringify(body)});const v=await r.json();if(!r.ok)throw Error(v.error);return v}
  const projectId=(await readApi('list')).projects[0].id,project=(await readApi('open',{id:projectId})).project
  const srcAsset=project.assets.find((v:any)=>v.name==='source.png')
  const recovered=await readApi('dive/anchor-recover',{id:projectId,revision:project.revision,asset:srcAsset.id})
  assert(recovered.anchored.sam&&recovered.anchored.recoverySaved)
  assert.deepEqual(await (await page.request.get(origin+'/dive-foreground/'+projectId+'/'+recovered.job)).body(),cut)
  const unaudited=await page.request.post(origin+'/dive/anchor-apply',{headers:authCut,data:JSON.stringify({id:projectId,revision:project.revision,job:recovered.job,order,confirmed:true})})
  assert(!unaudited.ok());assert.match((await unaudited.json()).error,/검수/)

  await dialog.getByRole('button',{name:'픽셀 배정 지도'}).click()
  await dialog.getByAltText('픽셀 배정 지도').waitFor()
  const mapUrl=await dialog.getByAltText('픽셀 배정 지도').getAttribute('src')
  const mapPng=await (await page.request.get(origin+mapUrl)).body()
  assert.equal((await sharp(mapPng).metadata()).width,100)
  const separated=dialog.getByRole('region',{name:'분리 파트 미리보기'});await separated.waitFor();assert.equal(await separated.locator('[data-part-id]').count(),recovered.parts.length);assert((await separated.locator('[data-part-id=body] img').getAttribute('src'))?.includes('/body/image'));await separated.locator('[data-part-id=body]').scrollIntoViewIfNeeded();await page.waitForFunction(()=>{const im=document.querySelector('[data-part-id=body] img') as HTMLImageElement|null;return !!im?.complete&&im.naturalWidth>0});assert.equal((await readApi('open',{id:projectId})).project.revision,project.revision)
  await dialog.getByRole('button',{name:'고정 전경',exact:true}).click()

  // Send feedback in the same floating chat. The original approval remains
  // blocked until the revised hints are reviewed and local SAM actually runs.
  await status.getByText(/실제 SAM 마스크 검수 및 가림·관절 분석 승인/).waitFor()
  if(await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).count())await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click()
  await agent.getByLabel('Dive 요청',{exact:true}).fill('몸통의 빠진 부분을 추가해줘')
  await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await agent.getByRole('button',{name:'수정안 승인'}).waitFor()
  assert.equal(await dialog.getByAltText('원본 좌표 고정 전경 미리보기').getAttribute('src'),foreground)
  await agent.getByRole('button',{name:'수정안 거절'}).click()
  await agent.getByText(/수정안을 거절했습니다/).waitFor()
  assert.equal(await dialog.getByAltText('원본 좌표 고정 전경 미리보기').getAttribute('src'),foreground)
  await status.getByText(/실제 SAM 마스크 검수 및 가림·관절 분석 승인/).waitFor()
  await agent.getByLabel('Dive 요청',{exact:true}).fill('몸통의 빠진 부분을 추가해줘')
  await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await agent.getByRole('button',{name:'수정안 승인'}).click()
  await agent.getByText(/수정 힌트로 SAM을 다시 실행했습니다/).last().waitFor()
  await page.waitForFunction(()=>document.querySelectorAll('.dive-agent-message').length>0 && Array.from(document.querySelectorAll('.dive-agent-message')).filter(e=>e.textContent?.includes('수정 힌트로 SAM을 다시 실행했습니다')).length>=2)
  await dialog.getByRole('button',{name:'고정 전경',exact:true}).click()
  const correctedUrl=await dialog.getByAltText('원본 좌표 고정 전경 미리보기').getAttribute('src')
  assert.notEqual(correctedUrl,foreground)
  const corrected=await sharp(await (await page.request.get(origin+correctedUrl)).body()).ensureAlpha().raw().toBuffer()
  assert.equal(corrected[4*(25*100+35)+3],255,'new SAM run includes missing target pixel')
  assert.equal(corrected[3],0,'background remains excluded')
  const mute=agent.getByRole('button',{name:'Dive 승인 알림음'})
  await status.getByText(/실제 SAM 마스크 검수 및 가림·관절 분석 승인/).waitFor()
  await page.waitForTimeout(400)
  await mute.click();assert.equal(await mute.getAttribute('aria-pressed'),'false')
  const muted=await notes()
  await gate('anchor-order',/실제 SAM 마스크 검수 및 가림·관절 분석 승인/)
  await state('anchor-order-ready').waitFor()
  await status.getByText(/가림 순서와 숨은 영역 마스크 승인/).waitFor()
  await page.waitForTimeout(450);assert.equal(await notes(),muted,'muted gate produces no sound')
  await mute.click();assert.equal(await mute.getAttribute('aria-pressed'),'true')
  // Feedback at the proposed order gate invalidates that proposal and returns
  // to explicit actual-mask review, rather than approving stale depth.
  if(await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).count())await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click()
  await agent.getByLabel('Dive 요청',{exact:true}).fill('가림 분석 전에 몸통 주변을 다시 확인해줘')
  await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()
  await agent.getByRole('button',{name:'수정안 승인'}).click()
  await status.getByText(/실제 SAM 마스크 검수 및 가림·관절 분석 승인/).waitFor()
  assert.equal(await state('anchor-order-ready').count(),0,'old order invalidated')
  await gate('anchor-order',/실제 SAM 마스크 검수 및 가림·관절 분석 승인/)
  await state('anchor-order-ready').waitFor()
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
  assert.deepEqual(rig.boneRig.plan.parts.map((x:any)=>x.points),plan.parts.map(x=>x.points));assert.deepEqual(rig.boneRig.plan.parts[0].samPoints,[[.35,.25,1],[.01,.01,0],[.02,.02,0]])
  const asset=p.assets.find((a:any)=>a.id===rig.assetId);assert.deepEqual(await (await page.request.get(origin+'/image/'+id+'/'+asset.id)).body(),sourcePng)
  await mute.click();await page.reload()
  await mute.waitFor();assert.equal(await mute.getAttribute('aria-pressed'),'false','mute survives reload')
  // Once engine disappears, a fresh request must fail explicitly rather than
  // quietly using the old polygon renderer.
  writeFileSync(join(mockCwd,'not-installed'),'')
  const p2=(await call('open',{id})).project
  const response=await page.request.post(origin+'/dive/prepare',{headers:auth,data:JSON.stringify({id,revision:p2.revision,asset:asset.id,plan,anchored:true,samEngine:'efficientsam-ti'})})
  assert(!response.ok());assert.match((await response.json()).error,/설치되지 않았습니다/)
  const alphaSource=join(dir,'near-opaque.png'),alphaRaw=Buffer.alloc(7*7*4)
  for(let y=1;y<6;y++)for(let x=1;x<6;x++)alphaRaw.set([x*20,y*20,30,253],(y*7+x)*4)
  const alphaPng=await sharp(alphaRaw,{raw:{width:7,height:7,channels:4}}).png().toBuffer()
  writeFileSync(alphaSource,alphaPng)
  await page.locator('.library input').setInputFiles(alphaSource)
  await page.getByLabel('에셋 분류').selectOption('캐릭터')
  await page.getByRole('button',{name:'가림 복원용 불투명 내부 보정 사본'}).click()
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.layer')).some(v=>v.textContent?.includes('불투명 내부')||v.textContent?.includes('투명 · near-opaque')))
  await page.getByText('저장됨',{exact:true}).waitFor()
  const p3=(await call('open',{id})).project,alphaOriginal=p3.assets.find((v:any)=>v.name==='near-opaque.png'),derived=p3.assets.find((v:any)=>v.derivedFrom===alphaOriginal?.id)
  assert(alphaOriginal&&derived)
  assert(p3.layers.some((v:any)=>v.assetId===alphaOriginal.id&&!v.visible))
  assert.deepEqual(await (await page.request.get(origin+'/image/'+id+'/'+alphaOriginal.id)).body(),alphaPng)
  const alphaDerived=await sharp(await (await page.request.get(origin+'/image/'+id+'/'+derived.id)).body()).ensureAlpha().raw().toBuffer()
  assert.equal(alphaDerived[(3*7+3)*4+3],255);assert.equal(alphaDerived[(1*7+1)*4+3],253)
  assert.deepEqual(errors,[])
  console.log('SAM browser: fixed visible cut (100% source) → mask-based order → hidden-only PNG merge → OpenBone, original preserved and poster background excluded')
 }finally{await browser.close()}
}finally{server.kill();if(server.exitCode===null&&server.signalCode===null)await once(server,'exit');rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
