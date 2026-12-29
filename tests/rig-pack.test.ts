import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {readZip} from '@openbone/export'
import {deserialize} from '@openbone/core'
import sharp from 'sharp'
import {fixture} from './openbone-fixture'
import {createRigPack} from '../apps/server/rig-pack'

test('native asset pack preserves source PNGs, native rig and packed runtime',async()=>{
 const {document,pngs}=await fixture(),before=JSON.stringify(document)
 const entries=new Map((await readZip(await createRigPack(document,pngs,'test license notice'))).map(e=>[e.name,e.data]))
 const read=(path:string)=>{const e=entries.get(path);assert.ok(e,path);return Buffer.from(e)}
 const manifest=JSON.parse(read('manifest.json').toString())
 assert.equal(manifest.format,'wallpaperdive-openbone-pack')
 const source=deserialize(read(manifest.source).toString())
 assert.deepEqual(source.skeleton,document.skeleton)
 assert.deepEqual(source.animations,document.animations)
 assert.deepEqual(source.stateMachines,document.stateMachines)
 for(const a of source.images){const image=read(a.src);assert.equal(a.src,'textures/'+createHash('sha256').update(image).digest('hex')+'.png');assert.deepEqual(image,pngs.get(a.src.slice(9)))}
 const atlas=deserialize(read(manifest.atlas.find((p:string)=>p.endsWith('.json'))).toString())
 assert.ok(atlas.atlas?.pages.length)
 for(const page of atlas.atlas!.pages){const png=read('atlas/'+page.src),meta=await sharp(png).metadata();assert.equal(meta.format,'png');assert.equal(meta.width,page.width);assert.equal(meta.height,page.height)}
 assert.match(read('preview.html').toString(),/<openbone-player/)
 assert.ok(read(manifest.web).length>100)
 assert.ok([...entries.keys()].some(p=>p.startsWith('web/')&&p.endsWith('.js')))
 assert.equal(read('LICENSES.txt').toString(),'test license notice')
 assert.ok(![...entries.keys()].some(p=>p.endsWith('.skel')))
 assert.equal(JSON.stringify(document),before)
 const corrupt=new Map(pngs);corrupt.set([...pngs.keys()][0],Buffer.from('bad'))
 await assert.rejects(()=>createRigPack(document,corrupt,'notice'),/해시 오류/)
})
