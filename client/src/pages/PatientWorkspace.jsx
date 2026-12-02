import VisitHistory from './VisitHistory';
import DoctorDetails from './DoctorDetails';
import { useEffect, useRef, useState } from 'react';
import { CalendarDays, MapPin, Search, Stethoscope, X } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { api } from '../lib/api';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const blankFilters = { specialty: '', city: '', maxFee: '', q: '', date: '' };
export default function PatientWorkspace() {
  const { token, logout } = useAuth();
  const [tab, setTab] = useState('discover');
  const [detailId, setDetailId] = useState(null);
  const [filters, setFilters] = useState(blankFilters);
  const [query, setQuery] = useState(blankFilters);
  const [page, setPage] = useState(1);
  const [specialties, setSpecialties] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const [panel, setPanel] = useState(null);
  const [date, setDate] = useState(today);
  const [slots, setSlots] = useState([]);
  const [slot, setSlot] = useState('');
  const [reason, setReason] = useState('');
  const [slotLoading, setSlotLoading] = useState(false);
  const [panelError, setPanelError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelId, setCancelId] = useState(null);
  const [slotRevision, setSlotRevision] = useState(0);
  const slotRequest = useRef(0);
  const panelElement = useRef(null);
  useEffect(() => { if (panel) panelElement.current?.scrollIntoView({ behavior: 'auto', block: 'start' }); }, [panel]);
  const handleError = e => { if (e.status === 401) logout(); return e.message; };
  useEffect(() => {
    let active = true;
    api('/specialties', { token }).then(data => { if (active) setSpecialties(data.specialties); }).catch(e => { if (active) setError(handleError(e)); });
    return () => { active = false; };
  }, [token, reload]);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    const params = new URLSearchParams(Object.entries(query).filter(([,v]) => v !== ''));
    params.set('page', page);
    api(`/doctors?${params}`, { token }).then(data => { if (active) { setDoctors(data.doctors); setHasMore(data.hasMore); } }).catch(e => { if (active) setError(handleError(e)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, page, reload, token]);
  useEffect(() => {
    let active = true; setListLoading(true); setListError('');
    api('/appointments/my', { token }).then(data => { if (active) setAppointments(data.appointments); }).catch(e => { if (active) setListError(handleError(e)); }).finally(() => { if (active) setListLoading(false); });
    return () => { active = false; };
  }, [token, reload]);
  useEffect(() => {
    const request = ++slotRequest.current;
    setSlots([]); setSlot(''); setPanelError('');
    if (!panel || !date) return;
    setSlotLoading(true);
    api(`/doctors/${panel.doctorId}/slots?date=${date}`, { token }).then(data => {
      if (slotRequest.current !== request) return;
      setSlots(data.slots);
      if (data.previewOnly || !data.hasSchedule) setPanelError(data.message);
    }).catch(e => { if (slotRequest.current === request) setPanelError(handleError(e)); }).finally(() => { if (slotRequest.current === request) setSlotLoading(false); });
    return () => { slotRequest.current++; };
  }, [panel, date, token, slotRevision]);
  function openPanel(doctor, appointment = null) {
    setReason(''); setPanelError(''); setDate(appointment?.appointmentDate >= today() ? appointment.appointmentDate : query.date || today());
    setPanel({ doctorId: doctor.id, name: doctor.name, clinicName: doctor.clinicName, fee: doctor.consultationFee, appointment });
  }
  async function submit(event) {
    event.preventDefault(); if (!slot || busy) return;
    setBusy(true); setPanelError('');
    try {
      const input = { appointmentDate: date, startTime: slot };
      await api(panel.appointment ? `/appointments/${panel.appointment.id}/reschedule` : '/appointments', { token, method: panel.appointment ? 'PATCH' : 'POST', body: JSON.stringify(panel.appointment ? input : { ...input, doctorId: panel.doctorId, reason }) });
      setNotice(panel.appointment ? 'Appointment rescheduled successfully.' : 'Your appointment is confirmed.');
      setPanel(null); setReload(v => v + 1); setTab('appointments');
    } catch (e) {
      const message = handleError(e);
      if (e.status === 409) {
        setSlot(''); setSlots([]); setSlotLoading(true);
        try { const data = await api(`/doctors/${panel.doctorId}/slots?date=${date}`, { token }); setSlots(data.slots); } catch (refreshError) { handleError(refreshError); }
        finally { setSlotLoading(false); }
      }
      setPanelError(message);
    } finally { setBusy(false); }
  }
  async function cancel() {
    if (busy) return; setBusy(true); setListError('');
    try { await api(`/appointments/${cancelId}/cancel`, { token, method: 'PATCH' }); setNotice('Appointment cancelled.'); setCancelId(null); setReload(v => v + 1); }
    catch (e) { setListError(handleError(e)); setCancelId(null); }
    finally { setBusy(false); }
  }
  const current = new Date();
  const upcoming = item => item.status === 'confirmed' && new Date(`${item.appointmentDate}T${item.startTime}:00+05:00`) > current;
  const groups = [ ['Upcoming appointments', appointments.filter(upcoming).sort((a,b) => `${a.appointmentDate}${a.startTime}`.localeCompare(`${b.appointmentDate}${b.startTime}`))], ['Past & cancelled', appointments.filter(item => !upcoming(item))] ];
  return <div className="patient-workspace mt-7 space-y-6">
    <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-4">{[['discover','Find a doctor'],['appointments','My appointments']].map(([key,label]) => <button key={key} className={`rounded-lg px-5 py-3 text-sm ${tab === key ? 'bg-emerald-800 text-white' : 'bg-white text-stone-500'}`} onClick={() => setTab(key)}>{label}</button>)}</div>
    {notice && <div role="status" className="rounded-lg bg-green-50 p-4 text-sm text-green-800">{notice}<button className="float-right" onClick={() => setNotice('')} aria-label="Dismiss confirmation"><X size={16}/></button></div>}
    {tab === 'discover' ? <>
      <div><h2 className="text-2xl font-semibold">Find your next care connection.</h2><p className="muted">Explore verified doctors and choose a time that works for you.</p></div>
      <form className="profile-card grid grid-cols-1 items-end gap-4 sm:grid-cols-2 xl:grid-cols-3" onSubmit={e => { e.preventDefault(); setPage(1); setQuery({ ...filters }); }}>
        <label>Search<input placeholder="Doctor, clinic or specialty" maxLength={100} value={filters.q} onChange={e => setFilters({ ...filters, q:e.target.value })}/></label>
        <label>Specialty<select value={filters.specialty} onChange={e => setFilters({ ...filters, specialty:e.target.value })}><option value="">All specialties</option>{specialties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>City<input placeholder="e.g. Peshawar" maxLength={100} value={filters.city} onChange={e => setFilters({ ...filters, city:e.target.value })}/></label>
        <label>Maximum fee (PKR)<input type="number" min="0" max="1000000" value={filters.maxFee} onChange={e => setFilters({ ...filters, maxFee:e.target.value })} placeholder="Any fee"/></label>
        <label>Availability date (optional)<input type="date" min={today()} value={filters.date} onChange={e => setFilters({ ...filters, date:e.target.value })}/></label>
        <div className="flex gap-2"><button className="primary" type="submit"><Search size={15}/>Search</button><button type="button" className="text-xs underline" onClick={() => {setFilters(blankFilters);setQuery(blankFilters);setPage(1);}}>Reset</button></div>
      </form>
      {error && <div role="alert" className="error-box">{error}<button className="ml-3 underline" onClick={() => setReload(v => v+1)}>Retry</button></div>}
      {loading ? <div role="status" className="grid gap-4 md:grid-cols-2">{[1,2].map(key=><div key={key} className="h-56 animate-pulse rounded-xl bg-stone-100"/>)}<span className="sr-only">Loading doctors…</span></div> : error ? null : !doctors.length ? <div className="profile-card text-sm text-stone-500">No verified doctors match these filters. Try another specialty or city.</div> : <div className="grid gap-4 md:grid-cols-2">{doctors.map(doctor => <article key={doctor.id} className="profile-card space-y-3"><div className="flex items-center gap-3"><div className="rounded-full bg-green-50 p-3 text-emerald-800"><Stethoscope size={23}/></div><div><h3 className="font-semibold">{doctor.name}</h3><p className="text-xs text-stone-500">{doctor.specialty.name}</p></div></div><p className="text-xs text-stone-500">{doctor.experienceYears} years experience · {doctor.reviewCount ? `${doctor.ratingAvg.toFixed(1)} / 5 (${doctor.reviewCount} reviews)` : 'No reviews yet'}</p><p className="text-sm">{doctor.clinicName}</p><p className="flex items-center gap-1 text-xs text-stone-500"><MapPin size={13}/>{doctor.city}</p><div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-4"><strong className="text-sm">PKR {doctor.consultationFee}</strong><button className="primary" disabled={busy} onClick={() => openPanel(doctor)}>Select slot</button></div><button className="text-xs text-emerald-800 underline" onClick={() => setDetailId(doctor.id)}>View details & reviews</button>{doctor.reviews?.length > 0 && <p className="text-xs text-stone-500">Latest review: {doctor.reviews[0].rating}/5 · {doctor.reviews[0].comment || 'No comment'}</p>}{doctor.availableSlotCount !== undefined && <p className="text-xs text-emerald-700">{doctor.availableSlotCount} open slots on {query.date}</p>}</article>)}</div>}
      {detailId && <DoctorDetails id={detailId} onClose={() => setDetailId(null)}/>}
      <div className="flex items-center justify-between text-xs"><button disabled={page===1 || loading} onClick={()=>setPage(v=>v-1)}>← Previous</button><span>Page {page}</span><button disabled={!hasMore || loading} onClick={()=>setPage(v=>v+1)}>Next →</button></div>
    </> : <>
      <h2 className="text-2xl font-semibold">Your care, all in one place.</h2><p className="muted">Appointment times use Asia/Karachi. No payment is collected here.</p>
      {listError && <div role="alert" className="error-box">{listError}<button className="ml-3 underline" onClick={()=>setReload(v=>v+1)}>Retry</button></div>}
      {listLoading ? <p role="status" className="profile-card">Loading your appointments…</p> : !listError && groups.map(([title,items]) => <section className="space-y-3" key={title}><h3 className="font-semibold">{title}</h3>{!items.length ? <p className="profile-card text-sm text-stone-500">No appointments here yet.</p> : items.map(item => <article key={item.id} className="profile-card space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">{item.doctorName}</h4><span className="role-badge">{item.status}</span></div><p className="text-sm text-stone-500">{item.specialty} · {item.clinicName}</p><p className="flex items-center gap-2 text-sm"><CalendarDays size={15}/>{item.appointmentDate} · {item.startTime}–{item.endTime}</p><p className="text-sm">{item.reason}</p><p className="text-xs text-stone-500">Current consultation fee: PKR {item.consultationFee ?? '—'}</p><VisitHistory visit={item} onReviewed={() => {setNotice('Thank you. Your review has been submitted.');setReload(v => v + 1);}}/>{item.status==='confirmed' && <div className="flex gap-4"><button disabled={busy} className="text-xs font-medium text-emerald-800 underline" onClick={()=>openPanel({id:item.doctorId,name:item.doctorName,clinicName:item.clinicName,consultationFee:item.consultationFee},item)}>Reschedule</button><button disabled={busy} className="text-xs text-red-700 underline" onClick={()=>setCancelId(item.id)}>Cancel appointment</button></div>}</article>)}</section>)}
    </>}
    {cancelId && <section role="region" aria-labelledby="cancel-title" className="profile-card space-y-4 border-red-200"><h3 id="cancel-title" className="font-semibold">Cancel this appointment?</h3><p className="text-sm">The slot will become available to other patients.</p><div className="flex gap-4"><button className="primary" disabled={busy} onClick={cancel}>{busy ? 'Cancelling…' : 'Yes, cancel'}</button><button disabled={busy} onClick={()=>setCancelId(null)}>Keep appointment</button></div></section>}
    {panel && <section ref={panelElement} className="profile-card space-y-4 border-emerald-200" aria-labelledby="booking-title"><div className="flex items-center justify-between"><h2 id="booking-title" className="text-xl font-semibold">{panel.appointment ? 'Reschedule appointment' : 'Choose your visit'}</h2><button disabled={busy} onClick={()=>setPanel(null)} aria-label="Close slot panel"><X size={20}/></button></div><p className="text-sm">{panel.name} · {panel.clinicName} · PKR {panel.fee ?? '—'}</p><p className="text-xs text-stone-500">All times Asia/Karachi. Availability is confirmed on submission.</p>
      <form onSubmit={submit} className="space-y-4"><label>Appointment date<input disabled={busy} type="date" required min={today()} value={date} onChange={e=>setDate(e.target.value)}/></label>
        {panelError && <div role="alert" className="error-box">{panelError}</div>}
        {slotLoading ? <p role="status">Loading slots…</p> : slots.length ? <fieldset disabled={busy} className="grid grid-cols-2 gap-2 sm:grid-cols-4"><legend className="mb-2 text-xs">Select a time</legend>{slots.map(item=><button key={item.startTime} type="button" disabled={!item.available} aria-pressed={slot===item.startTime} onClick={()=>setSlot(item.startTime)} className={`slot-tile ${slot===item.startTime ? 'bg-emerald-800 text-white' : item.available ? 'slot-open' : 'slot-unavailable'}`}>{item.startTime}–{item.endTime}<small>{item.available ? 'Available' : item.reason?.replace('_',' ')}</small></button>)}</fieldset> : <p className="text-sm text-stone-500">No slots loaded for this day. Choose another date or retry.</p>}
        <button type="button" disabled={busy || slotLoading} className="text-xs underline" onClick={()=>setSlotRevision(v=>v+1)}>Refresh slots</button>
        {!panel.appointment && <label>Reason for visit<textarea disabled={busy} required minLength={1} maxLength={1000} rows={3} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Briefly describe what you’d like help with"/></label>}
        <button disabled={busy || slotLoading || !slot || (!panel.appointment && !reason.trim())} className="primary">{busy ? 'Saving…' : panel.appointment ? 'Confirm reschedule' : 'Confirm appointment'}</button>
      </form>
    </section>}
  </div>;
}
