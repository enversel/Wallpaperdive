import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {LOCALES,localeNames,normalizeLocale,translate,type TranslationRow} from '../packages/i18n.ts'
test('ten locale IDs, Windows/UI aliases and English fallback are deterministic',()=>{
 assert.equal(LOCALES.length,10)
 assert.equal(new Set(LOCALES).size,10)
 for(const l of LOCALES){assert.equal(normalizeLocale(l),l);assert(localeNames[l])}
 assert.equal(normalizeLocale('zh-chs'),'zh-CN')
 assert.equal(normalizeLocale('zh-Hans-SG'),'zh-CN')
 assert.equal(normalizeLocale('zh-Hant-TW'),'en-US')
 assert.equal(normalizeLocale('es_ES'),'es-419')
 assert.equal(normalizeLocale('pt-PT'),'pt-BR')
 assert.equal(normalizeLocale('ar-SA'),'en-US')
 assert.equal(normalizeLocale('__proto__'),'en-US')
 const row:TranslationRow=['{count}개 파츠','{count} parts','{count} 个部件','{count} パーツ','{count} деталей','{count} partes','{count} partes','{count} Teile','{count} parties','{count} części']
 assert.equal(translate(row,'de-DE',{count:3}),'3 Teile')
 assert.equal(translate(row,'ko-KR',{count:2}),'2개 파츠')
 assert.equal(translate(row,'en-US',{count:'{count}'}),'{count} parts')
})
test('shared locale file is compatible with launcher; save is independent of project files',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'wd-locale-')),before=process.env.WALLPAPERDIVE_HOME,override=process.env.WALLPAPERDIVE_LOCALE
 process.env.WALLPAPERDIVE_HOME=dir;delete process.env.WALLPAPERDIVE_LOCALE
 try{
  const {loadLocale,saveLocale}=await import('../apps/server/locale.ts')
  assert.equal(loadLocale(),null)
  process.env.WALLPAPERDIVE_LOCALE='ko-KR';assert.equal(loadLocale(),'ko-KR')
  const pref=join(dir,'locale.json'),sentinel=join(dir,'project.json')
  writeFileSync(sentinel,'project data unchanged')
  for(const l of LOCALES){assert.equal(saveLocale(l),l);assert.equal(loadLocale(),l);assert.deepEqual(JSON.parse(readFileSync(pref,'utf8')),{version:1,locale:l})}
  assert.throws(()=>saveLocale('unknown' as never))
  assert.equal(readFileSync(sentinel,'utf8'),'project data unchanged')
  delete process.env.WALLPAPERDIVE_LOCALE
  writeFileSync(pref,'{"version":99,"locale":"ja-JP"}');assert.equal(loadLocale(),null)
  writeFileSync(pref,'{malformed');assert.equal(loadLocale(),null)
 }finally{
  if(before===undefined)delete process.env.WALLPAPERDIVE_HOME;else process.env.WALLPAPERDIVE_HOME=before
  if(override===undefined)delete process.env.WALLPAPERDIVE_LOCALE;else process.env.WALLPAPERDIVE_LOCALE=override
  rmSync(dir,{recursive:true,force:true})
 }
})
