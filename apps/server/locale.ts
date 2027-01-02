// Shared on-disk preference with the native launcher. No project mutation.
import {isLocale,normalizeLocale,type Locale} from '../../packages/i18n.ts'
import {read,atomic} from './storage.ts'
const filename='locale.json'
export function loadLocale():Locale|null{
 // Explicit override is helpful for controlled tests and CLI launches. Never
 // persist arbitrary environment values over the operator's saved preference.
 try{const raw=JSON.parse(read(1024,filename).toString('utf8'));if(raw?.version===1&&isLocale(raw.locale))return raw.locale}catch{/* Missing or invalid preference */}
 return process.env.WALLPAPERDIVE_LOCALE?normalizeLocale(process.env.WALLPAPERDIVE_LOCALE):null
}
export function saveLocale(locale:Locale){
 if(!isLocale(locale))throw Error('Invalid locale')
 atomic(JSON.stringify({version:1,locale}),filename)
 return locale
}
