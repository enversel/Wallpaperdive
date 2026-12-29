// Official Real-ESRGAN v0.2.5.0 Windows portable release. Pin both the
// archive and each extracted executable/model blob; other bundled models are
// not installed, and a real Vulkan smoke inference is required for readiness.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
const archive={name:'realesrgan-ncnn-vulkan-20220424-windows.zip',url:'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-windows.zip',size:45474481,sha256:'abc02804e17982a3be33675e4d471e91ea374e65b70167abc09e31acb412802d'};
export const anime6bEngine={id:'realesrgan-anime6b',name:'Real-ESRGAN Anime6B (Vulkan)',family:'upscale',requirements:'Windows x64 / Vulkan GPU (NVIDIA, AMD, Intel) · 타일로 VRAM 조절 · 리깅 전 텍스처 전용',sourceUrl:'https://github.com/xinntao/Real-ESRGAN/releases/tag/v0.2.5.0',officialUrl:'https://github.com/xinntao/Real-ESRGAN',license:'BSD-3-Clause',archive,files:[
 {name:'realesrgan-ncnn-vulkan.exe',size:6161408,sha256:'07e49f7cbb4ede01ae4dd4c399d3a7e5846e3d2085c3128eff881e55cb7b1a0c'},
 {name:'vcomp140.dll',size:182704,sha256:'8f72ef2e483465444b2059fc6744d6cb22cd8d8a27f6fa56befd2a42dcd0f78b'},
 {name:'models/realesrgan-x4plus-anime.bin',size:8943500,sha256:'fe01c269cfd10cdef8e018ab66ebe750cf79c7af4d1f9c16c737e1295229bacc'},
 {name:'models/realesrgan-x4plus-anime.param',size:30290,sha256:'2b8fb6e0ae4d2d85704ca08c119a2f5ea40add4f2ecd512eb7f4cd44b6127ed4'}
]};
const smoke=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAPUlEQVR4nGN84JbCwMBMPHImRTEDAzMTA43BqAWjFoxaMGrBqAXUACwMbrS1YOgH0agFoxaMWjBqwYiwAABhFQKyj5JNdQAAAABJRU5ErkJggg==','base64');
function run(file,args,cwd,timeout=180000){
 return new Promise((resolve,reject)=>{
  let out='',timed=false;const c=spawn(file,args,{cwd,windowsHide:true,stdio:['ignore','ignore','pipe'],shell:false});
  c.stderr.on('data',v=>{out=(out+String(v)).slice(-2000)});
  const timer=setTimeout(()=>{timed=true;c.kill()},timeout);
  c.once('error',e=>{clearTimeout(timer);reject(e)});
  c.once('close',code=>{clearTimeout(timer);code===0&&!timed?resolve():reject(Error('Anime6B Vulkan execution failed'+(timed?' (timeout)':' ('+code+')')+': '+out.replace(/[^\x20-\x7e\n]/g,' ').slice(-500)))});
 });
}
async function pngInfo(file,fileStat){
 const s=await fileStat(file);if(s.size<24||s.size>160*1024*1024)throw Error('Anime6B image size limit');
 const f=await fs.open(file,'r');const b=Buffer.alloc(24);try{await f.read(b,0,24,0)}finally{await f.close()}
 if(b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.toString('ascii',12,16)!=='IHDR')throw Error('Anime6B PNG expected');
 const w=b.readUInt32BE(16),h=b.readUInt32BE(20);
 if(!w||!h||w>8192||h>8192||w*h>67_108_864)throw Error('Anime6B image dimensions limit');return {w,h};
}
export async function validateAnimeFiles(dir,verify,dirCheck){
 await dirCheck(dir);await dirCheck(path.join(dir,'models'));
 for(const f of anime6bEngine.files)if(!await verify(path.join(dir,f.name),f.size,f.sha256))throw Error('Anime6B binary/model integrity mismatch');
}
export async function animeInference(dir,input,output,fileStat,tile=128){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Anime6B portable runtime requires Windows x64');
 const {w,h}=await pngInfo(input,fileStat);if(w>2048||h>2048||![64,128].includes(tile))throw Error('Anime6B input/tile limit');
 try{await fs.lstat(output);throw Error('Anime6B output already exists')}catch(e){if(e.code!=='ENOENT')throw e;}
 await run(path.join(dir,'realesrgan-ncnn-vulkan.exe'),['-i',input,'-o',output,'-m',path.join(dir,'models'),'-n','realesrgan-x4plus-anime','-s','4','-t',String(tile),'-j','1:1:1','-f','png'],dir,300000);
 const result=await pngInfo(output,fileStat);if(result.w!==w*4||result.h!==h*4)throw Error('Anime6B output scale differs from native x4');
 return result;
}
export async function installAnime6b(stage,download,verify,dirCheck,fileStat){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Anime6B portable runtime requires Windows x64');
 const file=path.join(stage,'archive.zip');await download(archive,file);
 // The archive was pinned and verified before extraction. Extract only fixed
 // names, no archive paths from a user request; system tar is bundled with Win10/11.
 const sys=process.env.SystemRoot||'C:\\Windows';const tar=path.join(sys,'System32','tar.exe');
 await run(tar,['-xf',file,'-C',stage,...anime6bEngine.files.map(x=>x.name)],stage);
 await fs.rm(file);await validateAnimeFiles(stage,verify,dirCheck);
 const i=path.join(stage,'smoke-input.png'),o=path.join(stage,'smoke-output.png');
 await fs.writeFile(i,smoke,{flag:'wx'});try{await animeInference(stage,i,o,fileStat,64)}finally{await fs.rm(i,{force:true});await fs.rm(o,{force:true})}
}
