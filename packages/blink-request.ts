// A deliberately narrow local language shortcut: only a pure bilateral blink,
// never instructions for new art, unrelated motions, or multiple characters.
export type SimpleBlink={clip?:'Idle'|'Hover'|'React';interval?:number;count?:number}
export function simpleBlinkRequest(prompt:string):SimpleBlink|undefined{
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
