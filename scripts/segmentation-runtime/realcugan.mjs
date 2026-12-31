// Official Real-CUGAN ncnn Vulkan 20220728 portable release. Only the
// SE native x2/no-denoise model is extracted. Licensed MIT.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';

const prefix='realcugan-ncnn-vulkan-20220728-windows';
const archive={name:prefix+'.zip',url:'https://github.com/nihui/realcugan-ncnn-vulkan/releases/download/20220728/'+prefix+'.zip',size:45977449,sha256:'c6e08d46c11704b1e3a1ada9ddd591cb5005f52f132136c8633ba25def400e01'};
export const realcuganEngine={id:'realcugan-2x',name:'Real-CUGAN SE 2x (Vulkan)',family:'upscale',requirements:'Windows x64 / Vulkan GPU · 네이티브 2배 · 노이즈 제거 없음 · 리깅 전 텍스처 전용',sourceUrl:'https://github.com/nihui/realcugan-ncnn-vulkan/releases/tag/20220728',officialUrl:'https://github.com/nihui/realcugan-ncnn-vulkan',license:'MIT',archive,files:[
 {name:'LICENSE',size:1093,sha256:'0100dda18fae09954490a58690d1ddd9355794a0a60da80609c9a8886ca587c6'},
 {name:'realcugan-ncnn-vulkan.exe',size:6656512,sha256:'af5a36b124c993c77d0e69e42f640cdc108060874ed060d34ceef66d52c77a9d'},
 {name:'vcomp140.dll',size:181680,sha256:'54fe6b087528b33c2969143d811eb62f1bd49071d37de9db0745fc079764d698'},
 {name:'models-se/up2x-no-denoise.bin',size:2573648,sha256:'7f135a712830b16678cb8247b9517308c5f3858fca9b10e1c3ad5ef6e261de0c'},
 {name:'models-se/up2x-no-denoise.param',size:4818,sha256:'91efac7489bf249f092faa3764e3a3d1d31ef290051e39f2afd2138c98ccce30'}
]};
const smoke=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAPUlEQVR4nGN84JbCwMBMPHImRTEDAzMTA43BqAWjFoxaMGrBqAXUACwMbrS1YOgH0agFoxaMWjBqwYiwAABhFQKyj5JNdQAAAABJRU5ErkJggg==','base64');

function run(file,args,cwd,timeout=180000){
 return new Promise((resolve,reject)=>{
  let out='',timed=false;const c=spawn(file,args,{cwd,windowsHide:true,stdio:['ignore','ignore','pipe'],shell:false});
  c.stderr.on('data',v=>{out=(out+String(v)).slice(-2000)});
  const timer=setTimeout(()=>{timed=true;c.kill()},timeout);
  c.once('error',e=>{clearTimeout(timer);reject(e)});
  c.once('close',code=>{clearTimeout(timer);code===0&&!timed?resolve():reject(Error('Real-CUGAN Vulkan execution failed'+(timed?' (timeout)':' ('+code+')')+': '+out.replace(/[^\x20-\x7e\n]/g,' ').slice(-500)))});
 });
}
async function pngInfo(file,fileStat){
 const s=await fileStat(file);if(s.size<24||s.size>160*1024*1024)throw Error('Real-CUGAN image size limit');
 const f=await fs.open(file,'r'),b=Buffer.alloc(24);try{await f.read(b,0,24,0)}finally{await f.close()}
 if(b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.toString('ascii',12,16)!=='IHDR')throw Error('Real-CUGAN PNG expected');
 const w=b.readUInt32BE(16),h=b.readUInt32BE(20);
 if(!w||!h||w>8192||h>8192||w*h>67_108_864)throw Error('Real-CUGAN image dimensions limit');return {w,h};
}
export async function validateRealcuganFiles(dir,verify,dirCheck){
 await dirCheck(dir);await dirCheck(path.join(dir,'models-se'));
 for(const f of realcuganEngine.files)if(!await verify(path.join(dir,f.name),f.size,f.sha256))throw Error('Real-CUGAN binary/model integrity mismatch');
}
// Explicit flags: no denoise, true native x2, accurate tile sync, Vulkan GPU
// (never silently use CPU), one worker per pipeline phase.
export function realcuganArgs(dir,input,output,tile){
 if(![64,128].includes(tile))throw Error('Invalid Real-CUGAN tile size');
 return ['-i',input,'-o',output,'-m',path.join(dir,'models-se'),'-n','-1','-s','2','-t',String(tile),'-c','1','-g','0','-j','1:1:1','-f','png'];
}
export async function realcuganInference(dir,input,output,fileStat,tile=128){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Real-CUGAN portable runtime requires Windows x64');
 const {w,h}=await pngInfo(input,fileStat);if(w>4096||h>4096||w*h>16_777_216)throw Error('Real-CUGAN input size limit');
 try{await fs.lstat(output);throw Error('Real-CUGAN output already exists')}catch(e){if(e.code!=='ENOENT')throw e;}
 await run(path.join(dir,'realcugan-ncnn-vulkan.exe'),realcuganArgs(dir,input,output,tile),dir,300000);
 const result=await pngInfo(output,fileStat);if(result.w!==w*2||result.h!==h*2)throw Error('Real-CUGAN output scale differs from native x2');
 return result;
}
export async function installRealcugan(stage,download,verify,dirCheck,fileStat){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Real-CUGAN portable runtime requires Windows x64');
 const file=path.join(stage,'archive.zip');await download(archive,file);
 const sys=process.env.SystemRoot||'C:\\Windows',tar=path.join(sys,'System32','tar.exe');
 // The archive's complete hash is checked before extraction. Strip exactly
 // the one known release folder and extract only the pinned file paths.
 await run(tar,['-xf',file,'-C',stage,'--strip-components=1',...realcuganEngine.files.map(x=>prefix+'/'+x.name)],stage);
 await fs.rm(file);await validateRealcuganFiles(stage,verify,dirCheck);
 const i=path.join(stage,'smoke-input.png'),o=path.join(stage,'smoke-output.png');
 await fs.writeFile(i,smoke,{flag:'wx'});try{await realcuganInference(stage,i,o,fileStat,64)}finally{await fs.rm(i,{force:true});await fs.rm(o,{force:true})}
}
