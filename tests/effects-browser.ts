import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import sharp from 'sharp'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'Wallpaperdive effects ')),port=process.env.WD_EFFECTS_PORT||'47875',origin='http://127.0.0.1:'+port
const heart=await sharp({create:{width:40,height:40,channels:4,background:'transparent'}}).composite([{input:Buffer.from('<svg width="40" height="40" xmlns="http://www.w3.org/2000/svg"><path d="M20 37L3 18C-4 5 10 0 20 11C30 0 44 5 37 18Z" fill="#ff0040"/></svg>')}]).png().toBuffer()
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='PATH'))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...env,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:dir},stdio:['ignore','pipe','inherit']})
try{
 let output='';server.stdout.on('data',v=>output+=String(v));let ok=false
 for(const end=Date.now()+20000;Date.now()<end&&server.exitCode===null;){if(output.includes('Wallpaperdive '+origin)){try{if((await fetch(origin,{signal:AbortSignal.timeout(1000)})).ok){ok=true;break}}catch{}}await new Promise(r=>setTimeout(r,150))}
 assert(ok,output)
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox']:[]})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000)
  await page.goto(origin);await page.locator('.layer').first().waitFor()
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).first().click()
  await page.locator('button.project').click();await page.getByLabel('프로젝트 이름').fill('클릭 효과 회귀');await click('새 프로젝트')
  await page.locator('button.project').filter({hasText:'클릭 효과 회귀'}).waitFor()
  await click('색상 레이어 추가');await click('상호작용')
  assert.equal(await page.locator('.layer').count(),1)
  await page.getByLabel('클릭 이미지 파일').setInputFiles({name:'heart-test.png',mimeType:'image/png',buffer:heart})
  await page.getByAltText('등록 클릭 효과 이미지').waitFor()
  assert.equal(await page.getByLabel('트리거').inputValue(),'click')
  assert.equal(await page.getByLabel('동작').inputValue(),'image')
  assert.equal(await page.locator('.layer').count(),1)
  assert.equal(await page.locator('.assets .asset-add').count(),1)
  await page.getByLabel('이미지 연출').selectOption('still')
  await page.getByRole('spinbutton',{name:'이미지 효과 지속시간',exact:true}).fill('0.6')
  await page.getByRole('spinbutton',{name:'이미지 효과 지속시간',exact:true}).press('Tab')
  await page.getByRole('button',{name:'heart-test.png 에셋 삭제'}).click()
  await page.getByText(/사용 중인 에셋은 삭제할 수 없습니다/).waitFor()
  await page.locator('.error').click()
  const canvas=page.locator('canvas[data-agent-scene]')
  const pixel=()=>canvas.evaluate((c:HTMLCanvasElement)=>{const d=c.getContext('2d')!.getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data;return Array.from(d)})
  // The click effect is absent before activation and fades in the preview.
  const before=await pixel()
  const bounds=await canvas.boundingBox();assert(bounds)
  await canvas.click({position:{x:bounds.width/2,y:bounds.height/2}})
  await page.waitForFunction(()=>{const c=document.querySelector('canvas[data-agent-scene]') as HTMLCanvasElement;const d=c.getContext('2d')!.getImageData(c.width/2,c.height/2,1,1).data;return d[0]>220&&d[1]<55})
  await page.waitForTimeout(800);assert.deepEqual(await pixel(),before)
  // Verify the actual default multi-particle mode and adjust its controls
  // before exporting (still mode above is an optional alternative).
  await page.getByLabel('이미지 연출').selectOption('float')
  assert.equal(await page.getByRole('spinbutton',{name:'클릭당 이미지 개수',exact:true}).inputValue(),'6')
  await page.getByRole('spinbutton',{name:'이미지 효과 지속시간',exact:true}).fill('1.5')
  await page.getByRole('spinbutton',{name:'이미지 효과 지속시간',exact:true}).press('Tab')
  await page.getByRole('spinbutton',{name:'이미지 상승 거리',exact:true}).fill('35')
  await page.getByRole('spinbutton',{name:'이미지 상승 거리',exact:true}).press('Tab')
  await click('효과·이펙트');await page.getByLabel('시계 표시').check()
  assert.equal(await page.getByLabel('시계 디자인').locator('option').count(),10)
  await page.getByLabel('시계 디자인').selectOption('roman')
  await click('시계 색상 핑크')
  assert.equal(await page.getByLabel('시계 커스텀 색상').inputValue(),'#ff9cc8')
  await page.getByLabel('시계 커스텀 색상').fill('#00ff80')
  await page.getByLabel('시계 커스텀 색상').blur()
  await page.getByLabel('시간 형식').selectOption('24h-seconds')
  await page.getByRole('spinbutton',{name:'시계 크기',exact:true}).fill('16')
  await page.getByRole('spinbutton',{name:'시계 크기',exact:true}).press('Tab')
  await page.getByText('저장됨',{exact:true}).waitFor()
  const headers={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const call=async(route:string,data:unknown={})=>{const r=await page.request.post(origin+'/'+route,{headers,data});const v=await r.json();assert(r.ok(),JSON.stringify(v));return v}
  const id=(await call('list')).projects.find((v:any)=>v.title==='클릭 효과 회귀').id
  let p=(await call('open',{id})).project
  assert.equal(p.layers[0].clickImage.assetId,p.assets[0].id);assert.equal(p.layers[0].clickImage.count,6);assert.equal(p.layers[0].clickImage.rise,.35);assert.equal(p.layers[0].clickImage.motion,'float');assert.equal(p.effects.clockColor,'#00ff80');assert.equal(p.effects.tint,'#fff3d6');assert.equal(p.effects.clockSize,.16);assert.equal(p.effects.clockStyle,'roman')
  await page.reload();await page.locator('.layer').first().waitFor();await click('효과·이펙트')
  assert.equal(await page.getByLabel('시계 디자인').inputValue(),'roman');assert.equal(await page.getByLabel('시계 커스텀 색상').inputValue(),'#00ff80')
  await click('상호작용');assert.equal(await page.getByLabel('클릭 이미지 에셋').inputValue(),p.assets[0].id)
  await click('내보내기')
  const captionOption=page.locator('details').filter({has:page.locator('summary',{hasText:'문구 · wd_caption'})})
  await captionOption.locator('summary').click()
  await captionOption.getByLabel('속성 사용').check()
  await click('전용 폴더에 내보내기');const exported=await page.locator('.result code').innerText()
  assert.deepEqual(readFileSync(join(exported,p.assets[0].id)),heart)
  const weOriginal={type:'web',file:'index.html',title:'fixture',workshopid:'123',preview:'preview.gif',general:{supportsaudioprocessing:true,properties:{schemecolor:{type:'color',value:'1 1 1'}}}}
  await page.getByLabel('Wallpaper Engine project.json 선택').setInputFiles({name:'project.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(weOriginal))})
  const [weDownload]=await Promise.all([page.waitForEvent('download'),click('속성 추가된 project.json 사본 다운로드')])
  const weResult=JSON.parse(readFileSync((await weDownload.path())!,'utf8'))
  assert.equal(weResult.workshopid,weOriginal.workshopid);assert.equal(weResult.preview,weOriginal.preview)
  assert.deepEqual(weResult.general.properties.schemecolor,weOriginal.general.properties.schemecolor)
  assert.equal(weResult.general.properties.wd_caption.type,'textinput')
  assert.equal(weResult.general.properties.wd_fit.value,'cover');assert.equal(weResult.general.properties.wd_scene_scale.value,100)
  assert.equal(weResult.general.properties.wd_clock_style.value,'roman');assert.equal(weResult.general.properties.wd_subject_scale.value,100)
  assert.equal(weResult.general.localization['en-us'].user_wd_clock_style_roman,'Roman analog')
  assert(!existsSync(join(exported,'project.json')))
  // Offline exported runtime with user effect file, actual canvas pixels.
  const offline=await browser.newContext({offline:true,viewport:{width:800,height:450}}),wp=await offline.newPage(),requests:string[]=[]
  wp.on('request',r=>requests.push(r.url()));wp.on('pageerror',e=>errors.push(e.message))
  await wp.addInitScript((effectId:string)=>{
   const C=CanvasRenderingContext2D.prototype,rect=C.fillRect,draw=C.drawImage
   const w=window as any;w.particleFrames=[];let positions:{x:number;y:number}[]=[]
   C.fillRect=function(...args){if(this.canvas===document.querySelector('canvas')&&args[2]===innerWidth&&args[3]===innerHeight){if(positions.length)w.particleFrames.push(positions);positions=[]}return rect.apply(this,args)}
   C.drawImage=function(...args:any[]){if(this.canvas===document.querySelector('canvas')&&args[0] instanceof HTMLImageElement&&args[0].src.includes(effectId)){const m=this.getTransform();positions.push({x:m.e,y:m.f})}return (draw as any).apply(this,args)}
  },p.assets[0].id)
  if(process.env.WD_VIRTUAL_ORIGIN==='1')await offline.route('https://wallpaperdive.invalid/**',r=>{const name=new URL(r.request().url()).pathname.split('/').at(-1)!;const contentType=name.endsWith('.js')?'text/javascript':name.endsWith('.png')?'image/png':'text/html';return r.fulfill({body:readFileSync(join(exported,name)),contentType})})
  await wp.goto(process.env.WD_VIRTUAL_ORIGIN==='1'?'https://wallpaperdive.invalid/index.html':pathToFileURL(join(exported,'index.html')).href)
  await wp.waitForFunction(()=>{const c=document.querySelector('canvas')!;return c.width===800&&c.getContext('2d')!.getImageData(400,225,1,1).data[3]===255})
  const red=async()=>{const d=await sharp(await wp.screenshot()).extract({left:400,top:225,width:1,height:1}).removeAlpha().raw().toBuffer();return d[0]>220&&d[1]<55}
  assert.equal(await red(),false)
  // Clock color is independent from effect tint, and actual roman clock drawn.
  assert(await wp.evaluate(()=>{const c=document.querySelector('canvas')!,p=c.getContext('2d')!.getImageData(300,10,200,180).data;let count=0;for(let i=0;i<p.length;i+=4)if(p[i]<60&&p[i+1]>200&&p[i+2]>80&&p[i+2]<175)count++;return count>20}))
  await wp.mouse.click(400,225,{button:'right'});await wp.waitForTimeout(150);assert.equal(await wp.evaluate(()=>(window as any).particleFrames.length),0);assert.equal(await red(),false)
  await wp.mouse.click(400,280);await wp.waitForFunction(()=>((window as any).particleFrames as any[]).some(f=>f.length===6))
  const frames=await wp.evaluate(()=>((window as any).particleFrames as {x:number;y:number}[][]).filter(f=>f.length===6))
  assert(frames.some(f=>Math.max(...f.map(v=>v.x))-Math.min(...f.map(v=>v.x))>3),'particles have independent horizontal drift')
  await wp.waitForTimeout(600)
  const later=await wp.evaluate(()=>((window as any).particleFrames as {x:number;y:number}[][]).filter(f=>f.length===6).at(-1)!)
  assert(later.reduce((a,b)=>a+b.y,0)/6<frames[0].reduce((a,b)=>a+b.y,0)/6-15,'particles rise toward the top')
  await wp.waitForTimeout(1000);assert.equal(await red(),false);assert(!requests.some(x=>/^https?:/.test(x)&&!x.startsWith('https://wallpaperdive.invalid/')))
  // The actual export has an optional small settings panel, sharing the native
  // callback adapter. UI clicks never trigger layer reactions.
  await wp.evaluate(()=>window.wallpaperPropertyListener.applyGeneralProperties({language:'ko-kr'}))
  const panel=wp.locator('#wd-settings-panel')
  const gear=wp.getByRole('button',{name:'배경화면 설정',exact:true})
  await gear.click();assert(await panel.isVisible())
  // Live WE language changes must not recreate controls or reset native values.
  const fit=panel.locator('#wd-panel-wd_fit')
  const fitBefore=await fit.inputValue()
  await wp.evaluate(()=>window.wallpaperPropertyListener.applyGeneralProperties({language:'ja-jp',fps:24}))
  assert.equal(await panel.locator('h2').textContent(),'壁紙設定')
  assert.equal(await fit.inputValue(),fitBefore)
  assert(await panel.isVisible())
  await wp.evaluate(()=>window.wallpaperPropertyListener.applyGeneralProperties({language:'xx-xx'}))
  assert.equal(await panel.locator('h2').textContent(),'Wallpaper settings')
  await wp.evaluate(()=>window.wallpaperPropertyListener.applyGeneralProperties({language:'ko-kr'}))
  assert.equal(await panel.locator('h2').textContent(),'배경화면 설정')

  // Simulate a 2560×1080 monitor using Wallpaper Engine's half-resolution
  // performance mode; no wheel or keyboard is needed to reach bottom controls.
  await wp.setViewportSize({width:1280,height:540})
  const body=panel.locator('#wd-settings-body'),down=panel.getByRole('button',{name:'아래로'}),up=panel.getByRole('button',{name:'위로'})
  assert(await body.evaluate(b=>b.scrollHeight>b.clientHeight))
  assert.equal(await panel.locator('#wd-panel-wd_caption').count(),0)
  for(let i=0;i<20&&await down.isEnabled();i++)await down.click()
  assert.equal(await down.isEnabled(),false)
  assert(await body.evaluate(b=>b.scrollTop>0&&b.scrollTop+b.clientHeight>=b.scrollHeight-1))
  assert(await panel.getByRole('button',{name:'닫기',exact:true}).isVisible())
  const lower=await panel.getByLabel('파티클 속도').boundingBox(),visible=await body.boundingBox()
  assert(lower&&visible&&lower.y>=visible.y-1&&lower.y+lower.height<=visible.y+visible.height+1)
  await panel.getByRole('button',{name:'닫기',exact:true}).click();assert.equal(await panel.isVisible(),false)
  await gear.click()
  for(let i=0;i<20&&await up.isEnabled();i++)await up.click()
  assert.equal(await body.evaluate(b=>b.scrollTop),0)
  await wp.evaluate(()=>window.wallpaperPropertyListener.applyUserProperties({wd_caption:{value:'native only'}}))
  assert.equal(await wp.evaluate(()=>window.scene.effects.caption),'native only')
  await wp.evaluate(()=>window.wallpaperPropertyListener.applyUserProperties({wd_caption:{value:''}}))
  // Real ultrawide layout: 16:9 composition in a 2560×1080 viewport.
  await wp.setViewportSize({width:2560,height:1080})
  const sampleEdges=async()=>{
    const {data,info}=await sharp(await wp.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true})
    const pixel=(x:number,y:number)=>Array.from(data.subarray((y*info.width+x)*info.channels,(y*info.width+x)*info.channels+3))
    return {left:pixel(20,540),center:pixel(1280,540),top:pixel(1280,10)}
  }
  const equalPixel=(a:number[],b:number[])=>a.every((v,i)=>v===b[i])
  async function waitEdges(predicate:(v:Awaited<ReturnType<typeof sampleEdges>>)=>boolean){
    for(let i=0;i<12;i++){
      await wp.waitForTimeout(80)
      const frame=await sampleEdges()
      if(predicate(frame))return frame
    }
    throw Error('Timed out waiting for ultrawide composition geometry')
  }
  await waitEdges(v=>equalPixel(v.left,v.center)&&equalPixel(v.top,v.center)&&v.center[0]>40)
  await panel.getByLabel('화면 채우는 방식').selectOption('contain')
  await waitEdges(v=>!equalPixel(v.left,v.center)&&equalPixel(v.top,v.center))
  // The exposed side region cannot activate the image effect.
  const outsideFrames=await wp.evaluate(()=>(window as any).particleFrames.length)
  await wp.mouse.click(20,540);await wp.waitForTimeout(250)
  assert.equal(await wp.evaluate(()=>(window as any).particleFrames.length),outsideFrames)
  await panel.getByLabel('크기 비율 (%)').fill('75')
  await waitEdges(v=>equalPixel(v.left,v.top)&&!equalPixel(v.top,v.center))
  await wp.evaluate(()=>window.wallpaperPropertyListener.applyUserProperties({wd_fit:{value:'stretch'},wd_scene_scale:{value:100}}))
  assert.equal(await panel.getByLabel('화면 채우는 방식').inputValue(),'stretch')
  assert.equal(await panel.getByLabel('크기 비율 (%)').inputValue(),'100')
  await waitEdges(v=>equalPixel(v.left,v.center)&&equalPixel(v.top,v.center)&&v.center[0]>40)
  await panel.getByLabel('화면 채우는 방식').selectOption('cover')
  await wp.setViewportSize({width:800,height:450})
  await panel.getByLabel('주 대상 크기 (%)').fill('50')
  // A previous local image draw taints a file:// canvas on Chromium. Read
  // rendered screenshot pixels instead of getImageData after that draw.
  let resized=false
  for(let i=0;i<10&&!resized;i++){
    await wp.waitForTimeout(80)
    const {data,info}=await sharp(await wp.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true})
    const a=(225*info.width+10)*info.channels,b=(225*info.width+400)*info.channels
    resized=!data.subarray(a,a+3).equals(data.subarray(b,b+3))
  }
  assert(resized,'subject shrinks on actual canvas')
  await panel.getByLabel('시계 디자인').selectOption('segmented')
  assert.equal(await wp.evaluate(()=>window.scene.effects.clockStyle),'segmented')
  await wp.evaluate(()=>window.wallpaperPropertyListener.applyUserProperties({wd_clock_style:{value:'thin'},wd_subject_scale:{value:75}}))
  assert.equal(await panel.getByLabel('시계 디자인').inputValue(),'thin')
  assert.equal(await panel.getByLabel('주 대상 크기 (%)').inputValue(),'75')
  await panel.getByLabel('주 대상 크기 (%)').fill('60')
  await wp.evaluate(()=>window.wallpaperPropertyListener.applyUserProperties({wd_subject_scale:{value:75}}))
  assert.equal(await panel.getByLabel('주 대상 크기 (%)').inputValue(),'60')
  await panel.getByLabel('클릭·호버 반응').uncheck()
  await panel.getByRole('button',{name:'닫기',exact:true}).click()
  const particleCount=await wp.evaluate(()=>(window as any).particleFrames.length)
  await wp.mouse.click(400,280);await wp.waitForTimeout(300)
  assert.equal(await wp.evaluate(()=>(window as any).particleFrames.length),particleCount)
  await wp.reload();await wp.waitForFunction(()=>Boolean(window.wallpaperPropertyListener));await wp.evaluate(()=>window.wallpaperPropertyListener.applyGeneralProperties({language:'ko-kr'}));await gear.click()
  assert.equal(await panel.getByLabel('주 대상 크기 (%)').inputValue(),'60')
  assert.equal(await panel.getByLabel('화면 채우는 방식').inputValue(),'cover')
  assert.equal(await panel.getByLabel('클릭·호버 반응').isChecked(),false)
  await panel.getByRole('button',{name:'설정 초기화'}).click()
  assert.equal(await panel.getByLabel('주 대상 크기 (%)').inputValue(),'75')
  assert.equal(await panel.getByLabel('화면 채우는 방식').inputValue(),'stretch')
  assert.equal(await panel.getByLabel('클릭·호버 반응').isChecked(),true)
  await offline.close()
  // Disable the overlay at authoring time and verify the separate export.
  await page.getByLabel('배경화면 우측 상단 설정 버튼 표시').uncheck()
  await page.getByText('저장됨',{exact:true}).waitFor()
  const noPanel=await call('open',{id});assert.equal(noPanel.project.wallpaperPanel,false)
  const noPanelExport=await call('export',{id,revision:noPanel.project.revision})
  assert.match(readFileSync(join(noPanelExport.dir,'scene.js'),'utf8'),/"wallpaperPanel":false/)
  await click('상호작용');await click('클릭 이미지 연결 해제')
  page.once('dialog',d=>d.accept())
  await page.getByRole('button',{name:'heart-test.png 에셋 삭제'}).click()
  await page.getByRole('button',{name:'heart-test.png 에셋 삭제'}).waitFor({state:'detached'})
  assert.deepEqual(errors,[])
  console.log('Click Image, clock, native property patch, persistent panel browser: library-only upload, asset protection, editor preview, save/reload, custom color and roman style, offline export, left-only click, six independent rising particles, fade, 2560x1080 cover/contain/stretch and scene zoom with matching hit bounds, left-click-only settings paging and native-only caption.')
 }finally{await browser.close()}
}finally{server.kill();await once(server,'exit').catch(()=>{});rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})}
