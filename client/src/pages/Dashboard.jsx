import AdminWorkspace from './AdminWorkspace';
import PatientWorkspace from './PatientWorkspace';
import DoctorWorkspace from './DoctorWorkspace';
import { LayoutDashboard, LogOut, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Brand } from './AuthPage';
export default function Dashboard({ admin = false }) {
  const { user, logout } = useAuth();
  const doctor = user.role === 'doctor';
  return <div className="dashboard"><aside className="dashboard-sidebar"><Brand/><div className="workspace-label">{admin ? 'ADMIN WORKSPACE' : 'YOUR WORKSPACE'}</div><div className="nav-current"><LayoutDashboard size={18}/>Overview</div><div className="sidebar-bottom"><ShieldCheck size={18}/> Secure {user.role} portal</div></aside><main className="dashboard-main"><header className="dashboard-header"><span>Workspace <span className="breadcrumb">/ Overview</span></span><button onClick={logout} className="logout"><LogOut size={16}/> Sign out</button></header><div className="dashboard-content"><div className="section-kicker">A HEALTHIER CONNECTION</div><h1>{admin ? 'Your clinic, connected.' : `Welcome, ${user.name.split(' ')[0]}.`}</h1><p className="muted">{admin ? 'Welcome to the CareSlot administration workspace.' : 'One place for a simpler, more connected care experience.'}</p><div className="session-banner"><CheckCircle2 size={21}/><div><strong>You’re securely signed in</strong><p>Your {user.role} account is connected and ready.</p></div><span className="role-badge">{user.role}</span></div>{doctor ? <DoctorWorkspace/> : user.role === 'patient' ? <PatientWorkspace/> : <AdminWorkspace/>}<div className="dashboard-footnote"><ShieldCheck size={15}/> Your information is private. Your care is personal.</div></div></main></div>;
}
