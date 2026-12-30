import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {requestDeadline,requestSignal,isTimeout} from '../apps/server/job-lifecycle.ts'
import {expired,refresh,retainUntilIdle} from '../apps/server/draft-lifetime.ts'

test('approved CLI requests are not cut off by host wall-clock deadlines; direct APIs and probes stay bounded',async()=>{
 for(const provider of ['codex','claude','gemini','grok','cursor','antigravity']){
  for(const route of ['/dive/sheet-analyze','/dive/agent-plan','/dive/rig-edit','/chat','/generate']){
   const c=new AbortController(),limit=requestDeadline(route,provider,true),signal=requestSignal(c.signal,limit)
   assert.equal(limit,undefined)
   assert.equal(signal,c.signal,'no second timeout signal for CLI')
   assert.equal(signal.aborted,false)
   c.abort();assert.equal(signal.aborted,true)
  }
 }
 assert.equal(requestDeadline('/generate','api',true),300000)
 assert.equal(requestDeadline('/dive/sheet-generate','gemini-api',true),300000)
 assert.equal(requestDeadline('/dive/prepare','codex',false),180000)
 const timeout=requestSignal(new AbortController().signal,10)
 await delay(30);assert(timeout.aborted);assert(isTimeout(timeout.reason))
 assert(!isTimeout(new Error('disk error')))
})

test('approved draft stays live beyond idle deadline while CLI works, then receives a fresh review window',async()=>{
 const d={busy:true,expires:1},map=new Map([['sheet',d]])
 assert(!expired(d,100000))
 retainUntilIdle(map,'sheet',d)
 await delay(20);assert.equal(map.get('sheet'),d)
 refresh(d,900000,100000);d.busy=false
 assert(!expired(d,999999));assert(expired(d,1000000))
 const idle={busy:false,expires:Date.now()+10};map.set('idle',idle);retainUntilIdle(map,'idle',idle)
 await delay(40);assert(!map.has('idle'))
 map.delete('sheet')
})
