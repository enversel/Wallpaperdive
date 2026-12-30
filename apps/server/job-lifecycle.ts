// User-approved CLI jobs finish on CLI exit/turn completion or cancellation.
// A quiet model can still be reasoning; elapsed wall time is not a failure.
const cliProviders=new Set(['codex','claude','gemini','grok','cursor','antigravity'])
export function requestDeadline(route:string,provider:unknown,modelRequest:boolean):number|undefined{
 if(modelRequest&&typeof provider==='string'&&cliProviders.has(provider))return undefined
 return ['/generate','/dive/repair','/dive/sheet-generate'].includes(route)?300_000:180_000
}
export function requestSignal(cancel:AbortSignal,deadline:number|undefined):AbortSignal{
 return deadline===undefined?cancel:AbortSignal.any([cancel,AbortSignal.timeout(deadline)])
}
export function isTimeout(error:unknown):boolean{
 return error instanceof Error&&error.name==='TimeoutError'
}
