import {test} from 'node:test'
import assert from 'node:assert/strict'
import {auditComponentAssignments,assignmentProblems,toggleComponentOwner,excludeAssemblyPart,type AssemblyPlan} from '../packages/assembly.ts'
const part=(id:string,name:string,components:number[],zOrder:number):AssemblyPlan['parts'][number]=>({id,name,components,zOrder,role:'other',side:'center',parentId:null,target:{x:.1,y:.1,width:.2,height:.2},pivot:[.2,.2],rotation:0})
test('reports exact 45-component missing and duplicate IDs; transfers ownership safely',()=>{
 const ids=Array.from({length:45},(_,i)=>i+1)
 // Synthetic equivalent of user's reported cardinality, no private plan/art.
 const plan:AssemblyPlan={parts:[part('body','Body',[20],0),part('neck','Neck',[20],1),part('collar','Collar',[20],2),part('rest','Rest',ids.filter(x=>![14,20,21].includes(x)&&x<31),3)],ignored:ids.filter(x=>x>=31)}
 const initial=auditComponentAssignments(plan,ids)
 assert.deepEqual(initial.missing,[14,21]);assert.deepEqual(initial.duplicates,[{id:20,owners:['Body','Neck','Collar']}])
 assert.deepEqual(assignmentProblems(initial),['중복 배정: 20','미배정: 14, 21'])
 let fixed=toggleComponentOwner(plan,20,'body');fixed=toggleComponentOwner(fixed,14,'body')
 fixed=toggleComponentOwner(fixed,20,'collar');fixed=toggleComponentOwner(fixed,21,'collar')
 assert.deepEqual(assignmentProblems(auditComponentAssignments(fixed,ids)),[])
 // Reassign an excluded ID; never leave it both excluded and assigned.
 fixed=toggleComponentOwner(fixed,31,'rest');assert(!fixed.ignored.includes(31))
 assert.deepEqual(assignmentProblems(auditComponentAssignments(fixed,ids)),[])
 // Move ID between two existing parts; report an empty donor, don't delete it.
 fixed=toggleComponentOwner(fixed,20,'body');assert.deepEqual(fixed.parts.find(p=>p.id==='neck')?.components,[])
 assert.deepEqual(auditComponentAssignments(fixed,ids).duplicates,[])
 fixed=excludeAssemblyPart(fixed,'neck');assert.deepEqual(assignmentProblems(auditComponentAssignments(fixed,ids)),[])
 fixed=toggleComponentOwner(fixed,14,null);assert(fixed.ignored.includes(14));assert.deepEqual(assignmentProblems(auditComponentAssignments(fixed,ids)),[])
 assert.deepEqual(plan.parts[0].components,[20],'original immutable')
})
