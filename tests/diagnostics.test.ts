import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createDiagnostics, type LogPhase, type LogDetails } from '../apps/server/diagnostics.ts'
import { AssemblyInputError } from '../packages/assembly.ts'
import {resolveStorageRoot} from '../apps/server/storage.ts'

function fixture(t:TestContext){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wd-log-test-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:8,retryDelay:100}))
 return root
}
const filename=(root:string,index=0)=>path.join(root,'logs','Wallpaperdive.log'+(index?'.'+index:''))
function rows(root:string){
 return fs.readFileSync(filename(root),'utf8').trim().split('\n').map(line=>JSON.parse(line))
}

test('diagnostics: request correlation survives awaits and never writes prompts, file paths, tokens or unknown fields',async(t)=>{
 const root=fixture(t),d=createDiagnostics(root,{warn:false})
 const secret='PRIVATE_0bf9_TOKEN',hidden='C:\\Users\\PRIVATE_0bf9_TOKEN\\image.png'
 const a=d.beginDiagnosticRequest('POST','/dive/sheet-approve?name='+encodeURIComponent(secret))
 const b=d.beginDiagnosticRequest('POST','/dive/sheet-analyze?api_key='+secret)
 const c=d.beginDiagnosticRequest('POST','/private/'+secret)
 const err=Object.assign(new AssemblyInputError('prompt '+secret+' path '+hidden),{code:'ASSEMBLY_COMPONENT_LIMIT',stack:hidden,providerOutput:secret})
 await Promise.all([
  d.withDiagnosticRequest(a,async()=>{
   await new Promise(r=>setTimeout(r,10))
   d.logEvent('sheet-inventory',{stats:{width:1536,height:1024,components:33,alphaThreshold:16,omittedPixels:200,omittedAlphaSum:120,fringePixels:10,secret:secret,filename:hidden} as LogDetails['stats']})
   d.logEvent('request-error',{error:err,reason:'component-count',provider:secret})
   d.logEvent('decomposition-plan',{outcome:'error',field:'points',stats:{partIndex:3,pointIndex:7}})
   d.logEvent('decomposition-plan',{outcome:'error',field:secret})
  }),
  d.withDiagnosticRequest(b,async()=>{
   d.logEvent('provider-selected',{provider:'claude',stats:{attachments:2}})
   d.logEvent('provider-error',{provider:'claude',error:{name:secret,code:secret,status:429,message:hidden,prompt:secret}})
  }),
  d.withDiagnosticRequest(c,async()=>{d.logEvent(secret as LogPhase,{reason:secret,stats:{bytes:NaN,components:Infinity}})})
 ])
 d.endDiagnosticRequest(a,400);d.endDiagnosticRequest(b,200);d.endDiagnosticRequest(c,403);d.endDiagnosticRequest(a,200)
 const text=fs.readFileSync(filename(root),'utf8'),lines=rows(root)
 assert(!text.includes(secret));assert(!text.includes('Users'));assert(!text.includes('api_key'));assert(!text.includes('prompt'));assert(!text.includes('providerOutput'))
 assert.match(a.id,/^[a-f0-9-]{36}$/i)
 assert.equal(lines.filter(x=>x.request===a.id&&x.phase==='request-end').length,1)
 assert.equal(lines.find(x=>x.request===a.id&&x.phase==='request-end').outcome,'error')
 assert.equal(lines.find(x=>x.request===b.id&&x.phase==='request-end').outcome,'error','streamed HTTP 200 provider errors are failures')
 const inventory=lines.find(x=>x.phase==='sheet-inventory')
 assert.equal(inventory.request,a.id);assert.equal(inventory.route,'/dive/sheet-approve')
 assert.deepEqual(inventory.stats,{width:1536,height:1024,fringePixels:10,components:33,alphaThreshold:16,omittedPixels:200,omittedAlphaSum:120})
 const failure=lines.find(x=>x.phase==='request-error')
 assert.deepEqual(failure.error,{name:'AssemblyInputError',code:'ASSEMBLY_COMPONENT_LIMIT'});assert.equal(failure.reason,'component-count');assert.equal(failure.provider,undefined)
 assert.deepEqual(lines.find(x=>x.phase==='decomposition-plan'&&x.field==='points').stats,{partIndex:3,pointIndex:7})
 assert.deepEqual(lines.find(x=>x.phase==='provider-error').error,{name:'Error',status:429})
 assert.equal(lines.find(x=>x.request===c.id&&x.phase==='unknown').route,'/unknown')
 assert(lines.every(x=>!Number.isNaN(Date.parse(x.ts))))
})
test('rotation: active and old UTF-8 JSON-line logs stay within fixed limits',t=>{
 const root=fixture(t),d=createDiagnostics(root,{maxBytes:1024,backups:2,level:'debug',warn:false})
 const request=d.beginDiagnosticRequest('POST','/dive/sheet-prepare')
 d.withDiagnosticRequest(request,()=>{for(let i=0;i<100;i++)d.logEvent('sheet-part',{provider:'manual',stats:{parts:i,width:200,height:200}})})
 d.endDiagnosticRequest(request,200)
 const names=fs.readdirSync(path.join(root,'logs')).sort()
 assert.deepEqual(names,['Wallpaperdive.log','Wallpaperdive.log.1','Wallpaperdive.log.2'])
 for(let i=0;i<3;i++){
  const f=filename(root,i),text=fs.readFileSync(f,'utf8')
  assert(fs.statSync(f).size<=1024);assert(text.endsWith('\n'))
  assert(text.trim().split('\n').every(line=>JSON.parse(line).request===request.id))
 }
 assert(rows(root).some(x=>x.phase==='request-end'))
 assert(!fs.existsSync(filename(root,3)))
})
test('verbosity: off disables output; errors-only keeps failures and no prompts; normal avoids noisy preview success',t=>{
 const root=fixture(t)
 const off=createDiagnostics(root,{level:'off',warn:false}),a=off.beginDiagnosticRequest('POST','/chat')
 off.withDiagnosticRequest(a,()=>off.logEvent('request-error',{error:new Error('private')}));off.endDiagnosticRequest(a,500)
 assert(!fs.existsSync(path.join(root,'logs')))
 const errors=createDiagnostics(root,{level:'errors',warn:false}),b=errors.beginDiagnosticRequest('POST','/chat')
 errors.withDiagnosticRequest(b,()=>errors.logEvent('provider-selected',{provider:'codex'}));errors.endDiagnosticRequest(b,200)
 assert(!fs.existsSync(path.join(root,'logs')))
 const c=errors.beginDiagnosticRequest('POST','/generate');errors.endDiagnosticRequest(c,200,true)
 assert.equal(rows(root)[0].outcome,'cancelled')
 const normal=createDiagnostics(root,{warn:false}),prev=normal.beginDiagnosticRequest('GET','/image/private-uuid/private-file.png?token=private')
 normal.endDiagnosticRequest(prev,200);assert.equal(rows(root).length,1)
 const denied=normal.beginDiagnosticRequest('GET','/image/private-uuid/private-file.png')
 normal.endDiagnosticRequest(denied,403)
 assert.equal(rows(root)[1].route,'/image/*')
 assert.equal(rows(root)[1].outcome,'error')
 assert(!fs.readFileSync(filename(root),'utf8').includes('private'))
})
test('unsafe directory/file paths are refused; any logging fault is non-fatal',t=>{
 const root=fixture(t),outside=path.join(root,'outside');fs.mkdirSync(outside)
 const sentinel=path.join(outside,'Wallpaperdive.log');fs.writeFileSync(sentinel,'DO NOT MODIFY')
 const actualRoot=path.join(root,'operator');fs.mkdirSync(actualRoot)
 const logs=path.join(actualRoot,'logs')
 // On platforms that forbid creating directory symlinks, still exercise the
 // regular-file and hardlink guards. Windows junctions ordinarily work.
 let linked=false
 try{fs.symlinkSync(outside,logs,process.platform==='win32'?'junction':'dir');linked=true}catch{}
 const d=createDiagnostics(actualRoot,{warn:false})
 if(linked){
  assert.doesNotThrow(()=>d.logEvent('server-start'))
  assert.equal(fs.readFileSync(sentinel,'utf8'),'DO NOT MODIFY')
  fs.unlinkSync(logs)
 }
 fs.writeFileSync(logs,'not a directory')
 assert.doesNotThrow(()=>d.logEvent('server-start'))
 assert.equal(fs.readFileSync(logs,'utf8'),'not a directory');fs.unlinkSync(logs);fs.mkdirSync(logs)
 let hardlinked=false
 try{fs.linkSync(sentinel,filename(actualRoot));hardlinked=true}catch{}
 if(hardlinked){
  assert.doesNotThrow(()=>d.logEvent('server-start'))
  assert.equal(fs.readFileSync(sentinel,'utf8'),'DO NOT MODIFY')
  fs.unlinkSync(filename(actualRoot))
 }
 let fileLinked=false
 try{fs.symlinkSync(sentinel,filename(actualRoot),'file');fileLinked=true}catch{}
 if(fileLinked){
  assert.doesNotThrow(()=>d.logEvent('server-start'))
  assert.equal(fs.readFileSync(sentinel,'utf8'),'DO NOT MODIFY')
  fs.unlinkSync(filename(actualRoot))
 }
 assert.doesNotThrow(()=>d.logEvent('server-start'))
 assert.equal(rows(actualRoot)[0].phase,'server-start')
 assert.equal(fs.readFileSync(sentinel,'utf8'),'DO NOT MODIFY')
 assert.throws(()=>d.withDiagnosticRequest(d.beginDiagnosticRequest('POST','/chat'),()=>{throw Error('main workflow error')}),/main workflow error/)
 const hostile={get outcome(){throw Error('do not throw')}} as LogDetails
 assert.doesNotThrow(()=>d.logEvent('request-error',hostile))
})

test('Windows DOS-alias temporary root resolves to the same safe log directory',t=>{
 if(process.platform!=='win32'){t.skip('DOS aliases are specific to Windows');return}
 const raw=fixture(t),canonical=resolveStorageRoot(raw)
 if(path.relative(raw,canonical)===''){t.skip('temporary directory does not expose a DOS 8.3 alias');return}
 const d=createDiagnostics(raw,{warn:false,maxBytes:512,backups:1})
 const request=d.beginDiagnosticRequest('POST','/dive/sheet-approve')
 d.withDiagnosticRequest(request,()=>{
  for(let i=0;i<20;i++)d.logEvent('sheet-inventory',{stats:{components:i}})
 })
 d.endDiagnosticRequest(request,200)
 assert(fs.existsSync(filename(raw)));assert(fs.existsSync(filename(canonical)))
 assert.equal(fs.realpathSync.native(filename(raw)),fs.realpathSync.native(filename(canonical)))
 assert(rows(canonical).some(x=>x.request===request.id&&x.phase==='request-end'))
 assert(fs.existsSync(filename(canonical,1)))
})
test('diagnostics refuses a linked storage root before creating logs',t=>{
 const root=fixture(t),outside=path.join(root,'outside');fs.mkdirSync(outside)
 const linkedRoot=path.join(root,'linked')
 try{fs.symlinkSync(outside,linkedRoot,process.platform==='win32'?'junction':'dir')}catch{t.skip('directory link unavailable');return}
 const d=createDiagnostics(linkedRoot,{warn:false})
 assert.doesNotThrow(()=>d.logEvent('server-start'))
 assert(!fs.existsSync(path.join(outside,'logs')))
})
test('successful startup resets active log once and retains newest previous-session chunk',t=>{
 const r=fixture(t),first=createDiagnostics(r,{warn:false})
 first.startDiagnosticSession();first.logEvent('server-start',{stats:{parts:1}})
 const previous=fs.readFileSync(filename(r),'utf8')
 fs.writeFileSync(filename(r,1),'old chunk\n');fs.writeFileSync(filename(r,3),'older chunk\n')
 const next=createDiagnostics(r,{warn:false});next.startDiagnosticSession()
 assert(!fs.existsSync(filename(r)));assert(!fs.existsSync(filename(r,1)));assert(!fs.existsSync(filename(r,3)))
 assert.equal(fs.readFileSync(filename(r)+'.previous','utf8'),previous)
 next.logEvent('server-start',{stats:{parts:2}});next.startDiagnosticSession();next.logEvent('storage-save')
 assert.deepEqual(rows(r).map(v=>v.phase),['server-start','storage-save'])
 assert.equal(rows(r)[0].stats.parts,2)
 const off=createDiagnostics(r,{level:'off',warn:false});off.startDiagnosticSession();assert.equal(rows(r).length,2)
})

test('normal mode omits successful DDAY progress polls, preserves failed polls and timing stages',t=>{
 const r=fixture(t),d=createDiagnostics(r,{warn:false})
 for(let i=0;i<200;i++){const a=d.beginDiagnosticRequest('POST','/parallel-dday/open');d.endDiagnosticRequest(a,200)}
 assert(!fs.existsSync(filename(r)),'routine progress reads must not rotate away work logs')
 const bad=d.beginDiagnosticRequest('POST','/parallel-dday/open');d.endDiagnosticRequest(bad,400)
 const job=d.beginDiagnosticRequest('POST','/parallel-dday/start')
 d.withDiagnosticRequest(job,()=>d.logEvent('parallel-dday-sheet-prepare',{outcome:'ok',stats:{parts:4,elapsedMs:12}}))
 d.withDiagnosticRequest(job,()=>d.logEvent('parallel-dday-bake',{outcome:'ok',stats:{parts:4,elapsedMs:60000}}));d.endDiagnosticRequest(job,200)
 assert.equal(rows(r).filter(x=>x.route==='/parallel-dday/open').length,1);assert.equal(rows(r).find(x=>x.phase==='parallel-dday-bake').stats.elapsedMs,60000)
 const debug=createDiagnostics(r,{level:'debug',warn:false}),p=debug.beginDiagnosticRequest('POST','/parallel-dday/open');debug.endDiagnosticRequest(p,200)
 assert.equal(rows(r).filter(x=>x.request===p.id).length,2)
})

test('ECO diagnostic role and reason are closed vocabulary, no arbitrary names',t=>{
 const r=fixture(t),d=createDiagnostics(r,{warn:false})
 d.logEvent('eco-source-assembly',{outcome:'warning',partRole:'tail',reason:'eco-hidden-area-excess',stats:{partIndex:4,sourcePixels:21,repairPixels:43}})
 d.logEvent('eco-seed',{outcome:'warning',partRole:'private name',reason:'private reason',stats:{partIndex:2}})
 assert.equal(rows(r)[0].partRole,'tail');assert.equal(rows(r)[0].reason,'eco-hidden-area-excess')
 assert.equal(rows(r)[1].partRole,undefined);assert.equal(rows(r)[1].reason,undefined)
})

test('rig diagnostics correlate only server-minted traces, retain signed safe geometry and reject arbitrary IDs/names',t=>{
 const root=fixture(t),d=createDiagnostics(root,{warn:false}),first=d.beginDiagnosticRequest('POST','/dive/rig'),later=d.beginDiagnosticRequest('POST','/dive/rig-edit')
 const trace=d.newDiagnosticTrace(),motion=d.newDiagnosticTrace(),fakeId='12345678-1234-1234-1234-123456789abc',secret='PRIVATE_RIG_NAME_or_prompt'
 d.withDiagnosticRequest(first,()=>{d.logEvent('rig-part-binding',{rigTrace:trace,partRole:'forearm',side:'left',expectedParentRole:'upper_arm',actualParentRole:'torso',meshKind:'region',outcome:'warning',reason:'invalid-hierarchy',stats:{partIndex:8,parentPartIndex:4,expectedParentBoneIndex:11,parentBoneIndex:7,boneRotation:-85,boxX:123,boneY:-5}})
  d.logEvent('rig-chain-incomplete',{rigTrace:fakeId,side:secret,partRole:secret,motionKind:secret,expectedParentRole:secret,actualParentRole:secret,stats:{partIndex:2,secret} as LogDetails['stats']})
 })
 d.withDiagnosticRequest(later,()=>{d.logEvent('motion-plan-ik-target',{rigTrace:trace,motionTrace:motion,bend:'negative',stats:{targetIndex:0,targetX:-10,targetY:50,timeSec:0,targetAngle:-60,planted:1}})
  d.logEvent('motion-seam-skipped',{rigTrace:trace,motionTrace:motion,limbKind:'arm',joint:'shoulder',reason:'motion-seam-rest-gap',outcome:'warning',stats:{restGap:5}})})
 d.endDiagnosticRequest(first,200);d.endDiagnosticRequest(later,200)
 const raw=fs.readFileSync(filename(root),'utf8'),lines=rows(root)
 assert(!raw.includes(fakeId));assert(!raw.includes(secret))
 const binding=lines.find(x=>x.phase==='rig-part-binding'),target=lines.find(x=>x.phase==='motion-plan-ik-target')
 assert.equal(binding.rigTrace,trace);assert.equal(target.rigTrace,trace);assert.equal(target.motionTrace,motion);assert.notEqual(binding.request,target.request)
 assert.equal(binding.stats.boneRotation,-85);assert.equal(binding.stats.boneY,-5);assert.equal(binding.actualParentRole,'torso')
 assert.equal(target.stats.targetX,-10);assert.equal(target.stats.targetAngle,-60)
 assert.equal(lines.find(x=>x.phase==='motion-seam-skipped').reason,'motion-seam-rest-gap')
 assert.equal(lines.find(x=>x.phase==='rig-chain-incomplete').rigTrace,undefined)
})

test('expression diagnostics record typed intent and bounded counts, not raw labels',t=>{
 const root=fixture(t),d=createDiagnostics(root,{warn:false}),secret='private-face-raw'
 d.logEvent('motion-face-preflight',{faceKind:'wink',reason:'motion-face-unavailable',outcome:'error',stats:{requiredTargets:3,blocked:1}})
 d.logEvent('motion-face-qa',{faceKind:'blink',outcome:'ok',stats:{requiredTargets:3,completedTargets:3,sampleCount:180}})
 d.logEvent('motion-face-qa',{faceKind:secret,reason:secret,stats:{unknown:123} as LogDetails['stats']})
 const lines=rows(root);assert.equal(lines[0].faceKind,'wink');assert.equal(lines[0].reason,'motion-face-unavailable');assert.equal(lines[0].stats.requiredTargets,3);assert.equal(lines[1].faceKind,'blink');assert.equal(lines[1].stats.completedTargets,3);assert.equal(lines[1].stats.sampleCount,180);assert(!fs.readFileSync(filename(root),'utf8').includes(secret))
})
