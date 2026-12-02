import test from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import app from '../src/index.js';
import { requireRole } from '../src/middleware/auth.js';
import { generateSlots, scheduleSchema, emptyWeek, dateSchema, profileSchema, clinicNow } from '../src/lib/slots.js';
import { indexDefinitions, occupyingStatuses, appointmentStatuses, ensureAppointmentSchema, seedSpecialties } from '../src/db/schema.js';
import { ensureIndexes } from '../src/db/mongo.js';
const day = { dayOfWeek: 1, enabled: true, startTime: '09:00', endTime: '10:10', slotDurationMins: 20 };
const now = new Date('2030-01-01T00:00:00Z');
test('slots include only whole intervals and mark cancelled/occupied appointments correctly', () => {
  const slots = generateSlots(day, '2030-01-07', [{ startTime: '09:20', status: 'confirmed' }, { startTime: '09:40', status: 'cancelled' }], now);
  assert.deepEqual(slots.map(s => s.startTime), ['09:00','09:20','09:40']);
  assert.deepEqual(slots.map(s => s.available), [true,false,true]);
  assert.equal(slots[1].reason, 'booked');
  for (const status of occupyingStatuses) assert.equal(generateSlots(day, '2030-01-07', [{ startTime: '09:00', status }], now)[0].available, false);
});
test('overlapping appointments block changed slot intervals', () => {
  const slots = generateSlots(day, '2030-01-07', [{ startTime: '09:15', endTime: '09:45', status: 'completed' }], now);
  assert.deepEqual(slots.map(s => s.available), [false,false,false]);
});
test('disabled/missing schedules and timezone-aware past slots', () => {
  assert.deepEqual(generateSlots(null, '2030-01-07'), []);
  assert.deepEqual(generateSlots({ ...day, enabled: false }, '2030-01-07'), []);
  assert.equal(clinicNow(new Date('2030-01-06T20:00:00Z')).date, '2030-01-07');
  assert.deepEqual(generateSlots(day, '2030-01-07', [], new Date('2030-01-07T04:20:00Z')).map(s => s.reason), ['past','past',null]);
  assert.ok(generateSlots(day, '2020-01-01', [], now).every(s => s.reason === 'past'));
});
test('strict calendar date validation including leap years', () => {
  for (const date of ['2030-02-29','2030-04-31','2030-13-01','2030-1-01','not-a-date']) assert.equal(dateSchema.safeParse(date).success, false);
  assert.equal(dateSchema.safeParse('2032-02-29').success, true);
});
test('seven unique days, valid ranges, durations and profile fields enforced', () => {
  assert.equal(scheduleSchema.safeParse({ days: emptyWeek() }).success, true);
  for (const patch of [{endTime:'08:00'}, {endTime:'09:10'}, {startTime:'25:00'}, {slotDurationMins:10}, {dayOfWeek:7}]) {
    const days=emptyWeek(); days[1]={...day,...patch}; assert.equal(scheduleSchema.safeParse({days}).success,false);
  }
  const days=emptyWeek(); days[1]=days[0]; assert.equal(scheduleSchema.safeParse({days}).success,false);
  assert.equal(scheduleSchema.safeParse({days:emptyWeek().slice(1)}).success,false);
  assert.equal(profileSchema.safeParse({specialtyId:'bad',verificationStatus:'approved'}).success,false);
});
test('all canonical non-cancelled statuses occupy partial unique index; compound keys correct', () => {
  const appointment=indexDefinitions.find(([name])=>name==='appointments');
  assert.deepEqual(appointment[1],{doctorId:1,appointmentDate:1,startTime:1});
  assert.equal(appointment[2].unique,true);
  assert.deepEqual(appointment[2].partialFilterExpression.status.$in,appointmentStatuses.filter(s=>s!=='cancelled'));
  assert.equal(indexDefinitions.length,8);
  assert.deepEqual(indexDefinitions.find(([name])=>name==='doctor_schedules')[1],{doctorId:1,dayOfWeek:1});
});
test('appointment schema creates or updates validator and does not swallow errors', async () => {
  let command;
  await ensureAppointmentSchema({createCollection:async()=>{throw {code:48};},command:async value=>{command=value;}});
  assert.equal(command.collMod,'appointments');assert.equal(command.validationAction,'error');
  assert.ok(command.validator.$jsonSchema.required.includes('status'));
  await assert.rejects(ensureAppointmentSchema({createCollection:async()=>{throw new Error('denied');}}));
});
test('specialty seed is empty-only and race-safe with setOnInsert', async () => {
  let writes=0;
  const db={collection:()=>({countDocuments:async()=>0,updateOne:async(filter,update,options)=>{writes++;assert.equal(options.upsert,true);assert.equal(update.$setOnInsert.isActive,true);if(writes===2)throw {code:11000};}})};
  await seedSpecialties(db);assert.equal(writes,4);
  await seedSpecialties({collection:()=>({countDocuments:async()=>1})});
});
test('index initialization retries after failure and concurrent calls share initialization', async () => {
  let creates=0;let fail=true;
  const db={createCollection:async()=>{creates++;if(fail)throw Error('unavailable');},collection:()=>({createIndex:async()=>{},countDocuments:async()=>1})};
  await assert.rejects(ensureIndexes(db));fail=false;
  await Promise.all([ensureIndexes(db),ensureIndexes(db)]);assert.equal(creates,2);
});
test('phase2 protected endpoints reject unauthenticated requests; slot input validated without db', async () => {
  for(const [path,method] of [['/api/doctors/me','GET'],['/api/doctors/me','PUT'],['/api/doctors/me/schedule','GET'],['/api/doctors/me/schedule','PUT'],['/api/specialties','POST']]) {
    const response=await app.request(path,{method},{});assert.equal(response.status,401,`${method} ${path}`);
  }
  for(const path of ['/api/doctors/invalid/slots?date=2030-01-01','/api/doctors/507f1f77bcf86cd799439011/slots?date=2030-02-30']) {
    assert.equal((await app.request(path,{},{})).status,400);
  }
});
test('role middleware forbids patients and permits intended role', async () => {
  for (const role of ['patient','doctor','admin']) {
    const router=new Hono();router.use('*',async(c,next)=>{c.set('user',{role});await next();});
    router.get('/',requireRole('doctor'),c=>c.json({success:true}));
    assert.equal((await router.request('/')).status,role==='doctor'?200:403);
  }
});
test('CORS allows PUT for schedule/profile', async () => {
  const response=await app.request('/api/doctors/me/schedule',{method:'OPTIONS',headers:{Origin:'http://localhost:5173','Access-Control-Request-Method':'PUT'}},{});
  assert.equal(response.status,204);assert.match(response.headers.get('Access-Control-Allow-Methods'),/PUT/);
});

test('persisted schedule metadata does not break slot generation; write schemas stay strict', () => {
  const stored = { ...day, _id: 'mongo-id', doctorId: 'doctor-id', updatedAt: new Date() };
  assert.deepEqual(generateSlots(stored, '2030-01-07', [], now), generateSlots(day, '2030-01-07', [], now));
  assert.equal(scheduleSchema.safeParse({ days: emptyWeek().map(item => ({ ...item, _id: 'forbidden' })) }).success, false);
  assert.throws(() => generateSlots({ ...stored, slotDurationMins: 0 }, '2030-01-07', [], now));
});
