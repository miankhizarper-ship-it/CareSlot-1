// Keep frontend and API lifecycle together; never silently run without the API.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
if (!existsSync(new URL('../worker/.dev.vars', import.meta.url))) {
  console.error('CareSlot: worker/.dev.vars is missing. Run npm run setup:local, edit worker/.dev.vars with your Atlas URI, then run npm run dev again.');
  process.exit(1);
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
  // npm supplies its CLI path on Windows too: run it through Node without a shell.
  const npmCli = process.env.npm_execpath;
  if (!npmCli) { console.error('Start CareSlot using npm run dev.'); stop(1); break; }
  const child = spawn(process.execPath, [npmCli, 'run', 'dev', '-w', workspace], { stdio: 'inherit', shell: false });
  children.push(child);
  child.on('error', () => { console.error(`CareSlot: failed to start ${workspace}.`); stop(1); });
  child.on('exit', (code) => { if (!stopping) stop(code || 1); });
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
