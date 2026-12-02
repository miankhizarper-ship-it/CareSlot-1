import { MapPin, Stethoscope, Star, ArrowUpRight, BadgeCheck } from 'lucide-react';
export default function DoctorCard({ doctor, busy, date, onSelect, onDetails }) {
  return <article className="doctor-result-card flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0 flex-1 space-y-4">
      <div className="flex items-start gap-3"><div className="doctor-result-avatar"><Stethoscope size={25} strokeWidth={1.7}/></div><div className="min-w-0"><div className="flex items-center gap-1.5"><h3 className="break-words text-lg font-semibold leading-snug">{doctor.name}</h3><BadgeCheck size={16} className="shrink-0 text-emerald-700" aria-label="Verified doctor"/></div><span className="doctor-specialty">{doctor.specialty.name}</span></div></div>
      <div className="space-y-1.5"><p className="break-words text-sm font-medium text-stone-700">{doctor.clinicName}</p><p className="flex items-center gap-1.5 text-xs text-stone-500"><MapPin size={13} className="shrink-0"/>{doctor.city}</p></div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-stone-500"><span><strong className="font-semibold text-stone-700">{doctor.experienceYears}</strong> years experience</span>{doctor.reviewCount ? <span className="inline-flex items-center gap-1"><Star size={12} className="text-amber-500"/>{Number(doctor.ratingAvg).toFixed(1)} <span>({doctor.reviewCount} reviews)</span></span> : <span className="new-doctor-badge">New · no reviews yet</span>}</div>
      {doctor.availableSlotCount !== undefined && <p className="text-xs font-medium text-emerald-700">{doctor.availableSlotCount} open slots on {date}</p>}
      {doctor.reviews?.length > 0 && <p className="line-clamp-2 text-xs leading-relaxed text-stone-500">“{doctor.reviews[0].comment || `${doctor.reviews[0].rating}/5 · Verified patient review`}”</p>}
    </div>
    <div className="doctor-card-actions flex shrink-0 flex-col gap-3"><div><p className="mb-1 text-[10px] font-medium uppercase tracking-wider text-stone-400">Consultation fee</p><strong className="whitespace-nowrap text-xl font-semibold tracking-tight text-[#15573F]">PKR {Number(doctor.consultationFee).toLocaleString('en-PK')}</strong></div><button className="primary w-full" disabled={busy} onClick={onSelect}>Select slot <ArrowUpRight size={15}/></button><button className="text-xs font-medium text-emerald-800 hover:underline sm:text-left" onClick={onDetails}>View details & reviews</button></div>
  </article>;
}
