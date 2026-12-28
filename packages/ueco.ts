import {z} from 'zod'
import {decompositionRoles,MAX_SOURCE_PIXELS,MAX_CROPPED_PIXELS,type Box,type DecomposedPart} from './decomposition.ts'
import {hash} from './schema.ts'
import {extent} from './dday.ts'
import {packSheets,type SheetGroup} from './dday-source-first.ts'
import type {Tile} from './parallel-dday.ts'

export const UECO_MAX=30
export const UECO_MAX_POINTS=20000
const pt=z.tuple([z.number().min(0).max(4096),z.number().min(0).max(4096)])
const layer=z.strictObject({id:z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/),name:z.string().trim().min(1).max(80),role:z.enum(decompositionRoles),side:z.enum(['left','right','center']),points:z.array(pt).max(4096),closed:z.boolean(),strokes:z.array(z.strictObject({erase:z.boolean(),radius:z.number().min(.5).max(256),points:z.array(pt).min(1).max(4096)})).max(512)})
export const wpdlSchema=z.strictObject({format:z.literal('WPDL'),version:z.literal(1),asset:hash,width:z.int().min(2).max(4096),height:z.int().min(2).max(4096),layers:z.array(layer).min(1).max(UECO_MAX),excludeUnassigned:z.boolean().default(false),initialCap:z.int().min(1).max(30).default(11)}).superRefine((d,ctx)=>{
 if(d.width*d.height>MAX_SOURCE_PIXELS)ctx.addIssue({code:'custom',message:'원본 픽셀 제한'})
 if(new Set(d.layers.map(l=>l.id)).size!==d.layers.length)ctx.addIssue({code:'custom',message:'중복 레이어 ID'})
 let n=0,brushWork=0
 for(const l of d.layers){for(const p of [l.points,...l.strokes.map(s=>s.points)]){n+=p.length;if(p.some(([x,y])=>x>d.width||y>d.height))ctx.addIssue({code:'custom',message:'원본 좌표 밖의 점'})}if(l.closed&&l.points.length<3)ctx.addIssue({code:'custom',message:'올가미 점 3개 필요'})}
 for(const l of d.layers)for(const s of l.strokes){let distance=0;for(let i=1;i<s.points.length;i++)distance+=Math.hypot(s.points[i][0]-s.points[i-1][0],s.points[i][1]-s.points[i-1][1]);brushWork+=(1+distance/Math.max(.5,s.radius*.5))*(2*s.radius+1)**2}
 if(brushWork>200_000_000)ctx.addIssue({code:'custom',message:'브러시 작업량 제한'})
 if(n>UECO_MAX_POINTS)ctx.addIssue({code:'custom',message:'편집 점 합계 제한'})
})
export type Wpdl=z.infer<typeof wpdlSchema>
export type ULayer=Wpdl['layers'][number]
export type UPoint=ULayer['points'][number]
export type UStroke=ULayer['strokes'][number]
const defs:[string,string,ULayer['role'],ULayer['side']][]=[
 ['bangs','앞머리','front_hair','center'],['side_hair_1','옆머리1','hair','left'],['side_hair_2','옆머리2','hair','right'],['left_eye','왼쪽눈','eye','left'],['right_eye','오른쪽눈','eye','right'],['face','얼굴','face','center'],['back_hair','뒷머리','back_hair','center'],['upper_torso','upper torso (목~갈비뼈)','torso','center'],['lower_torso','lower torso (배~골반)','hips','center'],['lua','LUA (왼쪽 상완)','upper_arm','left'],['lla','LLA (왼쪽 전완)','forearm','left'],['rua','RUA (오른쪽 상완)','upper_arm','right'],['rla','RLA (오른쪽 전완)','forearm','right'],['left_hand','왼쪽 손','hand','left'],['right_hand','오른쪽 손','hand','right'],['lul','LUL (왼쪽 허벅지)','thigh','left'],['lll','LLL (왼쪽 종아리)','shin','left'],['rul','RUL (오른쪽 허벅지)','thigh','right'],['rll','RLL (오른쪽 종아리)','shin','right'],['left_foot','왼쪽 발','foot','left'],['right_foot','오른쪽 발','foot','right']
]
export function newWpdl(asset:string,width:number,height:number):Wpdl{return{format:'WPDL',version:1,asset,width,height,excludeUnassigned:false,initialCap:11,layers:defs.map(([id,name,role,side])=>({id,name,role,side,points:[],closed:false,strokes:[]}))}}
// Native pixel centers. Same deterministic scan conversion in the editor and server.
export function polygonMask(w:number,h:number,points:UPoint[]){
 const mask=new Uint8Array(w*h)
 if(points.length<3)return mask
 const minY=Math.max(0,Math.ceil(Math.min(...points.map(p=>p[1]))-.5)),maxY=Math.min(h,Math.ceil(Math.max(...points.map(p=>p[1]))-.5))
 for(let y=minY;y<maxY;y++){const intersections:number[]=[]
  for(let i=0,j=points.length-1;i<points.length;j=i++){const [ax,ay]=points[j],[bx,by]=points[i];if((ay>y+.5)!==(by>y+.5))intersections.push(ax+(y+.5-ay)*(bx-ax)/(by-ay))}
  intersections.sort((a,b)=>a-b)
  for(let i=0;i+1<intersections.length;i+=2)mask.fill(1,y*w+Math.max(0,Math.ceil(intersections[i]-.5)),y*w+Math.min(w,Math.ceil(intersections[i+1]-.5)))
 }
 return mask
}
export function brushMask(w:number,h:number,strokes:UStroke[],initial?:Uint8Array){
 const mask=initial?initial.slice():new Uint8Array(w*h)
 if(mask.length!==w*h)throw Error("브러시 마스크 크기 불일치")
 function stamp(x:number,y:number,r:number,value:number){for(let yy=Math.max(0,Math.ceil(y-r-.5));yy<Math.min(h,Math.floor(y+r-.5)+1);yy++){const spread=Math.sqrt(Math.max(0,r*r-(yy+.5-y)**2));const l=Math.max(0,Math.ceil(x-spread-.5)),rr=Math.min(w,Math.floor(x+spread-.5)+1);if(rr>l)mask.fill(value,yy*w+l,yy*w+rr)}}
 for(const s of strokes){const value=s.erase?0:1;let prev=s.points[0];stamp(...prev,s.radius,value)
  for(const p of s.points.slice(1)){const dx=p[0]-prev[0],dy=p[1]-prev[1],steps=Math.ceil(Math.hypot(dx,dy)/Math.max(.5,s.radius*.5));for(let i=1;i<=steps;i++)stamp(prev[0]+dx*i/steps,prev[1]+dy*i/steps,s.radius,value);prev=p}
 }
 return mask
}
// Re-evaluate automatic occlusion whenever a higher lasso or layer order changes.
export function autoHiddenMask(d:Wpdl,id:string,source?:Uint8Array){
 const n=d.width*d.height,index=d.layers.findIndex(l=>l.id===id),l=d.layers[index],mask=new Uint8Array(n)
 if(!l?.closed||index===0)return mask
 const self=polygonMask(d.width,d.height,l.points)
 for(const top of d.layers.slice(0,index)){if(!top.closed)continue;const m=polygonMask(d.width,d.height,top.points)
  for(let j=0;j<n;j++)if(self[j]&&m[j]&&(!source||source[j*4+3]))mask[j]=1}
 return mask
}
export type UMask={layer:ULayer;box:Box;visible:Uint8Array;hidden:Uint8Array;visibleCount:number;hiddenCount:number;invalidHidden:number;partialHidden:number}
export type UPlan={owner:Uint8Array;parts:UMask[];unassigned:number;foreground:number;empty:string[];unfinished:string[];groups:SheetGroup[];tiles:Tile[]}
export function makeUecoPlan(d:Wpdl,source:Uint8Array,cap=11):UPlan{
 const {width:w,height:h}=d,n=w*h
 if(source.length!==n*4)throw Error('원본 RGBA 크기 불일치')
 const owner=new Uint8Array(n),unfinished:string[]=[],empty:string[]=[]
 for(const [i,l] of d.layers.entries()){if(!l.closed){if(l.points.length||l.strokes.length)unfinished.push(l.name);continue}const m=polygonMask(w,h,l.points);for(let j=0;j<n;j++)if(m[j]&&!owner[j]&&source[j*4+3])owner[j]=i+1}
 let foreground=0,unassigned=0
 for(let j=0;j<n;j++)if(source[j*4+3]){foreground++;if(!owner[j])unassigned++}
 const parts:UMask[]=[],tiles:Tile[]=[];let totalArea=0
 for(const [i,l] of d.layers.entries()){
  if(!l.closed){empty.push(l.name);continue}
  const poly=polygonMask(w,h,l.points),initial=new Uint8Array(n);for(let j=0;j<n;j++)if(poly[j]&&owner[j]&&owner[j]<i+1)initial[j]=1
  const m=brushMask(w,h,l.strokes,initial),all=new Uint8Array(n);let visibleCount=0,hiddenCount=0,invalidHidden=0,partialHidden=0
  for(let j=0;j<n;j++){if(owner[j]===i+1){all[j]=1;visibleCount++;m[j]=0}else if(m[j]){if(owner[j]&&owner[j]<i+1){all[j]=1;hiddenCount++;if(source[j*4+3]<255)partialHidden++}else{invalidHidden++;m[j]=0}}}
  const box=extent(all,w,h);if(!box){empty.push(l.name);continue}
  totalArea+=box.width*box.height;if(totalArea>MAX_CROPPED_PIXELS)throw Error('레이어 합계 픽셀 제한')
  const visible=new Uint8Array(box.width*box.height),hidden=new Uint8Array(visible.length)
  for(let y=0;y<box.height;y++)for(let x=0;x<box.width;x++){const j=(box.y+y)*w+box.x+x,k=y*box.width+x;visible[k]=Number(owner[j]===i+1);hidden[k]=m[j]}
  const index=parts.length;parts.push({layer:l,box,visible,hidden,visibleCount,hiddenCount,invalidHidden,partialHidden})
  if(hiddenCount){const pad=Math.max(8,Math.round(Math.max(box.width,box.height)*.12)),x=Math.max(0,box.x-pad),y=Math.max(0,box.y-pad),crop={x,y,width:Math.min(w,box.x+box.width+pad)-x,height:Math.min(h,box.y+box.height+pad)-y}
   tiles.push({id:l.id,index,nativeMax:Math.max(w,h),crop,target:box,slot:crop,frame:crop})}
 }
 const groups=packSheets(tiles,parts.map(p=>p.layer.role),cap)
 return {owner,parts,unassigned,foreground,empty,unfinished,groups,tiles}
}
export function uecoRaster(source:Uint8Array,w:number,p:UMask,zOrder:number,candidate?:{rgba:Uint8Array;box:Box}):{part:DecomposedPart;missing:number}{
 const b=p.box,rgba=new Uint8Array(b.width*b.height*4),visibleMask=new Uint8Array(p.visible.length),repairMask=new Uint8Array(p.hidden.length);let missing=0,filled=0
 for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){const j=y*b.width+x,xx=x+b.x,yy=y+b.y,src=(yy*w+xx)*4
  if(p.visible[j]){rgba.set(source.subarray(src,src+4),j*4);visibleMask[j]=255}
  else if(p.hidden[j]){repairMask[j]=255;const c=candidate,cb=c?.box;if(c&&cb&&xx>=cb.x&&yy>=cb.y&&xx<cb.x+cb.width&&yy<cb.y+cb.height){const k=((yy-cb.y)*cb.width+xx-cb.x)*4;rgba.set(c.rgba.subarray(k,k+4),j*4)}if(rgba[j*4+3]<32)missing++;else filled++}
 }
 const {id,name,role,side}=p.layer,h=source.length/(w*4)
 return {part:{id,name,role,side,zOrder,parentId:null,pivot:[(b.x+b.width/2)/w,(b.y+b.height/2)/h],box:b,rgba,visibleMask,repairMask,visiblePixels:p.visibleCount,repairPixels:p.hiddenCount,repairRequestedPixels:p.hiddenCount,repairFilledPixels:filled},missing}
}

// Coverage and possible copied-occluder diagnostics are independent of ownership.
// These checks never modify or remove candidate or source pixels.
export type HiddenQuality={missing:number;weak:number;copyEdges:number;matchedEdges:number;copied:boolean;ready:boolean}
export function hiddenQuality(source:Uint8Array,w:number,p:UMask,rgba?:Uint8Array):HiddenQuality{
 const b=p.box,n=b.width*b.height
 if(rgba&&rgba.length!==n*4)throw Error('저장 후보 크기 불일치')
 let missing=0,weak=0,copyEdges=0,matchedEdges=0
 const difference=(a:Uint8Array,i:number,c:Uint8Array,j:number)=>Math.max(Math.abs(a[i]-c[j]),Math.abs(a[i+1]-c[j+1]),Math.abs(a[i+2]-c[j+2]))
 for(let y=0;y<b.height;y++)for(let x=0;x<b.width;x++){
  const k=y*b.width+x;if(!p.hidden[k])continue
  const alpha=rgba?.[k*4+3]??0
  if(alpha<32){missing++;continue}
  const interior=x>0&&x+1<b.width&&y>0&&y+1<b.height&&p.hidden[k-1]&&p.hidden[k+1]&&p.hidden[k-b.width]&&p.hidden[k+b.width]
  if(interior&&alpha<224)weak++
  if(!rgba||!interior||alpha<224)continue
  const a=((b.y+y)*w+b.x+x)*4
  if(source[a+3]<245)continue
  for(const step of [1,b.width]){
   const j=k+step,c=a+(step===1?4:w*4)
   if(!p.hidden[j]||source[c+3]<245||rgba[j*4+3]<224||difference(source,a,source,c)<25)continue
   copyEdges++
   if(difference(rgba,k*4,source,a)<=20&&difference(rgba,j*4,source,c)<=20&&difference(rgba,k*4,rgba,j*4)>=15)matchedEdges++
  }
 }
 // Texture/edge match with the *occluding* object, not generic same-color skin.
 // Review threshold deliberately conservative; reject no pixels automatically.
 const copied=copyEdges>=64&&matchedEdges/copyEdges>=.7
 return {missing,weak,copyEdges,matchedEdges,copied,ready:missing===0&&weak===0&&!copied}
}
export function hiddenQualityMessage(q:HiddenQuality){
 return [q.missing?'투명 또는 미복원 '+q.missing+'px':'',q.weak?'가림 내부 반투명 '+q.weak+'px':'',q.copied?'상위 레이어 그림 복제 의심 (일치 경계 '+q.matchedEdges+'/'+q.copyEdges+')':''].filter(Boolean).join(' · ')
}
