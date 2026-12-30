// A draft is only idle-expirable. Expiring or evicting an in-flight approved
// operation would discard the user's paid/model result after a long turn.
type Retained={busy:boolean;expires:number}
export function expired(d:Retained,now=Date.now()){return !d.busy&&d.expires<=now}
export function refresh(d:Retained,ttl:number,now=Date.now()){d.expires=now+ttl}
export function retainUntilIdle<K,T extends Retained>(map:Map<K,T>,key:K,d:T){
 function check(){
  if(map.get(key)!==d)return
  if(expired(d)){map.delete(key);return}
  setTimeout(check,d.busy?30_000:Math.max(1,d.expires-Date.now())).unref()
 }
 setTimeout(check,Math.max(1,d.expires-Date.now())).unref()
}
