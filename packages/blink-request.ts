import {localizedBlink,localizedBlinkKeep,localizedBlinkNegated} from './motion-language.ts'
// A deliberately narrow local language shortcut: only a pure bilateral blink,
// never instructions for new art, unrelated motions, or multiple characters.
export type SimpleBlink={clip?:'Idle'|'Hover'|'React';interval?:number;count?:number}
export function simpleBlinkRequest(prompt:string):SimpleBlink|undefined{
 const localized=localizedBlink(prompt);if(localized)return localized
 let s=prompt.normalize('NFKC').trim().toLowerCase().replace(/[.!?。]+$/,'')
 const result:SimpleBlink={}
 const prefix=/^(idle|hover|react|아이들|대기|호버|리액션)(?:\s*(?:을|를|은|는|에|에서|동안|상태에서))?\s*(?:(?:그대로\s*)?유지(?:하고|하며|하면서|한\s*채로)?\s*|(?:에\s*)?추가(?:로)?\s*|에서\s*)?/.exec(s)
 if(prefix){result.clip=({idle:'Idle',아이들:'Idle',대기:'Idle',hover:'Hover',호버:'Hover',react:'React',리액션:'React'} as Record<string,SimpleBlink['clip']>)[prefix[1]];s=s.slice(prefix[0].length).trim()}
 // The qualifier may precede or follow the subject.
 s=s.replace(/^(?:기존\s*(?:동작|애니메이션)(?:은|을)?\s*(?:그대로\s*)?유지(?:하고|하며|하면서)\s*)/,'')
 s=s.replace(/^(?:양쪽\s*)?눈[을이]?\s*/,'').replace(/^both\s+eyes\s*/,'')
 const period=/^(\d{1,2}(?:\.\d+)?)\s*초\s*마다\s*/.exec(s)??/^every\s+(\d{1,2}(?:\.\d+)?)\s*(?:seconds?|secs?|s)\s*/.exec(s)
 if(period){result.interval=Number(period[1]);s=s.slice(period[0].length).trim()}
 s=s.replace(/^(?:양쪽\s*)?눈[을이]?\s*/,'').replace(/^(?:자연스럽게|부드럽게)\s*/,'')
 const count=/^(\d{1,2}|한|두|세|네)\s*(?:번|회)\s*/.exec(s)
 if(count){result.count=({한:1,두:2,세:3,네:4} as Record<string,number>)[count[1]]??Number(count[1]);s=s.slice(count[0].length)}
 const suffix=/^(?:깜[빡박](?:이기|이게|이는\s*(?:거|것)|임|여|이|여줘|이도록)?(?:\s*(?:모션|동작|애니메이션))?|blink(?:ing)?|눈을?\s*감았다\s*뜨기)(?:\s*(?:만들어\s*(?:줘|주세요)|해\s*(?:줘|주세요)|주세요|추가해\s*(?:줘|주세요)|해줘|줘))?$/
 if(!suffix.test(s))return
 return result
}
// A closed key must be visible in the native renderer, not a zero-duration
// attachment switch. Symmetric centers yield exactly periodic loop spacing.
export function blinkKeys(duration:number,spec:SimpleBlink){
 let count=spec.count??1
 if(spec.interval!==undefined){
  if(spec.interval<.3||!Number.isFinite(spec.interval))throw Error('눈깜빡임 간격은 0.3초 이상으로 지정하세요.')
  count=Math.round(duration/spec.interval)
  if(count<1||Math.abs(duration-count*spec.interval)>.001)throw Error('반복 간격이 클립 길이에 맞지 않습니다. 예: 6초 Idle은 2초 또는 3초 간격으로 지정하세요.')
 }
 if(!Number.isInteger(count)||count<1||count>5||duration/count<.3)throw Error('현재 클립 길이에 맞는 1~5회 눈깜빡임을 지정하세요.')
 const spacing=duration/count, keys=[{time:0,openness:1}]
 for(let i=0;i<count;i++){
  const c=(i+.5)*spacing
  keys.push({time:c-.10,openness:1},{time:c-.035,openness:0},{time:c+.035,openness:0},{time:c+.11,openness:1})
 }
 keys.push({time:duration,openness:1})
 return keys
}

// A preservation directive is not a new eye gesture. Strip only the
// affirmative preservation phrase, leaving other requested actions intact.
const blinkKeep=()=>/(?:기존|현재|지금)?\s*(?:양쪽\s*)?(?:눈\s*)?깜[빡박](?:임|이는\s*(?:동작|모션|것|거)|이기)(?:은|는|을|를|만)?\s*(?:(?:현재|지금)\s*대로|(?:현재|현)\s*상태|그대로|변경\s*없이)?\s*(?:유지(?:하고|하며|해\s*(?:줘|주세요)|하기)?|두고|놔두기|(?:건드리지|건들지|변경하지|수정하지)\s*(?:마|말고|않기))(?![가-힣])|(?:keep|preserve|retain)\s+(?:the\s+)?(?:existing|current)\s+(?:eye\s+)?blink(?:ing|s)?(?:\s+(?:motion|animation|unchanged|as is))?/gi
export function stripPreservedBlink(prompt:string){return prompt.replace(blinkKeep(),' ').replace(localizedBlinkKeep(),' ')}
export function preserveBlinkRequested(prompt:string){return blinkKeep().test(prompt)||localizedBlinkKeep().test(prompt)}
// Structured Idle briefs with native mesh hair/breath and an independent
// periodic blink. Only accept known affirmative clauses; unknown actions
// must still go to the general planner rather than being silently dropped.
export function compoundIdleRequest(prompt:string):{duration:number;blink?:SimpleBlink;preserveBlink:boolean;anchorFeet:boolean;bodyMotion:boolean;gravity:boolean}|undefined{
 const lines=prompt.normalize('NFKC').toLowerCase().split(/\r?\n/).map(s=>s.trim().replace(/^[-*]\s*/,'').trim()).filter(s=>s&&!/^\x60\x60\x60(?:markdown)?$/.test(s))
 const header=/^(\d+(?:\.\d+)?)\s*초(?:짜리)?\s*idle\s*(?:루프|모션|애니메이션)\s*(?:을|를)?\s*(?:(?:만들어|생성해)\s*(?:줘|주세요))?[.!:]?$/.exec(lines.shift()??'')
 if(!header)return
 const duration=Number(header[1]);if(duration<.2||duration>12)return
 let blink:SimpleBlink|undefined,preserveBlink=false,hair=false,breath=false,anchorFeet=false,bodyMotion=false,gravity=false
 for(const line of lines){
  if(/^idle\s*:$/.test(line))continue
  const b=simpleBlinkRequest(line)
  if(b?.interval!==undefined&&!b.clip&&!blink&&!preserveBlink){blink=b;continue}
  if(!blink&&!preserveBlink&&preserveBlinkRequested(line)&&/^[.!?\s]*$/.test(stripPreservedBlink(line))){preserveBlink=true;continue}
  if(/^몸 전체가 같이 딸려 움직이지 않고,?\s*자연스럽게 수행[.!]?$/.test(line))continue
  if(/^퍼펫 메쉬 제어로 뒷머리 부분은 흔들리면서도 중력방향 유지[.!]?$/.test(line)){gravity=true;continue}
  if(/^(?:앞머리(?:와|,)?\s*옆머리(?:와|,)?\s*뒷\s*머리(?:카락)?|(?:앞[·ㆍ/ ,]*옆[·ㆍ/ ,]*뒷머리)|머리카락)(?:\s*끝(?:이|을)?)?\s*(?:부드럽게\s*)?(?:바람에\s*)?(?:메[쉬시]로\s*)?(?:살랑임|살랑이기|살랑이게|흔들기|흔들리기|흔들리게)(?:\s*(?:해줘|해주세요))?[.!]?$/.test(line)){hair=true;continue}
  if(/^(?:흉곽|가슴)(?:이|을)?\s*(?:눈에 띄게\s*)?(?:메[쉬시]로\s*)?팽창[·ㆍ/ ,]*수축(?:하며 호흡|하기|하게)(?:\s*(?:해줘|해주세요))?(?:\(심호흡하며 가슴이 오르내리는 것 표현,?\s*메쉬와 리깅 둘 다 사용해도 좋음\))?[.!]?$/.test(line)){breath=true;continue}
  if(/^발\s*끝(?:점)?(?:만|을)?\s*고정(?:되고|하고|한 채로),?\s*나머지 몸(?:은|을)\s*(?:살아있는 것\s*처럼\s*)?(?:다른 간격과 방향으로\s*)?(?:생생하게|자연스럽게)\s*움직(?:인다|이기|이게)(?:\s*해줘)?[.!]?$/.test(line)){anchorFeet=true;bodyMotion=true;continue}
  if(/^나머지 몸(?:은|을)\s*(?:살아있는 것\s*처럼\s*)?(?:다른 간격과 방향으로\s*)?(?:생생하게|자연스럽게)\s*움직(?:인다|이기|이게)(?:\s*해줘)?[.!]?$/.test(line)){bodyMotion=true;continue}
  return
 }
 if((!blink&&!preserveBlink)||!hair||!breath)return
 return {duration,blink,preserveBlink,anchorFeet,bodyMotion,gravity}
}

// Extract an affirmative, independently specified blink from a bullet or
// sentence in a mixed brief. Never reinterpret general eye drawing or a
// negated blink as a timed animation. Other clauses stay with the planner.
export function periodicBlinkClause(prompt:string):SimpleBlink|undefined{
 const lines=prompt.normalize('NFKC').split(/\r?\n/).map(s=>s.trim().replace(/^[-*]\s*/,'').trim())
 if(preserveBlinkRequested(prompt)||localizedBlinkNegated(prompt))return
 if(/깜[빡박][^.!?。\n]{0,12}(?:하지\s*마|이지\s*마|이지\s*않|금지)|(?:no|never|don't)\s+blink/i.test(prompt))return
 const candidates=lines.map(simpleBlinkRequest).filter((x):x is SimpleBlink=>x?.interval!==undefined)
 if(!candidates.length||candidates.some(x=>x.interval!==candidates[0].interval||x.count!==candidates[0].count||x.clip&&candidates[0].clip&&x.clip!==candidates[0].clip))return
 return candidates[0]
}
