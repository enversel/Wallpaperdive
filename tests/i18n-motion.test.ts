import test from 'node:test'
import assert from 'node:assert/strict'
import {simpleBlinkRequest,preserveBlinkRequested,stripPreservedBlink,blinkKeys,periodicBlinkClause} from '../packages/blink-request.ts'
import {timedIntentLine,legsSpreadRequested,motionIntentText} from '../packages/motion-language.ts'
import {translateServerError} from '../packages/i18n-errors.ts'

test('ten languages use the same bounded deterministic blink schedule',()=>{
 const phrases=['3초마다 깜빡이기','every 3 seconds blink','每3秒眨眼','3秒ごとにまばたきする','моргать каждые 3 секунды','parpadear cada 3 segundos','piscar a cada 3 segundos','alle 3 Sekunden blinzeln','cligner des yeux toutes les 3 secondes','mrugać co 3 sekundy']
 for(const phrase of phrases){
  const result=simpleBlinkRequest(phrase)
  assert.deepEqual(result,{interval:3},phrase)
  assert.deepEqual(blinkKeys(6,result!),blinkKeys(6,{interval:3}))
  assert.equal(simpleBlinkRequest(phrase+' + jump'),undefined)
 }
})
test('ten languages recognize keep directives without modifying other actions',()=>{
 const phrases=['기존 눈 깜빡임 유지','keep existing blink','保留现有眨眼','既存のまばたきを維持','сохранить текущее моргание','mantener el parpadeo actual','manter a piscada atual','bestehendes blinzeln beibehalten','conserver le clignement des yeux actuel','zachować obecne mruganie']
 for(const phrase of phrases){assert.ok(preserveBlinkRequested(phrase),phrase); assert.equal(stripPreservedBlink(phrase+'\noriginal_part_01').trim(),'original_part_01')}
})
test('timed React retains raw request and recognizes spread and emotion terms',()=>{
 const cases=[
 ['0.4초: 다리 벌림','다리 벌림'],['0.4 seconds: spread legs','spread legs'],['0.4秒: 分开双腿','分开双腿'],['0.4秒: 両脚を広げる','両脚を広げる'],['0,4 секунды: развести ноги','развести ноги'],['0,4 segundos: separar las piernas','separar las piernas'],['0,4 segundos: abrir as pernas','abrir as pernas'],['0,4 Sekunden: Beine spreizen','Beine spreizen'],['0,4 secondes: écarter les jambes','écarter les jambes'],['0,4 sekundy: rozstawić nogi','rozstawić nogi']]
 for(const [phrase,raw] of cases){const m=timedIntentLine.exec(phrase);assert.ok(m,phrase);assert.equal(Number(m[1].replace(',','.')),0.4);assert.equal(m[3],raw);assert.ok(legsSpreadRequested(raw))}
 for(const expression of ['surprised','惊讶','驚いた','удивлённый','sorprendido','surpreso','überrascht','surpris','zaskoczony'])assert.match(motionIntentText(expression),/surpris/)
})
test('server error compatibility preserves opaque details and Korean originals',()=>{
 const msg='리깅 명령 형식 또는 지원되지 않는 동작 · example.psd · 기존 모션 유지'
 assert.equal(translateServerError(msg,'ko-KR'),msg)
 for(const locale of ['en-US','zh-CN','ja-JP','ru-RU','es-419','pt-BR','de-DE','fr-FR','pl-PL']){
  const translated=translateServerError(msg,locale)
  assert.notEqual(translated,msg)
  assert.ok(translated.includes(' · example.psd · '))
  assert.equal(translateServerError('user path: C:/특수/기존 모션 유지',locale),'user path: C:/특수/기존 모션 유지')
 }
})

test('negative localized blinking cannot activate the native periodic shortcut',()=>{
 for(const phrase of ['不要眨眼','まばたきしない','не моргать','no parpadear','não piscar','nicht blinzeln','ne pas cligner des yeux','nie mrugać']){
  assert.equal(simpleBlinkRequest(phrase),undefined);assert.equal(periodicBlinkClause(phrase+'\n每3秒眨眼'),undefined);assert.match(motionIntentText(phrase),/^do not blink/)
 }
})
