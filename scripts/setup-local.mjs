import { createLocalConfig } from './local-config.mjs';
const created = createLocalConfig(new URL('../', import.meta.url));
console.log(created ? 'Created ignored worker/.dev.vars with a random JWT secret.' : 'worker/.dev.vars already exists; nothing overwritten.');
console.log('Next: edit worker/.dev.vars privately and replace MONGODB_URI with your real Atlas connection string. Do not share or commit secrets. Then run npm run dev and check /api/health.');
