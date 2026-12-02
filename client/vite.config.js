import { configureApiProxy } from './proxy.js';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, host: '0.0.0.0', allowedHosts: ['.e2b.app'], proxy: { '/api': { target: 'http://127.0.0.1:8787', configure: configureApiProxy } } },
});
