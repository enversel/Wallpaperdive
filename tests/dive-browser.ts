import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
const hybrid=process.argv.includes('--hybrid')
const dir=mkdtempSync(join(tmpdir(),'Dive 실기 ')),port=process.env.WD_DIVE_TEST_PORT||'47854',origin='http://127.0.0.1:'+port
const box=(x:number,y:number,w:number,h:number)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const part=(id:string,role:string,zOrder:number,points:number[][],pivot:number[],parentId:string|null=null)=>({id,name:id,role,zOrder,points,pivot,parentId,side:'center'})
const plan={plan:{parts:[
 part('torso','torso',1,box(.23,.45,.55,.5),[.5,.48]),
 {...part('face','face',2,box(.28,.13,.45,.38),[.5,.48],'torso'),repairPoints:box(.28,.13,.45,.16),occludedBy:['front_hair']},
 part('front_hair','front_hair',3,box(.25,.08,.5,.23),[.5,.12],'face'),
 part('eye','eye',4,box(.38,.34,.09,.035),[.425,.357],'face'),
 part('tail','tail',5,box(.75,.49,.23,.26),[.75,.56],'torso'),
]},motion:{idleDuration:6,sway:.65,blink:true,reaction:true},effects:{weather:'snow',count:22}}
const png=await sharp({create:{width:240,height:240,channels:4,background:'#00000000'}}).composite([{input:Buffer.from(`<svg width="240" height="240"><path fill="#305eac" d="M58 108H179L186 228H55Z"/><path fill="#f5bd8d" d="M70 34H170V123H70Z"/><path fill="#5a317a" d="M60 20H180V73H60Z"/><rect fill="#1e1c31" x="92" y="82" width="20" height="8"/><path fill="#305eac" d="M180 120Q226 145 228 160Q203 171 180 166Z"/></svg>`)}]).png().toBuffer()
const source=join(dir,'dive-character.png');writeFileSync(source,png)
const repair=join(dir,'repair.png');writeFileSync(repair,await sharp({create:{width:240,height:240,channels:4,background:'#f5bd8d'}}).png().toBuffer())
// Non-Codex CLI only. Tiny fixture implements the tested official adapter protocol;
// no real subscription, external model, API key or external upload is used.
const win=process.platform==='win32',target=win?join(dir,'node_modules','@anthropic-ai','claude-code'):dir
mkdirSync(target,{recursive:true});if(win)writeFileSync(join(dir,'claude.cmd'),'exit 1')
writeFileSync(join(target,win?'cli.js':'claude'),`#!${process.execPath}\nconst args=process.argv.slice(2),fs=require('node:fs');if(args[0]==='--version')console.log('Claude fixture 1');else if(args.includes('--help'))console.log('--print --restricted --safe-mode --tools --disallowed-tools --strict-mcp-config --mcp-config --permission-mode --permission-prompts --input-format --output-format --no-session-persistence --disable-slash-commands --max-turns --no-chrome');else if(args[0]==='auth')console.log('{"loggedIn":true}');else{const m=JSON.parse(fs.readFileSync(0,'utf8'));const instruction=m.message.content[0].text;let result=${JSON.stringify(plan)};if(instruction.startsWith('You are a motion director')){const ctx=JSON.parse(instruction.slice(instruction.lastIndexOf('\\n')+1)),b=ctx.bones.find(x=>x.slots.some(s=>s.startsWith('tail')))||ctx.bones[1],a=ctx.animations[0];if(ctx.user==='눈 감기 테스트'){if(!ctx.hybrid)throw Error('hybrid consent missing');const eye=ctx.anatomy.find(v=>v.role==='eye'),old=eye.attachments[0];result={ops:[],summary:'눈 표정 교체',phases:[{time:0,label:'기본'},{time:a.duration/2,label:'눈 감기'}],ik:[],variants:[{slot:eye.slot,name:'closed_eye',description:'닫힌 눈, 선만'}],swaps:[{slot:eye.slot,keys:[{time:0,attachment:old},{time:a.duration/2,attachment:'closed_eye'},{time:a.duration,attachment:old}]}],drawOrder:[{time:0,order:ctx.slotOrder},{time:a.duration/2,order:[...ctx.slotOrder].reverse()},{time:a.duration,order:ctx.slotOrder}]}}else result={ops:[{op:'setKeys',bone:b.id,animation:a.id,property:'rotation',keys:[{time:0,value:b.rotation},{time:a.duration/2,value:b.rotation+12},{time:a.duration,value:b.rotation}]}]}}else if(instruction.startsWith('WALLPAPERDIVE MOTION RENDER REVIEW')){if(m.message.content.filter(x=>x.type==='image').length!==2)throw Error('actual sheets missing');result={status:'warn',findings:['합성 순서 확인 필요']}}else if(!m.message.content.some(x=>x.type==='image'))throw Error('selected image missing');console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture-claude'}));console.log(JSON.stringify({type:'result',subtype:'success',result:JSON.stringify(result)}));}`,{mode:0o755})
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const mockImage=join(dir,'mock-image.png'),mockLog=join(dir,'mock-image.log'),preload=join(dir,'image-fixture.mjs')
if(hybrid){
 writeFileSync(mockImage,await sharp({create:{width:1024,height:1024,channels:4,background:'#00000000'}}).composite([{input:Buffer.from('<svg width="240" height="25"><rect width="240" height="25" fill="#dd2288"/></svg>'),left:392,top:500}]).png().toBuffer())
 writeFileSync(preload,`import fs from 'node:fs';const original=globalThis.fetch;globalThis.fetch=async(url,init)=>{if(String(url)==='https://api.openai.com/v1/images/edits'){if(!String(init.body.get('prompt')).startsWith('WALLPAPERDIVE MOTION VARIANT')||init.body.getAll('image[]').length!==2)throw Error('fixed slot and context missing');fs.appendFileSync(${JSON.stringify(mockLog)},'generated\\n');return Response.json({data:[{b64_json:fs.readFileSync(${JSON.stringify(mockImage)}).toString('base64')}]})}if(String(url).startsWith('https://'))throw Error('unexpected external call');return original(url,init)};`)
}
const server=spawn(process.execPath,['--import','tsx',...(hybrid?['--import',pathToFileURL(preload).href]:[]),'apps/server/index.ts'],{env:{...isolated,...(hybrid?{WALLPAPERDIVE_IMAGE_KEY:'fixture-only'}:{}),PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects')},stdio:['ignore','pipe','inherit']})
try{
 let log='';server.stdout.on('data',v=>log+=String(v));const deadline=Date.now()+20_000
 while(!log.includes('Wallpaperdive '+origin)&&Date.now()<deadline){if(server.exitCode!==null)throw Error(log);await new Promise(r=>setTimeout(r,100))}
 assert(log.includes('Wallpaperdive '+origin))
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)})
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[]
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(10000)
 const click=(name:string)=>page.getByRole('button',{name,exact:true}).first().click()
 await page.goto(origin);await page.getByText('철길과 전봇대',{exact:true}).first().waitFor()
 await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
 await page.getByLabel('에셋 분류').selectOption('캐릭터')
 await click('CLI 연결');await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="대화 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='claude'&&!(x as HTMLOptionElement).disabled))
 assert.equal(await page.locator('select[aria-label="대화 제공자"] option[value=codex]').isDisabled(),true)
 await page.getByLabel('대화 제공자').selectOption('claude')
 await page.locator('.assistant textarea').fill('머리카락과 꼬리를 움직이고 눈 깜빡이며 클릭 반응. 눈 효과 추가.')
 await click('Dive 제작 시작')
 const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'});await dialog.waitFor();assert.equal(await dialog.getByLabel('Dive 제작 요청').inputValue(),'머리카락과 꼬리를 움직이고 눈 깜빡이며 클릭 반응. 눈 효과 추가.')
 await dialog.getByRole('button',{name:'선택한 AI로 분절·모션 분석'}).click();await dialog.getByText(/claude 비전 제안/).waitFor()
 await dialog.getByRole('button',{name:'계획 승인 · 의미 PNG 분리'}).click();await dialog.getByText(/원본 RGBA 일치 100.00%/).waitFor()
 await dialog.getByRole('button',{name:/^face ·/}).click();await dialog.getByText('복원 PNG 파일',{exact:true}).waitFor()
 await dialog.locator('input[type=file]').setInputFiles(repair);await dialog.getByText(/복원 [1-9][0-9]*\/[1-9][0-9]* px/).waitFor()
 await dialog.getByRole('button',{name:'OpenBone 자동 리깅 및 프리뷰'}).click()
 await dialog.getByLabel('OpenBone 반응형 미리보기').waitFor().catch(async()=>{const msg=await dialog.getByRole('alert').allTextContents();throw Error('rig failed '+msg.join(' '))})
 const canvas=dialog.getByLabel('OpenBone 반응형 미리보기');await page.waitForTimeout(400);const before=await canvas.screenshot();await page.waitForTimeout(1100);const after=await canvas.screenshot();assert.notDeepEqual(before,after,'rig canvas should animate')
 await canvas.click({position:{x:384,y:160}});await dialog.getByRole('button',{name:'리깅 승인 및 등록'}).click();await dialog.waitFor({state:'detached'}).catch(async()=>{throw Error((await dialog.getByRole('alert').allTextContents()).join(' '))})
 await page.getByText('저장됨',{exact:true}).waitFor()
 const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
 const call=async(route:string,body:unknown={})=>{const res=await page.request.post(origin+'/'+route,{headers:auth,data:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(route+': '+result.error);return result}
 const projectId=(await call('list')).projects[0].id
 const original=(await call('open',{id:projectId})).project
 const rig=original.layers.find((l:any)=>l.boneRig);assert(rig&&rig.boneRig.document.format==='openbone')
 assert(original.layers.some((x:any)=>x.assetId===rig.assetId&&!x.visible))
 assert(rig.boneRig.parts.some((x:any)=>x.restored>0));assert.equal(original.effects.weather,'snow');assert.equal(rig.boneRig.document.stateMachines[0].name,'Character')
 const forged=structuredClone(original);forged.layers.find((l:any)=>l.boneRig).boneRig.document.scripts=[{code:'alert(1)'}]
 const rejected=await page.request.post(origin+'/save',{headers:auth,data:JSON.stringify(forged)});assert.equal(rejected.status(),400)
 await click('실행 취소');await page.getByText('저장됨',{exact:true}).waitFor();assert.equal((await call('open',{id:projectId})).project.layers.some((x:any)=>x.boneRig),false)
 await click('다시 실행');await page.getByText('저장됨',{exact:true}).waitFor();await page.reload();await page.getByText(/OpenBone · dive-character/).first().waitFor();const restored=(await call('open',{id:projectId})).project
 assert(restored.layers.some((x:any)=>x.boneRig));const backup=await call('backup',{id:projectId,revision:restored.revision});const copy=(await call('import',backup));assert.deepEqual(copy.layers,restored.layers)
 await click('CLI 연결');await page.getByLabel('대화 제공자').selectOption('claude');await click('애니메이션');await page.getByLabel('OpenBone 모션 요청').fill('꼬리의 키프레임 각도를 조정해줘');await click('AI 뼈대·키프레임 제안');await page.getByAltText('수정 포즈').waitFor();await click('모션 수정 승인');await page.getByText('저장됨',{exact:true}).waitFor()
 let idleModified=(await call('open',{id:projectId})).project;assert.notDeepEqual(idleModified.layers.find((x:any)=>x.boneRig).boneRig.document,restored.layers.find((x:any)=>x.boneRig).boneRig.document)
 if(hybrid){
  const base=idleModified,baseRig=base.layers.find((x:any)=>x.boneRig).boneRig
  await click('CLI 연결');await page.getByLabel('이미지 제공자').selectOption('api');await click('애니메이션')
  await page.getByLabel('실제 렌더 시트 AI 비전 검수 (이미지 전송)').check()
  await page.getByLabel('ImageGen 혼합 제작 (새 표정/파츠 그림, 이미지 전송)').check()
  await page.getByLabel('OpenBone 모션 요청').fill('눈 감기 테스트');await click('AI 뼈대·키프레임 제안')
  await page.getByAltText('새 모션 렌더 시트').waitFor();await page.getByText('합성 순서 확인 필요',{exact:true}).waitFor()
  const staged=(await call('open',{id:projectId})).project;assert.deepEqual(staged.layers,base.layers);assert.equal(staged.assets.length,base.assets.length)
  await click('모션 수정 승인');await page.getByText('저장됨',{exact:true}).waitFor()
  idleModified=(await call('open',{id:projectId})).project
  const actual=idleModified.layers.find((x:any)=>x.boneRig).boneRig
  assert.equal(actual.assetIds.length,baseRig.assetIds.length+1);assert.deepEqual(actual.parts,baseRig.parts)
  assert.equal(idleModified.assets.length,base.assets.length+1)
  const idle=actual.document.animations.find((a:any)=>a.name==='Idle')
  assert(idle.timelines.some((t:any)=>t.target==='slot'&&t.keys.some((k:any)=>k.value==='closed_eye')))
  assert(idle.timelines.some((t:any)=>t.target==='drawOrder'))
  assert.deepEqual(actual.document.animations.filter((a:any)=>a.name!=='Idle'),baseRig.document.animations.filter((a:any)=>a.name!=='Idle'))
  assert.equal(readFileSync(mockLog,'utf8').trim(),'generated')
  await page.getByLabel('실제 렌더 시트 AI 비전 검수 (이미지 전송)').uncheck();await page.getByLabel('ImageGen 혼합 제작 (새 표정/파츠 그림, 이미지 전송)').uncheck()
 }
 await click('상호작용')
 async function make(name:string,duration:string){
   await page.getByLabel('새 애니메이션 이름').fill(name);await page.getByLabel('새 애니메이션 길이').fill(duration);await click('+ 애니메이션 추가')
   const id=await page.getByLabel('대상 애니메이션').inputValue();assert(id.startsWith('wd_action_'))
   await page.getByText('저장됨',{exact:true}).waitFor()
   await page.getByLabel('OpenBone 모션 요청').fill(name+' 모션');await click('AI 뼈대·키프레임 제안')
   await page.getByAltText('수정 포즈').waitFor();await click('모션 수정 승인');await page.getByText('저장됨',{exact:true}).waitFor()
   return id
 }
 const cheer=await make('만세','2'),wave=await make('인사','1.2')
 await click('+ 클릭 영역 추가');await page.getByLabel('클릭 영역 이름').fill('머리')
 await page.getByLabel('클릭 애니메이션').selectOption(cheer);await page.getByLabel('클릭 영역 파트').selectOption('face')
 await click('+ 클릭 영역 추가');await page.getByLabel('클릭 영역 이름').fill('꼬리')
 await page.getByLabel('클릭 애니메이션').selectOption(wave);await page.getByLabel('클릭 영역 파트').selectOption('tail')
 await page.getByText('저장됨',{exact:true}).waitFor()
 const withZones=(await call('open',{id:projectId})).project
 const zoneLayer=withZones.layers.find((l:any)=>l.boneRig)
 assert.deepEqual(zoneLayer.rigClickRegions.map((r:any)=>[r.name,r.animation]),[['머리',cheer],['꼬리',wave]])
 assert(zoneLayer.rigClickRegions[0].hx<zoneLayer.rigClickRegions[1].hx)
 for(const id of [cheer,wave])assert(zoneLayer.boneRig.document.animations.find((a:any)=>a.id===id).timelines.length>0)
 assert.deepEqual(zoneLayer.boneRig.document.animations.find((a:any)=>a.name==='Idle'),idleModified.layers.find((x:any)=>x.boneRig).boneRig.document.animations.find((a:any)=>a.name==='Idle'))
 await click('선택한 애니메이션 삭제');await page.getByText('저장됨',{exact:true}).waitFor()
 assert.equal((await call('open',{id:projectId})).project.layers.find((l:any)=>l.boneRig).rigClickRegions.length,1)
 await click('실행 취소');await page.getByText('저장됨',{exact:true}).waitFor()
 await page.reload();await page.getByText(/OpenBone · dive-character/).first().waitFor();await click('상호작용')
 const modified=(await call('open',{id:projectId})).project
 assert.deepEqual(modified.layers.find((l:any)=>l.boneRig).rigClickRegions,zoneLayer.rigClickRegions)
 // Existing single-character HTML is kept; full export has the new click regions.
 await click('애니메이션')
 const [review]=await Promise.all([page.waitForEvent('download'),click('캐릭터 단독 HTML 다운로드')]);assert.equal(review.suggestedFilename(),'OpenBone-character.html');assert.match(readFileSync((await review.path())!,'utf8'),/OpenBone and third-party license notices/)
 const exported=await call('export',{id:projectId,revision:modified.revision});const files=readdirSync(exported.dir)
 assert(files.includes('rig-textures.js')&&files.includes('LICENSES.txt')&&files.includes('index.html'));assert(!files.includes('project.json'))
 assert.doesNotMatch(readFileSync(join(exported.dir,'scene.js'),'utf8'),/fixture-claude|머리카락과 꼬리를|https?:|127\.0\.0\.1/)
 assert.match(readFileSync(join(exported.dir,'scene.js'),'utf8'),/rigClickRegions/)
 const offline=await browser.newPage({viewport:{width:1920,height:1080},offline:true}),external:string[]=[],offlineErrors:string[]=[]
 offline.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url())});offline.on('pageerror',e=>offlineErrors.push(e.message))
 await offline.addInitScript(()=>{(window as any).drawCount=0;const method=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(...args:any[]){(window as any).drawCount++;return Reflect.apply(method,this,args)}})
 await offline.goto(pathToFileURL(join(exported.dir,'index.html')).href);await offline.waitForTimeout(800)
 const c=offline.locator('canvas');assert.equal(await c.getAttribute('width'),'1920');const img1=await c.screenshot();await offline.waitForTimeout(650);assert.notDeepEqual(img1,await c.screenshot())
 await offline.evaluate(()=>window.wallpaperPropertyListener.applyGeneralProperties({fps:15}));await offline.waitForTimeout(300);let count=await offline.evaluate(()=>(window as any).drawCount as number);await offline.waitForTimeout(650);const draws=await offline.evaluate((previous)=>(window as any).drawCount-previous,count);assert(draws>0&&draws<95,'FPS limit should suppress excess work')
 await offline.evaluate(()=>window.wallpaperPropertyListener.setPaused(true));await offline.waitForTimeout(150);const paused=await c.screenshot();count=await offline.evaluate(()=>(window as any).drawCount);await offline.waitForTimeout(450);assert.deepEqual(paused,await c.screenshot());assert.equal(await offline.evaluate(()=>(window as any).drawCount),count)
 await offline.evaluate(()=>window.wallpaperPropertyListener.setPaused(false));await offline.waitForTimeout(400);assert.notDeepEqual(paused,await c.screenshot())
 await offline.setViewportSize({width:2560,height:1080});await offline.waitForTimeout(200);assert.equal(await c.getAttribute('width'),'2560');await offline.mouse.move(1280,450);await offline.mouse.click(1280,450);await offline.waitForTimeout(250)
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);assert.deepEqual(offlineErrors,[]);await offline.close()
 if(hybrid)console.log('Motion hybrid: fixture ImageGen + actual rendered vision QA, explicit warning approval, source assets/other clips preserved, native texture and draw-order timeline saved and offline exported.')
 console.log('Dive: no Codex → Claude vision fixture → exact semantic split → manual occlusion repair → actual OpenBone mesh, Idle and state machine → approved project/undo/redo/backup → offline WE host 1920×1080 + 2560×1080 FPS/pause pass')
 }finally{await browser.close()}
}finally{server.kill();if(server.exitCode===null&&server.signalCode===null)await once(server,'exit');rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
