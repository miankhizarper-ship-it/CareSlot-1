import { readFileSync, writeFileSync, existsSync } from 'node:fs';
export function createLocalConfig(root) {
  const target = new URL('worker/.dev.vars', root);
  if (existsSync(target)) return false;
  const template = readFileSync(new URL('worker/.dev.vars.example', root), 'utf8');
  const content = template;
  writeFileSync(target, content, { flag: 'wx', mode: 0o600 });
  return true;
}
