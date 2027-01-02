// One shared locale inventory; translation rows always use this exact order.
export const LOCALES=['ko-KR','en-US','zh-CN','ja-JP','ru-RU','es-419','pt-BR','de-DE','fr-FR','pl-PL'] as const
export type Locale=typeof LOCALES[number]
export const localeNames:Record<Locale,string>={'ko-KR':'한국어','en-US':'English','zh-CN':'简体中文','ja-JP':'日本語','ru-RU':'Русский','es-419':'Español (Latinoamérica)','pt-BR':'Português (Brasil)','de-DE':'Deutsch','fr-FR':'Français','pl-PL':'Polski'}
export type TranslationRow=readonly [string,string,string,string,string,string,string,string,string,string]
export function isLocale(value:unknown):value is Locale{return typeof value==='string'&&LOCALES.includes(value as Locale)}
export function normalizeLocale(input:unknown):Locale{
 if(typeof input!=='string')return 'en-US'
 const s=input.trim().toLowerCase().replaceAll('_','-')
 if(s==='zh-chs'||s==='zh'||s==='zh-cn'||s==='zh-sg'||s.startsWith('zh-hans'))return 'zh-CN'
 if(s==='zh-cht'||/^zh-(tw|hk|mo|hant)/.test(s))return 'en-US'
 const base=s.split('-')[0]
 return ({ko:'ko-KR',en:'en-US',ja:'ja-JP',ru:'ru-RU',es:'es-419',pt:'pt-BR',de:'de-DE',fr:'fr-FR',pl:'pl-PL'} as Record<string,Locale>)[base]??'en-US'
}
export function translate(row:TranslationRow,locale:Locale,params:Record<string,string|number>={}):string{
 const text=row[LOCALES.indexOf(locale)]||row[1]||row[0]
 return text.replace(/\{([A-Za-z][\w]*)\}/g,(whole,key)=>Object.hasOwn(params,key)?String(params[key]):whole)
}
export function formatNumber(value:number,locale:Locale,options?:Intl.NumberFormatOptions){return Intl.NumberFormat(locale,options).format(value)}
