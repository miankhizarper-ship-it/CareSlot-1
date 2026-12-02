import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useAuth as useClerkAuth, useClerk } from '@clerk/clerk-react';
import { api } from '../lib/api';
const AuthContext = createContext(null);

// Clerk owns credentials/session lifecycle. This context contains only the
// CareSlot database profile and role; tokens are requested afresh per API call.
export function AuthProvider({ children }) {
  const { isLoaded, isSignedIn, userId, sessionId, getToken } = useClerkAuth();
  const { signOut } = useClerk();
  const [user, setUser] = useState(null);
  const [resolvedSession, setResolvedSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const generation = useRef(0);
  const logout = useCallback(async () => {
    generation.current++; setUser(null); setSessionError('');
    await signOut({ redirectUrl: '/login' });
  }, [signOut]);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    setUser(null); setSessionError('');
    if (!isLoaded) { setLoading(true); return; }
    if (!isSignedIn) { setLoading(false); return; }
    setLoading(true);
    try {
      const data = await api('/session', { getToken });
      if (generation.current === current) { setUser(data.user); setResolvedSession(sessionId); }
    } catch (error) {
      if (generation.current === current) setSessionError(error.status === 401 ? 'Your session has expired. Sign out and sign in again.' : error.message);
    } finally { if (generation.current === current) setLoading(false); }
  }, [isLoaded, isSignedIn, userId, sessionId, getToken]);
  useEffect(() => { refresh(); return () => { generation.current++; }; }, [refresh]);
  async function updateProfile(fields) {
    const current = generation.current;
    const data = await api('/profile', { getToken, method: 'PUT', body: JSON.stringify(fields) });
    if (generation.current !== current) throw new Error('Your session changed. Please sign in again.');
    setUser(data.user);
    return data.user;
  }
  return <AuthContext.Provider value={{ user: isSignedIn && resolvedSession === sessionId ? user : null, getToken, loading: !isLoaded || loading || (isSignedIn && resolvedSession !== sessionId && !sessionError), sessionError, logout, refresh, updateProfile }}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
