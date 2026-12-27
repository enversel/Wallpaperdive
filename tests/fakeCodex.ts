import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Used only on a private PATH. The fake never starts the installed CLI.
export function installCli(dir: string, script: string) {
  const win = process.platform === 'win32'
  const target = win ? join(dir, 'node_modules', '@openai', 'codex', 'bin') : dir
  mkdirSync(target, { recursive: true })
  if (win) writeFileSync(join(dir, 'codex.cmd'), 'exit 1')
  writeFileSync(
    join(target, win ? 'codex.js' : 'codex'),
    `#!${process.execPath}\n${script}`,
    { mode: 0o755 },
  )
}

export function installFake(dir: string, png: Buffer, opaque = png) {
  installCli(dir, `const args=process.argv.slice(2),fs=require('node:fs'),assert=require('node:assert')
const send=x=>console.log(JSON.stringify(x))
if(args[0]==='--version')console.log('codex-cli 0.180.0')
else if(args.includes('--help'))console.log('--ignore-user-config --json --ephemeral --image --sandbox --skip-git-repo-check')
else if(args[0]==='login')console.error('Logged in using ChatGPT')
else if(args[0]==='app-server'){
 const threadId='223f23f1-970a-4c1f-af0f-827f021289ad',turnId='unique'
 require('readline').createInterface({input:process.stdin}).on('line',line=>{
 const {id,method,params:p}=JSON.parse(line),reply=result=>send({id,result})
 const event=(method,x)=>send({method,params:{threadId,turnId,...x}})
 if(method==='initialize')reply({})
 if(method==='model/list')reply(p.cursor?{data:[{id:'other',supportedReasoningEfforts:['medium']}]}:{nextCursor:'two',data:[{model:'test-model',isDefault:true,defaultReasoningEffort:'ultra',supportedReasoningEfforts:[{reasoningEffort:'max'},{reasoningEffort:'ultra'},{reasoningEffort:'invalid!'}]}]})
 if(method==='skills/list')reply({data:[{skills:[{name:'imagegen',enabled:true}]}]})
 if(method==='experimentalFeature/list')reply({data:[{name:'image_generation',enabled:true}]})
 if(method==='account/read')reply({account:{type:'chatgpt'}})
 if(method==='thread/start'){
   assert(p.ephemeral&&p.cwd===process.cwd()&&p.approvalPolicy==='never'&&args.includes('features.shell_tool=false'))
   reply({thread:{id:threadId},modelProvider:'openai',model:p.model,approvalPolicy:p.approvalPolicy,cwd:p.cwd,sandbox:{type:p.sandbox==='read-only'?'readOnly':'workspaceWrite',networkAccess:false}})
 }
 if(method==='turn/start'){
   assert(p.effort==='ultra'&&p.model==='test-model'&&p.input[1].type==='localImage'&&fs.existsSync(p.input[1].path))
   const text=p.input[0].text
   const repair=text.includes('IN-PLACE MASK REPAIR')
   assert.equal(fs.readdirSync('.').length,repair?3:text.includes('anchor-schema-fixture')?2:1)
   if(repair){assert(p.input.length===4&&p.input.slice(1).every(v=>v.type==='localImage'&&fs.existsSync(v.path)));fs.appendFileSync(require('node:path').join(${JSON.stringify(dir)},'repair-requests.log'),'repair\\n')}
   if(!text.includes('early-event'))reply({turn:{id:turnId}})
   const item={id:'image',type:'imageGeneration',status:'completed',result:'${png.toString('base64')}'}
   if(text.includes('opaque-test'))item.result='${opaque.toString('base64')}'
   if(text.includes('delay-close')){
     const cwd=process.cwd(), input=p.input[1].path
     process.stdin.once('end',()=>setTimeout(()=>{
       fs.writeFileSync(require('node:path').join(${JSON.stringify(dir)},'closed.json'),
         JSON.stringify({cwd,attachment:fs.existsSync(input)}))
     },150))
   }
   if(text.includes('cancel'))return
   if(text.includes('path-only')){delete item.result;item.savedPath='../bad.png'}
   if(text.includes('saved-artifact')){
     const path=require('node:path')
     fs.mkdirSync('generated_images')
     item.savedPath=path.join(process.cwd(),'generated_images','image.png')
     fs.writeFileSync(item.savedPath,Buffer.from(item.result,'base64'))
     delete item.result;item.fileId='fake-file'
   }
   if(text.includes('wrong-ref'))item.inputImages=[{sha256:'unknown'}]
   if(text.includes('bad-bytes'))item.result='AAAA'
   if(text.includes('no-tool'))event('item/completed',{item,turnId:'old'})
   else if(p.sandboxPolicy.type==='readOnly'&&text.includes('anchor-schema-fixture')){
     const shape=p.outputSchema, arr=shape.properties.parts
     assert.equal(shape.additionalProperties,false)
     assert.equal(arr.minItems,1);assert.equal(arr.maxItems,1)
     assert.deepEqual(arr.items.properties.id.enum,['hair'])
     assert(arr.items.required.includes('repairPoints')&&arr.items.required.includes('joint'))
     assert(!JSON.stringify(shape).includes('prefixItems'))
     event('item/completed',{item:{type:'agentMessage',text:JSON.stringify({parts:[{id:'hair',parentId:null,zOrder:1,pivot:[.5,.3],joint:null,occludedBy:[],repairPoints:null,repairHoles:[]}]})}})
   }
   else if(p.sandboxPolicy.type==='readOnly'&&text.includes('structured-plan-fixture')){
     const shape=p.outputSchema;assert(shape.type==='object'&&shape.additionalProperties===false&&shape.required.includes('parts'))
     const arr=shape.properties.parts;assert(arr.minItems===1&&arr.maxItems<=64&&arr.items.required.includes('samPoints'))
     assert(arr.items.properties.points.items.items.type==='number')
     assert(!JSON.stringify(shape).includes('prefixItems'))
     event('item/completed',{item:{type:'agentMessage',text:'{"parts":[{"id":"hair","name":"앞머리 ১৭","role":"hair","side":"center","zOrder":1,"points":[[0.১৭,0.12],[0.84,0.12],[0.84,0.43],[0.16,0.43]],"holes":[],"samPoints":[[0.5,0.১৬,1]]}]}'}})
   }
   else if(p.sandboxPolicy.type==='readOnly'&&text.includes('long-json-fixture'))event('item/completed',{item:{type:'agentMessage',text:'{"parts":['+' '.repeat(text.includes('over-limit')?181000:40000)+']}'}})
   else if(p.sandboxPolicy.type==='readOnly')event('item/completed',{item:{type:'agentMessage',text:JSON.stringify([{name:'앞머리',kind:'hair',points:[[0,0],[1,0],[0.5,0.3]],pivot:[0.5,0],occlusion:'이마'}])}})
   else {
     assert.equal(p.sandboxPolicy.type,'workspaceWrite')
     event('item/started',{item:{id:item.id,type:item.type}})
     event('item/completed',{item})
   }
   event('turn/completed',{turn:{id:turnId,status:'completed'}})
   if(text.includes('early-event'))reply({turn:{id:turnId}})
 }
 })
}
`)
}
