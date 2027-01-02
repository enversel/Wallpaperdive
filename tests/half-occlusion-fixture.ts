import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {createRig,type RigPartInput} from '../apps/server/openbone'
export const artWidth=64,artHeight=64
export const red=[240,20,40,255],blue=[20,40,240,255]
export const blend=[130,30,140,255]
export async function halfFixture(eyeAbove:boolean){
 async function part(id:string,role:RigPartInput['role'],zOrder:number,box:RigPartInput['box'],color:number[],halfOccludedBy?:string[]):Promise<RigPartInput>{
  const rgba=new Uint8Array(box.width*box.height*4)
  for(let i=0;i<rgba.length;i+=4)rgba.set(color,i)
  if(id==='hair'){// Independent transparent hole in the source alpha.
   for(let y=8;y<12;y++)for(let x=5;x<8;x++)rgba.fill(0,(y*box.width+x)*4,(y*box.width+x+1)*4)
  }
  const png=await sharp(rgba,{raw:{width:box.width,height:box.height,channels:4}}).png().toBuffer()
  return{id,name:id,role,side:'center',parentId:null,zOrder,box,pivot:[(box.x+box.width/2)/artWidth,(box.y+box.height/2)/artHeight],halfOccludedBy,png,asset:{id:createHash('sha256').update(png).digest('hex')+'.png',width:box.width,height:box.height}}
 }
 const parts=await Promise.all([part('eye','eye',eyeAbove?1:0,{x:10,y:20,width:24,height:12},red,['hair']),part('hair','front_hair',eyeAbove?0:1,{x:20,y:12,width:20,height:28},blue)])
 const result=await createRig({width:artWidth,height:artHeight,parts,motion:{blink:false,sway:0}})
 const document=result.document,hair=document.skeleton.bones.find(b=>b.id===result.manifest.roles.find(r=>r.part==='hair')!.bone)!
 const idle=document.animations.find(a=>a.name==='Idle')!
 idle.timelines=[{target:'bone',id:hair.id,property:'x',keys:[{time:0,value:hair.x,curve:'linear'},{time:3,value:hair.x+10,curve:'linear'},{time:6,value:hair.x,curve:'linear'}]}]
 return {...result,parts,pngs:new Map(parts.map(p=>[p.asset.id,p.png]))}
}
