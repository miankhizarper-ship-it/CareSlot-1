// Keep frontend and API lifecycle together; never silently run without the API.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
if (!existsSync(new URL('../worker/.dev.vars', import.meta.url))) {
  console.warn('CareSlot: worker/.dev.vars is missing. Copy worker/.dev.vars.example and configure MongoDB/JWT privately. Auth will be unavailable until configured.');
}
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
}
for (const workspace of ['worker', 'client']) {
  const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'dev', '-w', workspace], { stdio: 'inherit', shell: process.platform === 'win32' });
  children.push(child);
  child.on('error', () => { console.error(`CareSlot: failed to start ${workspace}.`); stop(1); });
  child.on('exit', (code) => { if (!stopping) stop(code || 1); });
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
