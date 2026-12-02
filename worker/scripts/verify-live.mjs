// Opt-in REAL database verification. Run ONLY against an isolated test database.
// Requires a running Worker using the same database as this script.
import assert from 'node:assert/strict';
import { MongoClient, ObjectId } from 'mongodb';
import { ensureIndexes } from '../src/db/mongo.js';
import { indexDefinitions } from '../src/db/schema.js';
if(process.env.LIVE_DB_TESTS!=='1'){
  console.error('REFUSED: set LIVE_DB_TESTS=1 and use an isolated test database. This test uses disposable Clerk users and creates profiles/schedules/appointments and initializes indexes.');process.exit(2);
}
for (const key of ['CLERK_TEST_DOCTOR_TOKEN', 'CLERK_TEST_PATIENT_TOKEN']) {
  if (!process.env[key]) { console.error(`REFUSED: supply ${key} privately from a real disposable Clerk session.`); process.exit(2); }
}
const base=(process.env.TEST_API_URL||'http://127.0.0.1:8787').replace(/\/$/,'');
async function call(path,{token,body,...options}={}){
  const response=await fetch(base+path,{...options,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});
  return {status:response.status,body:await response.json()};
}
let health;
try { health=await call('/api/health'); }
catch { console.error('BLOCKED: Worker unavailable or timed out. Start Wrangler and check TEST_API_URL. No test accounts created.'); process.exit(2); }
if(health.status!==200){console.error(`BLOCKED: Worker database health HTTP ${health.status}. No test accounts created.`);process.exit(2);}
const client=new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:7000});
const userIds=[];let profileId;
try{
  await client.connect();const db=client.db(process.env.MONGODB_DB_NAME||'careslot');await ensureIndexes(db);
  for(const [name,keys,options] of indexDefinitions){
    const indexes=await db.collection(name).listIndexes().toArray();
    const index=indexes.find(item=>item.name===options.name);assert.ok(index,`Missing ${options.name}`);
    assert.deepEqual(index.key,keys);assert.equal(index.unique,options.unique);
    if(options.partialFilterExpression)assert.deepEqual(index.partialFilterExpression,options.partialFilterExpression);
    if(options.collation)assert.equal(index.collation.strength,options.collation.strength);
  }
  const [appointmentInfo]=await db.listCollections({name:'appointments'}).toArray();
  assert.equal(appointmentInfo.options.validationAction,'error');
  assert.ok(appointmentInfo.options.validator.$jsonSchema.required.includes('status'));
  console.log('PASS real index keys/unique flags/partial filter/collation and appointment validation configuration');
  const auth = {};
  for (const role of ['doctor', 'patient']) {
    const token = process.env[`CLERK_TEST_${role.toUpperCase()}_TOKEN`];
    const result = await call('/api/session', { token });
    assert.equal(result.status, 200); assert.equal(result.body.data.user.role, role);
    auth[role] = { token, user: result.body.data.user };
    const stored = await db.collection('users').findOne({ _id: new ObjectId(result.body.data.user.id) });
    assert.ok(stored?.clerkUserId);
    if (role === 'doctor') assert.equal(await db.collection('doctor_profiles').countDocuments({ userId: stored._id }), 0, 'Use a disposable doctor with NO existing profile');
    assert.equal(await db.collection('appointments').countDocuments({ patientId: stored._id }), 0, 'Use a disposable patient with NO existing appointments');
    userIds.push(stored._id);
  }
  const doctor=auth.doctor,patient=auth.patient;
  const specialties=await call('/api/specialties');assert.equal(specialties.status,200);assert.ok(specialties.body.data.specialties.length);
  let result=await call('/api/doctors/me',{token:doctor.token,method:'PUT',body:{specialtyId:specialties.body.data.specialties[0].id,clinicName:'Disposable Test Clinic',city:'Test City',bio:'Disposable verification only',experienceYears:1,consultationFee:100}});assert.equal(result.status,200);
  profileId=(await db.collection('doctor_profiles').findOne({userId:userIds[0]}))._id;
  const days=Array.from({length:7},(_,dayOfWeek)=>({dayOfWeek,enabled:true,startTime:'09:00',endTime:'10:00',slotDurationMins:20}));
  result=await call('/api/doctors/me/schedule',{token:doctor.token,method:'PUT',body:{days}});assert.equal(result.status,200);
  await db.collection('doctor_profiles').updateOne({_id:profileId},{$set:{verificationStatus:'approved'}});
  const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
  const fields={doctorId:profileId.toString(),appointmentDate:date,startTime:'09:00',reason:'Disposable verification'};
  const race=await Promise.all([1,2].map(()=>call('/api/appointments',{token:patient.token,method:'POST',body:fields})));
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);console.log('PASS same-slot parallel requests: exactly one 201 and one 409');
  const booked=race.find(r=>r.status===201).body.data.appointment;
  result=await call('/api/appointments',{token:patient.token,method:'POST',body:{...fields,startTime:'09:20'}});assert.equal(result.status,201);
  const second=result.body.data.appointment;
  result=await call(`/api/appointments/${booked.id}/reschedule`,{token:patient.token,method:'PATCH',body:{appointmentDate:date,startTime:'09:20'}});assert.equal(result.status,409);
  const my=await call('/api/appointments/my',{token:patient.token});assert.equal(my.status,200);assert.equal(my.body.data.appointments.find(a=>a.id===booked.id).startTime,'09:00');console.log('PASS failed reschedule preserves original slot');
  result=await call(`/api/appointments/${second.id}/cancel`,{token:patient.token,method:'PATCH'});assert.equal(result.status,200);
  result=await call('/api/appointments',{token:patient.token,method:'POST',body:{...fields,startTime:'09:20'}});assert.equal(result.status,201);console.log('PASS cancellation releases slot for rebooking');
  await db.collection('users').updateOne({_id:userIds[1]},{$set:{isActive:false}});
  assert.equal((await call('/api/session',{token:patient.token})).status,403);
  await db.collection('users').updateOne({_id:userIds[1]},{$set:{isActive:true}});
  console.log('PASS database suspension blocks an existing Clerk session');
  console.log('PASS live booking verification. Browser, doctor/review/admin checklists remain separate.');
} catch(error){console.error('FAIL live verification:',error.name,'(details withheld; check the failing assertion locally without sharing credentials)');process.exitCode=1;}
finally{
  try{
    const db=client.db(process.env.MONGODB_DB_NAME||'careslot');
    if(userIds.length){
      const profiles=await db.collection('doctor_profiles').find({userId:{$in:userIds}}).toArray();
      const ids=profiles.map(p=>p._id);if(profileId&&!ids.some(id=>id.equals(profileId)))ids.push(profileId);
      await db.collection('reviews').deleteMany({$or:[{doctorId:{$in:ids}},{patientId:{$in:userIds}}]});
      await db.collection('appointments').deleteMany({$or:[{doctorId:{$in:ids}},{patientId:{$in:userIds}}]});
      await db.collection('doctor_schedules').deleteMany({doctorId:{$in:ids}});
      await db.collection('doctor_profiles').deleteMany({userId:{$in:userIds}});
      await db.collection('users').updateMany({_id:{$in:userIds}},{$set:{isActive:true}});
      console.log('Cleanup completed for disposable domain records; Clerk-linked test users retained and reactivated. Initialized schema/indexes/default specialties remain.');
    }
  }catch{console.error('CLEANUP FAILED: inspect the isolated test database for Disposable Verification User records.');process.exitCode=1;}
  await client.close();
}
