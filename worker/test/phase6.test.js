import test from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { ObjectId } from 'mongodb';
import { SignJWT } from 'jose';
import app from '../src/index.js';
import { createRequireAuth, requireRole } from '../src/middleware/auth.js';
import { credentialsValid, hashPassword, verifyPassword, signToken } from '../src/lib/auth.js';
import { allowedOrigins } from '../src/lib/config.js';
import { createAdminRoutes } from '../src/routes/admin.js';
import { profileSchema, scheduleSchema, dateSchema } from '../src/lib/slots.js';
import { bookingSchema, rescheduleSchema } from '../src/lib/appointments.js';
import { notesSchema, reviewSchema } from '../src/lib/visits.js';
const env={JWT_SECRET:'phase-six-test-secret-with-more-than-32-characters'};
const id=new ObjectId();
const account={_id:id,name:'Test',email:'test@example.invalid',role:'patient',isActive:true};
test('suspended account fails login credential check even with correct password; active succeeds',async()=>{
  const passwordHash=await hashPassword('a-secure-password');
  assert.equal(await credentialsValid({...account,passwordHash},'a-secure-password'),true);
  assert.equal(await credentialsValid({...account,passwordHash,isActive:false},'a-secure-password'),false);
  assert.equal(await credentialsValid({...account,passwordHash},'wrong-password'),false);
  assert.equal(await credentialsValid(null,'a-secure-password'),false);
  assert.equal(await credentialsValid({...account,passwordHash,role:'superadmin'},'a-secure-password'),false);
  assert.equal(await verifyPassword('a-secure-password',passwordHash+'$extra'),false);
});
test('existing signed JWT stops working immediately after account suspension/deletion',async()=>{
  let current={...account};let calls=0;
  const authenticate=createRequireAuth({usersFor:async()=>({findOne:async query=>{calls++;assert.equal(query._id.toString(),id.toString());return current;}})});
  const router=new Hono();router.get('/',authenticate,c=>c.json({role:c.get('user').role}));
  const token=await signToken(account,env);const request=()=>router.request('/',{headers:{Authorization:`Bearer ${token}`}},env);
  assert.equal((await request()).status,200);current={...account,isActive:false};assert.equal((await request()).status,401);current=null;assert.equal((await request()).status,401);assert.equal(calls,3);
});
test('current database role wins over token role, rejecting stale admin claims',async()=>{
  const token=await signToken({...account,role:'admin'},env);
  const authenticate=createRequireAuth({usersFor:async()=>({findOne:async()=>account})});
  const router=new Hono();router.get('/',authenticate,requireRole('admin'),c=>c.json({success:true}));
  assert.equal((await router.request('/',{headers:{Authorization:`Bearer ${token}`}},env)).status,403);
});
test('bad JWT subject and expired tokens are 401 before any database access',async()=>{
  let reads=0;const authenticate=createRequireAuth({usersFor:async()=>{reads++;throw Error('not expected');}});
  const router=new Hono();router.get('/',authenticate,c=>c.json({success:true}));
  for(const subject of ['not-an-id','123', 'z'.repeat(24)]){
    const token=await new SignJWT({role:'patient'}).setProtectedHeader({alg:'HS256'}).setSubject(subject).setIssuer('careslot-api').setAudience('careslot').setIssuedAt().setExpirationTime('1h').sign(new TextEncoder().encode(env.JWT_SECRET));
    assert.equal((await router.request('/',{headers:{Authorization:`Bearer ${token}`}},env)).status,401);
  }
  const expired=await new SignJWT({role:'patient'}).setProtectedHeader({alg:'HS256'}).setSubject(id.toString()).setIssuer('careslot-api').setAudience('careslot').setIssuedAt().setExpirationTime(1).sign(new TextEncoder().encode(env.JWT_SECRET));
  assert.equal((await router.request('/',{headers:{Authorization:`Bearer ${expired}`}},env)).status,401);assert.equal(reads,0);
});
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
test('malformed auth JSON, scalar/array/null payloads return clean 400 JSON without DB',async()=>{
  for(const value of ['{broken','null','[]','"text"','123'])for(const path of ['/api/auth/register','/api/auth/login']){
    const response=await app.request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:value},env);assert.equal(response.status,400);const body=await response.json();assert.equal(body.success,false);assert.equal(typeof body.error,'string');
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
  const oversized=await app.request('/api/auth/login',{method:'POST',body:JSON.stringify({email:'test@example.invalid',password:'x'.repeat(17000)})},env);assert.equal(oversized.status,413);assert.equal((await oversized.json()).success,false);
  const response=await app.request('/api/health',{},env);assert.equal(response.status,503);const text=await response.text();assert.equal(text.includes(env.JWT_SECRET),false);assert.equal(text.includes('mongodb+srv'),false);
  assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');
});
