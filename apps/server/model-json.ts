import {normalizeJsonDigits} from '../../packages/json-digits.ts'
import {logEvent} from './diagnostics.ts'
/** Only lossless numeric glyph normalization, followed by strict JSON.parse.
 * No guessing, truncation repair, code execution, or extra model request. */
export function parseModelJson(answer:string):unknown{
 const cleaned=answer.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1')
 const normalized=normalizeJsonDigits(cleaned)
 if(normalized.count)logEvent('provider-answer',{outcome:'warning',reason:'provider-format',stats:{normalizedDigits:normalized.count}})
 return JSON.parse(normalized.text)
}
