import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { Hono } from 'hono';
import app from '../src/index.js';
import { requireRole } from '../src/middleware/auth.js';
import { discoverySchema, publicDoctorPipeline, literalRegex } from '../src/lib/discovery.js';
import { bookingSchema, rescheduleSchema, bookAppointment, rescheduleAppointment, cancelAppointment, validSlot, mapAppointmentError, conflictMessage, safeAppointment } from '../src/lib/appointments.js';
const patientId=new ObjectId(); const doctorId=new ObjectId(); const id=new ObjectId();
const input={doctorId:doctorId.toString(),appointmentDate:'2099-01-05',startTime:'09:00',reason:' Check up '};
// Service contract doubles inspect MongoDB operations only. No application uses them.
function fixture({occupied=[],record,approved=true,enabled=true,insertError,updated=true}={}) {
  const calls=[];let ended=false;const session={withTransaction:async fn=>fn(),endSession:async()=>{ended=true;}};
  const existing=record || {_id:id,patientId,doctorId,status:'confirmed',appointmentDate:'2099-01-04',startTime:'09:00',reason:'Check up'};
  const db={client:{startSession:()=>session},collection:name=>({
    findOne:async(query,options)=>{calls.push(['findOne',name,query,options]);if(name==='doctor_profiles')return approved?{_id:doctorId,userId:new ObjectId()}:null;if(name==='users')return {role:'doctor'};if(name==='doctor_schedules')return {dayOfWeek:1,enabled,startTime:'09:00',endTime:'10:00',slotDurationMins:20};return record===null?null:existing;},
    find:(query,options)=>{calls.push(['find',name,query,options]);return {toArray:async()=>occupied};},
    updateOne:async(query,update,options)=>{calls.push(['updateOne',name,query,update,options]);return {matchedCount:1};},
    insertOne:async(record,options)=>{calls.push(['insertOne',name,record,options]);if(insertError)throw insertError;return {insertedId:id};},
    findOneAndUpdate:async(query,update,options)=>{calls.push(['findOneAndUpdate',name,query,update,options]);return updated?{...existing,...update.$set}:null;},
  })};
  return {db,calls,session,ended:()=>ended};
}
test('discovery validates fee/date/pagination and treats regex metacharacters literally',()=>{
  assert.equal(literalRegex('Peshawar (City).*'),'Peshawar \\(City\\)\\.\\*');
  for(const query of [{maxFee:'NaN'},{maxFee:'-1'},{maxFee:''},{date:'2030-02-30'},{page:'0'}])assert.equal(discoverySchema.safeParse(query).success,false);
  assert.equal(discoverySchema.parse({maxFee:'0'}).maxFee,0);
  const pipeline=publicDoctorPipeline({city:'City.*',maxFee:2500,q:'Dr.*',specialty:'dentist'});
  assert.deepEqual(pipeline[0].$match,{verificationStatus:'approved',city:{$regex:'^City\\.\\*$',$options:'i'},consultationFee:{$lte:2500}});
  assert.ok(pipeline.some(stage=>stage.$match?.['account.role']==='doctor'));
  const projection=pipeline.at(-1).$project;
  assert.equal(projection.name,'$account.name');assert.equal('privateField' in projection,false);assert.equal('email' in projection,false);assert.equal('account' in projection,false);
});
test('specialty discovery supports id and slug/name; q searches all public fields',()=>{
  const pipeline=publicDoctorPipeline({specialty:doctorId.toString(),q:'heart'});
  const matches=pipeline.filter(p=>p.$match?.$or).map(p=>p.$match.$or);
  assert.equal(matches[0].length,3);assert.equal(matches[1].length,4);
});
test('booking validates calendar/time/doctor/reason and disallows client-controlled fields',()=>{
  assert.equal(bookingSchema.parse(input).reason,'Check up');
  for(const patch of [{doctorId:'bad'},{appointmentDate:'2099-02-30'},{startTime:'9:00'},{startTime:'24:00'},{reason:' '},{reason:'a'.repeat(1001)},{patientId:patientId.toString()},{status:'completed'},{endTime:'11:00'}])assert.equal(bookingSchema.safeParse({...input,...patch}).success,false);
  assert.equal(rescheduleSchema.safeParse({appointmentDate:input.appointmentDate,startTime:'09:20'}).success,true);
  assert.equal(rescheduleSchema.safeParse(input).success,false);
});
test('booking uses confirmed record, computed end and shared transaction lock',async()=>{
  const f=fixture();const record=await bookAppointment(f.db,patientId,bookingSchema.parse(input));
  assert.equal(record.status,'confirmed');assert.equal(record.endTime,'09:20');assert.equal(record.patientId,patientId);
  assert.equal(f.calls[0][0],'updateOne');assert.equal(f.calls[0][1],'doctor_profiles');
  assert.equal(f.calls.find(c=>c[0]==='insertOne')[3].session,f.session);assert.equal(f.ended(),true);
  const safe=safeAppointment(record);assert.equal(safe.id,id.toString());assert.equal('patientId' in safe,false);
});
test('duplicate-key errors map to exact 409 and sessions are closed',async()=>{
  const f=fixture({insertError:{code:11000}});
  await assert.rejects(bookAppointment(f.db,patientId,input),error=>{
    assert.deepEqual(mapAppointmentError(error),{status:409,error:conflictMessage});return true;
  });assert.equal(f.ended(),true);
  assert.throws(()=>mapAppointmentError(new Error('network')));
});
test('booking rejects unapproved doctors, disabled days, off-grid and past slots',async()=>{
  for(const [options,fields,status] of [[{approved:false},input,404],[{enabled:false},input,400],[{}, {...input,startTime:'09:10'},400],[{}, {...input,appointmentDate:'2020-01-01'},400]]){
    const f=fixture(options);await assert.rejects(bookAppointment(f.db,patientId,fields),e=>e.status===status);assert.equal(f.calls.some(c=>c[0]==='insertOne'),false);
  }
});
test('occupied and overlapping appointments reject booking before insert; cancelled does not',async()=>{
  for(const occupied of [[{startTime:'09:00',endTime:'09:20',status:'confirmed'}],[{startTime:'08:50',endTime:'09:10',status:'completed'}]]){
    const f=fixture({occupied});await assert.rejects(bookAppointment(f.db,patientId,input),e=>e.status===409);
  }
  const f=fixture({occupied:[{startTime:'09:00',endTime:'09:20',status:'cancelled'}]});
  assert.equal((await bookAppointment(f.db,patientId,input)).status,'confirmed');
});
test('reschedule scopes ownership and updates same record atomically while excluding itself',async()=>{
  const f=fixture();const record=await rescheduleAppointment(f.db,patientId,id,{appointmentDate:input.appointmentDate,startTime:'09:20'});
  assert.equal(record._id,id);assert.equal(record.endTime,'09:40');
  const update=f.calls.find(c=>c[0]==='findOneAndUpdate');assert.equal(update[2].patientId,patientId);assert.equal(update[2].status,'confirmed');assert.equal(update[4].session,f.session);
  const query=f.calls.find(c=>c[0]==='find')[2];assert.equal(query._id.$ne,id);
  assert.equal(f.calls.some(c=>c[0]==='insertOne'),false);
});
test('reschedule collision leaves old record untouched; rejects missing/non-confirmed ownership',async()=>{
  const f=fixture({occupied:[{startTime:'09:20',status:'confirmed'}]});
  await assert.rejects(rescheduleAppointment(f.db,patientId,id,{appointmentDate:input.appointmentDate,startTime:'09:20'}),e=>e.status===409);
  assert.equal(f.calls.some(c=>c[0]==='findOneAndUpdate'),false);
  for(const [options,status] of [[{record:null},404],[{record:{_id:id,doctorId,status:'cancelled'}},409]]){
    await assert.rejects(rescheduleAppointment(fixture(options).db,patientId,id,input),e=>e.status===status);
  }
});
test('cancel is atomic, ownership-scoped and confirmed-only',async()=>{
  const f=fixture();const record=await cancelAppointment(f.db,patientId,id);
  assert.equal(record.status,'cancelled');const query=f.calls[0][2];assert.deepEqual(query,{_id:id,patientId,status:'confirmed'});
  await assert.rejects(cancelAppointment(fixture({updated:false,record:null}).db,patientId,id),e=>e.status===404);
  await assert.rejects(cancelAppointment(fixture({updated:false}).db,patientId,id),e=>e.status===409);
});
test('validSlot excludes current appointment and rejects actual elapsed slots',async()=>{
  const f=fixture();await assert.rejects(validSlot(f.db,doctorId,{...input,appointmentDate:'2099-01-05'},f.session,id,new Date('2099-01-05T05:00:00Z')),e=>e.status===400);
});
test('phase3 route contracts reject unauthenticated appointment access and invalid discovery inputs',async()=>{
  for(const [method,path] of [['GET','/api/appointments/my'],['POST','/api/appointments'],['PATCH',`/api/appointments/${id}/cancel`],['PATCH',`/api/appointments/${id}/reschedule`]])assert.equal((await app.request(path,{method},{})).status,401);
  for(const path of ['/api/doctors?maxFee=bad','/api/doctors?date=2030-02-30','/api/doctors?maxFee=-1','/api/doctors/bad'])assert.equal((await app.request(path,{},{})).status,400,path);
});
test('patient role middleware denies doctors/admins, CORS permits PATCH',async()=>{
  for(const role of ['doctor','admin','patient']){
    const router=new Hono();router.use('*',async(c,next)=>{c.set('user',{role});await next();});router.get('/',requireRole('patient'),c=>c.json({success:true}));
    assert.equal((await router.request('/')).status,role==='patient'?200:403);
  }
  const response=await app.request('/api/appointments/123/cancel',{method:'OPTIONS',headers:{Origin:'http://localhost:5173','Access-Control-Request-Method':'PATCH'}},{});
  assert.equal(response.status,204);assert.match(response.headers.get('Access-Control-Allow-Methods'),/PATCH/);
});
