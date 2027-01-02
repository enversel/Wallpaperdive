// Real editor entry point, no model, real rig-edit API, persisted project and
// native playback. The same saved document drives export and scene preview.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,mkdirSync,rmSync,existsSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {facialBrowserFixture} from './facial-browser-fixture'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {addMotionVariant} from '../apps/server/motion-variants'
import {validateRigDocument} from '../packages/openbone-contract'
import {autoBlinkClip} from '../packages/auto-blink'
const dir=mkdtempSync(join(tmpdir(),'wd-native-presets-')),home=join(dir,'data'),file=join(dir,'fixture.wallpaperdive'),port=process.env.WD_PRESET_PORT??'47896',origin='http://127.0.0.1:'+port
mkdirSync(home)
const f=await facialBrowserFixture(true,false,true,true,true),rig=f.project.layers[0].boneRig!,d=validateRigDocument(rig.document,rig.assetIds),lash=rig.parts.findIndex(p=>p.name==='eyelash'),slot='slot_part_'+lash
const {width:w,height:h}=rig.parts[lash].box
const closed=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><path d="M1 11 Q14 20 27 11 M49 11 Q62 20 75 11" fill="none" stroke="#302030" stroke-width="3"/></svg>')).png().toBuffer()
const id=createHash('sha256').update(closed).digest('hex')+'.png'
f.project.assets.push({id,name:'closed lash.png',source:'synthetic',width:w,height:h,bytes:closed.length,alpha:true,transparent:true})
f.files[id]=closed.toString('base64')
rig.document=addMotionVariant(d,slot,'closed_lash',{id,width:w,height:h}) as unknown as Record<string,unknown>;rig.assetIds.push(id)
writeFileSync(file,JSON.stringify(f))
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/(KEY|TOKEN|SECRET|PASSWORD|^PATH$)/i.test(k)))
const server=spawn(process.execPath,['--import','tsx','apps/server/index.ts'],{env:{...env,PATH:dir,PORT:port,WALLPAPERDIVE_HOME:home},stdio:['ignore','pipe','inherit']})
try{
 let output='';server.stdout.on('data',c=>output+=String(c));let ready=false
 for(const until=Date.now()+20_000;Date.now()<until&&server.exitCode===null;){try{if((await fetch(origin,{signal:AbortSignal.timeout(1000)})).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,150))}
 assert(ready,output||'server unavailable')
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:process.platform==='linux'?['--no-sandbox','--disable-dev-shm-usage']:[]})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(20_000)
  await page.goto(origin)
  await page.locator('header button.project').click()
  await page.locator('input[type=file][accept=".wallpaperdive"]').setInputFiles(file)
  await page.locator('header button.project').getByText('STR facial fixture',{exact:true}).waitFor()
  if(await page.locator('.modal').isVisible())await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'애니메이션',exact:true}).first().click()
  const cards=page.getByRole('region',{name:'원클릭 애니메이션 제작'})
  await cards.getByLabel('눈 깜빡임 주기').fill('3.5')
  await cards.getByRole('button',{name:/^눈 깜빡임/}).click()
  await cards.getByText(/독립 눈 깜빡임 3.5초.*적용 완료/).waitFor()
  const auth={Origin:origin,'X-WD':(await page.locator('meta[name=session]').getAttribute('content'))!}
  const call=async(route:string,body:unknown={})=>{const res=await page.request.post(origin+'/'+route,{headers:auth,data:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(route+': '+result.error);return result}
  const projectId=(await call('list')).projects.find((p:any)=>p.title==='STR facial fixture').id
  async function persisted(predicate:(d:ReturnType<typeof validateRigDocument>)=>boolean){
   for(let n=0;n<80;n++){const p=(await call('open',{id:projectId})).project,r=p.layers.find((l:any)=>l.boneRig).boneRig,doc=validateRigDocument(r.document,r.assetIds);if(predicate(doc))return {p,doc};await page.waitForTimeout(100)}
   throw Error('failed to persist preset')
  }
  const blink=await persisted(d=>autoBlinkClip(d)?.duration===3.5)
  await cards.getByLabel('Idle 주기').fill('9')
  await cards.getByRole('button',{name:/^Idle/}).click()
  await cards.getByText(/게임 Idle 9초.*적용 완료/).waitFor()
  const idle=await persisted(d=>d.animations.find(a=>a.name==='Idle')?.duration===9)
  assert.deepEqual(autoBlinkClip(idle.doc),autoBlinkClip(blink.doc))
  assert(idle.doc.animations.find(a=>a.name==='Idle')!.timelines.some(t=>t.target==='deform'))
  assert.deepEqual(idle.doc.animations.find(a=>a.name==='React'),blink.doc.animations.find(a=>a.name==='React'))
  await cards.getByRole('button',{name:/^React/}).click()
  assert.equal(await page.getByLabel('대상 애니메이션').inputValue(),idle.doc.animations.find(a=>a.name==='React')!.id)
  await page.getByRole('checkbox',{name:'지원되지 않는 관절·메쉬 제어는 제외하고 부분 동작 제안'}).waitFor()
  assert(await page.getByRole('checkbox',{name:'지원되지 않는 관절·메쉬 제어는 제외하고 부분 동작 제안'}).isChecked())
  const exported=await call('export',idle.p)
  assert(existsSync(join(exported.dir,'index.html')))
  assert.deepEqual(errors,[])
  console.log('Real editor one-click independent 3.5s blink + 9s Idle persisted, React target + partial defaults and offline export passed')
 }finally{await browser.close()}
}finally{server.kill();if(server.exitCode===null)await once(server,'exit');rmSync(dir,{recursive:true,force:true})}
