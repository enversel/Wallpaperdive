import {useEffect,useSyncExternalStore} from 'react'
import {isLocale,normalizeLocale,translate,type Locale,type TranslationRow} from '../../packages/i18n'
export type {Locale,TranslationRow} from '../../packages/i18n'
export {localeNames,LOCALES,normalizeLocale} from '../../packages/i18n'
const prefKey='wallpaperdive-ui-locale-v1'
const listeners=new Set<()=>void>()
const client=typeof document!=='undefined'
function initial(){
 if(!client)return 'en-US' as const
 const saved=document.querySelector<HTMLMetaElement>('meta[name=wd-locale]')?.content
 if(isLocale(saved))return saved
 try{const cached=localStorage.getItem(prefKey);if(isLocale(cached))return cached}catch{/* privacy mode */}
 return normalizeLocale(navigator.languages?.[0]??navigator.language)
}
let current:Locale=initial(),pending:Promise<unknown>=Promise.resolve(),generation=0
export function getLocale(){return current}
function apply(locale:Locale){
 const changed=current!==locale
 current=locale
 if(client){document.documentElement.lang=locale;try{localStorage.setItem(prefKey,locale)}catch{/* storage blocked */}}
 if(changed)for(const cb of listeners)cb()
}
async function requestLocale(input:{}|{locale:Locale}){
 const token=document.querySelector<HTMLMetaElement>('meta[name=session]')?.content
 if(!token)return
 const response=await fetch('/ui-locale',{method:'POST',headers:{'X-WD':token},body:JSON.stringify(input)})
 if(!response.ok)throw Error('Locale preference unavailable')
 return response.json() as Promise<{locale:Locale|null}>
}
export function setLocale(value:Locale|string){
 if(!isLocale(value))return
 generation++;apply(value)
 if(client)pending=pending.catch(()=>{}).then(()=>requestLocale({locale:value})).catch(()=>{})
}
function subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn)}}
export function useLocale():Locale{
 const value=useSyncExternalStore(subscribe,getLocale,getLocale)
 return value
}
let started=false
/** App-level sync only; other components may subscribe without remounting. */
export function useLocaleSync(){
 useEffect(()=>{
  if(started)return
  started=true;apply(current)
  // Existing launcher preference wins. Browser-detected preference is persisted
  // only when the shared settings file does not exist yet.
  const refresh=async()=>{
   const known=generation
   await pending
   try{const {locale}=await requestLocale({})??{locale:null};if(known!==generation)return;if(isLocale(locale))apply(locale);else setLocale(current)}catch{/* editor retains local language */}
  }
  void refresh()
  window.addEventListener('focus',refresh)
  return()=>{started=false;window.removeEventListener('focus',refresh)}
 },[])
}
export function t(row:TranslationRow,params:Record<string,string|number>={}){return translate(row,current,params)}
