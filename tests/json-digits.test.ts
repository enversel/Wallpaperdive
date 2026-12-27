import {test,after} from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {normalizeJsonDigits} from '../packages/json-digits.ts'
import {visibleOutputSchema,samCorrectionOutputSchema} from '../apps/server/structured-plan.ts'
const logHome=fs.mkdtempSync(path.join(os.tmpdir(),'wd-json-test-'))
process.env.WALLPAPERDIVE_HOME=logHome
after(()=>fs.rmSync(logHome,{recursive:true,force:true,maxRetries:8,retryDelay:100}))
const {parseDiveAnalysis,DivePlanError}=await import('../apps/server/dive.ts')
test('only Unicode decimal digits outside strings become ASCII; all other syntax is untouched',()=>{
 const raw=String.raw`{"name":"앞머리 ১৭ \"৬\" \\ ２", "xs":[0.১৭,0.১৬,１,𝟡, -٣.٤e+２]}`
 const expected={name:'앞머리 ১৭ "৬" \\ ２',xs:[.17,.16,1,9,-340]}
 const adjusted=normalizeJsonDigits(raw)
 assert.equal(adjusted.count,9)
 assert.deepEqual(JSON.parse(adjusted.text),expected)
 assert.equal(normalizeJsonDigits('{"name":"১৭"}').count,0)
 assert.throws(()=>JSON.parse(normalizeJsonDigits('{"parts":[১,').text))
 assert.throws(()=>JSON.parse(normalizeJsonDigits('{"p":0.Ⅲ}').text))
})
test('complete SAM plan with mixed decimal glyphs retains all 63 parts; incomplete/invalid plans are not invented',()=>{
 const parts=Array.from({length:63},(_,i)=>({id:'part_'+i,name:'part ১৭ '+i,role:'other',side:'center',zOrder:i,points:[[.17,.1],[.8,.1],[.8,.8],[.1,.8]],samPoints:[[.5,.16,1]]}))
 const good=JSON.stringify({parts})
 const mixed=good.replace('0.17','0.১৭').replace('0.16','0.১৬')
 const normalized=parseDiveAnalysis(mixed,true).plan
 assert.equal(normalized.parts.length,63)
 assert.deepEqual(normalized,parseDiveAnalysis(good,true).plan)
 assert.throws(()=>parseDiveAnalysis(mixed.slice(0,-4),true),e=>e instanceof DivePlanError&&e.code==='DECOMPOSITION_JSON_SYNTAX')
})
test('Codex constrained schema uses closed objects and homogeneous coordinate arrays with real part limits',()=>{
 const schema=visibleOutputSchema(1086,1448,true),s=schema.properties.parts as any
 assert.equal(s.maxItems,64);assert.equal(s.items.properties.points.items.minItems,2)
 assert.equal(s.items.properties.points.items.maxItems,2)
 assert.equal((visibleOutputSchema(2172,2896,true).properties.parts as any).maxItems,30)
 assert(!JSON.stringify(samCorrectionOutputSchema(1086,1448)).includes('prefixItems'))
 assert.equal(schema.additionalProperties,false)
})
