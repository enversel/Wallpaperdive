import {isMergedLeg,type LegGuide,type SemanticPoint} from './decomposition.ts'
export type GuidePart={id:string,name:string,role:string,side:string,box:{x:number;y:number;width:number;height:number}}
const len=(a:[number,number],b:[number,number])=>Math.hypot(b[0]-a[0],b[1]-a[1])
const rect=(p:SemanticPoint,part:GuidePart,w:number,h:number,pad:number)=>p[0]*w>=part.box.x-pad&&p[0]*w<=part.box.x+part.box.width+pad&&p[1]*h>=part.box.y-pad&&p[1]*h<=part.box.y+part.box.height+pad
export function guideGeometry(g:LegGuide,w:number,h:number){
 const world=(v:SemanticPoint):[number,number]=>[v[0]*w-w/2,h/2-v[1]*h]
 const hip=world(g.hip),knee=world(g.knee),ankle=world(g.ankle)
 const upper=len(hip,knee),lower=len(knee,ankle)
 const angle=(a:[number,number],b:[number,number])=>Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI
 return {hip,knee,ankle,upper,lower,upperAngle:angle(hip,knee),lowerAngle:angle(knee,ankle)}
}
export function validateLegGuide(g:LegGuide,part:GuidePart,parts:readonly GuidePart[],w:number,h:number){
 if(!isMergedLeg(part)||!['left','right'].includes(part.side))throw Error('좌우 합쳐진 다리 파츠를 선택하세요.')
 const q=guideGeometry(g,w,h),pad=Math.max(6,Math.min(w,h)*.035,Math.min(part.box.width,part.box.height)*.2)
 if(Math.min(q.upper,q.lower)<Math.max(3,Math.min(w,h)*.006)||Math.max(q.upper,q.lower)>Math.hypot(w,h))throw Error('관절 간격을 확인하세요.')
 if(!rect(g.hip,part,w,h,pad*2)||!rect(g.knee,part,w,h,pad)||!rect(g.ankle,part,w,h,pad*2))throw Error('골반·무릎·발목은 선택 다리 파츠와 가까워야 합니다.')
 if(g.footPart){
  const foot=parts.find(p=>p.id===g.footPart)
  if(!foot||!['foot','boot'].includes(foot.role)||foot.side!==part.side||!rect(g.ankle,foot,w,h,pad*2))throw Error('발목이 같은 쪽 발 파츠와 만나도록 수정하세요.')
 }
 return q
}
export const legKneeId=(i:number)=>'wd_leg_knee_'+i
export const legAnkleId=(i:number)=>'wd_leg_ankle_'+i
