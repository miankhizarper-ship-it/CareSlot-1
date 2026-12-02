import { Link, Navigate } from 'react-router-dom';
import { SignIn, SignUp, useAuth as useClerkAuth } from '@clerk/clerk-react';
import { HeartPulse, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
export function Brand({ light = false }) {
  return <Link to="/" aria-label="CareSlot home" className={`brand ${light ? 'brand-light' : ''}`}><span className="brand-icon"><HeartPulse size={23} strokeWidth={2}/></span>CareSlot<span className="brand-dot">.</span></Link>;
}
export default function AuthPage({ register = false }) {
  const { user, loading, sessionError, refresh, logout } = useAuth();
  const { isLoaded, isSignedIn } = useClerkAuth();
  if (user && !loading) return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace/>;
  return <main className="min-h-screen bg-[#f8faf8] px-4 py-10"><div className="mx-auto flex max-w-md flex-col items-center gap-6"><Brand/>
    <div className="text-center"><h1 className="text-2xl font-semibold tracking-tight text-[#15573F]">{register ? 'A healthier connection.' : 'Welcome back.'}</h1><p className="mt-2 text-sm text-stone-500">Secure access to your CareSlot workspace.</p></div>
    {!isLoaded || (isSignedIn && loading) ? <p role="status" className="text-sm text-stone-500">Connecting your account…</p> : isSignedIn ? <section className="profile-card space-y-4"><p role="alert">{sessionError || 'Unable to load your CareSlot account.'}</p><button className="primary" onClick={refresh}>Try again</button><button className="ml-4 text-sm underline" onClick={logout}>Sign out</button></section> : register ? <SignUp routing="path" path="/register" signInUrl="/login"/> : <SignIn routing="path" path="/login" signUpUrl="/register"/>}
    <p className="flex items-center gap-2 text-xs text-stone-500"><ShieldCheck size={16}/>Your information is private. Your care is personal.</p>
  </div></main>;
}
