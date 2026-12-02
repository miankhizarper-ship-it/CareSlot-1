import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { UserRound, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { api } from '../lib/api';

export default function Profile() {
  const { getToken, user, updateProfile, logout } = useAuth();
  const [fields, setFields] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    api('/profile', { getToken }).then(({ user }) => {
      if (active) setFields({ name: user.name, phone: user.phone || '', city: user.city || '' });
    }).catch(e => { if (active) { if (e.status === 401) logout(); else setError(e.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [getToken, revision, logout]);
  const change = e => { setFields(previous => ({ ...previous, [e.target.name]: e.target.value })); setSuccess(''); };
  async function save(event) {
    event.preventDefault(); setError(''); setSuccess('');
    const values = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.trim()]));
    if (!/^[+\d\s().-]*$/.test(values.phone)) { setError('Enter a valid phone number using digits and optional +, spaces, parentheses, dots or hyphens.'); return; }
    if (values.name.length < 2) { setError('Full name must contain at least 2 characters.'); return; }
    setBusy(true);
    try {
      const saved = await updateProfile(values);
      setFields({ name: saved.name, phone: saved.phone, city: saved.city });
      setSuccess('Your profile has been updated.');
    } catch (e) { if (e.status === 401) logout(); else setError(e.message); }
    finally { setBusy(false); }
  }
  return <section className="patient-workspace mt-6 max-w-3xl space-y-4" aria-label="Edit profile">
    <div className="profile-card patient-filter-card space-y-5">
      <div className="flex items-center gap-3 border-b border-stone-100 pb-4"><span className="rounded-xl bg-emerald-50 p-3 text-emerald-800"><UserRound size={23}/></span><div><h2 className="text-lg font-semibold text-[#15573F]">Personal information</h2><p className="mt-1 text-xs text-stone-500">Your account details, in one place.</p></div></div>
      {loading ? <p role="status" className="py-6 text-sm text-stone-500">Loading your profile…</p> : <>
        {error && <div role="alert" className="error-box">{error}{!fields && <button className="ml-3 underline" onClick={() => setRevision(v => v + 1)}>Retry</button>}</div>}
        {success && <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={17}/>{success}</p>}
        {fields && <form onSubmit={save} className="space-y-5"><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2">Full name<input autoComplete="name" name="name" required minLength={2} maxLength={100} value={fields.name} onChange={change}/></label>
          <label>Email address<input type="email" value={user.email} readOnly aria-describedby="email-help"/><span id="email-help" className="mt-2 block text-[11px] font-normal text-stone-400">Your sign-in email cannot be changed here.</span></label>
          <label>Phone number<input type="tel" autoComplete="tel" name="phone" maxLength={30} value={fields.phone} onChange={change} placeholder="e.g. +92 300 1234567"/></label>
          <label>City<input autoComplete="address-level2" name="city" maxLength={100} value={fields.city} onChange={change} placeholder="e.g. Peshawar"/></label>
          <label>Account type<input value={user.role} readOnly className="capitalize"/></label>
        </fieldset><div className="flex flex-wrap items-center gap-4 border-t border-stone-100 pt-4"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button><Link className="text-xs text-emerald-800 hover:underline" to={user.role === 'admin' ? '/admin' : '/dashboard'}>Back to workspace</Link></div></form>}
      </>}
    </div>
    {user.role === 'doctor' && <p className="text-xs leading-relaxed text-stone-500">Clinic, specialty, fees and availability are managed in your <Link className="text-emerald-800 underline" to="/dashboard">doctor workspace</Link>.</p>}
  </section>;
}
