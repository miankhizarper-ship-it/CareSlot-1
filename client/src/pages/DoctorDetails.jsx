import Modal from '../components/Modal';
import { Stethoscope, MessageSquare, Star, MapPin } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
export default function DoctorDetails({ id, onClose }) {
  const [doctor, setDoctor] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true; setDoctor(null); setError('');
    api(`/doctors/${id}`).then(data => { if (active) setDoctor(data.doctor); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [id, reload]);
  return <Modal title="Doctor details & reviews" onClose={onClose}>
    {error ? <div role="alert" className="error-box">{error}<button className="ml-3 underline" onClick={() => setReload(v => v+1)}>Retry</button></div> : !doctor ? <p role="status" className="py-8 text-center text-sm text-stone-500">Loading doctor details…</p> : <>
      <div className="flex items-start gap-4"><div className="doctor-result-avatar"><Stethoscope size={26}/></div><div className="min-w-0"><h3 className="break-words text-xl font-semibold text-[#15573F]">{doctor.name}</h3><span className="doctor-specialty">{doctor.specialty.name}</span></div></div>
      <div className="grid gap-4 rounded-xl border border-stone-200 bg-stone-50/60 p-4 sm:grid-cols-2"><div><p className="text-sm font-medium">{doctor.clinicName}</p><p className="mt-2 flex items-center gap-1 text-xs text-stone-500"><MapPin size={13}/>{doctor.city}</p></div><div className="sm:text-right"><p className="text-xs text-stone-500">Consultation fee</p><p className="mt-1 text-xl font-semibold text-[#15573F]">PKR {Number(doctor.consultationFee).toLocaleString('en-PK')}</p></div></div>
      <p className="flex items-center gap-2 text-sm text-stone-600"><Star size={16} className="text-amber-500"/>{Number(doctor.ratingAvg || 0).toFixed(1)} /5 · {doctor.reviewCount || 0} reviews</p>
      <section className="space-y-2"><h4 className="text-sm font-semibold">About the doctor</h4><p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-stone-500">{doctor.bio || 'No biography has been added yet.'}</p></section>
      <section className="space-y-3 border-t border-stone-100 pt-5"><h4 className="text-sm font-semibold">Recent patient reviews</h4>{!doctor.reviews?.length ? <div className="rounded-xl bg-stone-50 p-6 text-center"><MessageSquare size={23} className="mx-auto mb-3 text-emerald-800/50"/><p className="text-sm font-medium">No reviews yet.</p><p className="mt-1 text-xs leading-relaxed text-stone-500">Patient feedback will appear here after completed visits.</p></div> : doctor.reviews.map(review => <article key={review.id} className="rounded-lg border border-stone-100 p-4 text-sm"><strong className="text-xs text-emerald-800">Verified visit · {review.rating}/5</strong><p className="mt-2 whitespace-pre-wrap break-words leading-relaxed text-stone-500">{review.comment || 'No comment provided.'}</p></article>)}</section>
    </>}
  </Modal>;
}
