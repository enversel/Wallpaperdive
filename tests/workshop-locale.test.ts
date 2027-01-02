import {test} from 'node:test'
import assert from 'node:assert/strict'
import {workshopRows} from '../apps/editor/workshop-messages'
import {LOCALES,translate} from '../packages/i18n'
test('Workshop localization rows have ten translations and matching placeholders',()=>{
 for(const [key,row] of Object.entries(workshopRows)){
  assert.equal(row.length,LOCALES.length,key)
  const placeholders=(value:string)=>[...new Set([...value.matchAll(/\{([A-Za-z][\w]*)\}/g)].map(m=>m[1]))].sort()
  const fields=placeholders(row[0])
  const values=Object.fromEntries(fields.map(field=>[field,'demo-'+field]))
  for(const [index,locale] of LOCALES.entries()){
   assert.ok(row[index].trim(),key+' '+locale)
   assert.deepEqual(placeholders(row[index]),fields,key+' '+locale)
   const result=translate(row,locale,values)
   for(const field of fields)assert.ok(result.includes('demo-'+field),key+' '+locale+' '+field)
  }
 }
})
