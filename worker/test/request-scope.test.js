import test from 'node:test';
import assert from 'node:assert/strict';
import { createMongoRequestScope } from '../src/db/request-scope.js';
const env = { MONGODB_URI: 'mongodb://example.invalid', MONGODB_DB_NAME: 'test' };
function fixture(fail = false) {
  const clients = [];
  class Client {
    constructor(uri, options) { this.uri = uri; this.options = options; this.closed = false; this.connects = 0; clients.push(this); }
    async connect() { this.connects++; if (fail) throw new Error('offline'); return this; }
    db(name) { return { name, client: this }; }
    async close() { this.closed = true; }
  }
  return { scope: createMongoRequestScope(Client), clients };
}
test('same request shares one connection and DB handle, then closes it before completion', async () => {
  const { scope, clients } = fixture();
  await scope.run(async () => {
    const [a,b] = await Promise.all([scope.database(env), scope.database(env)]);
    assert.equal(a,b); assert.equal(clients.length,1); assert.equal(clients[0].closed,false);
    assert.equal(clients[0].options.serverMonitoringMode,'poll');
  });
  assert.equal(clients[0].connects,1); assert.equal(clients[0].closed,true);
});
test('sequential and concurrent requests never reuse a client or connection promise', async () => {
  const { scope, clients } = fixture();
  const get = () => scope.run(async () => (await scope.database(env)).client);
  const first = await get(); const second = await get(); assert.notEqual(first,second);
  const [a,b] = await Promise.all([get(),get()]); assert.notEqual(a,b);
  assert.equal(clients.length,4); assert.ok(clients.every(client=>client.closed));
});
test('failed connection or failed handler still closes request-owned resources; next request retries', async () => {
  const failed = fixture(true);
  for (let i=0;i<2;i++) await assert.rejects(failed.scope.run(()=>failed.scope.database(env)),/offline/);
  assert.equal(failed.clients.length,2); assert.ok(failed.clients.every(client=>client.closed));
  const { scope, clients } = fixture();
  await assert.rejects(scope.run(async()=>{ await scope.database(env); throw Error('handler failure'); }),/handler failure/);
  assert.equal(clients[0].closed,true);
});
test('database access outside request scope fails safely, missing config creates no connection', async () => {
  const { scope, clients } = fixture();
  await assert.rejects(scope.database(env),/request scope/);
  await assert.rejects(scope.run(()=>scope.database({})),/configuration missing/);
  assert.equal(clients.length,0);
});
