import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createLocalConfig } from '../local-config.mjs';
test('setup copies Clerk template and never overwrites existing config', () => {
  const dir=mkdtempSync(join(tmpdir(),'careslot-config-'));
  try {
    mkdirSync(join(dir,'worker'));
    writeFileSync(join(dir,'worker','.dev.vars.example'),'MONGODB_URI=YOUR_CLUSTER\nCLERK_SECRET_KEY=YOUR_CLERK_SECRET\n');
    const root=pathToFileURL(dir+'/');
    assert.equal(createLocalConfig(root),true);
    const original=readFileSync(join(dir,'worker','.dev.vars'),'utf8');
    assert.match(original,/CLERK_SECRET_KEY=YOUR_CLERK_SECRET/);
    assert.match(original,/MONGODB_URI=YOUR_CLUSTER/);
    assert.equal(createLocalConfig(root),false);
    assert.equal(readFileSync(join(dir,'worker','.dev.vars'),'utf8'),original);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
