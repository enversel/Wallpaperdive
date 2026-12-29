#!/usr/bin/env node
// Standalone optional local segmentation-engine manager. No project dependencies or network needed to list.
import fs from "node:fs/promises";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Transform, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { engines, downloadBytes, extractedModels } from "./segmentation-runtime/catalog.mjs";
import { smokeModel, runModel, writeMasks } from "./segmentation-runtime/inference.mjs";
import {anime6bEngine,installAnime6b,validateAnimeFiles,animeInference} from "./segmentation-runtime/anime6b.mjs";
import {realcuganEngine,installRealcugan,validateRealcuganFiles,realcuganInference} from "./segmentation-runtime/realcugan.mjs";
import {seeEngine} from "./segmentation-runtime/see-through-catalog.mjs";
import {installSeeRuntime,inspectSeeRuntime,predictSeeRuntime,ensureSeeSupported} from "./segmentation-runtime/see-through-install.mjs";

const here=path.dirname(fileURLToPath(import.meta.url)),runtimeSource=path.join(here,"segmentation-runtime");
const runtimeLock=await fs.readFile(path.join(runtimeSource,"package-lock.json"));
const runtimeVersion="v1-"+createHash("sha256").update(runtimeLock).digest("hex").slice(0,16);
const installSchema=1;
const seeRuntimeVersion="see-through-v3-1";
const animeVersion="anime6b-vulkan-1";
const realcuganVersion="realcugan-vulkan-1";
const versionOf=engine=>engine?.family==="upscale"?(engine.id===realcuganEngine.id?realcuganVersion:animeVersion):engine?.family==="see-through"?seeRuntimeVersion:runtimeVersion;
// The launcher and a directly-started server resolve the same durable
// preference. An explicit chooser selection takes precedence over the legacy
// environment override; existing installations keep using the environment or
// default location until the user selects a different folder.
const defaultParent=process.platform==="win32"?path.join(process.env.LOCALAPPDATA||os.homedir(),"Wallpaperdive"):
    path.join(process.env.XDG_DATA_HOME||path.join(os.homedir(),".local","share"),"Wallpaperdive");
const preferenceFile=path.join(defaultParent,"engine-store.json");
async function persistedStore(){
  try{
    const stat=await fs.lstat(preferenceFile);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16384)return null;
    const value=JSON.parse(await fs.readFile(preferenceFile,"utf8"));
    if(value.schema!==1||typeof value.path!=="string"||!path.isAbsolute(value.path)||value.path.includes("\0")||value.path.length>4096)return null;
    return value.path;
  }catch{return null}
}
const store=path.resolve(await persistedStore()||process.env.WALLPAPERDIVE_ENGINES_DIR||path.join(defaultParent,"Engines"));
const runtimeDir=path.join(store,"runtime-"+runtimeVersion), modelDir=id=>path.join(store,"models",id);
const selectionFile=path.join(store,"selection.json");
const trustedFile=(engine,name)=>engine.files?.find(f=>f.destination===name)??extractedModels[engine.id]?.[name];
const catalog=id=>{const m=engines.find(e=>e.id===id);if(!m)throw Error("Unknown segmentation engine");return m};
const progress=msg=>console.log(msg);
const readJson=async(file, max=1048576)=>{const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>max)throw Error("Invalid engine metadata");return JSON.parse(await fs.readFile(file,"utf8"))};
const fileStat=async(p)=>{let s=await fs.lstat(p);if(!s.isFile()||s.isSymbolicLink())throw Error("Engine file is not a regular file");return s};
const dirCheck=async(p)=>{let s=await fs.lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error("Engine directory is not a regular directory")};
const repo=path.resolve(here,"..");
function isWithin(parent,child){const rel=path.relative(parent,child);return rel===""||(!rel.startsWith(".."+path.sep)&&rel!==".."&&!path.isAbsolute(rel))}
async function safeDirectoryChain(p){
  const parent=path.dirname(p);if(parent!==p)await safeDirectoryChain(parent);
  try{await dirCheck(p)}catch(e){if(e.code!=="ENOENT")throw e}
}
async function validateStore(candidate=store){
  if(candidate===path.parse(candidate).root||isWithin(repo,candidate)||isWithin(candidate,repo))throw Error("Engine store must be a folder outside the Wallpaperdive checkout");
  await safeDirectoryChain(candidate);await safeDirectoryChain(path.join(candidate,"models"));
}
async function chooseStore(raw){
  if(typeof raw!=="string"||raw.length>4096||!path.isAbsolute(raw)||raw.includes("\0"))throw Error("Select an absolute model store folder");
  const candidate=path.resolve(raw);
  await validateStore(candidate); await dirCheck(candidate);
  await safeDirectoryChain(defaultParent);
  await fs.mkdir(defaultParent,{recursive:true});await dirCheck(defaultParent);
  // Do not modify arbitrary symlink or directory at the preference filename.
  try{await fileStat(preferenceFile)}catch(e){if(e.code!=="ENOENT")throw e}
  await atomicJson(preferenceFile,{schema:1,path:candidate});
  progress("Model store: "+candidate);
}
async function assertManagedTarget(dir,engine){
  try{
    await dirCheck(dir);
    const marker=await readJson(path.join(dir,"verified.json"));
    if(marker.runtimeVersion!==versionOf(engine)||
      (engine&&(marker.schema!==installSchema||marker.engineId!==engine.id)))throw Error("Unmanaged engine directory; refusing to overwrite it");
    return true;
  }catch(e){
    if(e.code==="ENOENT"&&!existsSync(dir))return false;
    throw Error("Unmanaged or linked engine directory; refusing to replace it");
  }
}
const fingerprint=engine=>createHash("sha256").update(JSON.stringify(engine)).digest("hex");
async function shaFile(file){
  const hash=createHash("sha256");
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest("hex");
}
async function verifiedFile(file, expectedSize, expectedHash){
  const stat=await fileStat(file);
  return stat.size===expectedSize&&await shaFile(file)===expectedHash;
}
async function atomicJson(file,json){
  const temp=path.join(path.dirname(file),".metadata-"+randomUUID());
  try{await fs.writeFile(temp,JSON.stringify(json),{flag:"wx"});await fs.rename(temp,file)}finally{await fs.rm(temp,{force:true})}
}
async function selectedId(){
  try{const s=await readJson(selectionFile);return engines.some(e=>e.id===s.selected&&e.family!=="upscale")?s.selected:null}catch{return null}
}
function runtimeModules(dir){
  const req=createRequire(path.join(dir,"package.json"));
  const pkg=req("./package.json");
  const expected=JSON.parse(runtimeLock).packages[""].dependencies;
  if(JSON.stringify(pkg.dependencies)!==JSON.stringify(expected))throw Error("Optional runtime version mismatch");
  const ort=req("onnxruntime-node"),sharp=req("sharp"),yauzl=req("yauzl");
  if(typeof ort.InferenceSession?.create!=="function"||typeof sharp!=="function"||typeof yauzl.open!=="function")
    throw Error("Optional ONNX runtime cannot be loaded");
  return {ort,sharp,yauzl};
}
async function checkedRuntime(){
  await dirCheck(runtimeDir);
  if(!await verifiedFile(path.join(runtimeDir,"package-lock.json"),runtimeLock.length,createHash("sha256").update(runtimeLock).digest("hex")))
    throw Error("Optional runtime lock mismatch");
  const marker=await readJson(path.join(runtimeDir,"verified.json"));
  if(marker.runtimeVersion!==runtimeVersion)throw Error("Optional runtime requires repair");
  return runtimeModules(runtimeDir);
}
const chosenProviders=(engine,ort)=>{
  if(engine.family==="efficientsam"||process.platform!=="win32"||process.env.WALLPAPERDIVE_SAM_CPU==="1")return ["cpu"];
  // Microsoft ONNX Runtime's Windows native package includes DirectML. Never mark GPU
  // supported unless the installed runtime reports a bundled DML provider and it
  // actually loads and runs both graph sessions.
  const backends=ort.listSupportedBackends?.()??[];
  return backends.some(b=>b.name==="dml"&&b.bundled===true)?["dml","cpu"]:["cpu"];
};
async function inspectEngine(engine,runtimeReady){
  const base={id:engine.id,name:engine.name,requirements:engine.requirements,sourceUrl:engine.sourceUrl,
    officialUrl:engine.officialUrl,license:engine.license,kind:engine.family==="upscale"?"upscale":engine.family==="see-through"?"see-through":"sam",downloadBytes:downloadBytes(engine),installed:false};
  try {
    const dir=modelDir(engine.id);
    await dirCheck(path.join(store,"models"));await dirCheck(dir);
    const marker=await readJson(path.join(dir,"verified.json"));
    if(engine.family==="upscale"){
      if(marker.schema!==installSchema||marker.engineId!==engine.id||marker.runtimeVersion!==versionOf(engine)||marker.catalogFingerprint!==fingerprint(engine)||marker.provider!=="vulkan")throw Error("Upscaler verification is outdated");
      await (engine.id===realcuganEngine.id?validateRealcuganFiles:validateAnimeFiles)(dir,verifiedFile,dirCheck);
      return {...base,installed:true,provider:"vulkan"};
    }
    if(engine.family==="see-through"){
      if(marker.schema!==installSchema||marker.engineId!==engine.id||marker.runtimeVersion!==seeRuntimeVersion||marker.catalogFingerprint!==fingerprint(engine)||marker.provider!=="cuda")throw Error("See-through verification is outdated");
      await inspectSeeRuntime(dir,engine,marker,verifiedFile,fileStat,false);
      return {...base,installed:true,provider:"cuda"};
    }
    if(marker.schema!==installSchema||marker.engineId!==engine.id||marker.runtimeVersion!==runtimeVersion||
      marker.catalogFingerprint!==fingerprint(engine)||!["cpu","dml"].includes(marker.provider))throw Error("Engine verification is outdated");
    if(!runtimeReady)throw Error("ONNX runtime is missing or invalid");
    for(const name of ["encoder.onnx","decoder.onnx"]){
      const e=marker.files?.[name];
      if(!e||!Number.isSafeInteger(e.size)||e.size<=0||!(/^[0-9a-f]{64}$/.test(e.sha256))||
        !await verifiedFile(path.join(dir,name),e.size,e.sha256))throw Error("Model file is missing or corrupted");
      const trusted=trustedFile(engine,name);if(!trusted||e.size!==trusted.size||e.sha256!==trusted.sha256)throw Error("Model identity mismatch");
    }
    return {...base,installed:true,provider:marker.provider};
  }catch(e){return {...base,reason:e.code==="ENOENT"?"Not installed":e.message}}
}
async function list(){
  let runtimeReady=false;try{await checkedRuntime();runtimeReady=true}catch{}
  const models=[];
  for(const e of engines)models.push(await inspectEngine(e,runtimeReady));
  const wanted=await selectedId(),selected=models.find(m=>m.installed&&m.kind!=="upscale"&&m.id===wanted)?.id??models.find(m=>m.installed&&m.kind!=="upscale")?.id??null;
  return {engines:models,selected,storePath:store};
}
function processAlive(pid){
  if(!Number.isSafeInteger(pid)||pid<1)return false;
  try{process.kill(pid,0);return true}catch(e){return e.code==="EPERM"}
}
async function withInstallLock(fn){
  await fs.mkdir(store,{recursive:true});await dirCheck(store);
  const lock=path.join(store,".install-lock");
  try{await fs.mkdir(lock)}catch(err){
    if(err.code!=="EEXIST")throw err;
    await dirCheck(lock);
    let stale=false;
    try{
      const entries=await fs.readdir(lock),owner=await readJson(path.join(lock,"owner.json"));
      stale=entries.length===1&&entries[0]==="owner.json"&&Number.isSafeInteger(owner.pid)&&owner.pid>0&&!processAlive(owner.pid);
    }catch{}
    if(!stale)throw Error("Another segmentation installation is running or installation lock needs manual review");
    // Never recursively remove an unknown path. Move a verified abandoned lock.
    const quarantine=lock+".stale-"+randomUUID();
    await fs.rename(lock,quarantine);await fs.mkdir(lock);
    await fs.unlink(path.join(quarantine,"owner.json"));await fs.rmdir(quarantine);
  }
  try{await fs.writeFile(path.join(lock,"owner.json"),JSON.stringify({pid:process.pid}),{flag:"wx"});return await fn()}
  finally{await dirCheck(lock);await fs.unlink(path.join(lock,"owner.json"));await fs.rmdir(lock)}
}
function npmCommand(){
  const fromEnv=process.env.npm_execpath;
  if(fromEnv&&/npm-cli\.js$/i.test(fromEnv)&&existsSync(fromEnv))return {file:process.execPath,prefix:[fromEnv]};
  const base=path.dirname(process.execPath),candidates=[path.join(base,"node_modules","npm","bin","npm-cli.js"),path.resolve(base,"../lib/node_modules/npm/bin/npm-cli.js")];
  for(const p of (process.env.PATH||"").split(path.delimiter).filter(Boolean))candidates.push(path.join(p,"node_modules","npm","bin","npm-cli.js"));
  const cli=candidates.find(existsSync);
  if(cli)return {file:process.execPath,prefix:[cli]};
  if(process.platform!=="win32")return {file:"npm",prefix:[]};
  throw Error("Node.js npm is not installed or unavailable. Install the official Node.js LTS package.");
}
async function runNpm(dir){
  const {file,prefix}=npmCommand(),args=[...prefix,"ci","--omit=dev","--ignore-scripts","--no-audit","--no-fund","--cache",path.join(store,"npm-cache"),"--registry=https://registry.npmjs.org"];
  await new Promise((resolve,reject)=>{
    const child=spawn(file,args,{cwd:dir,windowsHide:true,stdio:["ignore","pipe","pipe"],shell:false});
    child.stdout.on("data",c=>process.stdout.write(c));child.stderr.on("data",c=>process.stdout.write(c));
    child.once("error",reject);child.once("exit",code=>code===0?resolve():reject(Error(`Runtime dependency installation failed (${code})`)));
  });
}
async function validateStagedRuntime(dir){
  const script='const {createRequire}=require("node:module"); const req=createRequire(process.argv[1]); const ort=req("onnxruntime-node"),sharp=req("sharp"),zip=req("yauzl"); if(typeof ort.InferenceSession?.create!=="function"||typeof sharp!=="function"||typeof zip.open!=="function")process.exit(2);';
  await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,["--eval",script,path.join(dir,"package.json")],{windowsHide:true,stdio:["ignore","ignore","pipe"]});
    child.stderr.on("data",data=>process.stderr.write(data));child.once("error",reject);
    child.once("exit",code=>code===0?resolve():reject(Error("Installed native ONNX runtime failed to load")));
  });
}
async function ensureRuntime(){
  try{return await checkedRuntime()}catch{}
  // Refuse to replace someone else's arbitrary directory of the same name.
  await assertManagedTarget(runtimeDir);
  const stage=await fs.mkdtemp(path.join(store,".runtime-stage-"));
  try{
    progress("Installing pinned local ONNX runtime (one time)...");
    await fs.copyFile(path.join(runtimeSource,"package.json"),path.join(stage,"package.json"));
    await fs.copyFile(path.join(runtimeSource,"package-lock.json"),path.join(stage,"package-lock.json"));
    await runNpm(stage);
    // Validate native package loading in a clean child; on Windows a loaded
    // DLL can prevent renaming/deleting its parent directory.
    await validateStagedRuntime(stage);
    await atomicJson(path.join(stage,"verified.json"),{runtimeVersion});
    // Atomic publish with rollback; existing models remain untouched. No native
    // library is loaded from a staging dir after it is moved on Windows.
    const old=runtimeDir+".backup-"+randomUUID();
    let moved=false;
    try{
      if(await assertManagedTarget(runtimeDir)){await fs.rename(runtimeDir,old);moved=true}
      await fs.rename(stage,runtimeDir);
    }catch(e){if(moved&&!existsSync(runtimeDir))await fs.rename(old,runtimeDir);throw e}
    if(moved)progress("Previous damaged runtime preserved as a backup.");
    return await checkedRuntime();
  }finally{await fs.rm(stage,{recursive:true,force:true}).catch(()=>{})}
}
async function download(artifact,dest){
  if(!artifact.url.startsWith("https://huggingface.co/")&&![seeEngine.python.url,seeEngine.upstream.url,anime6bEngine.archive.url,realcuganEngine.archive.url].includes(artifact.url))throw Error("Untrusted model source");
  let failure;
  for(let attempt=0;attempt<3;attempt++){
    const controller=new AbortController();
    const absolute=setTimeout(()=>controller.abort(),artifact.size>1_000_000_000?3*60*60*1000:20*60*1000);
    let timer;
    const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(),60_000)};
    try{
      touch();
      const response=await fetch(artifact.url,{redirect:"follow",signal:controller.signal});
      if(!response.ok||!response.body||!response.url.startsWith("https://"))throw Error(`Model download failed (HTTP ${response.status})`);
      const hash=createHash("sha256");let count=0,last=-1;
      const check=new Transform({transform(chunk,_enc,cb){
        touch();count+=chunk.length;
        if(count>artifact.size){cb(Error("Downloaded model exceeds pinned byte length"));return}
        hash.update(chunk);
        const pct=Math.floor(count/artifact.size*20)*5;
        if(pct>last){last=pct;progress(`Downloading ${artifact.name}: ${pct}%`)}
        cb(null,chunk);
      }});
      await pipeline(Readable.fromWeb(response.body),check,createWriteStream(dest,{flags:"wx"}));
      if(count!==artifact.size||hash.digest("hex")!==artifact.sha256)throw Error("Model SHA-256 or size does not match pinned artifact");
      return;
    }catch(e){failure=e;await fs.rm(dest,{force:true});if(attempt<2)progress("Download interrupted; retrying pinned source...")}
    finally{clearTimeout(absolute);clearTimeout(timer)}
  }
  throw failure;
}
async function unpackSamZip(yauzl,engine,zipPath,stage){
  // The ZIP itself is verified byte-for-byte against the immutable HF LFS SHA-256.
  // Extract only its two expected model files; ignore the bundled config YAML.
  await new Promise((resolve,reject)=>{
    yauzl.open(zipPath,{lazyEntries:true,validateEntrySizes:true},(err,zip)=>{
      if(err){reject(err);return}
      const entries=new Set(),expect=new Map([
        [`${engine.archivePrefix}.encoder.onnx`,"encoder.onnx"],
        [`${engine.archivePrefix}.decoder.onnx`,"decoder.onnx"],
      ]);
      let ended=false;
      const fail=e=>{if(ended)return;ended=true;zip.close();reject(e)};
      zip.on("error",fail);zip.on("end",()=>{if(!ended){ended=true;if(entries.size!==2)reject(Error("Missing ONNX model in archive"));else resolve()}});
      zip.on("entry",entry=>{
        const name=entry.fileName,dest=expect.get(name);
        if(!dest){if(name==="config.yaml"){zip.readEntry();return}fail(Error("Unexpected entry in model archive"));return}
        if(entries.has(dest)||entry.uncompressedSize<1||entry.uncompressedSize>1_200_000_000){
          fail(Error("Invalid model archive entry"));return;
        }
        entries.add(dest);
        zip.openReadStream(entry,(err,stream)=>{
          if(err){fail(err);return}
          pipeline(stream,createWriteStream(path.join(stage,dest),{flags:"wx"})).then(()=>zip.readEntry(),fail);
        });
      });zip.readEntry();
    });
  });
}
async function install(id){
  const engine=catalog(id);
  return await withInstallLock(async()=>{
    const current=await list();
    if(current.engines.find(e=>e.id===id)?.installed){
      if(!current.selected&&engine.family!=="upscale")await atomicJson(selectionFile,{selected:id});
      progress("✅ Engine already installed and verified.");return;
    }
    await assertManagedTarget(modelDir(id),engine);
    const modules=engine.family==="see-through"||engine.family==="upscale"?undefined:await ensureRuntime();
    const stage=await fs.mkdtemp(path.join(store,".model-stage-"));
    try{
      let provider=null;
      const files={};
      if(engine.family==="upscale"){
        progress(`Downloading pinned ${engine.name} Windows runtime and verifying actual inference...`);
        await (engine.id===realcuganEngine.id?installRealcugan:installAnime6b)(stage,download,verifiedFile,dirCheck,fileStat);
        provider="vulkan";
        for(const f of engine.files)files[f.name]={size:f.size,sha256:f.sha256};
      }else if(engine.family==="see-through"){
        ensureSeeSupported();
        await installSeeRuntime(stage,store,engine,download,verifiedFile,dirCheck);
        provider="cuda";
        for(const a of engine.files){const stat=await fileStat(path.join(stage,a.name));files[a.name]={size:stat.size,sha256:a.sha256,mtimeMs:stat.mtimeMs}}
      }else{
      if(engine.archive){
        progress(`Downloading ${engine.name} (${Math.round(downloadBytes(engine)/1e6)} MB)...`);
        const archive=path.join(stage,"model.zip");await download(engine.archive,archive);
        progress("Verified SHA-256; extracting model...");
        await unpackSamZip(modules.yauzl,engine,archive,stage);await fs.rm(archive);
      }else for(const file of engine.files)await download(file,path.join(stage,file.destination));
      for(const name of ["encoder.onnx","decoder.onnx"]){
        const p=path.join(stage,name);files[name]={size:(await fileStat(p)).size,sha256:await shaFile(p)};
        const expected=trustedFile(engine,name);if(!expected||files[name].size!==expected.size||files[name].sha256!==expected.sha256)throw Error("Extracted ONNX identity mismatch");
      }
      let lastError;
      for(const testProvider of chosenProviders(engine,modules.ort)){
        try{
          progress(`Verifying real local inference (${testProvider})...`);
          await smokeModel(modules.ort,modules.sharp,engine,stage,testProvider,stage);
          provider=testProvider;break;
        }catch(e){lastError=e;if(testProvider!=="cpu")progress("DirectML unavailable or inference failed; trying CPU.")}
      }
      if(!provider)throw lastError||Error("Local inference unavailable");
      await fs.rm(path.join(stage,"smoke.png"),{force:true});
      }
      await atomicJson(path.join(stage,"verified.json"),{schema:installSchema,engineId:id,runtimeVersion:versionOf(engine),catalogFingerprint:fingerprint(engine),provider,files});
      await fs.mkdir(path.join(store,"models"),{recursive:true});await dirCheck(path.join(store,"models"));
      const target=modelDir(id), backup=target+".backup-"+randomUUID();
      let moved=false;
      try{
        if(await assertManagedTarget(target,engine)){await fs.rename(target,backup);moved=true}
        await fs.rename(stage,target);
      }catch(e){if(moved&&!existsSync(target))await fs.rename(backup,target);throw e}
      if(moved)progress("Previous damaged model preserved as a backup.");
      const status=await list();
      if(!status.engines.find(e=>e.id===id)?.installed)throw Error("Installed model failed final integrity validation");
      const persisted=await selectedId();
      if(engine.family!=="upscale"&&!status.engines.some(e=>e.id===persisted&&e.installed))await atomicJson(selectionFile,{selected:current.selected??id});
      progress(`✅ Installed and verified: ${engine.name} (${provider==="vulkan"?"Vulkan":provider==="cuda"?"NVIDIA CUDA":provider==="dml"?"DirectML requested + CPU fallback":"CPU"})`);
    }finally{await fs.rm(stage,{recursive:true,force:true}).catch(()=>{})}
  });
}
async function select(id){
  if(catalog(id).family==="upscale")throw Error("Upscaler is an optional texture engine, not a segmentation selection");
  const status=await list();
  if(!status.engines.some(e=>e.id===id&&e.installed))throw Error("Select an installed and verified segmentation engine first");
  await atomicJson(selectionFile,{selected:id});progress(`Selected: ${id}`);
}
async function predict(requestFile,responseFile){
  const request=await readJson(path.resolve(requestFile));
  const modules=await checkedRuntime();
  const id=request.engineId??(await list()).selected;
  if(!id)throw Error("Install a segmentation engine in the launcher first");
  const engine=catalog(id),status=await inspectEngine(engine,true);
  if(engine.family==="upscale"||engine.family==="see-through")throw Error("Selected engine is not a SAM segmentation engine.");
  if(!status.installed)throw Error("Selected engine is not installed or verified: "+status.reason);
  const out=path.resolve(responseFile);
  await dirCheck(path.dirname(out));
  let lastError;
  for(const provider of chosenProviders(engine,modules.ort)){
    try{
      const result=await runModel(modules.ort,modules.sharp,engine,modelDir(id),provider,request);
      await writeMasks(modules.sharp,request,result,out,id,provider);
      return;
    }catch(e){lastError=e;if(provider!=="cpu")console.error("DirectML unavailable; retrying local CPU inference")}
  }
  throw lastError||Error("Segmentation inference failed");
}
const [cmd,arg,extra,...rest]=process.argv.slice(2);
try{
  if(rest.length)throw Error("Invalid segmentation-engine arguments");
  if(cmd==="set-store"&&arg&&!extra)await chooseStore(arg);
  else {
  await validateStore();
  if(cmd==="list"&&!arg&&!extra)console.log(JSON.stringify(await list()));
  else if(cmd==="install"&&arg&&!extra)await install(arg);
  else if(cmd==="select"&&arg&&!extra)await select(arg);
  else if(cmd==="predict"&&arg&&extra)await predict(arg,extra);
  else if((cmd==="anime6b"||cmd==="realcugan")&&arg&&extra){
    const upscaler=cmd==="realcugan"?realcuganEngine:anime6bEngine;
    const requestFile=path.resolve(arg),responseFile=path.resolve(extra),folder=path.dirname(requestFile);
    if(path.dirname(responseFile)!==folder||path.basename(requestFile)!=="request.json"||path.basename(responseFile)!=="response.json")throw Error("Invalid upscaler local request");
    await dirCheck(folder);
    const request=await readJson(requestFile);
    if(request.engineId!==upscaler.id||![64,128].includes(request.tile))throw Error("Invalid upscaler parameters");
    const dir=modelDir(upscaler.id),status=await inspectEngine(upscaler,false);
    if(!status.installed)throw Error("Upscaler not installed or verified: "+status.reason);
    const result=await (cmd==="realcugan"?realcuganInference:animeInference)(dir,path.join(folder,"input.png"),path.join(folder,"output.png"),fileStat,request.tile);
    await atomicJson(responseFile,{width:result.w,height:result.h,engineId:upscaler.id});
  }
  else if(cmd==="see-through"&&arg&&extra){
    const request=await readJson(path.resolve(arg)),engine=catalog(request.engineId);
    if(engine.family!=="see-through")throw Error("Invalid See-through model");
    const status=await inspectEngine(engine,false);if(!status.installed)throw Error("See-through is not installed or verified: "+status.reason);
    await predictSeeRuntime(modelDir(engine.id),store,engine,path.resolve(arg),path.resolve(extra),readJson,dirCheck,verifiedFile,fileStat);
  }
  else throw Error("Usage: segmentation-engine.mjs list | set-store <folder> | install <id> | select <id> | predict <requestFile> <responseFile> | see-through <requestFile> <responseFile> | anime6b <requestFile> <responseFile> | realcugan <requestFile> <responseFile>");
  }
}catch(error){console.error("Segmentation engine: "+(error?.message||String(error)));process.exitCode=1}
