const configured = import.meta.env?.VITE_API_URL || '/api';
const base = configured.replace(/\/$/, '').replace(/(?:\/api)?$/, '/api');
export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
export async function api(path, { getToken, ...options } = {}) {
  let token;
  if (getToken) {
    try { token = await getToken(); } catch { throw new ApiError('Your session has expired. Please sign in again.', 401); }
    if (!token) throw new ApiError('Authentication required. Please sign in again.', 401);
  }
  let response;
  try {
    response = await fetch(`${base}${path}`, {
      ...options,
      signal: options.signal || AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
    });
  } catch { throw new ApiError('Cannot reach CareSlot. Please check your connection and try again.', 0); }
  let result;
  try { result = await response.json(); }
  catch { throw new ApiError('The service is unavailable. Please try again shortly.', response.status); }
  if (!response.ok || !result.success) throw new ApiError(result.error || 'Something went wrong. Please try again.', response.status);
  return result.data;
}
