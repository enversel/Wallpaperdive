import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cameraFrame,invertCamera,trackingEase,identityCamera} from '../packages/pointer-camera.ts'
import {blank,project,defaultCameraTracking,defaultGazeTracking,newLayer} from '../packages/schema.ts'
test('camera pan overscans both axes without changing their aspect, and click inverse matches exact logical coordinates',()=>{
 const config={...defaultCameraTracking(),enabled:true,x:.12,y:.2}
 for(const [w,h] of [[1920,1080],[1080,1920],[2560,1080]])for(const x of [-1,0,1])for(const y of [-1,0,1]){
  const f=cameraFrame(w,h,config,x,y)
  assert.ok(f.x<=1e-8&&f.y<=1e-8&&f.x+w*f.scale>=w-1e-8&&f.y+h*f.scale>=h-1e-8)
  const original=[w*.28,h*.64],v=invertCamera(f,original[0]*f.scale+f.x,original[1]*f.scale+f.y)
  assert.ok(v.every((n,i)=>Math.abs(n-original[i])<1e-8))
 }
 assert.deepEqual(cameraFrame(100,100,undefined,1,1),identityCamera)
 assert.equal(trackingEase(16,0),1)
 const total=1000
 for(const fps of [15,30,60,120]){
  let x=0;for(let i=0;i<fps;i++)x+=(1-x)*trackingEase(total/fps,.7)
  assert.ok(Math.abs(x-(1-Math.exp(-total/(24+.7*420))))<1e-10)
 }
})
test('tracking settings optional in old projects, persisted and validated in new ones',()=>{
 const p=blank('camera')
 assert.equal(project.parse(p).effects.cameraTracking,undefined)
 const l=newLayer();l.gaze={...defaultGazeTracking(),enabled:true}
 const next=project.parse({...p,layers:[l],effects:{...p.effects,cameraTracking:{...defaultCameraTracking(),enabled:true}}})
 assert.deepEqual(project.parse(JSON.parse(JSON.stringify(next))),next)
 assert.throws(()=>project.parse({...next,effects:{...next.effects,cameraTracking:{...next.effects.cameraTracking,x:.5}}}))
})
