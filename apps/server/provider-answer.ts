import {Problem} from './storage.ts'
import {logEvent} from './diagnostics.ts'

// Semantic plans allow up to 180k characters. Never silently truncate JSON at
// the transport boundary; only the requesting feature validates its schema.
export const MAX_ANALYSIS_CHARS=180_000
class ProviderAnswerLimit extends Problem{
 readonly code='PROVIDER_ANSWER_LIMIT'
}
export function boundedProviderAnswer(answer:string,max=MAX_ANALYSIS_CHARS){
 if(answer.length>max){
  const error=new ProviderAnswerLimit('AI 응답 크기 한도 초과 ('+max.toLocaleString('en-US')+'자). 잘라서 처리하지 않았습니다.')
  logEvent('provider-answer',{outcome:'error',reason:'budget-exceeded',error,stats:{bytes:Buffer.byteLength(answer),outputCount:answer.length}})
  throw error
 }
 logEvent('provider-answer',{outcome:'ok',stats:{bytes:Buffer.byteLength(answer),outputCount:answer.length}})
 return answer
}
