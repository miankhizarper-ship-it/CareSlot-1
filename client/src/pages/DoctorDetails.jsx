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
  return <section className="profile-card space-y-4" aria-label="Doctor details"><div className="flex items-center justify-between"><h3 className="text-xl font-semibold">Doctor details & reviews</h3><button className="text-sm underline" onClick={onClose}>Close</button></div>{error ? <p role="alert" className="error-box">{error}<button className="ml-3 underline" onClick={() => setReload(v => v+1)}>Retry</button></p> : !doctor ? <p role="status">Loading doctor details…</p> : <><h4 className="font-semibold">{doctor.name} · {doctor.specialty.name}</h4><p className="text-sm text-stone-500">{doctor.clinicName}, {doctor.city} · PKR {doctor.consultationFee}</p><p className="text-sm whitespace-pre-wrap">{doctor.bio}</p><p className="text-sm">{Number(doctor.ratingAvg).toFixed(1)}/5 · {doctor.reviewCount} reviews</p><h5 className="font-semibold text-sm">Recent patient reviews</h5>{!doctor.reviews?.length ? <p className="text-sm text-stone-500">No reviews yet.</p> : doctor.reviews.map(review => <div key={review.id} className="rounded-lg bg-stone-50 p-4 text-sm"><strong>Verified visit · {review.rating}/5</strong><p className="mt-1 whitespace-pre-wrap">{review.comment || 'No comment provided.'}</p></div>)}</>}</section>;
}
