import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { createRig, type RigPartInput } from '../apps/server/openbone'
async function part(id:string,role:RigPartInput['role'],parentId:string|null,zOrder:number,b:RigPartInput['box'],pivot:[number,number],rgba:[number,number,number,number]):Promise<RigPartInput>{
 const {width:w,height:h}=b
 const bytes=Buffer.alloc(w*h*4)
 // Hand-made synthetic test art with transparent corners; never upstream demos.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  if((x-w/2)**2/(w/2)**2+(y-h/2)**2/(h/2)**2<1)
   bytes.set(rgba,(y*w+x)*4)
 }
 const png=await sharp(bytes,{raw:{width:w,height:h,channels:4}}).png().toBuffer()
 return {id,name:id,role,side:'center',parentId,zOrder,pivot,box:b,asset:{id:createHash('sha256').update(png).digest('hex')+'.png',width:w,height:h},png}
}
export async function fixture(){
 const parts=await Promise.all([
  part('body','torso',null,0,{x:35,y:45,width:54,height:75},[.5,.61],[40,80,130,255]),
  part('tail','tail','body',1,{x:75,y:66,width:40,height:20},[.64,.65],[210,110,60,255]),
  part('face','face','body',2,{x:40,y:13,width:45,height:44},[.51,.43],[230,180,150,255]),
  part('hair','front_hair','face',3,{x:33,y:5,width:56,height:28},[.5,.17],[30,30,70,255]),
  part('eye','eye','face',4,{x:49,y:34,width:10,height:8},[.445,.32],[30,55,30,255]),
 ])
 const r=await createRig({width:120,height:120,parts})
 return {parts,...r,pngs:new Map(parts.map(p=>[p.asset.id,p.png]))}
}
