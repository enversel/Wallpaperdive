import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import sharp from 'sharp'
const dir=mkdtempSync(join(tmpdir(),'Dive agent ')),port=process.env.WD_AGENT_TEST_PORT||'47856',origin='http://127.0.0.1:'+port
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

// Non-Codex CLI only. Tiny fixture implements the tested official adapter protocol;
// no real subscription, external model, API key or external upload is used.
const longReact=process.argv.includes('--long-react')
const action=longReact?'React':'인사',duration=longReact?2.5:1.5
const win=process.platform==='win32',target=win?join(dir,'node_modules','@anthropic-ai','claude-code'):dir
mkdirSync(target,{recursive:true});if(win)writeFileSync(join(dir,'claude.cmd'),'exit 1')
writeFileSync(join(target,win?'cli.js':'claude'),`#!${process.execPath}\nconst args=process.argv.slice(2),fs=require('node:fs');if(args[0]==='--version')console.log('Claude fixture 1');else if(args.includes('--help'))console.log('--print --restricted --safe-mode --tools --disallowed-tools --strict-mcp-config --mcp-config --permission-mode --permission-prompts --input-format --output-format --no-session-persistence --disable-slash-commands --max-turns --no-chrome');else if(args[0]==='auth')console.log('{"loggedIn":true}');else{const m=JSON.parse(fs.readFileSync(0,'utf8'));const instruction=m.message.content[0].text;let result=${JSON.stringify(plan)};if(instruction.startsWith('You are Wallpaperdive')){
 const ctx=JSON.parse(instruction.slice(instruction.lastIndexOf('\\n')+1)),u=ctx.request;
 if(m.message.content.some(x=>x.type==='image'))throw Error('plan must not include images');
 const goal=u,answer='',steps=[];
 if(u==='unclear')steps.push({op:'ask',label:'질문',question:'어떤 색을 원하세요?'});
 else if(u==='blue'){if(!ctx.previous.includes('어떤 색'))throw Error('previous question missing');steps.push({op:'set_effects',label:'파란 효과',patch:{tint:'#123456'}})}
 else if(u==='unsafe')steps.push({op:'shell',label:'bad',command:'something'});
 else if(u==='effects')steps.push({op:'set_effects',label:'눈 효과',patch:{weather:'snow',count:24}},{op:'set_layer',label:'캐릭터 위치',layer:'selected',patch:{pose:{x:.44,scale:.73}}});
 else steps.push({op:'rig_character',label:'리깅',layer:'selected',method:'outline',brief:'머리와 꼬리를 움직이세요'},{op:'create_motion',label:'인사 애니메이션',layer:'selected',name:${JSON.stringify(action)},duration:${duration},brief:'꼬리로 인사하고 기본 자세로 돌아오세요'},{op:'assign_click',label:'꼬리에 인사 연결',layer:'selected',animation:${JSON.stringify(action)},part:'tail',name:'꼬리 클릭'},{op:'set_effects',label:'별빛 효과',patch:{weather:'stars',count:17}});
 result={goal,answer,steps};
 }else if(instruction.startsWith('You are a motion director')){const ctx=JSON.parse(instruction.slice(instruction.lastIndexOf('\\n')+1)),b=ctx.bones.find(x=>x.slots.some(s=>s.startsWith('tail')))||ctx.bones[1],a=ctx.animations[0];result={ops:[{op:'setKeys',bone:b.id,animation:a.id,property:'rotation',keys:[{time:0,value:b.rotation},{time:a.duration/2,value:b.rotation+12},{time:a.duration,value:b.rotation}]}]}}else if(!m.message.content.some(x=>x.type==='image'))throw Error('selected image missing');console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture-claude'}));console.log(JSON.stringify({type:'result',subtype:'success',result:JSON.stringify(result)}));}`,{mode:0o755})
const isolated=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'&&!/WALLPAPERDIVE_.*KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY/i.test(k)))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...isolated,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:join(dir,'projects')},stdio:['ignore','pipe','inherit']})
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
 // Real pointer drag on the floating titlebar, with no accidental toggle.
 const floating=page.getByRole('complementary',{name:'Dive 플로팅 채팅'})
 const handle=floating.getByRole('group',{name:'Dive 창 위치 이동'})
 await handle.waitFor()
 const initial=(await floating.boundingBox())!
 assert(Math.abs(initial.x+initial.width/2-720)<3,'initial centered position')
 const grip=(await handle.boundingBox())!
 await page.mouse.move(grip.x+32,grip.y+12);await page.mouse.down();await page.mouse.move(1439,899,{steps:12});await page.mouse.up()
 const moved=(await floating.boundingBox())!
 assert(moved.x>initial.x+200&&moved.y>initial.y+200,'header drag should move window')
 const inView=async()=>page.waitForFunction(()=>{
   const r=document.querySelector('.dive-agent')?.getBoundingClientRect()
   return !!r&&r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5
 })
 await inView()
 assert.equal(await floating.getByRole('button',{name:'Dive 채팅 펼치기'}).count(),1)
 await floating.getByRole('button',{name:'Dive 채팅 펼치기'}).click();await floating.getByLabel('Dive 요청',{exact:true}).waitFor();await inView()
 await floating.getByRole('button',{name:'Dive 채팅 접기'}).click();await inView()
 await page.setViewportSize({width:760,height:480});await inView()
 const resized=(await floating.boundingBox())!
 assert(resized.x<moved.x&&resized.y<moved.y,'resize clamps window to the smaller viewport')
 await page.reload();await handle.waitFor();await inView()
 const remembered=(await floating.boundingBox())!
 assert(Math.abs(remembered.x-resized.x)<1&&Math.abs(remembered.y-resized.y)<1,'window position survives a same-tab reload')
 await page.setViewportSize({width:1440,height:900});await handle.focus();await handle.press('Home')
 await page.waitForFunction(()=>{const r=document.querySelector('.dive-agent')!.getBoundingClientRect();return Math.abs(r.left+r.width/2-innerWidth/2)<2&&Math.abs(r.top-100)<2})
 const touchBefore=(await floating.boundingBox())!,touchHandle=(await handle.boundingBox())!,cdp=await page.context().newCDPSession(page)
 const touchX=Math.round(touchHandle.x+34),touchY=Math.round(touchHandle.y+12)
 await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1})
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchX,y:touchY}]})
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:touchX-160,y:touchY+90}]})
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});await cdp.detach()
 await page.waitForFunction(({x,y})=>{const r=document.querySelector('.dive-agent')!.getBoundingClientRect();return r.x<x-100&&r.y>y+50},{x:touchBefore.x,y:touchBefore.y})
 await inView();await handle.focus();await handle.press('Home')
 await page.waitForFunction(()=>{const r=document.querySelector('.dive-agent')!.getBoundingClientRect();return Math.abs(r.left+r.width/2-innerWidth/2)<2&&Math.abs(r.top-100)<2})
 await page.locator('.library input').setInputFiles(source);await page.waitForFunction(()=>document.querySelectorAll('.layer').length===6)
 await page.getByLabel('에셋 분류').selectOption('캐릭터')
 await click('CLI 연결');await page.waitForFunction(()=>Array.from(document.querySelectorAll('select[aria-label="대화 제공자"] option')).some(x=>(x as HTMLOptionElement).value==='claude'&&!(x as HTMLOptionElement).disabled))
 assert.equal(await page.locator('select[aria-label="대화 제공자"] option[value=codex]').isDisabled(),true)
 await page.getByLabel('대화 제공자').selectOption('claude')

 const agent=page.getByRole('complementary',{name:'Dive 플로팅 채팅'}),agentStatus=agent.getByRole('status')
 const send=async(text:string)=>{if(await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).count())await agent.getByRole('button',{name:'Dive 채팅 펼치기'}).click();await agent.getByLabel('Dive 비전 계획 및 SAM 수정 이미지 전송').uncheck();await agent.getByLabel('Dive 요청',{exact:true}).fill(text);await agent.getByRole('button',{name:'Dive 요청 보내기'}).click()}
 const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
 const call=async(route:string,body:unknown={})=>{const res=await page.request.post(origin+'/'+route,{headers:auth,data:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(route+': '+result.error);return result}
 const projectId=(await call('list')).projects[0].id
 const saved=async()=>(await call('open',{id:projectId})).project
 await send('effects')
 await agentStatus.getByText(/계획 실행 완료/).waitFor()
 let p=await saved();assert.equal(p.effects.weather,'snow');assert.equal(p.effects.count,24);assert.equal(p.layers.at(-1).pose.x,.44);assert.equal(p.layers.at(-1).pose.scale,.73)
 await send('unsafe');await agentStatus.getByText(/계획 형식이 올바르지/).waitFor()
 await send('unclear');await agentStatus.getByText(/추가 설명 대기/).waitFor();await page.locator('.dive-agent-pointer').waitFor()
 await send('blue');await agentStatus.getByText(/계획 실행 완료/).waitFor();assert.equal((await saved()).effects.tint,'#123456')
 // Cancel at first approval: no analysis or registered rig may occur.
 await send('character')
 const dialog=page.getByRole('dialog',{name:'Dive 제작 작업실'});await dialog.waitFor()
 await agentStatus.getByText(/캐릭터 비전 분석 및 전송 승인/).waitFor()
 await page.locator('.dive-agent-pointer').waitFor()
 assert.equal(await dialog.getByLabel('Dive 제작 요청').inputValue(),'머리와 꼬리를 움직이세요')
 await agent.getByRole('button',{name:'Dive 작업 중지'}).click();await agentStatus.getByText(/작업을 중지/).waitFor()
 assert(!(await saved()).layers.some((l:any)=>l.boneRig))
 await dialog.getByRole('button',{name:'Dive 닫기'}).click()
 // Full plan: model directs actual project, waits at all explicit approvals.
 await send('character')
 await dialog.waitFor()
 const gate=async(id:string,description:RegExp)=>{
  await agentStatus.getByText(description).waitFor()
  await page.locator('.dive-agent-pointer').waitFor()
  const button=page.locator('[data-agent-target="'+id+'"]')
  assert(await button.isVisible(),'approval target '+id)
  await button.click()
 }
 await gate('rig-analyze',/캐릭터 비전 분석 및 전송 승인/)
 await gate('rig-split',/분절 윤곽·가림 계획 검토 및 승인/)
 // Build should execute without clicking the build button.
 await gate('rig-approve',/리깅 프리뷰 검토 및 프로젝트 등록 승인/)
 // Approve as soon as the confirmation DOM mounts, before an animation
 // frame or periodic DOM poll can observe it. Regression for lost fast clicks.
 await page.evaluate(`(()=>{const approve=()=>{const el=document.querySelector('[data-agent-target="agent-approve"]');if(!el||!el.closest('.dive-agent-confirm')?.textContent?.includes('새 애니메이션 제작 요청'))return false;el.click();return true};if(!approve()){const observer=new MutationObserver(()=>{if(approve())observer.disconnect()});observer.observe(document.body,{childList:true,subtree:true})}})()`)
 await agent.getByAltText('수정 포즈').waitFor({timeout:30_000}).catch(async e=>{throw Error('모션 미리보기 대기 실패: '+await agentStatus.innerText()+' · '+String(e))})
 await gate('agent-approve',longReact?/React · 2[.]5s 애니메이션 제안을 승인/:/인사 애니메이션 제안을 승인/)
 await agentStatus.getByText(/계획 실행 완료/).waitFor()
 p=await saved()
 const rig=p.layers.find((l:any)=>l.boneRig);assert(rig);assert.equal(p.effects.weather,'stars');assert.equal(p.effects.count,17)
 const animation=rig.boneRig.document.animations.find((x:any)=>x.name===(longReact?'React · 2.5s':'인사'))
 assert(animation&&animation.timelines.length>0)
 assert.equal(animation.duration,duration)
 if(longReact)assert.equal(rig.boneRig.document.animations.find((x:any)=>x.name==='React').duration,.65)
 assert.deepEqual(rig.rigClickRegions.map((x:any)=>[x.name,x.animation]),[['꼬리 클릭',animation.id]])
 assert.equal(errors.length,0,errors.join('\n'))
 console.log('Dive floating agent: mouse/touch drag, collapse, viewport and reload persistence, provider-neutral planning, validated effects/layer edits, malicious plan refusal, question follow-up, cancellation before approval, outline rig and animation with real gates, and assigned click region passed.')
 }finally{await browser.close()}
}finally{server.kill();await new Promise(resolve=>server.once('close',resolve));rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100})}
