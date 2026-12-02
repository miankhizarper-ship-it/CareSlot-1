import Modal from '../components/Modal';
import DoctorCard from './DoctorCard';
import { blankFilters, activeFilters } from '../lib/patient-filters';
import VisitHistory from './VisitHistory';
import DoctorDetails from './DoctorDetails';
import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Search, X, CalendarCheck, History, ArrowRight } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { api } from '../lib/api';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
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
  const pills = activeFilters(query, specialties);
  function clearFilters() { setFilters({ ...blankFilters }); setQuery({ ...blankFilters }); setPage(1); }
  function removeFilter(key) { setFilters(value => ({ ...value, [key]: '' })); setQuery(value => ({ ...value, [key]: '' })); setPage(1); }
  const current = new Date();
  const upcoming = item => item.status === 'confirmed' && new Date(`${item.appointmentDate}T${item.startTime}:00+05:00`) > current;
  const groups = [ ['Upcoming appointments', appointments.filter(upcoming).sort((a,b) => `${a.appointmentDate}${a.startTime}`.localeCompare(`${b.appointmentDate}${b.startTime}`))], ['Past & cancelled', appointments.filter(item => !upcoming(item))] ];
  return <div className="patient-workspace mt-5 space-y-5">
    <nav aria-label="Patient workspace" className="patient-tabs flex gap-1 border-b border-stone-200">{[['discover','Find a doctor'],['appointments','My appointments']].map(([key,label]) => <button key={key} aria-current={tab === key ? 'page' : undefined} className={`patient-tab px-4 py-3 text-sm ${tab === key ? 'bg-emerald-800 text-white' : 'bg-white text-stone-500'}`} onClick={() => setTab(key)}>{label}</button>)}</nav>
    {notice && <div role="status" className="rounded-lg bg-green-50 p-4 text-sm text-green-800">{notice}<button className="float-right" onClick={() => setNotice('')} aria-label="Dismiss confirmation"><X size={16}/></button></div>}
    {tab === 'discover' ? <>
      <div><h2 className="text-xl font-semibold tracking-tight">Find your next care connection.</h2><p className="muted">Explore verified doctors and choose a time that works for you.</p></div>
      <form className="profile-card patient-filter-card grid grid-cols-1 items-end gap-4 md:grid-cols-3" onSubmit={e => { e.preventDefault(); setPage(1); setQuery({ ...filters }); }}>
        <label>Search<input placeholder="Doctor, clinic or specialty" maxLength={100} value={filters.q} onChange={e => setFilters({ ...filters, q:e.target.value })}/></label>
        <label>Specialty<select value={filters.specialty} onChange={e => setFilters({ ...filters, specialty:e.target.value })}><option value="">All specialties</option>{specialties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>City<input placeholder="e.g. Peshawar" maxLength={100} value={filters.city} onChange={e => setFilters({ ...filters, city:e.target.value })}/></label>
        <label>Max fee (PKR)<input type="number" min="0" max="1000000" value={filters.maxFee} onChange={e => setFilters({ ...filters, maxFee:e.target.value })} placeholder="Any fee"/></label>
        <label>Preferred date<input type="date" min={today()} value={filters.date} onChange={e => setFilters({ ...filters, date:e.target.value })}/></label>
        <div className="flex w-full items-center justify-end gap-2"><button className="primary flex-1 md:flex-none md:min-w-28" type="submit"><Search size={15}/>Search</button><button type="button" className="filter-reset flex-1 md:flex-none" onClick={clearFilters}>Reset</button></div>
      </form>
      {error && <div role="alert" className="error-box">{error}<button className="ml-3 underline" onClick={() => setReload(v => v+1)}>Retry</button></div>}
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-sm font-semibold text-stone-700">{loading ? 'Finding your care…' : 'Doctor results'}{!loading && !error && <span className="ml-2 font-normal text-stone-400">{doctors.length} on this page</span>}</h3><span className="text-xs text-stone-400">Verified professionals. Personal care.</span></div>
      {pills.length > 0 && <div aria-label="Active filters" className="flex flex-wrap items-center gap-2">{pills.map(pill => <button key={pill.key} onClick={() => removeFilter(pill.key)} aria-label={`Remove ${pill.label} filter: ${pill.value}`} className="active-filter-pill"><span className="text-emerald-700/70">{pill.label}:</span> <span className="max-w-48 truncate">{pill.value}</span><X size={12}/></button>)}<button onClick={clearFilters} className="px-2 py-1 text-xs font-medium text-emerald-800 hover:underline">Clear all</button></div>}
      {loading ? <div role="status" className="grid grid-cols-1 gap-4 lg:grid-cols-2">{[1,2].map(key=><div key={key} className="h-56 animate-pulse rounded-xl bg-stone-100"/>)}<span className="sr-only">Loading doctors…</span></div> : error ? null : !doctors.length ? <div className="profile-card text-sm text-stone-500">No verified doctors match these filters. Try another specialty or city.</div> : <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{doctors.map(doctor => <DoctorCard key={doctor.id} doctor={doctor} busy={busy} date={query.date} onSelect={() => openPanel(doctor)} onDetails={() => setDetailId(doctor.id)}/>)}</div>}
      <nav aria-label="Doctor results pagination" className="flex justify-center pt-2"><div className="patient-pagination inline-flex items-center"><button disabled={page===1 || loading} onClick={()=>setPage(v=>v-1)}>← Previous</button><span aria-live="polite">Page {page}</span><button disabled={!hasMore || loading} onClick={()=>setPage(v=>v+1)}>Next →</button></div></nav>
    </> : <>
      <h2 className="text-2xl font-semibold">Your care, all in one place.</h2><p className="muted">Appointment times use Asia/Karachi. No payment is collected here.</p>
      {listError && <div role="alert" className="error-box">{listError}<button className="ml-3 underline" onClick={()=>setReload(v=>v+1)}>Retry</button></div>}
      {listLoading ? <p role="status" className="profile-card">Loading your appointments…</p> : !listError && groups.map(([title,items], index) => <section className="appointment-group" key={title}>
        <header className="flex items-center justify-between gap-3 border-b border-stone-100 px-5 py-4"><h3 className="flex items-center gap-2 text-sm font-semibold text-[#15573F]">{index === 0 ? <CalendarCheck size={17}/> : <History size={17}/>} {title}</h3><span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-500">{items.length}</span></header>
        {!items.length ? <div className="flex flex-col items-center px-5 py-8 text-center"><div className="mb-3 rounded-2xl bg-emerald-50 p-3 text-emerald-800/60">{index === 0 ? <CalendarCheck size={26} strokeWidth={1.5}/> : <History size={26} strokeWidth={1.5}/>}</div><p className="text-sm font-semibold">No appointments here yet.</p><p className="mt-2 max-w-sm text-xs leading-relaxed text-stone-500">{index === 0 ? 'Your next step toward better care starts with the right doctor.' : 'Your past visits and cancelled appointments will be organized here.'}</p><button className={`mt-4 ${index === 0 ? 'primary' : 'text-xs font-medium text-emerald-800 hover:underline'}`} onClick={() => setTab('discover')}>Find a doctor {index === 0 && <ArrowRight size={14}/>}</button></div> : <div className="divide-y divide-stone-100">{items.map(item => <article key={item.id} className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="text-base font-semibold text-[#15573F]">{item.doctorName}</h4><p className="mt-1 text-xs text-stone-500">{item.specialty} · {item.clinicName}</p></div><span className={`appointment-status appointment-status-${item.status}`}>{item.status.replace('_', ' ')}</span></div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-stone-50 px-3 py-3"><p className="flex items-center gap-2 text-xs font-medium"><CalendarDays size={15} className="text-emerald-800"/>{item.appointmentDate} · {item.startTime}–{item.endTime}<span className="text-[10px] font-normal text-stone-400">Asia/Karachi</span></p><span className="text-xs text-stone-500">Current fee: PKR {item.consultationFee == null ? '—' : Number(item.consultationFee).toLocaleString('en-PK')}</span></div>
          <div><p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-stone-400">Reason for visit</p><p className="whitespace-pre-wrap break-words text-sm text-stone-600">{item.reason}</p></div>
          <VisitHistory visit={item} onReviewed={() => {setNotice('Thank you. Your review has been submitted.');setReload(v => v + 1);}}/>
          <div className="flex flex-wrap items-center gap-4 border-t border-stone-100 pt-3"><button className="text-xs font-medium text-emerald-800 hover:underline" onClick={() => setDetailId(item.doctorId)}>Doctor details & reviews</button>{item.status==='confirmed' && <><button disabled={busy} className="text-xs font-medium text-emerald-800 underline" onClick={()=>openPanel({id:item.doctorId,name:item.doctorName,clinicName:item.clinicName,consultationFee:item.consultationFee},item)}>Reschedule</button><button disabled={busy} className="text-xs text-red-700 underline" onClick={()=>setCancelId(item.id)}>Cancel appointment</button></>}</div>
        </article>)}</div>}
      </section>)}
    </>}
    {cancelId && <section role="region" aria-labelledby="cancel-title" className="profile-card space-y-4 border-red-200"><h3 id="cancel-title" className="font-semibold">Cancel this appointment?</h3><p className="text-sm">The slot will become available to other patients.</p><div className="flex gap-4"><button className="primary" disabled={busy} onClick={cancel}>{busy ? 'Cancelling…' : 'Yes, cancel'}</button><button disabled={busy} onClick={()=>setCancelId(null)}>Keep appointment</button></div></section>}
    {detailId && <DoctorDetails id={detailId} onClose={() => setDetailId(null)}/>}
    {panel && <Modal title={panel.appointment ? 'Reschedule appointment' : 'Choose your visit'} onClose={() => setPanel(null)} busy={busy}>
      <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4"><p className="text-sm font-semibold text-[#15573F]">{panel.name} · {panel.clinicName} · PKR {panel.fee == null ? '—' : Number(panel.fee).toLocaleString('en-PK')}</p><p className="mt-2 text-xs leading-relaxed text-stone-500">All times Asia/Karachi. Availability is confirmed on submission.</p></div>
      <form onSubmit={submit} className="space-y-4"><label>Appointment date <span className="font-normal text-stone-400">(dd / mm / yyyy)</span><input disabled={busy} type="date" required min={today()} value={date} onChange={e=>setDate(e.target.value)}/></label>
        {panelError && <div role="alert" className="error-box">{panelError}</div>}
        {slotLoading ? <p role="status">Loading slots…</p> : slots.length ? <fieldset disabled={busy} className="grid grid-cols-2 gap-2 sm:grid-cols-4"><legend className="mb-2 text-xs">Select a time</legend>{slots.map(item=><button key={item.startTime} type="button" disabled={!item.available} aria-pressed={slot===item.startTime} onClick={()=>setSlot(item.startTime)} className={`slot-tile ${slot===item.startTime ? 'bg-emerald-800 text-white' : item.available ? 'slot-open' : 'slot-unavailable'}`}>{item.startTime}–{item.endTime}<small>{item.available ? 'Available' : item.reason?.replace('_',' ')}</small></button>)}</fieldset> : <p className="text-sm text-stone-500">No slots loaded for this day. Choose another date or retry.</p>}
        <button type="button" disabled={busy || slotLoading} className="text-xs underline" onClick={()=>setSlotRevision(v=>v+1)}>Refresh slots</button>
        {!panel.appointment && <label>Reason for visit<textarea disabled={busy} required minLength={1} maxLength={1000} rows={3} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Briefly describe what you’d like help with"/></label>}
        <button disabled={busy || slotLoading || !slot || (!panel.appointment && !reason.trim())} className="primary">{busy ? 'Saving…' : panel.appointment ? 'Confirm reschedule' : 'Confirm appointment'}</button>
      </form>
    </Modal>}
  </div>;
}
