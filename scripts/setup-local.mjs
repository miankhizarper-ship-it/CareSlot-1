import { createLocalConfig } from './local-config.mjs';
const created = createLocalConfig(new URL('../', import.meta.url));
console.log(created ? 'Created ignored worker/.dev.vars from the Clerk/MongoDB template.' : 'worker/.dev.vars already exists; nothing overwritten.');
console.log('Next: edit worker/.dev.vars privately and configure MongoDB and Clerk values (see docs/DEPLOYMENT.md); also create client/.env.local with your Clerk publishable key. Do not share or commit secrets. Then run npm run dev and check /api/health.');
