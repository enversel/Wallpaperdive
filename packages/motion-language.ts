// A small, deterministic multilingual vocabulary for intent inspection only.
// The provider always receives the original prompt; user part names aren't
// translated. Native shortcuts accept only anchored, affirmative phrases.
const pairs: readonly [RegExp,string][]=[
 [/屏幕左侧(?:的)?手臂|画面左側の腕|лев(ая|ую) рук[ау] (?:на экране|со стороны экрана)|brazo izquierdo de la pantalla|braço esquerdo da tela|linker arm auf dem bildschirm|bras gauche de l’écran|lewa ręka na ekranie/giu,' screen left arm '],
 [/屏幕右侧(?:的)?手臂|画面右側の腕|прав(ая|ую) рук[ау] (?:на экране|со стороны экрана)|brazo derecho de la pantalla|braço direito da tela|rechter arm auf dem bildschirm|bras droit de l’écran|prawa ręka na ekranie/giu,' screen right arm '],
 [/屏幕左侧(?:的)?眼睛|画面左側の目|левый глаз на экране|ojo izquierdo de la pantalla|olho esquerdo da tela|linkes auge auf dem bildschirm|œil gauche de l’écran|lewe oko na ekranie/giu,' screen left eye '],
 [/屏幕右侧(?:的)?眼睛|画面右側の目|правый глаз на экране|ojo derecho de la pantalla|olho direito da tela|rechtes auge auf dem bildschirm|œil droit de l’écran|prawe oko na ekranie/giu,' screen right eye '],
 [/举起手臂|腕を上げる|поднять руки|levantar brazos|levantar os braços|arme heben|lever les bras|podnieść ręce/giu,' raise arms '],
 [/挥手|手を振る|махать рукой|saludar con la mano|acenar|mit der hand winken|faire signe de la main|machać ręką/giu,' wave '],
 [/眨单眼|单眼眨眼|ウインク|ウィンク|подмигнуть|guiñar|zwinkern|clin d'œil|mrugnąć jednym okiem/giu,' wink '],
 [/眨眼|まばたき|瞬き|моргать|моргание|parpadear|parpadeo|piscar|piscada|blinzeln|cligner des yeux|clignement des yeux|mrugać|mruganie/giu,' blink '],
 [/待机|待機|待ち受け|ожидания|reposo|repouso|leerlauf|au repos|spoczynku/giu,' idle '],
 [/前发|刘海|前髪|чёлка|челка|flequillo|franja|frange|grzywka/giu,' bangs '],
 [/后发|後髪|後ろ髪|задние волосы|cabello trasero|cabelo traseiro|hinteres haar|cheveux arrière|tylne włosy/giu,' back hair '],
 [/侧发|横髪|横の髪|боковые волосы|cabello lateral|cabelo lateral|seitenhaar|cheveux latéraux|boczne włosy/giu,' side hair '],
 [/头发|髪|волосы|cabello|cabelo|haare|cheveux|włosy/giu,' hair '],
 [/摇摆|摇动|揺れる|揺らす|колыхание|качаться|balanceo|oscilar|balançar|schwingen|balancer|kołysać/giu,' sway '],
 [/胸廓|胸部|胸郭|грудная клетка|tórax|pecho|peito|brustkorb|poitrine|klatka piersiowa/giu,' chest '],
 [/呼吸|дышать|дыхание|respiración|respirar|respiração|atmung|atmen|respiration|respirer|oddychanie|oddychać/giu,' breath '],
 [/惊讶|吃惊|驚いた|驚き|удивлённый|удивленный|sorprendido|sorpresa|surpreso|überrascht|surpris|zaskoczony/giu,' surprise '],
 [/生气|愤怒|怒った|怒り|сердитый|злой|enojado|enfadado|irritado|wütend|en colère|zły/giu,' anger '],
 [/復帰|恢复原状|回到原位|元に戻る|вернуться|volver|retornar|zurückkehren|revenir|powrót/giu,' return '],

 [/(?<![\p{L}])(?:не|без|no|sin|não|sem|nicht|ohne|ne pas|sans|nie|bez)\s+(?=(?:моргать|моргание|parpadear|parpadeo|piscar|piscada|blinzeln|cligner|clignement|mrugać|mruganie))/giu,' do not '],
]
export function localizedBlinkNegated(prompt:string){
 return /(?:不要|禁止|不允许)\s*眨眼|(?:まばたき|瞬き)(?:を)?(?:しない|禁止)|(?<![\p{L}])(?:не|без|no|sin|não|sem|ohne|ne pas|sans|nie|bez)\s+(?:моргать|моргание|parpadear|parpadeo|piscar|piscada|blinzeln|cligner|clignement|mrugać|mruganie)|nicht\s+blinzeln|blinzeln\s+vermeiden/iu.test(prompt)
}
export function motionIntentText(prompt:string){
 let s=prompt.normalize('NFKC').toLowerCase()
 if(localizedBlinkNegated(s))s='do not blink '+s
 // Keep original legacy Korean / English paths unchanged except for exact
 // localized vocabulary. This is not used to compile arbitrary bone names.
 for(const [pattern,replacement] of pairs)s=s.replace(pattern,replacement)
 return s
}
const blinkVerbs='(?:眨眼|まばたき(?:する)?|瞬き(?:する)?|моргать|моргание|parpadear|parpadeo|piscar|piscada|blinzeln|cligner des yeux|clignement des yeux|mrugać|mruganie)'
const beforePeriod='(?:每|cada|a cada|alle|toutes les|co|каждые)'
const secondUnits='(?:秒|초|seconds?|secs?|s|segundos?|seg|sekunden?|secondes?|sekund[yę]?|секунд[уы]?|сек|с)'
const n='(\\d{1,2}(?:[.,]\\d+)?)'
export function localizedBlink(prompt:string):{interval?:number}|undefined{
 const t=prompt.normalize('NFKC').toLowerCase().trim().replace(/[.!?。]+$/,'')
 if(new RegExp('^'+blinkVerbs+'$','u').test(t))return {}
 const patterns=[
  '^'+blinkVerbs+'\\s*'+beforePeriod+'\\s*'+n+'\\s*'+secondUnits+'$',
  '^'+beforePeriod+'\\s*'+n+'\\s*'+secondUnits+'\\s*'+blinkVerbs+'$',
  '^'+n+'\\s*秒(?:ごとに|毎に)\\s*'+blinkVerbs+'$'
 ]
 for(const p of patterns){const m=new RegExp(p,'u').exec(t);if(m)return {interval:Number(m[1].replace(',','.'))}}
 return
}
// Explicit preservation, never a generic reference to a blink asset.
export const localizedBlinkKeep=()=>/(?:保留现有眨眼|保持当前眨眼|既存のまばたきを維持|現在のまばたきを維持|сохранить текущее моргание|сохранить существующее моргание|mantener el parpadeo actual|conservar el parpadeo actual|manter a piscada atual|preservar a piscada atual|bestehendes blinzeln beibehalten|aktuelles blinzeln beibehalten|conserver le clignement des yeux actuel|garder le clignement des yeux actuel|zachować obecne mruganie|zachowaj obecne mruganie)/giu
export const timedIntentLine=/^\s*(?:[-*]\s*)?(\d+(?:[.,]\d+)?)\s*(?:초|秒|s(?:ec(?:onds?)?)?|segundos?|seg|sekunden?|secondes?|sekund[yę]?|секунд[уы]?|сек|с)\s*(이후|after|以降|以后|之后|после|después|depois|danach|après|później)?\s*[:：]\s*(.+)$/iu
export function legsSpreadRequested(prompt:string){
 return /다리[^.!?。\n]{0,24}(?:벌리|벌림|벌려|벌어)|\bspread(?:ing)?\s+(?:the\s+)?legs?\b|分开双腿|张开双腿|両脚を広げ|脚を開|развести ноги|separar las piernas|abrir as pernas|beine spreizen|écarter les jambes|rozstawić nogi/iu.test(prompt)
}
