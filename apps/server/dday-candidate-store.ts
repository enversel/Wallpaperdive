import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {z} from 'zod'
import {uid,type Project} from '../../packages/schema.ts'
import {local,read,atomic,Problem} from './storage.ts'
import type {Registration} from '../../packages/dday-registration.ts'
export const ddayStroke=z.strictObject({x:z.int().nonnegative(),y:z.int().nonnegative(),radius:z.int().min(1).max(256),add:z.boolean()})
export const ddayRegion=z.strictObject({x:z.int().nonnegative(),y:z.int().nonnegative(),width:z.int().positive(),height:z.int().positive()})
const reg=z.strictObject({status:z.enum(['confident','identity','uncertain','insufficient']),dx:z.int(),dy:z.int(),anchors:z.int().nonnegative(),cells:z.int().nonnegative(),before:z.number(),after:z.number(),overlap:z.number(),separation:z.number(),support:z.number(),radius:z.int().nonnegative()})
const record=z.strictObject({
 rawId:uid,token:uid,mode:z.enum(['cut','fill']),region:ddayRegion,rawHash:z.string().regex(/^[a-f0-9]{64}$/),rawBytes:z.int().positive().max(32*1024**2),width:z.int().positive(),height:z.int().positive(),mapped:z.boolean(),valid:z.boolean(),reason:z.string().max(200).optional(),
 semantic:z.strictObject({hash:z.string().regex(/^[a-f0-9]{64}$/),bytes:z.int().positive().max(8*1024**2),dx:z.int().min(-64).max(64).default(0),dy:z.int().min(-64).max(64).default(0)}).optional(),
 samday:z.strictObject({safe:z.boolean(),warnings:z.array(z.string().max(200)).max(20),score:z.number().min(0).max(1),closed:z.int().nonnegative(),pixels:z.int().nonnegative(),coverage:z.number().min(0).max(1).optional(),semanticMapped:z.boolean().optional()}).optional(),
 threshold:z.int().min(1).max(255),dx:z.int().min(-256).max(256),dy:z.int().min(-256).max(256),strokes:z.array(ddayStroke).max(2000),registration:reg.optional(),
})
export type StoredCandidate=z.infer<typeof record>
export interface CandidateViewStore {active:string|null;records:StoredCandidate[]}
const index=z.strictObject({active:uid.nullable(),records:z.array(record).max(4)}).refine(v=>new Set(v.records.map(r=>r.rawId)).size===v.records.length&&(!v.active||v.records.some(r=>r.rawId===v.active&&r.valid)))
const MAX=64*1024**2
const path=(job:string,version:number)=>'dday-candidates-'+uid.parse(job)+'-'+z.int().nonnegative().parse(version)+'.json'
const semanticPath=(id:string)=>'dday-semantic-'+uid.parse(id)+'.png'
const rawPath=(id:string)=>'dday-output-'+uid.parse(id)+'.png'
export function readCandidates(p:Project,job:string,version:number):CandidateViewStore{
 const file=path(job,version)
 if(!fs.existsSync(local(p.id,file)))return {active:null,records:[]}
 return index.parse(JSON.parse(read(1_000_000,p.id,file).toString()))
}
export function assertCandidateSpace(p:Project,job:string,version:number,reserve=32*1024**2){
 const v=readCandidates(p,job,version)
 if(v.records.length>=4||v.records.reduce((n,r)=>n+r.rawBytes+(r.semantic?.bytes??0),0)>MAX-reserve)throw new Problem('DDAY · 저장된 후보 한도에 도달했습니다. 불필요한 거절 후보를 직접 삭제하거나 기존 후보를 재사용하세요.')
 return v
}
function writeIndex(p:Project,job:string,version:number,v:CandidateViewStore){atomic(JSON.stringify(index.parse(v)),p.id,path(job,version))}
export function storeOutput(p:Project,job:string,version:number,raw:Buffer,meta:{mode:'cut'|'fill';region:StoredCandidate['region'];width:number;height:number;mapped?:boolean;registration?:Registration;valid:boolean;reason?:string;threshold?:number;semantic?:Buffer;semanticShift?:{dx:number;dy:number};samday?:StoredCandidate['samday'];initialShift?:{dx:number;dy:number}}){
 const v=readCandidates(p,job,version)
 if(v.records.length>=4||raw.length>32*1024**2||v.records.reduce((n,r)=>n+r.rawBytes+(r.semantic?.bytes??0),0)+raw.length+(meta.semantic?.length??0)>MAX|| (meta.semantic?.length??0)>8*1024**2)throw new Problem('DDAY · 후보 저장 한도 초과')
 const id=randomUUID(),r:StoredCandidate=record.parse({rawId:id,token:randomUUID(),mode:meta.mode,region:meta.region,rawHash:createHash('sha256').update(raw).digest('hex'),rawBytes:raw.length,width:meta.width,height:meta.height,mapped:meta.mapped??false,valid:meta.valid,reason:meta.reason,threshold:meta.threshold??128,dx:meta.initialShift?.dx??0,dy:meta.initialShift?.dy??0,strokes:[],samday:meta.samday,registration:meta.registration,semantic:meta.semantic?{hash:createHash('sha256').update(meta.semantic).digest('hex'),bytes:meta.semantic.length,...meta.semanticShift}:undefined})
 const dest=local(p.id,rawPath(id))
 const sem=meta.semantic?local(p.id,semanticPath(id)):undefined
 try{fs.writeFileSync(dest,raw,{flag:'wx',flush:true});if(sem)fs.writeFileSync(sem,meta.semantic!,{flag:'wx',flush:true});writeIndex(p,job,version,{active:r.valid?id:null,records:[...v.records,r]})}catch(e){fs.rmSync(dest,{force:true});if(sem)fs.rmSync(sem,{force:true});throw e}
 return r
}
export function candidateRaw(p:Project,r:StoredCandidate){
 const bytes=read(32*1024**2,p.id,rawPath(r.rawId))
 if(bytes.length!==r.rawBytes||createHash('sha256').update(bytes).digest('hex')!==r.rawHash)throw new Problem('DDAY · 저장된 ImageGen 후보 픽셀 무결성 오류')
 return bytes
}
export function candidateSemantic(p:Project,r:StoredCandidate){
 if(!r.semantic)return undefined
 const data=read(8*1024**2,p.id,semanticPath(r.rawId))
 if(data.length!==r.semantic.bytes||createHash('sha256').update(data).digest('hex')!==r.semantic.hash)throw new Problem('DDAY · 저장된 의미 마스크 무결성 오류')
 return data
}
export function updateStoredCandidate(p:Project,job:string,version:number,r:StoredCandidate,active=true){
 const v=readCandidates(p,job,version);if(!v.records.some(x=>x.rawId===r.rawId))throw new Problem('DDAY · 저장된 후보를 찾을 수 없습니다.')
 writeIndex(p,job,version,{active:active?r.rawId:null,records:v.records.map(x=>x.rawId===r.rawId?r:x)})
}
export function restoreStoredCandidate(p:Project,job:string,version:number,id:string){
 const v=readCandidates(p,job,version),r=v.records.find(x=>x.rawId===id)
 if(!r||!r.valid)throw new Problem('DDAY · 사용할 수 없는 후보입니다.')
 const updated={...r,token:randomUUID()};updateStoredCandidate(p,job,version,updated);return updated
}
export function rejectStoredCandidate(p:Project,job:string,version:number,id:string){const v=readCandidates(p,job,version);if(v.active!==id)throw new Problem('DDAY · 현재 후보가 아닙니다.');writeIndex(p,job,version,{...v,active:null})}
export function deleteStoredCandidate(p:Project,job:string,version:number,id:string){
 const v=readCandidates(p,job,version);if(v.active===id||!v.records.some(r=>r.rawId===id))throw new Problem('DDAY · 현재 검수 후보는 먼저 거절하세요.')
 writeIndex(p,job,version,{...v,records:v.records.filter(r=>r.rawId!==id)});fs.rmSync(local(p.id,rawPath(id)),{force:true});if(v.records.find(r=>r.rawId===id)?.semantic)fs.rmSync(local(p.id,semanticPath(id)),{force:true})
}

// A paid image is stored before its local SAM mask is attempted. Attaching
// the mask is a second atomic index update; cancellation leaves useful raw.
export function finishSamdayCandidate(p:Project,job:string,version:number,r:StoredCandidate,details:NonNullable<StoredCandidate['samday']>,semantic?:Buffer){
 const current=readCandidates(p,job,version)
 const previous=current.records.find(v=>v.rawId===r.rawId)
 if(!previous||previous.semantic||current.active!==r.rawId)throw new Problem('SAMDAY · 저장 후보가 변경되었습니다.')
 const metadata=semantic?{hash:createHash('sha256').update(semantic).digest('hex'),bytes:semantic.length,dx:0,dy:0}:undefined
 if(semantic&&(semantic.length>8*1024**2||current.records.reduce((n,v)=>n+v.rawBytes+(v.semantic?.bytes??0),0)+semantic.length>MAX))throw new Problem('SAMDAY · 의미 마스크 저장 한도')
 const next=record.parse({...r,token:randomUUID(),samday:details,semantic:metadata})
 const dest=semantic?local(p.id,semanticPath(r.rawId)):undefined
 try{if(dest)fs.writeFileSync(dest,semantic!,{flag:'wx',flush:true});updateStoredCandidate(p,job,version,next);return next}catch(e){if(dest)fs.rmSync(dest,{force:true});throw e}
}
