import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {createRig,type RigPartInput} from '../apps/server/openbone.ts'
import {blank,newLayer,project,type Asset} from '../packages/schema.ts'
import {semanticPlan,type SemanticPoint} from '../packages/decomposition.ts'
export async function facialBrowserFixture(withPuppet=false,incompleteEye=false,withReactionParts=false,allHair=false,garment=false){
 const w=128,h=128
 async function make(id:string,name:string,role:RigPartInput['role'],zOrder:number,box:RigPartInput['box'],drawing:string):Promise<RigPartInput>{
  const png=await sharp(Buffer.from(`<svg width="${box.width}" height="${box.height}" xmlns="http://www.w3.org/2000/svg">${drawing}</svg>`)).png().toBuffer(),asset={id:createHash('sha256').update(png).digest('hex')+'.png',width:box.width,height:box.height}
  return {id,name,role,side:'center',parentId:role==='face'?null:'face',zOrder,box,pivot:[(box.x+box.width/2)/w,(box.y+box.height/2)/h],asset,png}
 }
 const parts=await Promise.all([
  make('face','face','face',0,{x:0,y:0,width:w,height:h},'<ellipse cx="64" cy="62" rx="51" ry="56" fill="#f2bc9a"/>'),
  make('whites','eyewhite','eye',1,{x:26,y:43,width:76,height:22},'<ellipse cx="14" cy="11" rx="13" ry="9" fill="white"/><ellipse cx="62" cy="11" rx="13" ry="9" fill="white"/>'),
  make('iris','irides','eye',2,{x:26,y:43,width:76,height:22},'<ellipse cx="14" cy="11" rx="6" ry="8" fill="#60538c"/><ellipse cx="62" cy="11" rx="6" ry="8" fill="#60538c"/>'),
  make('lash','eyelash','eye',3,{x:26,y:43,width:76,height:22},'<path d="M1 11 Q14 -4 27 11 M49 11 Q62 -4 75 11" stroke="#302030" stroke-width="3" fill="none"/>')
 ])
 if(incompleteEye)parts.splice(parts.findIndex(p=>p.id==='whites'),1)
 if(withPuppet){parts.push(await make('hair','front hair','front_hair',4,{x:24,y:0,width:80,height:34},'<path d="M2 6 Q40 -4 78 6 L70 32 Q55 20 40 32 Q25 20 10 32 Z" fill="#705044"/>'),await make('torso',garment?'topwear':'torso',garment?'cloth':'torso',5,{x:32,y:94,width:64,height:34},'<path d="M12 1 L52 1 L63 31 L1 31 Z" fill="#228855"/>'))}
 if(allHair){
  parts.push(await make('sidehair','side hair','hair',parts.length,{x:5,y:20,width:22,height:85},'<path d="M8 1 L20 2 Q2 45 21 82 L4 82 Q-1 46 8 1 Z" fill="#705044"/>'))
  parts.push(await make('backhair','back hair','back_hair',parts.length,{x:98,y:14,width:27,height:105},'<path d="M2 0 L25 2 Q15 55 24 101 L3 100 Q-2 50 2 0 Z" fill="#705044"/>'))
 }
 if(withReactionParts){
  parts.push(await make('eyebrow','eyebrow','brow',parts.length,{x:30,y:35,width:68,height:5},'<path d="M1 4 Q12 0 24 3 M44 3 Q55 0 67 4" stroke="#302030" stroke-width="2" fill="none"/>'))
  parts.push({...await make('leftarm','Left_arm','upper_arm',parts.length,{x:8,y:90,width:20,height:35},'<rect x="2" y="1" width="16" height="32" rx="8" fill="#f2bc9a"/>'),side:'left',parentId:null})
 }
 const made=await createRig({width:w,height:h,parts,motion:{idleDuration:6,sway:0,blink:false,reaction:false}})
 const asset=(p:RigPartInput):Asset=>({...p.asset,name:p.name+'.png',source:'synthetic fixture',bytes:p.png.length,alpha:true,transparent:true})
 const assets=parts.map(asset),plan=semanticPlan.parse({parts:parts.map(p=>{const {x,y,width,height}=p.box;return {id:p.id,name:p.name,role:p.role,side:p.side,parentId:p.parentId,zOrder:p.zOrder,pivot:p.pivot,points:[[x/w,y/h],[(x+width)/w,y/h],[(x+width)/w,(y+height)/h],[x/w,(y+height)/h]] as SemanticPoint[]}})})
 const l=newLayer(assets[0]);l.name='OpenBone · facial fixture'
 const base=blank(incompleteEye?'STR incomplete eye fixture':'STR facial fixture'),scene=project.parse({...base,schemaVersion:2,assets,layers:[{...l,boneRig:{engine:'openbone',engineVersion:'0.6.0',width:w,height:h,assetIds:assets.map(a=>a.id),document:made.document,stateMachine:'Character',enabled:true,plan,parts:parts.map(p=>({id:p.id,name:p.name,role:p.role,assetId:p.asset.id,box:p.box,restored:0}))}}]})
 return {project:scene,files:Object.fromEntries(parts.map(p=>[p.asset.id,p.png.toString('base64')]))}
}
