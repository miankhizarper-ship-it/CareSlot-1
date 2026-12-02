import test from 'node:test';
import assert from 'node:assert/strict';
import { api, ApiError } from '../src/lib/api.js';
test('API uses same-origin proxy, Bearer header and a bounded request signal',async()=>{
  const previous=globalThis.fetch;
  try{globalThis.fetch=async(url,options)=>{assert.equal(url,'/api/auth/me');assert.equal(options.headers.Authorization,'Bearer test-token');assert.ok(options.signal instanceof AbortSignal);return new Response(JSON.stringify({success:true,data:{user:{id:'test'}}}),{status:200});};assert.deepEqual(await api('/auth/me',{token:'test-token'}),{user:{id:'test'}});}
  finally{globalThis.fetch=previous;}
});
test('API preserves 401/409 status for sign-out and collision handling',async()=>{
  const previous=globalThis.fetch;
  try{for(const status of [400,401,403,404,409,503]){globalThis.fetch=async()=>new Response(JSON.stringify({success:false,error:'Safe error'}),{status});await assert.rejects(api('/test'),error=>error instanceof ApiError&&error.status===status&&error.message==='Safe error');}}
  finally{globalThis.fetch=previous;}
});
test('network and non-JSON errors become safe actionable API errors',async()=>{
  const previous=globalThis.fetch;
  try{globalThis.fetch=async()=>{throw Error('private transport detail');};await assert.rejects(api('/test'),error=>error.status===0&&!error.message.includes('private'));
    globalThis.fetch=async()=>new Response('<html>private upstream</html>',{status:502});await assert.rejects(api('/test'),error=>error.status===502&&!error.message.includes('private'));}
  finally{globalThis.fetch=previous;}
});
