export function configureApiProxy(proxy) {
  proxy.on('error', (_error, _request, response) => {
    if (!response || response.headersSent || response.writableEnded || typeof response.writeHead !== 'function') return;
    response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ success: false, error: 'CareSlot API is unavailable. Start the project with npm run dev, or start the Worker with npm run dev:worker.' }));
  });
}
