import path from "node:path";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
const SIZE = 1024;
const MAX_PIXELS = 32_000_000;
const MAX_TOTAL_PIXELS = 192_000_000;
export function validateRequest(request, width, height) {
  if (!request || !Array.isArray(request.parts) || request.parts.length < 1 || request.parts.length > 64 ||
      typeof request.imagePath !== "string" || !path.isAbsolute(request.imagePath)) throw Error("Invalid segmentation request");
  if (!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 || width*height>MAX_PIXELS ||
      width*height*request.parts.length>MAX_TOTAL_PIXELS) throw Error("Segmentation image or output exceeds supported limits");
  const ids = new Set();
  for (const part of request.parts) {
    if (!part || typeof part.id !== "string" || !part.id || part.id.length>128 || ids.has(part.id) ||
        !Array.isArray(part.box) || part.box.length!==4 || !part.box.every(Number.isFinite)) throw Error("Invalid segmentation part");
    ids.add(part.id);
    const [x0,y0,x1,y1]=part.box;
    if(x0<0 || y0<0 || x1>width || y1>height || x1<=x0 || y1<=y0) throw Error("Invalid source pixel box");
    if(part.points!==undefined && (!Array.isArray(part.points) || part.points.length>64 ||
       part.points.some(p=>!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)||
         p[0]<0||p[0]>=width||p[1]<0||p[1]>=height||![0,1].includes(p[2])))) throw Error("Invalid source pixel prompt");
  }
}
export function promptCoordinates(part,width,height){
  const [x0,y0,x1,y1]=part.box, sx=SIZE/width, sy=SIZE/height;
  // Box corners are labels 2/3. SAM 2 combines box tokens with visual points.
  // EfficientSAM expects exactly the same labels. No padding point is necessary with a box.
  const points=[[x0,y0,2],[x1,y1,3],...(part.points??[])];
  return { coords: Float32Array.from(points.flatMap(([x,y])=>[x*sx,y*sy])), labels:Float32Array.from(points.map(p=>p[2])), count:points.length };
}
function tensor(ort,data,dims){return new ort.Tensor("float32",data,dims)}
function nchw(data, family) {
  const len=SIZE*SIZE,out=new Float32Array(len*3);
  const mean=[.485,.456,.406],std=[.229,.224,.225];
  for(let c=0;c<3;c++) for(let i=0;i<len;i++){
    const v=data[i*3+c]/255;
    out[c*len+i]=family==="sam2"?(v-mean[c])/std[c]:v;
  }
  return out;
}
function first(o){const values=Object.values(o);if(!values.length)throw Error("No ONNX output");return values[0]}
function required(o,name){if(!o[name])throw Error(`Missing ONNX output ${name}`);return o[name]}
export function selectMask(logits, scores, width, height){
  const dims=logits.dims.map(Number), masks=logits.data,mh=dims.at(-2),mw=dims.at(-1);
  if (!(mw>0&&mh>0&&masks.length% (mw*mh)===0)) throw Error("Invalid ONNX mask output");
  const n=masks.length/(mw*mh), values=scores.data;
  if(values.length<n) throw Error("Invalid ONNX mask score output");
  let index=-1,score=-Infinity;
  for(let i=0;i<n;i++) if(Number.isFinite(values[i]) && values[i]>score){index=i;score=values[i]}
  if(index<0)throw Error("Non-finite ONNX mask scores");
  const offset=index*mw*mh;
  // Interpolate logits (not thresholded masks) with half-pixel locations, then threshold at zero.
  // This keeps masks in source pixel coordinates (no aspect-ratio drift).
  const output=Buffer.alloc(width*height);
  for(let y=0;y<height;y++){
    let v=Math.max(0,Math.min(mh-1,(y+.5)*mh/height-.5)), y0=Math.floor(v), y1=Math.min(mh-1,y0+1), fy=v-y0;
    for(let x=0;x<width;x++){
      let u=Math.max(0,Math.min(mw-1,(x+.5)*mw/width-.5)), x0=Math.floor(u),x1=Math.min(mw-1,x0+1),fx=u-x0;
      const a=masks[offset+y0*mw+x0]*(1-fx)+masks[offset+y0*mw+x1]*fx;
      const b=masks[offset+y1*mw+x0]*(1-fx)+masks[offset+y1*mw+x1]*fx;
      const l=a*(1-fy)+b*fy;
      if(!Number.isFinite(l))throw Error("Non-finite ONNX mask logits");
      output[y*width+x]=l>0?255:0;
    }
  }
  return {pixels:output,score:Math.max(0,Math.min(1,score))};
}
function options(provider,family){
  // The pinned SAM2 encoder has a dynamic reshape; ORT 1.24.3 optimizer
  // produces non-finite features for real non-uniform images. Disable fusion
  // for this export (real inference verified in both modes).
  const graphOptimizationLevel=family==="sam2"?"disabled":"all";
  return provider==="dml"?{executionProviders:["dml","cpu"],executionMode:"sequential",enableMemPattern:false,graphOptimizationLevel,logSeverityLevel:3}:
    {executionProviders:["cpu"],graphOptimizationLevel,logSeverityLevel:3,executionMode:"sequential",intraOpNumThreads:Math.min(4,Math.max(1,Number(process.env.WALLPAPERDIVE_SAM_THREADS)||4))};
}
export async function openSessions(ort,engine,dir,provider){
  const encoder=await ort.InferenceSession.create(path.join(dir,"encoder.onnx"),options(provider,engine.family));
  try {
    const decoder=await ort.InferenceSession.create(path.join(dir,"decoder.onnx"),options(provider,engine.family));
    return {encoder,decoder};
  } catch(e){await encoder.release();throw e}
}
async function segment(ort,sessions,engine,rgb,width,height,parts,sharp){
  const input= tensor(ort,nchw(rgb,engine.family),[1,3,SIZE,SIZE]);
  const encoded=await sessions.encoder.run({[sessions.encoder.inputNames[0]]:input});
  const results=[];
  for(const part of parts){
    const {coords,labels,count}=promptCoordinates(part,width,height);
    let result;
    if(engine.family==="efficientsam"){
      result=await sessions.decoder.run({image_embeddings:first(encoded),
        batched_point_coords:tensor(ort,coords,[1,1,count,2]),
        batched_point_labels:tensor(ort,labels,[1,1,count]),
        orig_im_size:new ort.Tensor("int64",BigInt64Array.from([BigInt(SIZE),BigInt(SIZE)]),[2])});
      results.push(selectMask(required(result,"output_masks"),required(result,"iou_predictions"),width,height));
    } else {
      result=await sessions.decoder.run({image_embed:required(encoded,"image_embed"),
        high_res_feats_0:required(encoded,"high_res_feats_0"),high_res_feats_1:required(encoded,"high_res_feats_1"),
        point_coords:tensor(ort,coords,[1,count,2]),point_labels:tensor(ort,labels,[1,count]),
        mask_input:tensor(ort,new Float32Array(256*256),[1,1,256,256]),has_mask_input:tensor(ort,new Float32Array([0]),[1])});
      results.push(selectMask(required(result,"masks"),required(result,"iou_predictions"),width,height));
    }
  }
  return results;
}
export async function runModel(ort,sharp,engine,dir,provider,request){
  const base=sharp(request.imagePath,{limitInputPixels:MAX_PIXELS,failOn:"error"});
  const metadata=await base.metadata(),width=metadata.width,height=metadata.height;
  validateRequest(request,width,height);
  // Alpha is interpreted against neutral gray only for inference; source image is never written.
  const rgb=await base.flatten({background:"#808080"}).toColourspace("srgb").removeAlpha().resize(SIZE,SIZE,{fit:"fill",kernel:"linear"}).raw().toBuffer();
  if(rgb.length!==SIZE*SIZE*3)throw Error("Unexpected RGB shape");
  const {encoder,decoder}=await openSessions(ort,engine,dir,provider);
  try{
    const masks=await segment(ort,{encoder,decoder},engine,rgb,width,height,request.parts,sharp);
    return {width,height,masks};
  } finally{await decoder.release();await encoder.release()}
}
export async function smokeModel(ort,sharp,engine,dir,provider,tmpdir){
  const imagePath=path.join(tmpdir,"smoke.png");
  const px=Buffer.alloc(64*64*3,35);
  for(let y=16;y<48;y++)for(let x=16;x<48;x++){let p=(y*64+x)*3;px[p]=240;px[p+1]=10;px[p+2]=10}
  await sharp(px,{raw:{width:64,height:64,channels:3}}).png().toFile(imagePath);
  const request={imagePath,parts:[{id:"smoke",box:[14,14,50,50],points:[[32,32,1],[3,3,0]]}]};
  const result=await runModel(ort,sharp,engine,dir,provider,request);
  if(result.width!==64||result.height!==64||result.masks[0].pixels[32*64+32]!==255)
    throw Error("Engine failed local segmentation smoke test");
  return true;
}
export async function writeMasks(sharp,request,result,responseFile,engineId,provider){
  const dir=path.dirname(responseFile), parts=[];
  const tag=randomUUID();
  try {
    for(let i=0;i<result.masks.length;i++){
      const {pixels,score}=result.masks[i], maskPath=path.join(dir,`mask-${tag}-${i}.png`);
      parts.push({id:request.parts[i].id,maskPath,score});
      await sharp(pixels,{raw:{width:result.width,height:result.height,channels:1}}).toColourspace("b-w").png().toFile(maskPath);
    }
    const out={width:result.width,height:result.height,parts,engineId,provider};
    const tmp=path.join(dir,`response-${tag}.tmp`);
    try{await fs.writeFile(tmp,JSON.stringify(out),{flag:"wx"});await fs.rename(tmp,responseFile)}finally{await fs.rm(tmp,{force:true})}
  }catch(e){await Promise.all(parts.map(p=>fs.rm(p.maskPath,{force:true})));throw e}
}
