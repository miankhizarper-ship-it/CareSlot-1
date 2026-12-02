import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { api } from '../lib/api';
function VisitEditor({ visit, getToken, onUpdate, onUnauthorized }) {
  const [notes, setNotes] = useState(visit.doctorNotes || '');
  const [followUp, setFollowUp] = useState(visit.followUpDate || '');
  const [pendingStatus, setPendingStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => { setNotes(visit.doctorNotes || ''); setFollowUp(visit.followUpDate || ''); }, [visit.doctorNotes, visit.followUpDate]);
  async function mutate(action, input) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await api(`/appointments/${visit.id}/${action}`, { getToken, method: 'PATCH', body: JSON.stringify(input) });
      onUpdate(result.appointment);
      setNotice(action === 'notes' ? 'Visit notes saved and shared with this patient.' : 'Appointment status updated.');
      setPendingStatus('');
    } catch (e) { if (e.status === 401) onUnauthorized(); else setError(e.message); }
    finally { setBusy(false); }
  }
  const editable = ['confirmed', 'completed'].includes(visit.status);
  return <article className="rounded-xl border border-stone-200 bg-white p-5 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">{visit.patient?.name || 'Patient unavailable'}</h4><span className="role-badge">{visit.status.replace('_', ' ')}</span></div>
    <p className="text-xs text-stone-500">{visit.patient?.email || 'No email'} · {visit.patient?.phone || 'No phone'}</p>
    <p className="text-sm">{visit.appointmentDate} · {visit.startTime}–{visit.endTime} (Asia/Karachi)</p>
    <p className="text-sm whitespace-pre-wrap">Reason: {visit.reason}</p>
    {visit.status === 'confirmed' && <div className="flex flex-wrap gap-3">{[['completed', 'Mark completed'], ['no_show', 'Mark no-show'], ['cancelled', 'Cancel visit']].map(([status, label]) => <button key={status} disabled={busy} className="text-xs text-emerald-800 underline" onClick={() => setPendingStatus(status)}>{label}</button>)}</div>}
    {pendingStatus && <div role="region" aria-label="Confirm status change" className="rounded-lg bg-amber-50 p-4 space-y-3"><p className="text-sm">Change this confirmed visit to <strong>{pendingStatus.replace('_', ' ')}</strong>? Finalized states cannot be changed again.</p><div className="flex gap-4"><button disabled={busy} className="primary" onClick={() => mutate('status', { status: pendingStatus })}>Confirm change</button><button disabled={busy} className="text-sm" onClick={() => setPendingStatus('')}>Keep current status</button></div></div>}
    <form onSubmit={event => { event.preventDefault(); mutate('notes', { doctorNotes: notes, followUpDate: followUp || null }); }} className="space-y-3">
      <label>Doctor visit notes <span className="font-normal text-stone-500">(visible to this patient)</span><textarea rows={4} maxLength={10000} disabled={!editable || busy} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Consultation summary and care guidance"/></label>
      <label>Follow-up date <span className="font-normal text-stone-500">(optional; clear to remove)</span><input type="date" disabled={!editable || busy} value={followUp} onChange={e => setFollowUp(e.target.value)}/></label>
      {editable ? <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save visit notes'}</button> : <p className="text-xs text-stone-500">Notes are read-only for cancelled and no-show visits.</p>}
    </form>
    {visit.review && <div className="rounded-lg bg-stone-50 p-3 text-sm"><strong>Patient review · {visit.review.rating}/5</strong><p className="whitespace-pre-wrap mt-1">{visit.review.comment || 'No comment provided.'}</p></div>}
    {error && <p role="alert" className="error-box">{error}</p>}{notice && <p role="status" className="text-xs text-emerald-800">{notice}</p>}
  </article>;
}
export default function DoctorQueue() {
  const { getToken, logout } = useAuth();
  const [filters, setFilters] = useState({ view: 'today', status: '', date: '' });
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    const params = new URLSearchParams(Object.entries(filters).filter(([,v]) => v));
    api(`/appointments/doctor?${params}`, { getToken }).then(data => { if (active) setVisits(data.appointments); }).catch(e => { if (!active) return; if (e.status === 401) logout(); else setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [getToken, filters, reload]);
  return <section className="profile-card space-y-5"><div><h2 className="text-xl font-semibold">Appointment queue</h2><p className="muted">Your patients, visit notes and follow-ups. Times use Asia/Karachi.</p></div>
    <div className="grid gap-4 sm:grid-cols-3"><label>View<select value={filters.view} onChange={e => setFilters({ ...filters, view: e.target.value, date: '' })}><option value="today">Today</option><option value="upcoming">Upcoming dates</option><option value="all">All appointments</option></select></label><label>Status<select value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value })}><option value="">All statuses</option>{['confirmed', 'completed', 'cancelled', 'no_show', 'pending'].map(status => <option value={status} key={status}>{status.replace('_', ' ')}</option>)}</select></label><label>Specific date (overrides view)<input type="date" value={filters.date} onChange={e => setFilters({ ...filters, date: e.target.value })}/></label></div>
    <button className="text-xs underline" onClick={() => setReload(v => v + 1)}>Refresh queue</button>
    {loading ? <p role="status" className="text-sm text-stone-500">Loading appointments…</p> : error ? <div role="alert" className="error-box">{error}<button className="ml-3 underline" onClick={() => setReload(v => v + 1)}>Retry</button></div> : !visits.length ? <p className="rounded-lg bg-stone-50 p-5 text-sm text-stone-500">No appointments match these filters.</p> : <div className="space-y-4">{visits.map(visit => <VisitEditor key={visit.id} visit={visit} getToken={getToken} onUnauthorized={logout} onUpdate={updated => setVisits(current => current.map(item => item.id === updated.id ? { ...item, ...updated } : item))}/>)}</div>}
  </section>;
}
