import { useEffect, useState } from 'react';
import { Activity, CheckCircle2, RefreshCw, Search, ShieldCheck, Users } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
const sections=[['overview','Analytics'],['doctors','Doctor verification'],['appointments','Appointments'],['users','Users'],['specialties','Specialties']];
const initialFilters={q:'',verificationStatus:'pending',status:'',date:'',doctorId:'',role:'',isActive:''};
const fields={doctors:['q','verificationStatus'],appointments:['q','status','date','doctorId'],users:['q','role','isActive']};
function Metric({label,value,icon:Icon=Activity}) {return <div className="rounded-xl border border-stone-200 bg-white p-5"><div className="flex items-center justify-between gap-3"><span className="text-xs text-stone-500">{label}</span><Icon size={17} className="text-emerald-700"/></div><p className="mt-3 text-2xl font-semibold">{value}</p></div>;}
function Table({headings,children}) {return <div className="overflow-x-auto rounded-lg border border-stone-200"><table className="min-w-full text-left text-xs"><thead className="bg-stone-50 text-stone-500"><tr>{headings.map(heading=><th key={heading} className="whitespace-nowrap px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-stone-100">{children}</tbody></table></div>;}
const Cell=({children})=><td className="px-4 py-4 align-top">{children}</td>;
export default function AdminWorkspace() {
  const {getToken,user,logout}=useAuth();
  const [section,setSection]=useState('overview');
  const [filters,setFilters]=useState(initialFilters);
  const [applied,setApplied]=useState(initialFilters);
  const [page,setPage]=useState(1);
  const [rows,setRows]=useState([]);
  const [hasMore,setHasMore]=useState(false);
  const [analytics,setAnalytics]=useState(null);
  const [loading,setLoading]=useState(true);
  const [analyticsLoading,setAnalyticsLoading]=useState(true);
  const [error,setError]=useState('');
  const [analyticsError,setAnalyticsError]=useState('');
  const [notice,setNotice]=useState('');
  const [revision,setRevision]=useState(0);
  const [busy,setBusy]=useState(false);
  const [confirmation,setConfirmation]=useState(null);
  const [rejectionReason,setRejectionReason]=useState('');
  const [specialty,setSpecialty]=useState({name:'',slug:''});
  const [editing,setEditing]=useState(null);
  const message=e=>{if(e.status===401)logout();return e.message;};
  useEffect(()=>{
    let active=true;setAnalyticsLoading(true);setAnalyticsError('');
    api('/admin/analytics',{getToken}).then(data=>{if(active)setAnalytics(data);}).catch(e=>{if(active)setAnalyticsError(message(e));}).finally(()=>{if(active)setAnalyticsLoading(false);});
    return()=>{active=false;};
  },[getToken,revision]);
  useEffect(()=>{
    let active=true;setError('');setRows([]);setConfirmation(null);
    if(section==='overview'){setLoading(false);return()=>{active=false;};}
    setLoading(true);
    const params=new URLSearchParams();
    for(const key of fields[section]||[])if(applied[key])params.set(key,applied[key]);
    if(section!=='specialties')params.set('page',page);
    api(`/admin/${section}?${params}`,{getToken}).then(data=>{if(active){setRows(data[section]);setHasMore(data.hasMore||false);}}).catch(e=>{if(active)setError(message(e));}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[section,applied,page,getToken,revision]);
  function navigate(next){setSection(next);setPage(1);setConfirmation(null);setEditing(null);setSpecialty({name:'',slug:''});setError('');}
  function confirm(path,body,title){setRejectionReason('');setConfirmation({path,body,title});setError('');}
  async function mutate(path,method,body){
    if(busy)return;setBusy(true);setError('');setNotice('');
    try{
      await api(path,{getToken,method,...(body?{body:JSON.stringify(body)}:{})});
      setNotice('Changes saved. Lists and analytics are refreshing.');setConfirmation(null);setEditing(null);setSpecialty({name:'',slug:''});setRevision(v=>v+1);
    }catch(e){setError(message(e));}finally{setBusy(false);}
  }
  const summary=analytics?.summary;
  return <div className="admin-workspace mt-7 space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><div className="section-kicker">CLINIC OPERATIONS</div><h2 className="text-2xl font-semibold">Admin control panel</h2><p className="muted">Verification, oversight and all-time operational insights.</p></div><button disabled={busy} className="flex items-center gap-2 text-xs text-emerald-800" onClick={()=>setRevision(v=>v+1)}><RefreshCw size={14}/>Refresh data</button></div>
    <nav aria-label="Admin sections" className="flex flex-wrap gap-2 border-b border-stone-200 pb-4">{sections.map(([key,label])=><button disabled={busy} key={key} aria-current={section===key?'page':undefined} onClick={()=>navigate(key)} className={`rounded-lg px-4 py-3 text-xs ${section===key?'bg-emerald-800 text-white':'bg-white text-stone-600'}`}>{label}</button>)}</nav>
    {notice&&<p role="status" className="rounded-lg bg-green-50 p-4 text-sm text-green-800">{notice}</p>}
    {error&&<div role="alert" className="error-box">{error}<button className="ml-3 underline" onClick={()=>setRevision(v=>v+1)}>Reload</button></div>}
    {section==='overview'?<>
      {analyticsLoading?<div role="status" className="profile-card">Loading clinic analytics…</div>:analyticsError?<div role="alert" className="error-box">{analyticsError}<button className="ml-3 underline" onClick={()=>setRevision(v=>v+1)}>Retry</button></div>:summary&&<>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">{[['Total appointments',summary.totalAppointments,Activity],['Confirmed',summary.confirmedCount],['Completed',summary.completedCount,CheckCircle2],['Cancelled',summary.cancelledCount],['No-show',summary.noShowCount],['Total doctors',summary.totalDoctors,Users],['Approved doctors',summary.approvedDoctorsCount,ShieldCheck],['Pending approvals',summary.pendingDoctorsCount],['Total patients',summary.totalPatients,Users],['Average rating',Number(summary.averageRating).toFixed(2)+'/5']].map(([label,value,icon])=><Metric key={label} label={label} value={value} icon={icon}/>)}</div>
        <section className="profile-card space-y-4"><h3 className="font-semibold">Top specialties</h3>{!analytics.topSpecialties.length?<p className="text-sm text-stone-500">No specialty activity yet.</p>:<Table headings={['Specialty','Appointments','Completed']}>{analytics.topSpecialties.map(item=><tr key={item.id}><Cell>{item.name}</Cell><Cell>{item.appointmentCount}</Cell><Cell>{item.completedCount}</Cell></tr>)}</Table>}</section>
        <section className="profile-card space-y-4"><h3 className="font-semibold">Doctor utilization</h3><p className="text-xs text-stone-500">Completion rate = completed ÷ total appointments. Share = doctor appointments ÷ platform appointments. These are not schedule-occupancy rates.</p>{!analytics.doctorUtilization.length?<p className="text-sm text-stone-500">No doctor profiles yet.</p>:<Table headings={['Doctor / clinic','Specialty','Total','Completed','Cancelled / no-show','Completion rate','Appointment share']}>{analytics.doctorUtilization.map(item=><tr key={item.id}><Cell><strong>{item.name}</strong><p className="mt-1 text-stone-500">{item.clinicName}</p></Cell><Cell>{item.specialty||'—'}</Cell><Cell>{item.totalAppointments}</Cell><Cell>{item.completed}</Cell><Cell>{item.cancelled} / {item.noShow}</Cell><Cell>{item.utilizationRate.toFixed(1)}%</Cell><Cell>{item.appointmentShare.toFixed(1)}%</Cell></tr>)}</Table>}</section>
        <p className="text-xs text-stone-500">All-time totals. Average rating is weighted across submitted reviews, not doctor averages. Counts include suspended accounts and finalized appointments.</p>
      </>}
    </>:<>
      {fields[section]&&<form className="profile-card grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-3" onSubmit={event=>{event.preventDefault();setPage(1);setApplied({...filters});}}>
        <label>Search<input maxLength={100} placeholder="Name, email, clinic…" value={filters.q} onChange={e=>setFilters({...filters,q:e.target.value})}/></label>
        {section==='doctors'&&<label>Verification<select value={filters.verificationStatus} onChange={e=>setFilters({...filters,verificationStatus:e.target.value})}>{['pending','approved','rejected','all'].map(value=><option key={value}>{value}</option>)}</select></label>}
        {section==='appointments'&&<><label>Status<select value={filters.status} onChange={e=>setFilters({...filters,status:e.target.value})}><option value="">All statuses</option>{['pending','confirmed','completed','cancelled','no_show'].map(value=><option key={value}>{value}</option>)}</select></label><label>Date (Asia/Karachi)<input type="date" value={filters.date} onChange={e=>setFilters({...filters,date:e.target.value})}/></label><label>Doctor profile ID<input placeholder="24-character profile ID" value={filters.doctorId} onChange={e=>setFilters({...filters,doctorId:e.target.value})}/></label></>}
        {section==='users'&&<><label>Role<select value={filters.role} onChange={e=>setFilters({...filters,role:e.target.value})}><option value="">All roles</option>{['patient','doctor','admin'].map(value=><option key={value}>{value}</option>)}</select></label><label>Account status<select value={filters.isActive} onChange={e=>setFilters({...filters,isActive:e.target.value})}><option value="">All accounts</option><option value="true">Active</option><option value="false">Suspended</option></select></label></>}
        <button disabled={busy} className="primary"><Search size={14}/>Apply filters</button>
      </form>}
      {section==='specialties'&&<form className="profile-card space-y-4" onSubmit={event=>{event.preventDefault();mutate(editing?`/admin/specialties/${editing}`:'/specialties',editing?'PATCH':'POST',specialty);}}><h3 className="font-semibold">{editing?'Edit specialty':'Create specialty'}</h3><div className="grid gap-4 sm:grid-cols-2"><label>Name<input required minLength={2} maxLength={100} value={specialty.name} onChange={e=>setSpecialty({...specialty,name:e.target.value})}/></label><label>Slug<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={100} placeholder="general-physician" value={specialty.slug} onChange={e=>setSpecialty({...specialty,slug:e.target.value})}/></label></div><div className="flex gap-4"><button disabled={busy} className="primary">{busy?'Saving…':editing?'Save specialty':'Create specialty'}</button>{editing&&<button type="button" disabled={busy} onClick={()=>{setEditing(null);setSpecialty({name:'',slug:''});}}>Discard edit</button>}</div></form>}
      {loading?<p role="status" className="profile-card">Loading {section}…</p>:!error&&!rows.length?<p className="profile-card text-sm text-stone-500">No {section} match this view.</p>:!error&&<>
        {section==='doctors'&&<div className="space-y-4">{rows.map(doctor=><article key={doctor.id} className="profile-card space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{doctor.name||'Unknown doctor'}</h3><span className={`status-badge status-${doctor.verificationStatus}`}>{doctor.verificationStatus}</span></div><p className="text-xs text-stone-500">{doctor.email} · {doctor.phone||'No phone'} · {doctor.isActive===false?'Account suspended':'Account active'}</p><p className="text-sm">{doctor.specialty||'Unknown specialty'} · {doctor.clinicName}, {doctor.city}</p><details className="text-xs"><summary className="cursor-pointer text-emerald-800">Inspect profile</summary><div className="mt-3 space-y-2"><p className="whitespace-pre-wrap">{doctor.bio||'No biography'}</p><p>{doctor.experienceYears} years experience · PKR {doctor.consultationFee}</p><p className="break-all">Doctor profile ID: {doctor.id}</p>{doctor.rejectionReason&&<p>Rejection reason: {doctor.rejectionReason}</p>}</div></details><div className="flex gap-4"><button disabled={busy||doctor.verificationStatus==='approved'} className="text-xs text-emerald-800 underline" onClick={()=>confirm(`/admin/doctors/${doctor.id}/verification`,{status:'approved'},`Approve ${doctor.name}?`)}>Approve</button><button disabled={busy} className="text-xs text-red-700 underline" onClick={()=>confirm(`/admin/doctors/${doctor.id}/verification`,{status:'rejected'},`Reject ${doctor.name}?`)}>Reject</button></div></article>)}</div>}
        {section==='users'&&<Table headings={['User','Contact','Role','Status','Action']}>{rows.map(item=><tr key={item.id}><Cell><strong>{item.name}</strong><p className="mt-1 text-stone-500">{item.id===user.id?'Your account':''}</p></Cell><Cell>{item.email}<p>{item.phone||'No phone'}</p></Cell><Cell><span className="role-badge">{item.role}</span></Cell><Cell>{item.isActive?'Active':'Suspended'}</Cell><Cell><button disabled={busy||(item.id===user.id&&item.isActive)} className="text-emerald-800 underline" onClick={()=>confirm(`/admin/users/${item.id}/status`,{isActive:!item.isActive},`${item.isActive?'Suspend':'Activate'} ${item.name}?`)}>{item.isActive?'Suspend':'Activate'}</button></Cell></tr>)}</Table>}
        {section==='appointments'&&<Table headings={['Date / time','Patient','Doctor / specialty','Clinic','Status','Action']}>{rows.map(item=><tr key={item.id}><Cell>{item.appointmentDate}<p>{item.startTime}–{item.endTime}</p><details className="mt-2"><summary>IDs</summary><p className="break-all">Appointment: {item.id}</p><p className="break-all">Doctor: {item.doctorId}</p></details></Cell><Cell>{item.patientName||'Unavailable'}<p>{item.patientEmail}</p></Cell><Cell>{item.doctorName||'Unavailable'}<p>{item.specialty}</p></Cell><Cell>{item.clinicName}</Cell><Cell><span className="role-badge">{item.status}</span></Cell><Cell>{item.status==='confirmed'?<button disabled={busy} className="text-red-700 underline" onClick={()=>confirm(`/admin/appointments/${item.id}/cancel`,null,'Cancel this confirmed appointment? The slot will be released.')}>Cancel</button>:'Finalized / not confirmed'}</Cell></tr>)}</Table>}
        {section==='specialties'&&<Table headings={['Specialty','Slug','Status','Actions']}>{rows.map(item=><tr key={item.id}><Cell>{item.name}</Cell><Cell>{item.slug}</Cell><Cell>{item.isActive?'Active':'Inactive'}</Cell><Cell><div className="flex gap-4"><button disabled={busy} className="text-emerald-800 underline" onClick={()=>{setEditing(item.id);setSpecialty({name:item.name,slug:item.slug});}}>Edit</button><button disabled={busy} className="text-emerald-800 underline" onClick={()=>confirm(`/admin/specialties/${item.id}`,{isActive:!item.isActive},`${item.isActive?'Disable':'Enable'} ${item.name}?`)}>{item.isActive?'Disable':'Enable'}</button></div></Cell></tr>)}</Table>}
      </>}
      {section!=='specialties'&&<div className="flex justify-between text-xs"><button disabled={busy||loading||page===1} onClick={()=>setPage(v=>v-1)}>← Previous</button><span>Page {page}</span><button disabled={busy||loading||!hasMore} onClick={()=>setPage(v=>v+1)}>Next →</button></div>}
      {confirmation&&<section role="region" aria-label="Confirm admin action" className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-4"><h3 className="font-semibold">{confirmation.title}</h3>{confirmation.body?.status==='rejected'&&<label>Rejection reason (optional)<textarea maxLength={1000} value={rejectionReason} onChange={e=>setRejectionReason(e.target.value)}/></label>}<div className="flex gap-4"><button disabled={busy} className="primary" onClick={()=>mutate(confirmation.path,'PATCH',confirmation.body?.status==='rejected'?{...confirmation.body,rejectionReason}:confirmation.body)}>{busy?'Saving…':'Confirm action'}</button><button disabled={busy} onClick={()=>setConfirmation(null)}>Go back</button></div></section>}
    </>}
  </div>;
}
