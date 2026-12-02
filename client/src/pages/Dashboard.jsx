import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AdminWorkspace from './AdminWorkspace';
import PatientWorkspace from './PatientWorkspace';
import DoctorWorkspace from './DoctorWorkspace';
import { LayoutDashboard, LogOut, ShieldCheck, CheckCircle2, PanelLeftClose, PanelLeftOpen, HeartPulse } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { Brand } from './AuthPage';

export default function Dashboard({ admin = false }) {
  const { user, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(() => window.matchMedia('(max-width: 800px)').matches);
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 800px)');
    const resize = event => { if (event.matches) setCollapsed(true); };
    const escape = event => { if (event.key === 'Escape') setCollapsed(true); };
    narrow.addEventListener('change', resize);
    window.addEventListener('keydown', escape);
    return () => { narrow.removeEventListener('change', resize); window.removeEventListener('keydown', escape); };
  }, []);
  const doctor = user.role === 'doctor';
  const toggleLabel = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  return <div className={`dashboard dashboard-shell ${collapsed ? 'sidebar-collapsed' : 'sidebar-expanded'}`}>
    {!collapsed && <button className="sidebar-backdrop" aria-label="Close sidebar" onClick={() => setCollapsed(true)}/>}
    <aside id="workspace-sidebar" className="dashboard-sidebar" aria-label="Workspace navigation">
      <div className="sidebar-brand-row">{collapsed ? <Link to={admin ? '/admin' : '/dashboard'} className="sidebar-brand-mark" aria-label="CareSlot home"><HeartPulse size={23}/></Link> : <Brand/>}</div>
      <button className="sidebar-toggle" onClick={() => setCollapsed(value => !value)} aria-expanded={!collapsed} aria-controls="workspace-sidebar" aria-label={toggleLabel} title={toggleLabel}>{collapsed ? <PanelLeftOpen size={19}/> : <PanelLeftClose size={19}/>}<span className="sidebar-copy">Collapse sidebar</span></button>
      <div className="sidebar-navigation"><div className="workspace-label sidebar-copy">{admin ? 'ADMIN WORKSPACE' : 'YOUR WORKSPACE'}</div><Link to={admin ? '/admin' : '/dashboard'} className="nav-current" aria-current="page" title="Overview"><LayoutDashboard size={19}/><span className="sidebar-copy">Overview</span></Link></div>
      <div className="sidebar-bottom" title={`Secure ${user.role} portal`}><ShieldCheck size={18}/><span className="sidebar-copy">Secure {user.role} portal</span></div>
    </aside>
    <main className="dashboard-main">
      <header className="dashboard-header"><div className="flex items-center gap-3"><button className="header-sidebar-toggle" onClick={() => setCollapsed(value => !value)} aria-label={toggleLabel} aria-expanded={!collapsed} aria-controls="workspace-sidebar"><PanelLeftOpen size={19}/></button><span>Workspace <span className="breadcrumb">/ Overview</span></span></div><button onClick={logout} className="logout"><LogOut size={16}/> Sign out</button></header>
      <div className="dashboard-content">
        <div className="dashboard-welcome"><div><div className="section-kicker">A HEALTHIER CONNECTION</div><h1>{admin ? 'Your clinic, connected.' : `Welcome, ${user.name.split(' ')[0]}.`}</h1><p className="muted">{admin ? 'Welcome to the CareSlot administration workspace.' : 'One place for a simpler, more connected care experience.'}</p></div><span className="role-badge welcome-role">{user.role} portal</span></div>
        <div className="session-banner"><CheckCircle2 size={16}/><strong>You’re securely signed in</strong><span className="session-description">Your {user.role} account is connected and ready.</span><ShieldCheck size={15} className="session-lock"/></div>
        {doctor ? <DoctorWorkspace/> : user.role === 'patient' ? <PatientWorkspace/> : <AdminWorkspace/>}
        <div className="dashboard-footnote"><ShieldCheck size={15}/> Your information is private. Your care is personal.</div>
      </div>
    </main>
  </div>;
}
