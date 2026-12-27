import type {SemanticPlan} from '../../packages/decomposition'
export type SamCorrectionSnapshot={source:string;job?:string;plan:SemanticPlan;refineScope?:string;refineEngine?:string}
type Bridge={snapshot:()=>SamCorrectionSnapshot|undefined;apply:(plan:SemanticPlan,signal:AbortSignal)=>Promise<boolean>}
let current:Bridge|undefined
export function registerSamIntervention(snapshot:Bridge['snapshot'],apply:Bridge['apply']){
 const owned={snapshot,apply};current=owned
 return ()=>{if(current===owned)current=undefined}
}
export function getSamIntervention(){return current}
