import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import sharp from 'sharp'
test('independent Claude vision/text and image providers, safe options and no implicit fallback',async(t)=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wd-other-tests-'))
 const old={PATH:process.env.PATH,WALLPAPERDIVE_HOME:process.env.WALLPAPERDIVE_HOME,WALLPAPERDIVE_IMAGE_KEY:process.env.WALLPAPERDIVE_IMAGE_KEY,WALLPAPERDIVE_GEMINI_IMAGE_KEY:process.env.WALLPAPERDIVE_GEMINI_IMAGE_KEY,WALLPAPERDIVE_GEMINI_IMAGE_MODEL:process.env.WALLPAPERDIVE_GEMINI_IMAGE_MODEL}
 const oldFetch=globalThis.fetch
 Object.assign(process.env,{PATH:dir,WALLPAPERDIVE_HOME:dir,WALLPAPERDIVE_IMAGE_KEY:'fixture-only',WALLPAPERDIVE_GEMINI_IMAGE_KEY:'fixture-gemini',WALLPAPERDIVE_GEMINI_IMAGE_MODEL:'gemini-fixture-image'})
 t.after(()=>{for(const [k,v] of Object.entries(old))v===undefined?delete process.env[k]:process.env[k]=v;globalThis.fetch=oldFetch;fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})})
 const win=process.platform==='win32',target=win?path.join(dir,'node_modules','@anthropic-ai','claude-code'):dir
 fs.mkdirSync(target,{recursive:true})
 if(win)fs.writeFileSync(path.join(dir,'claude.cmd'),'exit 1')
 fs.writeFileSync(path.join(target,win?'cli.js':'claude'),`#!${process.execPath}
 const assert=require('node:assert/strict'),fs=require('node:fs'),args=process.argv.slice(2)
 if(args[0]==='--version')console.log('Claude fixture 1')
 else if(args.includes('--help'))console.log('--print --restricted --safe-mode --tools --disallowed-tools --strict-mcp-config --mcp-config --permission-mode --input-format --output-format --no-session-persistence --disable-slash-commands --max-turns --no-chrome --permission-prompts')
 else if(args[0]==='auth')console.log('{"loggedIn":true}')
 else{
  assert.equal(args[args.indexOf('--tools')+1],'')
  assert.equal(args[args.indexOf('--permission-mode')+1],'dontAsk')
  assert(args.includes('--restricted')&&args.includes('--safe-mode'))
  const v=JSON.parse(fs.readFileSync(0,'utf8'))
  assert.equal(v.message.content[1].source.media_type,'image/png')
  if(v.message.content[0].text.includes('cancel fixture'))setTimeout(()=>{},30000)
  else if(v.message.content[0].text.includes('tool fixture'))console.log(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use'}]}}))
  else{console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture-claude'}));console.log(JSON.stringify({type:'result',subtype:'success',result:v.message.content[0].text.includes('long-json-fixture')?'{"parts":['+' '.repeat(v.message.content[0].text.includes('over-limit')?181000:40000)+']}':'{"motion":"sway"}'}))}
 }`,{mode:0o755})
 const {detect,chat,analyzeVision,produceImage}=await import('../apps/server/providers.ts')
 const db=await import('../apps/server/storage.ts')
 const p=await db.create('fixture',true)
 const info=await detect()
 assert.equal(info.ready,false)
 assert.equal(info.providers.find(v=>v.id==='claude')?.ready,true)
 assert.equal(info.providers.find(v=>v.id==='claude')?.capabilities.imageInput,'ready')
 const q={provider:'claude' as const,id:p.id,revision:p.revision,model:'',effort:'',attachments:[p.assets[0].id],phase:'test',prompt:'input & $()',layer:p.layers[0].id}
 const out:any[]=[]
 await chat(p,q,AbortSignal.timeout(5000),e=>out.push(e));assert.equal(out.at(-1).change.motion,'sway')
 const v=await analyzeVision(p,q,'analyze',AbortSignal.timeout(5000),()=>{});assert.equal(v.model,'fixture-claude')
 const long=await analyzeVision(p,q,'long-json-fixture',AbortSignal.timeout(5000),()=>{});assert(long.answer.length>32000);assert.deepEqual(JSON.parse(long.answer),{parts:[]})
 await assert.rejects(analyzeVision(p,q,'long-json-fixture over-limit',AbortSignal.timeout(5000),()=>{}),/크기 한도 초과/)
 await assert.rejects(analyzeVision(p,{...q,model:'invented'},'analyze',AbortSignal.timeout(5000),()=>{}))
 await assert.rejects(analyzeVision(p,q,'tool fixture',AbortSignal.timeout(5000),()=>{}),/도구 요청/)
 await assert.rejects(analyzeVision(p,q,'cancel fixture',AbortSignal.timeout(150),()=>{}))
 const png=await sharp({create:{width:3,height:3,channels:4,background:'red'}}).png().toBuffer()
 let calls=0
 globalThis.fetch=async(url,init)=>{
  calls++
  if(calls===1){
   assert.equal(url,'https://api.openai.com/v1/images/edits')
   const form=init?.body as FormData;assert(form instanceof FormData);assert.equal(form.getAll('image[]').length,1)
   assert.equal(form.get('background'),'transparent')
   assert.equal(init?.redirect,'error')
   return Response.json({data:[{b64_json:png.toString('base64')}]})
  }
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-fixture-image:generateContent')
  const body=JSON.parse(String(init?.body));assert.equal(body.contents[0].parts[1].inlineData.mimeType,'image/png')
  return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:png.toString('base64')}}]}}]})
 }
 const image={...q,provider:'api' as const,resolution:'1536×1024',transparent:true}
 assert.deepEqual((await produceImage(p,image,'restore',AbortSignal.timeout(5000),()=>{})).output,png)
 await assert.rejects(produceImage(p,{...image,model:'fixture-claude'},'restore',AbortSignal.timeout(5000),()=>{}))
 assert.equal(calls,1)
 assert((await produceImage(p,{...image,provider:'gemini-api'},'restore',AbortSignal.timeout(5000),()=>{})).output)
 assert.equal(calls,2)
})

test('Gemini and Antigravity restricted headless, Grok/Cursor equivalent flags, distinct profile and unsupported image gates',async(t)=>{
 // POSIX fixture executables exercise the documented protocols. Actual installed CLIs need user-PC validation.
 if(process.platform==='win32')return t.skip('POSIX fixture; Windows native executable protocol not simulated')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wd-other-matrix-'))
 const oldPath=process.env.PATH
 process.env.PATH=dir
 const ids=['gemini','antigravity','grok','cursor'] as const
 t.after(()=>{process.env.PATH=oldPath;for(const id of ids)delete process.env['WALLPAPERDIVE_'+id.toUpperCase()+'_HOME'];fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100})})
 const cli=(id:string,name:string,flags:string,body:string)=>{
  const profile=path.join(dir,id+'-profile');fs.mkdirSync(profile)
  process.env['WALLPAPERDIVE_'+id.toUpperCase()+'_HOME']=profile
  fs.writeFileSync(path.join(dir,name),`#!${process.execPath}
  const assert=require('node:assert/strict'),fs=require('node:fs'),args=process.argv.slice(2)
  if(args[0]==='--version')console.log('fixture 1')
  else if(args[0]==='--help')console.log(${JSON.stringify(flags)})
  else if(args[0]==='login')process.exit(0)
  else{assert.equal(process.env.HOME,${JSON.stringify(profile)}); ${body}}
  `,{mode:0o755})
 }
 cli('gemini','gemini','--prompt --output-format --approval-mode --policy --extensions --allowed-mcp-server-names',`
  assert.equal(args[args.indexOf('--approval-mode')+1],'plan')
  assert(fs.readFileSync(args[args.indexOf('--policy')+1],'utf8').includes('decision = "deny"'))
  assert(fs.existsSync('reference-0.png'))
  assert(!fs.readFileSync(0,'utf8').includes('@'))
  console.log(JSON.stringify({response:'gemini-analysis'}))
 `)
 cli('antigravity','agy','--mode --settings --input-format --output-format --no-server --disable-slash-commands --print-timeout',`
  assert.equal(args[args.indexOf('--mode')+1],'plan')
  const opts=JSON.parse(args[args.indexOf('--settings')+1]);assert.equal(opts.toolPermission,'strict');assert.equal(opts.allowNonWorkspaceAccess,false)
  assert.equal(JSON.parse(fs.readFileSync(0,'utf8')).event,'user')
  console.log(JSON.stringify({event:'result',result:{status:'SUCCESS',response:'agy-text'}}))
 `)
 for(const id of ['grok','cursor'] as const)cli(id,id==='grok'?'grok':'cursor-agent','--prompt-file --output-format --tools --disallowed-tools --max-turns --permission-mode --deny --sandbox --no-auto-update --no-subagents --disable-web-search --verbatim',`
  assert.equal(args[args.indexOf('--sandbox')+1],'strict')
  assert.equal(args[args.indexOf('--permission-mode')+1],'dontAsk')
  assert(args.includes('MCPTool')&&args.includes('Bash')&&args.includes('Read')&&args.includes('read_file,Agent'))
  assert.equal(fs.readFileSync(args[args.indexOf('--prompt-file')+1],'utf8'),'hello')
  console.log(JSON.stringify({type:'system',subtype:'init',model:'fixture'}))
  console.log(JSON.stringify({type:'result',subtype:'success',result:'grok-compatible-text'}))
 `)
 const {detectOthers,otherTurn}=await import('../apps/server/other-providers.ts')
 const info=await detectOthers()
 for(const id of ids)assert.equal(info.find(v=>v.id===id)?.ready,true,id)
 const q={model:'',effort:''},signal=AbortSignal.timeout(5000),send=()=>{}
 assert.equal((await otherTurn('gemini',q,'@unapproved-path',[{data:Buffer.from('fixture'),mimeType:'image/png'}],signal,send)).answer,'gemini-analysis')
 assert.equal((await otherTurn('antigravity',q,'hello',[],signal,send)).answer,'agy-text')
 for(const id of ['grok','cursor'] as const)assert.equal((await otherTurn(id,q,'hello',[],signal,send)).answer,'grok-compatible-text')
 await assert.rejects(otherTurn('cursor',q,'hello',[{data:Buffer.from('fixture'),mimeType:'image/png'}],signal,send),/이미지 분석 미지원/)
 const hooks=path.join(dir,'grok-profile','.grok','hooks');fs.mkdirSync(hooks,{recursive:true});fs.writeFileSync(path.join(hooks,'invalid.json'),'{}')
 await assert.rejects(otherTurn('grok',q,'hello',[],signal,send))
 assert.equal((await detectOthers()).find(v=>v.id==='grok')?.ready,false)
})
