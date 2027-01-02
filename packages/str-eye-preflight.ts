// STR restoration review: test the actual exportable part RGBA, not the
// unedited See-through candidates. Build a disposable coordinate-only native
// document, reuse the runtime eye-group/alpha geometry checks, never render or
// persist a rig here. Final AI parent/weight/slot validation remains mandatory.
import {createDocument,DocumentStore} from '@openbone/core'
import type {DecomposedPart} from './decomposition.ts'
import {eyePartMorphology,deriveFacialIntent,type FacialPartEvidence} from './facial-intent.ts'
import {deriveEyeControls,type EyeAlphaGeometry} from './eye-controls.ts'
const kinds=['iris','white','lash'] as const
type Kind=typeof kinds[number]
const label:Record<Kind,string>={iris:'홍채·눈동자 (irides)',white:'흰자 (eyewhite)',lash:'속눈썹 (eyelash)'}
type LayerInfo={id:string;name:string;role:string;side:string}
export type StrEyePreflight={status:'compatible'|'incomplete'|'geometry'|'unavailable';mode:'merged'|'split'|'none';components:{kind:Kind;label:string;count:number;names:string[]}[];eyeParts:number;groups:number;issues:string[];actions:string[];related:{id:string;name:string}[]}
const usable=(p:DecomposedPart)=>p.visiblePixels>0||p.repairFilledPixels>0
function visibleAlpha(p:DecomposedPart){
 let count=0;for(let i=3;i<p.rgba.length;i+=4)if(p.rgba[i]>=16&&++count>=5)return true
 return false
}
export function strEyePreflight(width:number,height:number,parts:readonly DecomposedPart[],layers:readonly LayerInfo[]=parts,coverage:readonly {id:string;missing:number}[]=[]):StrEyePreflight{
 const actual=parts.filter(usable),rawEyes=actual.filter(p=>p.role==='eye'),eyes=rawEyes.filter(visibleAlpha)
 const present=eyes.map(p=>({p,...eyePartMorphology(p.name)}))
 const components=kinds.map(kind=>({kind,label:label[kind],count:present.filter(e=>e.component===kind).length,names:present.filter(e=>e.component===kind).map(e=>e.p.name)}))
 const out:StrEyePreflight={status:'incomplete',mode:'none',components,eyeParts:eyes.length,groups:0,issues:[],actions:[],related:rawEyes.map(p=>({id:p.id,name:p.name}))}
 const issue=(text:string)=>{if(!out.issues.includes(text))out.issues.push(text)}
 const action=(text:string)=>{if(!out.actions.includes(text))out.actions.push(text)}
 const byId=new Map(actual.map(p=>[p.id,p]))
 for(const l of layers){
  const m=eyePartMorphology(l.name);if(!m.component||!kinds.includes(m.component as Kind))continue
  const p=byId.get(l.id)
  if(l.role!=='eye'){issue(l.name+' · 역할이 eye(눈)가 아닙니다.');action('해당 레이어 역할을 eye(눈)로 지정하세요.');if(p&&!out.related.some(x=>x.id===l.id))out.related.push({id:l.id,name:l.name})}
  else if(!p||!visibleAlpha(p)){issue(l.name+' · 비어 있거나 실제 PSD에 유효한 알파 픽셀이 부족합니다.');action('올가미·가림 범위와 실제 복원 후보 연결을 확인하세요.')}
 }
 for(const component of components)if(!component.count){
  issue(component.label+' 독립 레이어 없음')
  if(component.kind==='white')action('얼굴(face) 레이어에 흰자가 남아 있는지 확인하세요. 흰자를 독립 레이어로 분리하고, 눈을 감았을 때 보일 얼굴 피부를 복원하세요.')
  else if(component.kind==='iris')action('홍채·눈동자를 irides(eye 역할) 독립 레이어로 분리하세요.')
  else action('속눈썹을 eyelash(eye 역할) 독립 레이어로 분리하세요. 감은 눈 대체 소재는 복원본 승인 후 업스케일링 전에 준비합니다.')
 }
 const split=present.some(e=>e.side==='left'||e.side==='right')
 if(split)for(const side of ['left','right'] as const)for(const kind of kinds){
  const count=present.filter(e=>e.component===kind&&e.side===side&&e.p.side===side).length
  if(count!==1)issue('화면 '+(side==='left'?'왼쪽':'오른쪽')+' '+label[kind]+' · '+(count?'중복 '+count+'개':'독립 레이어 또는 화면 좌우 지정 없음'))
 }
 if(rawEyes.length!==eyes.length)issue('눈 레이어 중 유효 알파가 없는 파츠가 있습니다.')
 if(!eyes.length&&layers.some(l=>l.role==='eye'))action('빈 눈 레이어는 실제 PSD에 제외됩니다. 유효한 원본/복원 픽셀을 먼저 지정하세요.')
 if(present.some(e=>!e.component||e.component==='other')){issue('눈 역할에 전체 눈 또는 구성 요소가 불명확한 레이어가 있습니다.');action('연속 눈꺼풀에는 흰자·홍채·속눈썹을 개별 레이어로 지정하세요. 전체 눈 교체 방식과 구분됩니다.')}
 if(split&&out.issues.length)action('각 구성 요소를 칼 도구로 좌우 분리한 뒤 Left_eyewhite / Right_eyewhite, Left_irides / Right_irides, Left_eyelash / Right_eyelash로 이름을 지정하고 화면 좌우도 일치시키세요.')
 for(const p of eyes){
  const missing=coverage.find(v=>v.id===p.id)?.missing??0
  if(missing){issue(p.name+' · 유효 가림 미복원 '+missing+'px');action('눈 파츠의 미복원 가림 영역을 다시 검토하고 필요한 부분만 추가 복원하세요.')}
 }
 // A fully transparent face under visible iris/white will reveal a hole
 // when the runtime hides the eye. Test support, not inferred skin colour.
 const faces=actual.filter(p=>p.role==='face'),eyeSurfaces=present.filter(e=>e.component==='iris'||e.component==='white')
 if(faces.length&&eyeSurfaces.length){
  let tested=0,gaps=0
  for(const {p} of eyeSurfaces){
   const bg=faces.filter(f=>f.zOrder<p.zOrder)
   if(!bg.length)continue
   for(let y=0;y<p.box.height;y++)for(let x=0;x<p.box.width;x++){
    if(p.rgba[(y*p.box.width+x)*4+3]<32)continue
    tested++;const xx=p.box.x+x,yy=p.box.y+y
    if(!bg.some(f=>xx>=f.box.x&&xx<f.box.x+f.box.width&&yy>=f.box.y&&yy<f.box.y+f.box.height&&f.rgba[((yy-f.box.y)*f.box.width+xx-f.box.x)*4+3]>=16))gaps++
   }
  }
  if(gaps>=5&&gaps>tested*.1){issue('눈 뒤 얼굴 복원 알파 부족 · '+gaps+'px (홍채/흰자 위치 기준)');action('눈을 감으면 드러나는 얼굴 피부가 비어 있을 수 있습니다. 얼굴의 가림 영역과 피부 복원을 확인하세요.')}
 }
 if(components.some(c=>!c.count)||!eyes.length)return out
 try{
  const store=new DocumentStore(createDocument('STR eye pixel check',{width,height,originX:width/2,originY:height/2})),root=store.doc.skeleton.bones[0].id
  const anatomy:FacialPartEvidence[]=actual.filter(p=>p.role==='face').map(p=>({id:p.id,name:p.name,role:p.role,side:p.side,verified:true,box:p.box})),sources:EyeAlphaGeometry[]=[]
  for(const [i,p] of eyes.entries()){
   const b=p.box,bone='pre_eye_bone_'+i,slot='pre_eye_slot_'+i,image='pre_eye_img_'+i
   const alpha=new Uint8Array(b.width*b.height)
   for(let k=0;k<alpha.length;k++)alpha[k]=p.rgba[k*4+3]
   store.apply('addBone',{id:bone,name:bone,parent:root,x:0,y:0,length:1})
   // Synthetic source identity only: no file path or texture is read.
   store.apply('addImage',{id:image,name:image,src:'preflight-'+i+'.png',width:b.width,height:b.height})
   store.apply('addSlot',{id:slot,name:'eye '+i,bone})
   store.apply('addRegion',{slot,name:'part',image,x:b.x+b.width/2-width/2,y:height/2-b.y-b.height/2,width:b.width,height:b.height,activate:true})
   sources.push({slot,width:b.width,height:b.height,alpha})
   anatomy.push({id:p.id,name:p.name,role:p.role,side:p.side,bone,slot,box:b,verified:true})
  }
  const semantic=deriveFacialIntent('blink',1,anatomy,store.doc,true,'free')
  const inventory=deriveEyeControls(store.doc,anatomy,sources)
  const groups=inventory.groups,merged=groups.length===1&&groups[0].side==='both',bilateral=groups.length===2&&groups.some(g=>g.side==='left')&&groups.some(g=>g.side==='right')
  out.groups=groups.length
  if(merged||bilateral){
   out.status=out.issues.length?'incomplete':'compatible';out.mode=merged?'merged':'split'
   for(const w of inventory.warnings)issue(w)
   if(merged)action('양쪽 눈 동시 깜빡임 픽셀 요건 충족. 윙크 또는 비스듬한 눈을 독립 제어하려면 좌우 3개씩 분리하세요.')
   return out
  }
  out.status='geometry'
  // Distinguish missing/duplicate labels from actual incompatible pixel placement.
  if(!semantic.requirements.find(r=>r.role==='eye')?.groups?.length){
   out.status='incomplete';issue('홍채·흰자·속눈썹 이름 또는 역할/좌우 조합이 하나의 검증된 눈 그룹을 만들지 못했습니다.')
   action('중복·병합 이름을 확인하세요. 양쪽 동시 제어는 구성 요소당 1개, 독립 제어는 화면 좌우 구성 요소를 각각 1개씩 지정하세요.')
  }
  for(const w of inventory.warnings)issue(w)
  action('비스듬하거나 높이가 다른 눈은 칼로 화면 좌우를 분리하고, 흰자·홍채·속눈썹의 원본 좌표와 가림 복원 범위를 맞추세요.')
 }catch{
  out.status='unavailable';issue('눈 파츠의 픽셀 기하를 검사하지 못했습니다.');action('실제 PSD 조립본과 독립 눈 레이어를 직접 검수하세요.')
 }
 return out
}
