import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),seen=new Set(),notices=[]
function walk(name,base){
 let dir=path.dirname(createRequire(path.join(base,'__license__.js')).resolve(name))
 while(!fs.existsSync(path.join(dir,'package.json'))) {const next=path.dirname(dir);if(next===dir)throw Error('Package root not found '+name);dir=next}
 const meta=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'))
 if(meta.name!==name)throw Error('Package resolution mismatch: '+name)
 if(seen.has(dir))return;seen.add(dir)
 const files=fs.readdirSync(dir).filter(v=>/^(license|licence|copying|notice)(\.|$)/i.test(v))
 notices.push([meta.name+' '+meta.version+' · '+(meta.license||'license not in package metadata'),...files.map(f=>fs.readFileSync(path.join(dir,f),'utf8'))].join('\n'))
 for(const dep of Object.keys(meta.dependencies||{}))walk(dep,dir)
}
for(const name of ['@openbone/core','@openbone/runtime','@openbone/render-canvas','@openbone/render-webgl','@openbone/player','zod']){require.resolve(name);walk(name,process.cwd())}
const upstream=fs.readFileSync('docs/OPENBONE-LICENSE.txt','utf8')
fs.writeFileSync('dist/openbone-licenses.txt',[upstream,...notices].join('\n\n----------------------------------------\n\n'))
