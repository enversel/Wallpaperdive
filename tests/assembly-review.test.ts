import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {assemblyPlan,recognizeSheetComponents} from '../packages/assembly.ts'
import {newLayer} from '../packages/schema.ts'
import type {AssemblyReview} from '../packages/assembly-review.ts'

const dir=fs.mkdtempSync(path.join(tmpdir(),'wd-review-fixture-')),home=path.join(dir,'projects')
const oldPath=process.env.PATH,oldHome=process.env.WALLPAPERDIVE_HOME
const capture=path.join(dir,'capture.json'),reply=path.join(dir,'reply.json')
const win=process.platform==='win32',cliDir=win?path.join(dir,'node_modules','@anthropic-ai','claude-code'):dir
fs.mkdirSync(cliDir,{recursive:true})
if(win)fs.writeFileSync(path.join(dir,'claude.cmd'),'exit 1')
fs.writeFileSync(path.join(cliDir,win?'cli.js':'claude'),`#!${process.execPath}\nconst fs=require('node:fs'),args=process.argv.slice(2);if(args[0]==='--version')console.log('Claude fixture');else if(args.includes('--help'))console.log('--print --restricted --safe-mode --tools --disallowed-tools --strict-mcp-config --mcp-config --permission-mode --permission-prompts --input-format --output-format --no-session-persistence --disable-slash-commands --max-turns --no-chrome');else if(args[0]==='auth')console.log('{"loggedIn":true}');else{const m=JSON.parse(fs.readFileSync(0,'utf8'));const attachments=m.message.content.filter(x=>x.type==='image');if(attachments.length!==3||!m.message.content[0].text.includes('ACTUAL currently rendered composite PNG'))throw Error('actual image references missing');const r=JSON.parse(fs.readFileSync(${JSON.stringify(reply)},'utf8'));fs.writeFileSync(${JSON.stringify(capture)},JSON.stringify({prompt:m.message.content[0].text,images:attachments.map(x=>x.source.data)}));console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture-claude'}));setTimeout(()=>console.log(JSON.stringify({type:'result',subtype:'success',result:JSON.stringify(r.review)})),r.delay||0)}`,{mode:0o755})
process.env.PATH=dir;process.env.WALLPAPERDIVE_HOME=home
const storage=await import('../apps/server/storage.ts'),assembly=await import('../apps/server/assembly.ts'),decomp=await import('../apps/server/decomposition.ts'),reviewServer=await import('../apps/server/assembly-review.ts'),providers=await import('../apps/server/providers.ts'),imageProviders=await import('../apps/server/image-providers.ts')
function rect(x:number,y:number,w:number,h:number,c:string){return '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'"/>'}
async function image(svg:string,w=100,h=100){return sharp(Buffer.from('<svg width="'+w+'" height="'+h+'">'+svg+'</svg>')).png().toBuffer()}
const sheet=await image(rect(3,3,30,55,'#995544')+rect(45,3,70,16,'#ddcc88'),130,100)
const reference=await image(rect(0,0,100,100,'#224466')+rect(35,25,30,55,'#995544')+rect(15,42,70,16,'#ddcc88'))
const plan=assemblyPlan.parse({parts:[
 {id:'torso',name:'Torso',role:'torso',parentId:null,side:'center',zOrder:1,components:[1],target:{x:.35,y:.25,width:.30,height:.55},pivot:[.5,.6]},
 {id:'arm',name:'Arm',role:'forearm',parentId:'torso',side:'right',zOrder:2,components:[2],target:{x:.15,y:.42,width:.7,height:.16},pivot:[.5,.5]},
]})
const finding={area:'joints',severity:'minor',detail:'팔과 몸통의 겹침을 확인해 주세요.'}
const evidence:AssemblyReview['evidence']={original:{width:100,height:100,transparent:false},sheet:{width:130,height:100},composite:{width:100,height:100}}
const revised=assemblyPlan.parse({...plan,parts:plan.parts.map(p=>p.id==='arm'?{...p,target:{...p.target,y:.41}}:p)})
const inventory=recognizeSheetComponents(await sharp(sheet).ensureAlpha().raw().toBuffer(),130,100)
function report(review:unknown,delay=0){fs.writeFileSync(reply,JSON.stringify({review,delay}));if(fs.existsSync(capture))fs.unlinkSync(capture)}
function result(){return JSON.parse(fs.readFileSync(capture,'utf8')) as {prompt:string;images:string[]}}
async function createDraft(source:Buffer){
 const p0=await storage.create('review fixture'),a=await storage.store(p0.id,source,'source.png')
 const p=storage.save({...p0,assets:[{...a,category:'캐릭터'}],layers:[newLayer(a)]})
 const ref={id:p.id,revision:p.revision,asset:a.id}
 const staged=await assembly.importAssemblySheet(p,{...ref,confirmed:true},sheet)
 await assembly.approveAssemblySheet(p,{...ref,job:staged.job,accept:true})
 const d=await assembly.prepareAssemblySheet(p,{...ref,job:staged.job,plan,confirmed:true})
 return {p,a,d,staged,request:{id:p.id,revision:p.revision,job:d.job,provider:'claude',model:'',effort:'',confirmed:true}}
}
test('strict visual review contract rejects invalid reports, never passes invalid or contradictory geometry',()=>{
 const parse=(input:unknown)=>reviewServer.validateReviewAnswer(JSON.stringify(input),inventory,100,100,plan,evidence)
 assert.throws(()=>parse({verdict:'pass',findings:[]}),/형식/)
 assert.throws(()=>parse({verdict:'pass',findings:[{...finding,severity:'unknown'}]}),/형식/)
 assert.throws(()=>parse({verdict:'pass',findings:[finding],scripts:['bad']}),/형식/)
 const valid=parse({verdict:'needs_revision',findings:[finding],suggestedPlan:revised})
 assert.deepEqual(valid.suggestedPlan,revised)
 for(const suggestedPlan of [
  {...revised,parts:[revised.parts[0],{...revised.parts[1],components:[1]}]},
  {...revised,parts:[revised.parts[0],{...revised.parts[1],components:[3]}]},
  {...revised,parts:[{...revised.parts[0],parentId:'arm'},revised.parts[1]]},
  {parts:[],ignored:[]},null,
 ]){
  const r=parse({verdict:'pass',findings:[finding],suggestedPlan})
  assert.equal(r.verdict,'uncertain');assert.equal(r.suggestionRejected,true);assert.equal(r.suggestedPlan,undefined)
 }
 assert.equal(parse({verdict:'pass',findings:[{...finding,severity:'major'}]}).verdict,'needs_revision')
 assert.equal(parse({verdict:'pass',findings:[finding],suggestedPlan:revised}).verdict,'uncertain')
 assert.equal(parse({verdict:'pass',findings:[finding],suggestedPlan:plan}).verdict,'pass')
 assert.equal(parse({verdict:'uncertain',findings:[finding]}).suggestedPlan,undefined)
})
test('review sends actual original, sheet and current composite; read-only, explicit approval, cancellation, stale and exact duplicate cases',async(t)=>{
 t.after(()=>{if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;if(oldHome===undefined)delete process.env.WALLPAPERDIVE_HOME;else process.env.WALLPAPERDIVE_HOME=oldHome;fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})})
 storage.list();const detected=await providers.detect();assert(detected.providers.some(v=>v.id==='claude'&&v.ready&&v.capabilities.imageInput==='ready'))
 const {p,a,d,staged,request}=await createDraft(reference)
 const actual=Buffer.from(decomp.decompositionCompositeBytes(p.id,d.job)),before=storage.read(2e6,p.id,'wallpaperdive.json'),fileNames=()=>fs.readdirSync(storage.local(p.id,'assets')).sort(),names=fileNames()
 // No fixture call before explicit permission, invalid project/draft or cancellation.
 report({verdict:'needs_revision',findings:[finding],suggestedPlan:revised})
 await assert.rejects(reviewServer.reviewAssemblySheet(p,{...request,confirmed:false},AbortSignal.timeout(5000)))
 await assert.rejects(reviewServer.reviewAssemblySheet(p,{...request,revision:p.revision-1},AbortSignal.timeout(5000)),/변경/)
 await assert.rejects(reviewServer.reviewAssemblySheet(p,{...request,job:randomUUID()},AbortSignal.timeout(5000)),/만료/)
 await assert.rejects(reviewServer.reviewAssemblySheet(p,{...request,provider:'mock'},AbortSignal.timeout(5000)))
 await assert.rejects(reviewServer.reviewAssemblySheet(p,request,AbortSignal.abort()))
 assert(!fs.existsSync(capture))
 const {review}=await reviewServer.reviewAssemblySheet(p,request,AbortSignal.timeout(5000))
 assert.equal(review.verdict,'needs_revision');assert.deepEqual(review.suggestedPlan,revised);assert.deepEqual(review.evidence,evidence)
 const sent=result()
 assert.match(sent.prompt,/Ignore original opaque poster\/background scenery/)
 assert.match(sent.prompt,/"original":\{"width":100,"height":100,"transparent":false\}/)
 assert.deepEqual(sent.images.map(v=>Buffer.from(v,'base64')),[reference,sheet,actual])
 assert.equal(storage.load(p.id).revision,p.revision)
 assert.deepEqual(storage.read(2e6,p.id,'wallpaperdive.json'),before)
 assert.deepEqual(fileNames(),names,'actual composite is transient, never written to storage')
 assert.deepEqual(storage.bytes(p.id,a.id),reference)
 assert.deepEqual(storage.bytes(p.id,staged.asset.id),sheet)
 assert.deepEqual(decomp.decompositionCompositeBytes(p.id,d.job),actual)
 assert.deepEqual(decomp.getDecompositionDraft(p.id,d.job).assembly?.plan,plan)
 const logged=fs.readFileSync(path.join(home,'logs','Wallpaperdive.log'),'utf8')
 assert(!logged.includes(finding.detail));assert(!logged.includes('ACTUAL currently rendered'));assert(!logged.includes(a.id))
 // The server pins the draft while the selected provider runs. Cancellation
 // releases it without discarding the reviewed current visual.
 report({verdict:'uncertain',findings:[finding]},1500)
 const control=new AbortController(),inflight=reviewServer.reviewAssemblySheet(p,request,control.signal)
 const rejected=assert.rejects(inflight)
 const deadline=Date.now()+5000
 while(!fs.existsSync(capture)&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20))
 assert(fs.existsSync(capture),'mock provider began the actual review')
 await assert.rejects(decomp.finishDecomposition(p,d.job,false),/진행 중/)
 control.abort();await rejected
 assert.deepEqual(decomp.decompositionCompositeBytes(p.id,d.job),actual)
 // A second project uses the byte-identical actual composite as its source.
 // The two indistinguishable PNGs still reach the vision adapter as distinct,
 // losslessly encoded attachments; no persistent asset is created.
 const duplicate=await createDraft(actual)
 const duplicateActual=decomp.decompositionCompositeBytes(duplicate.p.id,duplicate.d.job)
 assert.deepEqual(duplicateActual,actual)
 report({verdict:'pass',findings:[{...finding,severity:'info'}]})
 const checked=await reviewServer.reviewAssemblySheet(duplicate.p,duplicate.request,AbortSignal.timeout(5000))
 assert.equal(checked.review.evidence.original.transparent,true)
 assert(typeof checked.review.evidence.silhouetteIoU==='number')
 const duplicateImages=result().images.map(v=>Buffer.from(v,'base64'))
 assert.equal(duplicateImages.length,3);assert.deepEqual(duplicateImages[0],actual);assert.deepEqual(duplicateImages[1],sheet)
 assert.notDeepEqual(duplicateImages[2],duplicateImages[0])
 assert.deepEqual(await sharp(duplicateImages[2]).ensureAlpha().raw().toBuffer(),await sharp(actual).ensureAlpha().raw().toBuffer())
 // Untrusted or stale transient content is not accepted as a filesystem bypass.
 const temp=await storage.inspect(actual,'temp.png'),other=await storage.inspect(sheet,'sheet.png')
 const ctx={...p,assets:[...p.assets,temp,other]}
 const selection={model:'',effort:'',revision:p.revision,attachments:[temp.id]}
 assert.throws(()=>imageProviders.attachedAssets(ctx,selection,new Map([[temp.id,Buffer.alloc(actual.length)]])),/무결성/)
 assert.throws(()=>imageProviders.attachedAssets(ctx,selection,new Map([[other.id,sheet]])),/목록/)
 assert.throws(()=>imageProviders.attachedAssets(ctx,{...selection,attachments:[temp.id,temp.id]},new Map([[temp.id,actual]])),/중복/)
 assert.throws(()=>imageProviders.attachedAssets(p,selection,new Map([[temp.id,actual]])),/누락/)
 storage.save(p)
 await assert.rejects(reviewServer.reviewAssemblySheet(p,request,AbortSignal.timeout(5000)),/저장/)
})
