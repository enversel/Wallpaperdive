import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// An isolated test executable checks the wire contract without calling a model.
test(
  'CLI discovery, capability allowlist, attachments, stdin and cancellation',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'CLI 테스트 '))
    const original = process.env.PATH
    process.env.WALLPAPERDIVE_HOME = dir
    process.env.PATH = dir
    t.after(() => {
      process.env.PATH = original
      rmSync(dir, { recursive: true, force: true })
    })
    const { detect, chat, chats } = await import('../apps/server/providers')
    const db = await import('../apps/server/storage')
    assert.equal((await detect()).status, '미설치')
    const p = await db.create('test', true)
    writeFileSync(
      join(dir, 'codex'),
      `#!${process.execPath}
 const fs=require('node:fs')
 const args=process.argv.slice(2)
 const send=v=>console.log(JSON.stringify(v))
 if(args[0]==='--version')console.log('codex-cli 0.test')
 else if(args.includes('--help'))console.log('--ignore-user-config --json --ephemeral --image --sandbox --skip-git-repo-check')
 else if(args[0]==='login')process.exit(0)
 else if(args[0]==='app-server'){
 require('readline').createInterface({input:process.stdin}).on('line',line=>{
 const {method,id}=JSON.parse(line)
 if(method==='initialize')send({id,result:{}})
 if(method==='experimentalFeature/list'||method==='skills/list')send({id,result:{data:[]}})
 if(method==='model/list')send({id,result:{data:[{model:'mock-model',supportedReasoningEfforts:[{reasoningEffort:'low'}]}]}})
 })
 }else{
 const body=fs.readFileSync(0,'utf8')
 if(!body.includes('input & $()')||args.join('').includes('input')||!args.includes('read-only')||!fs.existsSync(args[args.indexOf('--image')+1]))process.exit(1)
 send({type:'turn.started'})
 if(body.includes('waitForCancel'))setTimeout(()=>process.exit(1),30000)
 else send({type:'item.completed',item:{type:'agent_message',text:JSON.stringify({motion:'sway'})}})
 }
 `,
      { mode: 0o755 },
    )
    const info = await detect()
    assert.equal(info.ready, true)
    assert.equal(info.models.length, 1)
    const q = {
      provider: 'codex' as const,
      prompt: 'input & $()',
      id: p.id,
      layer: p.layers[0].id,
      revision: p.revision,
      phase: 'test',
      model: 'mock-model',
      effort: 'low',
      attachments: [p.assets[0].id],
    }
    const output: object[] = []
    const c = new AbortController()
    await chat(p, q, c.signal, (e) => output.push(e))
    assert.equal(chats(p.id).length, 1)
    assert.deepEqual(output.at(-1), { record: chats(p.id)[0], change: { motion: 'sway' } })
    await assert.rejects(chat(p, { ...q, effort: 'high' }, c.signal, () => {}))
    await assert.rejects(
      chat(p, { ...q, prompt: q.prompt + ' waitForCancel' }, c.signal, () => c.abort()),
    )
    assert.equal(chats(p.id).length, 1)
  },
)
