import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { api } from '../lib/api';
const AuthContext = createContext(null);
const storageKey = 'careslot.token';
function readToken() { try { return localStorage.getItem(storageKey); } catch { return null; } }
export function AuthProvider({ children }) {
  const [token, setToken] = useState(readToken);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const generation = useRef(0);
  const saveToken = useCallback((value) => {
    generation.current++;
    try { value ? localStorage.setItem(storageKey, value) : localStorage.removeItem(storageKey); } catch { /* Memory-only when storage is unavailable. */ }
    setToken(value);
  }, []);
  const logout = useCallback(() => { saveToken(null); setUser(null); setSessionError(''); setLoading(false); }, [saveToken]);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    if (!token) { setUser(null); setLoading(false); return; }
    setLoading(true); setSessionError('');
    try {
      const data = await api('/auth/me', { token });
      if (generation.current === current) setUser(data.user);
    } catch (error) {
      if (generation.current !== current) return;
      if (error.status === 401) logout();
      else { setUser(null); setSessionError(error.message); }
    } finally { if (generation.current === current) setLoading(false); }
  }, [token, logout]);
  useEffect(() => { refresh(); return () => { generation.current++; }; }, [refresh]);
  useEffect(() => {
    const sync = (event) => { if (event.key === storageKey || event.key === null) { generation.current++; setUser(null); setSessionError(''); const next = event.key === null ? null : event.newValue; setLoading(!!next); setToken(next); } };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  async function authenticate(mode, fields) {
    const current = ++generation.current;
    const data = await api(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(fields) });
    if (generation.current !== current) throw new Error('Your session changed. Please sign in again.');
    saveToken(data.token); setUser(data.user); setSessionError('');
    return data.user;
  }
  async function updateProfile(fields) {
    const current = generation.current;
    const data = await api('/profile', { token, method: 'PUT', body: JSON.stringify(fields) });
    if (generation.current !== current) throw new Error('Your session changed. Please sign in again.');
    setUser(data.user);
    return data.user;
  }
  return <AuthContext.Provider value={{ user, token, loading, sessionError, authenticate, logout, refresh, updateProfile }}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
