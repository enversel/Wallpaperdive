import type {AssemblyPlan,Component} from '../../packages/assembly'

/** A short-lived, in-memory bridge to the currently mounted assembly editor.
 * No global editor mutation is exposed; the component owns its staged plan. */
export type AssemblyInterventionSnapshot={source:string;job:string;plan:AssemblyPlan;components:Component[]}
type Bridge={snapshot:()=>AssemblyInterventionSnapshot|undefined;apply:(plan:AssemblyPlan)=>boolean}
let current:Bridge|undefined
export function registerAssemblyIntervention(snapshot:Bridge['snapshot'],apply:Bridge['apply']){
 const owned={snapshot,apply};current=owned
 return ()=>{if(current===owned)current=undefined}
}
export function getAssemblyIntervention(){return current}
