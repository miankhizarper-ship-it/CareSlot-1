import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import app from '../src/index.js';
import { createAdminRoutes } from '../src/routes/admin.js';
import { doctorsFilterSchema,usersFilterSchema,appointmentsFilterSchema,verificationSchema,userStatusSchema,specialtyPatchSchema,adminDoctorsPipeline,adminAppointmentsPipeline,adminUsersPipeline,paginated,verifyDoctor,setUserStatus,patchSpecialty,adminCancel,analytics,appointmentSummaryPipeline,specialtyAnalyticsPipeline,utilizationPipeline } from '../src/lib/admin.js';
import { validSlot } from '../src/lib/appointments.js';
const id=new ObjectId(); const adminId=new ObjectId();
const paths=[['GET','/doctors'],['GET','/users'],['GET','/specialties'],['GET','/appointments'],['GET','/analytics'],['PATCH',`/doctors/${id}/verification`],['PATCH',`/users/${id}/status`],['PATCH',`/specialties/${id}`],['PATCH',`/appointments/${id}/cancel`]];
const authenticate=role=>async(c,next)=>{c.set('user',{_id:adminId,role});await next();};
function dbFor(record,error) {
  const calls=[];
  return {calls,collection:name=>({findOneAndUpdate:async(query,update,options)=>{calls.push({name,query,update,options});if(error)throw error;return record;},findOne:async query=>{calls.push({name,query});return record;}})};
}
test('production admin routes require auth on every endpoint',async()=>{
  for(const [method,path] of paths)assert.equal((await app.request(`/api/admin${path}`,{method},{})).status,401,`${method} ${path}`);
});
test('all admin endpoints reject patient and doctor before accessing database',async()=>{
  for(const role of ['patient','doctor']){
    let reads=0;const router=createAdminRoutes({authenticate:authenticate(role),database:async()=>{reads++;throw Error('must not execute');}});
    for(const [method,path] of paths)assert.equal((await router.request(path,{method},{})).status,403,`${role} ${method} ${path}`);
    assert.equal(reads,0);
  }
});
test('admin list filters and mutation bodies reject unsupported values and spoofed fields',()=>{
  assert.equal(doctorsFilterSchema.parse({}).verificationStatus,'pending');
  for(const [schema,body] of [[doctorsFilterSchema,{verificationStatus:'bad'}],[doctorsFilterSchema,{page:0}],[usersFilterSchema,{isActive:'yes'}],[appointmentsFilterSchema,{date:'2030-02-30'}],[appointmentsFilterSchema,{doctorId:'bad'}],[verificationSchema,{status:'pending'}],[verificationSchema,{status:'approved',rejectionReason:'No'}],[userStatusSchema,{isActive:'false'}],[userStatusSchema,{isActive:false,role:'admin'}],[specialtyPatchSchema,{}],[specialtyPatchSchema,{slug:'Bad Slug'}]])assert.equal(schema.safeParse(body).success,false);
  assert.deepEqual(verificationSchema.parse({status:'rejected',rejectionReason:' missing credentials '}),{status:'rejected',rejectionReason:'missing credentials'});
  assert.equal(specialtyPatchSchema.parse({isActive:false}).isActive,false);
});
test('doctor verification writes status, reason, actor and timestamp, clears stale rejection on approval',async()=>{
  for(const status of ['approved','rejected']){
    const record={_id:id,verificationStatus:status,rejectionReason:status==='rejected'?'Missing credentials':null};const db=dbFor(record);
    const result=await verifyDoctor(db,id,{status,rejectionReason:'Missing credentials'},adminId);
    assert.deepEqual(db.calls[0].query,{_id:id});assert.equal(db.calls[0].update.$set.verificationStatus,status);assert.equal(db.calls[0].update.$set.verifiedBy,adminId);assert.ok(db.calls[0].update.$set.updatedAt instanceof Date);assert.equal(result.rejectionReason,status==='rejected'?'Missing credentials':null);
  }
  await assert.rejects(verifyDoctor(dbFor(null),id,{status:'approved'},adminId),e=>e.status===404);
});
test('user status prevents self-suspension before writes and uses safe allowlisted output',async()=>{
  const self=dbFor(null);await assert.rejects(setUserStatus(self,adminId,{isActive:false},adminId),e=>e.status===409);assert.equal(self.calls.length,0);
  const db=dbFor({_id:id,name:'Example',role:'patient',isActive:false,privateField:'secret'});
  const user=await setUserStatus(db,id,{isActive:false},adminId);assert.equal(user.isActive,false);assert.equal('privateField'in user,false);assert.equal(db.calls[0].options.projection.privateField,undefined);
  await assert.rejects(setUserStatus(dbFor(null),id,{isActive:true},adminId),e=>e.status===404);
});
test('specialty edit/toggle and duplicate-slug mapping',async()=>{
  const db=dbFor({_id:id,name:'Dentist',slug:'dentist',isActive:false});const specialty=await patchSpecialty(db,id,{isActive:false});assert.equal(specialty.isActive,false);assert.equal(db.calls[0].update.$set.isActive,false);
  await assert.rejects(patchSpecialty(dbFor(null,{code:11000}),id,{slug:'existing'}),e=>e.status===409);
  await assert.rejects(patchSpecialty(dbFor(null),id,{isActive:false}),e=>e.status===404);
});
test('admin cancellation is confirmed-only and records actor, finalized states 409',async()=>{
  const db=dbFor({_id:id,status:'cancelled'});const result=await adminCancel(db,id,adminId);assert.equal(result.status,'cancelled');assert.deepEqual(db.calls[0].query,{_id:id,status:'confirmed'});assert.equal(db.calls[0].update.$set.cancelledByAdminId,adminId);
  await assert.rejects(adminCancel(dbFor(null),id,adminId),e=>e.status===404);
  const conflict={collection:()=>({findOneAndUpdate:async()=>null,findOne:async()=>({_id:id})})};await assert.rejects(adminCancel(conflict,id,adminId),e=>e.status===409);
});
test('oversight pipelines escape searches, apply filters, and exclude medical notes/passwords',()=>{
  const doctor=adminDoctorsPipeline({verificationStatus:'all',q:'Dr.*'});assert.deepEqual(doctor[0].$match,{});assert.equal(doctor.find(p=>p.$match?.$or).$match.$or[0]['user.name'].$regex,'Dr\\.\\*');
  const appointments=adminAppointmentsPipeline({status:'confirmed',date:'2030-01-07',doctorId:id.toString(),q:'Patient'});assert.deepEqual(appointments[0].$match,{status:'confirmed',appointmentDate:'2030-01-07',doctorId:id});assert.equal(appointments.at(-1).$project.doctorNotes,undefined);assert.equal(appointments.at(-1).$project.reason,undefined);
  const users=adminUsersPipeline({isActive:'false',role:'doctor'});assert.deepEqual(users[0].$match,{isActive:false,role:'doctor'});assert.equal(users.at(-1).$project.privateField,undefined);assert.equal(users.at(-1).$project.email,1);
});
test('pagination applies bounded skip/limit and returns hasMore without extra row',async()=>{
  let pipeline;const collection={aggregate:value=>{pipeline=value;return{toArray:async()=>Array.from({length:26},(_,id)=>({id}))};}};const result=await paginated(collection,[],2);assert.equal(result.items.length,25);assert.equal(result.hasMore,true);assert.deepEqual(pipeline.at(-2),{$skip:25});assert.deepEqual(pipeline.at(-1),{$limit:26});
});
test('analytics aggregates status counts, weighted reviews and safe zero-denominator rates',async()=>{
  const calls=[];
  const db={collection:name=>({countDocuments:async query=>{assert.deepEqual(query,{role:'patient'});return 8;},aggregate:pipeline=>{
    calls.push({name,pipeline});return{toArray:async()=>{
      if(name==='reviews')return[{averageRating:4.25}];
      if(pipeline===appointmentSummaryPipeline)return[{_id:null,totalAppointments:10,confirmedCount:3,completedCount:4,cancelledCount:2,noShowCount:1}];
      if(pipeline===specialtyAnalyticsPipeline)return[{id:id.toString(),name:'Dentist',appointmentCount:10,completedCount:4}];
      if(pipeline===utilizationPipeline)return[{id:id.toString(),totalAppointments:5,completed:3,cancelled:1,noShow:1},{id:'empty',totalAppointments:0,completed:0,cancelled:0,noShow:0}];
      return[{_id:null,totalDoctors:2,approvedDoctorsCount:1,pendingDoctorsCount:1}];
    }};
  }})};
  const result=await analytics(db);assert.equal(result.summary.totalAppointments,10);assert.equal(result.summary.totalPatients,8);assert.equal(result.summary.averageRating,4.25);assert.equal('_id'in result.summary,false);assert.equal(result.doctorUtilization[0].utilizationRate,60);assert.equal(result.doctorUtilization[0].appointmentShare,50);assert.equal(result.doctorUtilization[1].utilizationRate,0);assert.equal(calls.length,5);
  assert.deepEqual(appointmentSummaryPipeline[0].$group.completedCount,{$sum:{$cond:[{$eq:['$status','completed']},1,0]}});
});
test('empty analytics has every required summary field and no NaNs',async()=>{
  const db={collection:()=>({countDocuments:async()=>0,aggregate:()=>({toArray:async()=>[]})})};
  const result=await analytics(db);for(const value of Object.values(result.summary))assert.equal(value,0);assert.equal(Object.keys(result.summary).length,10);assert.deepEqual(result.doctorUtilization,[]);assert.deepEqual(result.topSpecialties,[]);
});
test('admin HTTP routes validate bodies and ids before database, serialize safe user status',async()=>{
  let reads=0;const router=createAdminRoutes({authenticate:authenticate('admin'),database:async()=>{reads++;return dbFor({_id:id,name:'Test',role:'patient',isActive:false,privateField:'hidden'});}});
  for(const [path,body] of [[`/users/${id}/status`,{isActive:'no'}],['/doctors/bad/verification',{status:'approved'}],[`/specialties/${id}`,{}]])assert.equal((await router.request(path,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},{})).status,400);
  assert.equal(reads,0);
  const response=await router.request(`/users/${id}/status`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({isActive:false})},{});assert.equal(response.status,200);assert.equal(JSON.stringify(await response.json()).includes('privateField'),false);
});
test('specialty suspension prevents new booking validation',async()=>{
  const db={collection:name=>({findOne:async()=>name==='specialties'?null:{_id:id,userId:adminId,specialtyId:id}})};
  await assert.rejects(validSlot(db,id,{appointmentDate:'2099-01-01',startTime:'09:00'}),e=>e.status===409&&/inactive/.test(e.message));
});
