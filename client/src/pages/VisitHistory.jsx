import { useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
export default function VisitHistory({ visit, onReviewed }) {
  const { getToken, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState(null);
  const submitted = visit.review || review;
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = await api(`/appointments/${visit.id}/review`, { getToken, method: 'POST', body: JSON.stringify({ rating, comment }) });
      setReview(result.review); setOpen(false); onReviewed();
    } catch (e) { if (e.status === 401) logout(); else setError(e.message); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3 border-t border-stone-100 pt-4">
    {(visit.status === 'completed' || visit.doctorNotes || visit.followUpDate) && <div className="rounded-lg bg-green-50/60 p-4 text-sm space-y-2"><h5 className="font-semibold">Doctor visit notes</h5><p className="whitespace-pre-wrap">{visit.doctorNotes || 'No visit notes have been shared yet.'}</p><p><strong>Follow-up date:</strong> {visit.followUpDate || 'Not set'}</p></div>}
    {submitted ? <div className="text-sm space-y-1"><strong>Your review · {submitted.rating}/5</strong><p className="whitespace-pre-wrap text-stone-600">{submitted.comment || 'No comment provided.'}</p></div> : visit.status === 'completed' && <>
      <button className="text-sm text-emerald-800 underline" onClick={() => setOpen(!open)} disabled={busy}>{open ? 'Close review form' : 'Leave a review'}</button>
      {open && <form onSubmit={submit} className="rounded-lg border border-stone-200 p-4 space-y-3"><p className="text-xs text-stone-500">One review per completed visit. Rating and comment are public; do not include medical or identifying information.</p><label>Rating<select value={rating} disabled={busy} onChange={e => setRating(Number(e.target.value))}>{[5,4,3,2,1].map(value => <option key={value} value={value}>{value} / 5</option>)}</select></label><label>Comment (optional)<textarea rows={3} maxLength={2000} disabled={busy} value={comment} onChange={e => setComment(e.target.value)}/></label><button className="primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit review'}</button></form>}
    </>}
    {error && <p role="alert" className="error-box">{error}</p>}
  </div>;
}
