import DoctorQueue from './DoctorQueue';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { api } from '../lib/api';
const week = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const emptyWeek = () => week.map((_, dayOfWeek) => ({ dayOfWeek, enabled: false, startTime: '09:00', endTime: '17:00', slotDurationMins: 20 }));
const blank = { specialtyId: '', clinicName: '', city: '', bio: '', experienceYears: 0, consultationFee: 0 };
export default function DoctorWorkspace() {
  const { getToken, logout } = useAuth();
  const [form, setForm] = useState(blank);
  const [profile, setProfile] = useState(null);
  const [specialties, setSpecialties] = useState([]);
  const [days, setDays] = useState(emptyWeek);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(null);
  const [date, setDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
  const [reload, setReload] = useState(0);
  const onError = error => { if (error.status === 401) logout(); else setError(error.message); };
  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true); setError('');
      try {
        const [catalog, own] = await Promise.all([api('/specialties', { getToken }), api('/doctors/me', { getToken })]);
        if (!active) return;
        setSpecialties(catalog.specialties); setProfile(own.profile);
        if (own.profile) {
          setForm(Object.fromEntries(Object.keys(blank).map(key => [key, own.profile[key]])));
          const schedule = await api('/doctors/me/schedule', { getToken });
          if (active) setDays(schedule.days);
        }
      } catch (e) { if (active) onError(e); } finally { if (active) setLoading(false); }
    }
    load(); return () => { active = false; };
  }, [getToken, reload]);
  async function save(event, section) {
    event.preventDefault(); setBusy(section); setError(''); setNotice(''); setPreview(null);
    try {
      if (section === 'profile') {
        const result = await api('/doctors/me', { getToken, method: 'PUT', body: JSON.stringify(form) });
        setProfile(result.profile); setNotice('Profile saved. Your details are pending verification.');
      } else {
        const result = await api('/doctors/me/schedule', { getToken, method: 'PUT', body: JSON.stringify({ days }) });
        setDays(result.days); setNotice('Weekly schedule saved. Preview a date to check your slots.');
      }
    } catch (e) { onError(e); } finally { setBusy(''); }
  }
  async function loadPreview(event) {
    event.preventDefault(); setBusy('preview'); setError(''); setPreview(null);
    try { setPreview(await api(`/doctors/${profile.id}/slots?date=${date}`, { getToken })); }
    catch (e) { onError(e); } finally { setBusy(''); }
  }
  const change = event => setForm({ ...form, [event.target.name]: event.target.type === 'number' ? Number(event.target.value) : event.target.value });
  const changeDay = (index, patch) => { setDays(days.map((day, i) => i === index ? { ...day, ...patch } : day)); setPreview(null); };
  if (loading) return <section className="profile-card mt-7" aria-live="polite">Loading your doctor workspace…</section>;
  return <div className="doctor-workspace mt-7 space-y-6">
    <DoctorQueue/>
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">Your practice</h2><p className="muted">Profile, working hours and slot availability · Asia/Karachi</p></div><span className={`status-badge status-${profile?.verificationStatus || 'pending'}`}>{profile?.verificationStatus || 'Profile not created'}</span></div>
    {error && <div role="alert" className="error-box">{error}<button className="ml-3 underline" onClick={() => setReload(value => value + 1)}>Reload workspace</button></div>}
    {notice && <p role="status" className="rounded-lg bg-green-50 p-4 text-sm text-green-800">{notice}</p>}
    <form className="profile-card space-y-5" onSubmit={event => save(event, 'profile')}>
      <div><h3 className="font-semibold">Doctor profile</h3><p className="muted">Saving profile details resets verification to pending.</p></div>
      <fieldset disabled={!!busy} className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <label>Specialty<select required name="specialtyId" value={form.specialtyId} onChange={change}><option value="">Select a specialty</option>{specialties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Clinic name<input required minLength={2} maxLength={150} name="clinicName" value={form.clinicName} onChange={change}/></label>
        <label>City<input required minLength={2} maxLength={100} name="city" value={form.city} onChange={change}/></label>
        <label>Experience (years)<input required type="number" min="0" max="80" step="1" name="experienceYears" value={form.experienceYears} onChange={change}/></label>
        <label>Consultation fee (PKR)<input required type="number" min="0" max="1000000" step="0.01" name="consultationFee" value={form.consultationFee} onChange={change}/></label>
        <label className="md:col-span-2">About your practice<textarea maxLength={2000} rows={4} name="bio" value={form.bio} onChange={change}/></label>
      </fieldset>
      {!specialties.length && <p className="text-sm text-amber-800">No active specialties available. Ask your administrator to add one.</p>}
      <button disabled={!!busy || !specialties.length} className="primary">{busy === 'profile' ? 'Saving…' : 'Save profile'}</button>
    </form>
    <form className="profile-card space-y-5" onSubmit={event => save(event, 'schedule')}>
      <h3 className="font-semibold">Weekly availability</h3><p className="muted">Only full slots are generated. Overnight working windows are not supported.</p>
      {!profile && <p className="text-sm text-amber-800">Save your doctor profile to unlock schedule management.</p>}
      <fieldset disabled={!profile || !!busy} className="space-y-3">
        {days.map((day, index) => <div key={day.dayOfWeek} className="schedule-row grid grid-cols-2 items-end gap-3 rounded-lg border border-stone-100 p-3 lg:grid-cols-4">
          <label className="day-toggle"><input type="checkbox" checked={day.enabled} onChange={e => changeDay(index, { enabled: e.target.checked })}/>{week[day.dayOfWeek]}</label>
          <label>Start time<input aria-label={`${week[day.dayOfWeek]} start time`} required type="time" disabled={!day.enabled} value={day.startTime} onChange={e => changeDay(index, { startTime: e.target.value })}/></label>
          <label>End time<input aria-label={`${week[day.dayOfWeek]} end time`} required type="time" disabled={!day.enabled} value={day.endTime} onChange={e => changeDay(index, { endTime: e.target.value })}/></label>
          <label>Slot duration<select disabled={!day.enabled} value={day.slotDurationMins} onChange={e => changeDay(index, { slotDurationMins: Number(e.target.value) })}>{[15,20,30,45,60].map(value => <option key={value} value={value}>{value} minutes</option>)}</select></label>
        </div>)}
      </fieldset>
      <button disabled={!profile || !!busy} className="primary">{busy === 'schedule' ? 'Saving…' : 'Save weekly schedule'}</button>
    </form>
    <section className="profile-card space-y-5"><h3 className="font-semibold">Slot preview</h3><p className="muted">Preview saved hours. Unsaved edits are not included. No appointment is created.</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={loadPreview}><label>Choose date<input type="date" required value={date} onChange={e => { setDate(e.target.value); setPreview(null); }}/></label><button disabled={!profile || !!busy} className="primary">{busy === 'preview' ? 'Loading…' : 'Preview slots'}</button></form>
      {preview && <div aria-live="polite"><p className="mb-3 text-sm">{preview.message}</p><p className="mb-4 text-xs text-stone-500">{preview.clinicName} · PKR {preview.consultationFee} · {preview.timezone}</p>
        {!preview.candidateSlots.length ? <p className="rounded-lg bg-stone-50 p-5 text-sm">No slots for this date. Check your saved working days.</p> : <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">{preview.candidateSlots.map(slot => <div key={slot.startTime} className={`slot-tile ${slot.available ? 'slot-open' : 'slot-unavailable'}`}><strong>{slot.startTime} – {slot.endTime}</strong><small>{slot.reason || (preview.previewOnly ? 'Preview · not approved' : 'Available')}</small></div>)}</div>}
      </div>}
    </section>
  </div>;
}
