// Optional, isolated Windows CUDA engine. No global Python/registry/PATH change.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {isBF16} from './see-through-catalog.mjs';
const worker=fileURLToPath(new URL('./see-through-worker.py',import.meta.url));
const pythonPath=dir=>path.join(dir,'python','python.exe');
const supported=()=>process.platform==='win32'&&process.arch==='x64';
const packages=[
 'numpy==2.2.6','opencv-python==4.13.0.92','pillow==12.1.1','matplotlib==3.9.4',
 'scipy==1.15.3','scikit-image==0.25.2','scikit-learn==1.7.2','einops==0.8.2',
 'transformers==5.0.0','diffusers==0.37.0','huggingface-hub==1.7.2','tokenizers==0.22.2',
 'accelerate==1.13.0','safetensors==0.7.0','bitsandbytes==0.49.2','pycocotools==2.0.11',
 'psd-tools==1.14.2','pyyaml==6.0.3','tqdm==4.67.3','pillow-jxl-plugin==1.3.7',
];
function run(file,args,cwd,env=process.env,progress=true,failureLog=null){
 return new Promise((resolve,reject)=>{
  const child=spawn(file,args,{cwd,windowsHide:true,env,stdio:['ignore','pipe','pipe'],shell:false});
  let tail='',diagnostics='',pending='';
  const append=d=>{
   if(failureLog){
    const chunk=String(d);
    tail=(tail+chunk).slice(-96000);
    const lines=(pending+chunk).split(/[\r\n]+/);
    pending=lines.pop()?.slice(-1024)||'';
    for(const line of lines){
     if(/^See-through (CUDA |:)/.test(line)||/^See-through:/.test(line))diagnostics=(diagnostics+line+'\n').slice(-16000);
    }
   }
   if(progress)process.stdout.write(d);else process.stderr.write(d);
  };
  child.stdout.on('data',append);
  child.stderr.on('data',append);
  child.once('error',reject);
  child.once('close',async c=>{
   if(c===0){resolve();return}
   let message='See-through runtime exited with code '+c;
   // Keep the smoke traceback after the failed staging folder is removed.
   // Unique, exclusive file creation avoids overwriting user files or links.
   if(failureLog){
    try{await fs.writeFile(failureLog,'=== stage and memory diagnostics ===\n'+diagnostics+'\n=== process output tail ===\n'+tail,{encoding:'utf8',flag:'wx'});message+='; install error log: '+failureLog}
    catch{message+='; could not save install error log'}
   }
   reject(Error(message));
  });
 });
}
function environment(root,store,offline=true){
 const env={...process.env,PYTHONNOUSERSITE:'1',PYTHONPATH:'',PYTHONDONTWRITEBYTECODE:'1',HF_HOME:path.join(root,'hf-cache'),PIP_CACHE_DIR:path.join(store,'pip-cache'),PIP_DISABLE_PIP_VERSION_CHECK:'1',HF_HUB_DISABLE_TELEMETRY:'1',MPLCONFIGDIR:path.join(root,'mpl-cache')};
 delete env.HF_TOKEN;delete env.HUGGING_FACE_HUB_TOKEN;
 if(offline){env.HF_HUB_OFFLINE='1';env.TRANSFORMERS_OFFLINE='1'}
 return env;
}
export function ensureSeeSupported(){if(!supported())throw Error('See-through currently supports Windows x64 with NVIDIA CUDA only. Keep SAM for CPU/DirectML.')}
export async function installSeeRuntime(root,store,engine,download,verifyFile,dirCheck){
 ensureSeeSupported();
 const stat=await fs.statfs(store,{bigint:true});
 const requiredGiB=isBF16(engine)?35n:25n;
 if(stat.bavail*stat.bsize<requiredGiB*1024n**3n)throw Error('See-through requires at least '+requiredGiB+' GiB free disk space (models + dedicated Python/CUDA runtime).');
 const tar=path.join(process.env.SystemRoot||'C:/Windows','System32','tar.exe');
 if(!existsSync(tar))throw Error('Windows built-in tar.exe is unavailable.');
 const archives=[engine.python,engine.upstream];
 // Archive bytes are pinned; extract only into a newly created stage.
 for(const a of archives){
  console.log('Downloading verified '+a.name+' ...');
  const target=path.join(root,a.name);await download(a,target);
  await run(tar,['-xf',target,'-C',root],root);await fs.rm(target);
 }
 await fs.rename(path.join(root,engine.upstreamFolder),path.join(root,'upstream'));
 await dirCheck(path.join(root,'python'));await dirCheck(path.join(root,'upstream'));
 const python=pythonPath(root),env=environment(root,store,false);
 console.log('Installing isolated CUDA PyTorch (no global Python change)...');
 await run(python,['-I','-m','pip','install','--only-binary=:all:','--index-url','https://download.pytorch.org/whl/cu128','torch==2.8.0+cu128','torchvision==0.23.0+cu128'],root,env);
 await run(python,['-I','-c','import torch; assert torch.cuda.is_available(), "CUDA unavailable: verify NVIDIA driver"; print(torch.cuda.get_device_name(0))'],root,env);
 console.log('Installing pinned See-through Python dependencies...');
 await run(python,['-I','-m','pip','install','--only-binary=:all:','--index-url','https://pypi.org/simple',...packages],root,env);
 // The exact snapshot files are stored locally, including upstream model licences.
 const cache=path.join(store,'see-through-download-cache');
 await fs.mkdir(cache,{recursive:true});await dirCheck(cache);
 for(const a of engine.files){
  const target=path.join(root,a.name);await fs.mkdir(path.dirname(target),{recursive:true});
  const cached=path.join(cache,a.sha256);
  if(!await verifyFile(cached,a.size,a.sha256).catch(()=>false)){
   if(existsSync(cached)){await fs.rename(cached,cached+'.invalid-'+randomUUID())}
   const temp=path.join(cache,'.part-'+randomUUID());
   try{await download(a,temp);if(!await verifyFile(temp,a.size,a.sha256))throw Error('Model file checksum mismatch');await fs.rename(temp,cached)}
   finally{await fs.rm(temp,{force:true})}
  }else console.log('Using verified cached model: '+a.name);
  // Same-volume hard links avoid duplicating model weights. The exact installed files
  // are still hashed before actual inference; no existing file is overwritten.
  try{await fs.link(cached,target)}catch{await fs.copyFile(cached,target,1)}
 }
 console.log('Verifying offline See-through inference on upstream sample (one-time)...');
 const sample=path.join(root,'upstream','common','assets','test_image.png'),out=path.join(root,'smoke-output');
 await run(python,['-I',worker,'--root',root,'--source',sample,'--output',out,'--resolution','1024','--precision',isBF16(engine)?'bf16':'nf4',...(isBF16(engine)?['--group_offload']:[]),'--restored','--smoke'],root,environment(root,store,true),true,path.join(store,'see-through-install-error-'+randomUUID()+'.log'));
 const result=JSON.parse(await fs.readFile(path.join(out,'result.json'),'utf8'));
 if(!result.parts?.length||result.parts.some(p=>!/^st_[a-z_]+$/.test(p.id)||p.rgbaFile!==p.id+'.png'||p.depthFile!==p.id+'_depth.png'||!existsSync(path.join(out,p.rgbaFile))||!existsSync(path.join(out,p.depthFile))))throw Error('See-through smoke test did not produce restored native layers and depth');
 await fs.rm(out,{recursive:true,force:true});
}
export async function inspectSeeRuntime(root,engine,marker,verifyFile,fileStat,deep=false){
 ensureSeeSupported();
 await fileStat(pythonPath(root));await fileStat(path.join(root,'upstream','inference','scripts','inference_psd_quantized.py'));
 for(const a of engine.files){
  const file=path.join(root,a.name),stat=await fileStat(file),m=marker.files?.[a.name];
  if(path.relative(file,await fs.realpath(file))!=='')throw Error('Linked See-through model file is not allowed');
  if(!m||m.sha256!==a.sha256||m.size!==a.size||stat.size!==a.size||m.mtimeMs!==stat.mtimeMs||
      (deep&&!await verifyFile(file,a.size,a.sha256)))throw Error('See-through model is missing, changed or corrupted: '+a.name);
 }
}
// Keep the public options finite and pass flags directly, not a shell.
export function seeWorkerArgs(engine,request){
 if(engine.family!=="see-through"||request.engineId!==engine.id||![1024,1280].includes(request.resolution)||
    request.groupOffload!==undefined&&typeof request.groupOffload!=='boolean'||request.groupOffload&&!isBF16(engine)||
    request.restored!==undefined&&typeof request.restored!=='boolean')throw Error('Invalid See-through request');
 return ['--resolution',String(request.resolution),'--precision',isBF16(engine)?'bf16':'nf4',
   ...(request.groupOffload?['--group_offload']:[]),...(request.restored?['--restored']:[])];
}
export async function predictSeeRuntime(root,store,engine,requestFile,responseFile,readJson,dirCheck,verifyFile,fileStat){
 const request=await readJson(requestFile),marker=await readJson(path.join(root,'verified.json'));
 await inspectSeeRuntime(root,engine,marker,verifyFile,fileStat,true);
 const source=path.resolve(request.imagePath),out=path.dirname(path.resolve(responseFile));
 await dirCheck(out);
 if(path.dirname(source)!==out||!source.toLowerCase().endsWith('.png'))throw Error('Invalid See-through request');
 const args=seeWorkerArgs(engine,request);
 await fileStat(source);
 await run(pythonPath(root),['-I',worker,'--root',root,'--source',source,'--output',out,...args],root,environment(root,store,true),false);
 const result=await readJson(path.join(out,'result.json'));
 await fs.writeFile(responseFile,JSON.stringify({...result,engineId:engine.id,provider:'cuda'}),{flag:'wx'});
}
