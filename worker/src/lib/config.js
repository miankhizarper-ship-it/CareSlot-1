// Explicit, exact origins only. CORS is a browser policy, not authentication.
export function allowedOrigins(env = {}) {
  const configured = env.ALLOWED_ORIGINS ?? (env.ENVIRONMENT === 'production' ? '' : 'http://localhost:5173,http://127.0.0.1:5173');
  return configured.split(',').map(value => value.trim()).filter(value => {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && url.origin === value && !url.username && !url.password;
    } catch { return false; }
  });
}
