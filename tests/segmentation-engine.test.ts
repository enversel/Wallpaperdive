import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,mkdirSync,rmSync,readFileSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const cli=fileURLToPath(new URL('../scripts/segmentation-engine.mjs',import.meta.url))
function sandbox(){
  const store=mkdtempSync(path.join(tmpdir(),'wd-engine-test-'))
  const invoke=(...args:string[])=>execFileSync(process.execPath,[cli,...args],{
    encoding:'utf8',stdio:['ignore','pipe','pipe'],
    env:{...process.env,WALLPAPERDIVE_ENGINES_DIR:store},
  })
  return {store,invoke,close(){rmSync(store,{recursive:true,force:true})}}
}

test('local engine catalog is standalone, pinned, and no downloads are started by list',()=>{
  const s=sandbox()
  try{
    const result=JSON.parse(s.invoke('list'))
    assert.equal(result.selected,null)
    assert.deepEqual(result.engines.map((e:{id:string})=>e.id),[
      'efficientsam-ti','sam2-1-tiny','sam2-1-small','sam2-1-base-plus','sam2-1-large','see-through-v3-nf4'])
    for(const engine of result.engines){
      assert.equal(engine.installed,false)
      assert.equal(typeof engine.requirements,'string')
      assert.match(engine.sourceUrl,/^https:/)
      if(engine.id==='see-through-v3-nf4'){assert.equal(engine.kind,'see-through');assert.match(engine.license,/OpenRAIL/);assert(engine.downloadBytes>5e9)}else assert.equal(engine.license,'Apache-2.0')
      assert.ok(engine.downloadBytes>0)
    }
  }finally{s.close()}
})
test('an interrupted or fabricated installation is not marked installed or selected',()=>{
  const s=sandbox()
  try{
    const dir=path.join(s.store,'models','sam2-1-tiny')
    mkdirSync(dir,{recursive:true})
    writeFileSync(path.join(dir,'encoder.onnx'),'fake')
    writeFileSync(path.join(dir,'verified.json'),JSON.stringify({schema:1,engineId:'sam2-1-tiny'}))
    writeFileSync(path.join(s.store,'selection.json'),JSON.stringify({selected:'sam2-1-tiny'}))
    const result=JSON.parse(s.invoke('list'))
    assert.equal(result.selected,null)
    assert.equal(result.engines.find((e:{id:string})=>e.id==='sam2-1-tiny').installed,false)
    assert.throws(()=>s.invoke('select','sam2-1-tiny'))
    assert.throws(()=>s.invoke('install','../../fake'))
  }finally{s.close()}
})
test('engine prompts and binary masks remain in original source pixel coordinates',async()=>{
  const mod=await import(new URL('../scripts/segmentation-runtime/inference.mjs',import.meta.url).href)
  const part={id:'test',box:[10,20,50,100],points:[[25,40,1],[75,85,0]]}
  mod.validateRequest({imagePath:path.resolve('sample.png'),parts:[part]},100,200)
  assert.throws(()=>mod.validateRequest({imagePath:path.resolve('sample.png'),parts:[{...part,box:[10,20,101,100]}]},100,200))
  assert.throws(()=>mod.validateRequest({imagePath:path.resolve('sample.png'),parts:[part,part]},100,200))
  const prompts=mod.promptCoordinates(part,100,200)
  assert.equal(prompts.count,4)
  assert.deepEqual([...prompts.labels],[2,3,1,0])
  assert.ok(Math.abs(prompts.coords[0]-102.4)<.001)
  assert.ok(Math.abs(prompts.coords[1]-102.4)<.001)
  assert.ok(Math.abs(prompts.coords[4]-256)<.001)
  assert.ok(Math.abs(prompts.coords[5]-204.8)<.001)
  const logits={dims:[1,2,2,2],data:Float32Array.from([-1,-1,-1,-1,1,1,-1,-1])}
  const scores={data:Float32Array.from([.1,.9])}
  const result=mod.selectMask(logits,scores,4,6)
  assert.equal(result.pixels.length,24)
  assert.deepEqual([...result.pixels.subarray(0,12)],Array(12).fill(255))
  assert.deepEqual([...result.pixels.subarray(12)],Array(12).fill(0))
  assert.throws(()=>mod.selectMask(logits,{data:Float32Array.from([NaN,NaN])},4,6))
})

test('store cannot point inside checkout, through linked paths, or overwrite unknown engine dirs',()=>{
  const s=sandbox()
  try{
    const dir=path.join(s.store,'models','sam2-1-tiny')
    mkdirSync(dir,{recursive:true})
    const personal=path.join(dir,'personal.txt')
    writeFileSync(personal,'keep me')
    assert.throws(()=>s.invoke('install','sam2-1-tiny'),/Unmanaged/)
    assert.equal(readFileSync(personal,'utf8'),'keep me')
    const inside=path.resolve(path.dirname(cli),'..','engines')
    assert.throws(()=>execFileSync(process.execPath,[cli,'list'],{
      env:{...process.env,WALLPAPERDIVE_ENGINES_DIR:inside},stdio:['ignore','pipe','pipe']
    }),/outside/)
    const linked=s.store+'-link'
    symlinkSync(s.store,linked,process.platform==='win32'?'junction':'dir')
    try{
      assert.throws(()=>execFileSync(process.execPath,[cli,'list'],{
        env:{...process.env,WALLPAPERDIVE_ENGINES_DIR:path.join(linked,'engines')},stdio:['ignore','pipe','pipe']
      }),/regular directory/)
    }finally{rmSync(linked,{force:true})}
  }finally{s.close()}
})
