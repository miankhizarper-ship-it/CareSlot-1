import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Check, ChevronRight, Eye, EyeOff, HeartPulse, LockKeyhole, Mail, ShieldCheck, Stethoscope, UserRound, CalendarDays, CirclePlus } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
export function Brand({ light = false }) {
  return <Link to="/" className={`brand ${light ? 'brand-light' : ''}`}><span className="brand-icon"><HeartPulse size={23} strokeWidth={2}/></span>CareSlot<span className="brand-dot">.</span></Link>;
}
export default function AuthPage({ register = false }) {
  const { user, loading, authenticate } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState('patient');
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({ name: '', email: '', password: '', phone: '' });
  const update = (event) => { setFields({ ...fields, [event.target.name]: event.target.value }); setError(''); };
  if (!loading && user) return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace/>;
  async function submit(event) {
    event.preventDefault(); setError(''); setPending(true);
    try {
      const data = await authenticate(register ? 'register' : 'login', register ? { ...fields, role } : { email: fields.email, password: fields.password });
      navigate(data.role === 'admin' ? '/admin' : '/dashboard', { replace: true });
    } catch (issue) { setError(issue.message); } finally { setPending(false); }
  }
  return <div className="auth-page">
    <aside className="story-panel">
      <Brand light/>
      <div className="story-content">
        <div className="eyebrow"><span/> A LITTLE LESS WAITING. A LOT MORE CARE.</div>
        <h1>Your health.<br/>Your time.<br/><span>Better connected.</span></h1>
        <p>A simpler way to connect with your doctor.<br className="desktop-break"/> Because getting care should feel like care.</p>
        <div className="care-illustration" aria-hidden="true">
          <div className="orbit orbit-one"/><div className="orbit orbit-two"/>
          <div className="floating-plus plus-one">+</div><div className="floating-plus plus-two">+</div>
          <div className="appointment-card">
            <div className="illustration-top"><span className="mini-icon"><CalendarDays size={20}/></span><span>Care that fits your day<small>One less thing to worry about</small></span><span className="tiny-dot"/></div>
            <div className="illustration-line"/>
            <div className="schedule-dots">{['M','T','W','T','F','S','S'].map((day, i) => <span className={i === 2 ? 'selected-day' : ''} key={i}><small>{day}</small>{12 + i}</span>)}</div>
            <div className="time-pill"><span><Check size={13}/> Your next step, made simple</span><ArrowUpRight size={15}/></div>
          </div>
          <div className="secure-card"><span><ShieldCheck size={19}/></span><div>You’re in good hands<small>Private. Secure. Always yours.</small></div></div>
        </div>
        <div className="story-features"><span><Check size={15}/> Patient-first care</span><span><Check size={15}/> One connected platform</span></div>
      </div>
      <div className="story-footer"><span>Thoughtfully built around you.</span><HeartPulse size={18}/></div>
    </aside>
    <main className="auth-main">
      <header className="auth-top"><div className="mobile-brand"><Brand/></div><span>{register ? 'Already part of CareSlot?' : 'New to CareSlot?'}</span><Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}<ArrowUpRight size={15}/></Link></header>
      <div className="form-wrap" key={register ? 'register' : 'login'}>
        <div className="form-mark"><HeartPulse size={24}/></div>
        <div className="section-kicker">YOUR CARE STARTS HERE</div>
        <h2>{register ? 'A healthier connection.' : 'Welcome back.'}</h2>
        <p className="form-description">{register ? 'Create your account. Make room for better care.' : 'Good to see you. Let’s take care of you.'}</p>
        {register && <><label className="role-label">I’m joining as a</label><div className="role-switch"><button type="button" className={role === 'patient' ? 'active' : ''} onClick={() => setRole('patient')}><UserRound size={17}/>Patient{role === 'patient' && <Check size={15}/>}</button><button type="button" className={role === 'doctor' ? 'active' : ''} onClick={() => setRole('doctor')}><Stethoscope size={17}/>Doctor{role === 'doctor' && <Check size={15}/>}</button></div></>}
        <form onSubmit={submit} className="auth-form">
          {register && <label>Full name<div className="input-wrap"><UserRound size={18}/><input name="name" autoComplete="name" placeholder="Your full name" required minLength={2} maxLength={100} value={fields.name} onChange={update}/></div></label>}
          <label>Email address<div className="input-wrap"><Mail size={18}/><input name="email" type="email" autoComplete="email" placeholder="you@example.com" required maxLength={254} value={fields.email} onChange={update}/></div></label>
          {register && <label>Phone number <span className="optional">(optional)</span><div className="input-wrap"><CirclePlus size={18}/><input name="phone" type="tel" autoComplete="tel" placeholder="+92 300 1234567" maxLength={30} value={fields.phone} onChange={update}/></div></label>}
          <label><span className="password-label">Password{!register && <span className="private-hint"><LockKeyhole size={11}/> Keep it private</span>}</span><div className="input-wrap"><LockKeyhole size={18}/><input name="password" type={visible ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} placeholder={register ? 'At least 8 characters' : 'Enter your password'} minLength={register ? 8 : 1} maxLength={128} required value={fields.password} onChange={update}/><button className="visibility-button" type="button" onClick={() => setVisible(!visible)} aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div></label>
          {error && <div role="alert" className="error-box">{error}</div>}
          <button className="primary submit-button" disabled={pending || loading} type="submit">{pending ? <><span className="spinner"/> Please wait…</> : <>{register ? 'Create account' : 'Sign in to CareSlot'}<ArrowRight size={18}/></>}</button>
        </form>
        <div className="form-divider"><span/>A little peace of mind<span/></div>
        <div className="privacy-note"><ShieldCheck size={20}/><p>Your health is personal. We keep it that way.<br/><span>Your information stays private and secure.</span></p></div>
        <div className="switch-note">{register ? 'Already have an account?' : 'Your first visit here?'} <Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Join CareSlot'}<ChevronRight size={13}/></Link></div>
      </div>
      <footer className="auth-footer"><span>© {new Date().getFullYear()} CareSlot. Care, without the complexity.</span><span><LockKeyhole size={12}/> Secure connection</span></footer>
    </main>
  </div>;
}
