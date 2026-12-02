import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { configureApiProxy } from '../proxy.js';
test('unreachable API returns actionable JSON 503, not Vite default 500', () => {
  const proxy = new EventEmitter(); configureApiProxy(proxy);
  let status, headers, text;
  proxy.emit('error', new Error('private connection details'), {}, { writeHead: (code, values) => { status=code; headers=values; }, end: value => { text=value; } });
  assert.equal(status,503); assert.equal(headers['Content-Type'],'application/json'); assert.equal(JSON.parse(text).success,false); assert.match(text,/npm run dev/); assert.ok(!text.includes('private'));
});
test('proxy does not write to ended/started responses or WebSocket sockets', () => {
  const proxy=new EventEmitter();configureApiProxy(proxy);
  for(const response of [undefined,{}, {headersSent:true}, {writableEnded:true}])assert.doesNotThrow(()=>proxy.emit('error',new Error('offline'),{},response));
});
