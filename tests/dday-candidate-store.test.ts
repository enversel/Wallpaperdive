import assert from 'node:assert/strict'
import {test} from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import sharp from 'sharp'
test('DDAY saved raw candidate versioning, rejection, zero-call reuse and explicit deletion',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'wd-dday-store-'));process.env.WALLPAPERDIVE_HOME=home;t.after(()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:8,retryDelay:100}))
 const db=await import('../apps/server/storage.ts'),store=await import('../apps/server/dday-candidate-store.ts')
 const p=await db.create('DDAY candidate history'),job=randomUUID(),version=5
 const png=await sharp({create:{width:64,height:64,channels:4,background:'#12345678'}}).png().toBuffer()
 const r=store.storeOutput(p,job,version,png,{mode:'fill',region:{x:2,y:3,width:20,height:30},width:64,height:64,valid:true,semantic:png,semanticShift:{dx:-2,dy:3}})
 assert.equal(store.readCandidates(p,job,version).active,r.rawId)
 assert.deepEqual(store.candidateRaw(p,r),png);assert.deepEqual(store.candidateSemantic(p,r),png);assert.equal(r.semantic?.dx,-2)
 const adjusted={...r,token:randomUUID(),dx:6,dy:-4};store.updateStoredCandidate(p,job,version,adjusted)
 assert.equal(store.readCandidates(p,job,version).records[0].dx,6)
 assert.throws(()=>store.deleteStoredCandidate(p,job,version,r.rawId),/먼저 거절/)
 store.rejectStoredCandidate(p,job,version,r.rawId);assert.equal(store.readCandidates(p,job,version).active,null)
 const reused=store.restoreStoredCandidate(p,job,version,r.rawId)
 assert.notEqual(reused.token,adjusted.token);assert.equal(reused.dx,6);assert.deepEqual(store.candidateRaw(p,reused),png)
 store.rejectStoredCandidate(p,job,version,reused.rawId)
 // Broken/moved framing still preserves the actual paid PNG, but cannot be selected.
 const invalid=store.storeOutput(p,job,version,png,{mode:'fill',region:{x:0,y:0,width:32,height:32},width:64,height:64,valid:false,reason:'bad frame'})
 assert.throws(()=>store.restoreStoredCandidate(p,job,version,invalid.rawId),/사용할 수 없는/)
 assert.deepEqual(store.candidateRaw(p,invalid),png)
 assert.deepEqual(store.candidateSemantic(p,reused),png)
 fs.writeFileSync(db.local(p.id,'dday-semantic-'+r.rawId+'.png'),Buffer.from('tampered'))
 assert.throws(()=>store.candidateSemantic(p,reused),/무결성/)
 store.deleteStoredCandidate(p,job,version,r.rawId);assert(!fs.existsSync(db.local(p.id,'dday-semantic-'+r.rawId+'.png')));assert.equal(store.readCandidates(p,job,version).records.length,1)
 assert.equal(store.readCandidates(p,job,version+1).records.length,0)
 fs.writeFileSync(db.local(p.id,'dday-output-'+invalid.rawId+'.png'),Buffer.from('tampered'))
 assert.throws(()=>store.candidateRaw(p,invalid),/무결성/)
})
