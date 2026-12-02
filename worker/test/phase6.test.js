import test from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { ObjectId } from 'mongodb';
import app from '../src/index.js';
import { createRequireAuth, requireRole } from '../src/middleware/auth.js';
import { allowedOrigins } from '../src/lib/config.js';
import { createAdminRoutes } from '../src/routes/admin.js';
import { profileSchema, scheduleSchema, dateSchema } from '../src/lib/slots.js';
import { bookingSchema, rescheduleSchema } from '../src/lib/appointments.js';
import { notesSchema, reviewSchema } from '../src/lib/visits.js';
const env={};
const id=new ObjectId();
const account={_id:id,name:'Test',email:'test@example.invalid',role:'patient',isActive:true};
test('CORS origins are exact, reject wildcards/paths/credentials/null; production defaults closed',()=>{
  assert.deepEqual(allowedOrigins({ENVIRONMENT:'production'}),[]);
  assert.deepEqual(allowedOrigins({ALLOWED_ORIGINS:''}),[]);
  assert.deepEqual(allowedOrigins({ALLOWED_ORIGINS:' https://care.example,https://admin.example ,*,null,https://care.example/path,https://care.example/,https://user:pass@care.example'}),['https://care.example','https://admin.example']);
  assert.ok(allowedOrigins({}).includes('http://localhost:5173'));
});
test('production CORS allows configured frontend only and permits all used methods/headers',async()=>{
  for(const origin of ['https://care.example','https://care.example.evil.test','http://localhost:5173']){
    const response=await app.request('/api/admin/users',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'PATCH','Access-Control-Request-Headers':'Authorization, Content-Type'}},{...env,ENVIRONMENT:'production',ALLOWED_ORIGINS:'https://care.example'});
    assert.equal(response.status,204);assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin==='https://care.example'?origin:null);assert.match(response.headers.get('Access-Control-Allow-Methods'),/PATCH/);assert.match(response.headers.get('Access-Control-Allow-Headers'),/Authorization/);
  }
});
test('invalid ids and impossible public dates return 400, unknown APIs JSON 404',async()=>{
  for(const path of ['/api/doctors/bad','/api/doctors/null/slots?date=2030-01-01',`/api/doctors/${id}/slots?date=2030-02-30`,'/api/doctors?maxFee=Infinity','/api/doctors?maxFee=','/api/doctors?page=-1'])assert.equal((await app.request(path,{},env)).status,400,path);
  const response=await app.request('/api/does-not-exist',{},env);assert.equal(response.status,404);assert.equal((await response.json()).success,false);
});
test('malformed/invalid admin mutations are 400 before database access, including null body',async()=>{
  let reads=0;const router=createAdminRoutes({authenticate:async(c,next)=>{c.set('user',{...account,role:'admin'});await next();},database:async()=>{reads++;throw Error('not expected');}});
  for(const [path,body] of [[`/users/${id}/status`,'{broken'],[`/users/${id}/status`,'null'],['/doctors/invalid/verification','{}'],[`/specialties/${id}`,'[]']])assert.equal((await router.request(path,{method:'PATCH',body,headers:{'Content-Type':'application/json'}},env)).status,400);
  assert.equal(reads,0);
});
test('all clinical/booking schema boundaries reject null, arrays and spoofed extra fields',()=>{
  for(const schema of [profileSchema,scheduleSchema,bookingSchema,rescheduleSchema,notesSchema,reviewSchema])for(const value of [null,[],0,'text'])assert.equal(schema.safeParse(value).success,false);
  assert.equal(reviewSchema.safeParse({rating:5,doctorNotes:'injected'}).success,false);
  assert.equal(notesSchema.safeParse({doctorNotes:'safe',patientId:id.toString()}).success,false);
  assert.equal(dateSchema.safeParse('2030-04-31').success,false);
});
test('body limit and service errors remain safe JSON, no URI or secret in response',async()=>{
  const oversized=await app.request('/api/profile',{method:'POST',body:JSON.stringify({name:'test',city:'x'.repeat(17000)})},env);assert.equal(oversized.status,413);assert.equal((await oversized.json()).success,false);
  const response=await app.request('/api/health',{},env);assert.equal(response.status,503);const text=await response.text();assert.equal(text.includes('mongodb+srv'),false);
  assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');
});
