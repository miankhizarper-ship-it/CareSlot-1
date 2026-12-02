import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Routes, Route, useLocation, Link } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import AuthPage from './pages/AuthPage';
import Dashboard from './pages/Dashboard';
import '@fontsource/dm-sans/latin-400.css';
import '@fontsource/dm-sans/latin-500.css';
import '@fontsource/dm-sans/latin-600.css';
import '@fontsource/manrope/latin-500.css';
import '@fontsource/manrope/latin-600.css';
import '@fontsource/manrope/latin-800.css';
import './styles.css';
function Protected({ admin = false, anyRole = false, children }) {
  const { user, loading, sessionError, refresh, logout } = useAuth();
  const location = useLocation();
  if (loading) return <div className="state-screen"><span className="spinner"/>Restoring your secure session…</div>;
  if (sessionError) return <div className="state-screen"><h1>We couldn’t restore your session</h1><p>{sessionError}</p><button className="primary" onClick={refresh}>Try again</button><button onClick={logout}>Back to sign in</button></div>;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace/>;
  if (admin && user.role !== 'admin') return <Navigate to="/dashboard" replace/>;
  if (!admin && !anyRole && user.role === 'admin') return <Navigate to="/admin" replace/>;
  return children;
}
function App() {
  return <Routes>
    <Route path="/" element={<Navigate to="/login" replace/>}/>
    <Route path="/login" element={<AuthPage/>}/>
    <Route path="/register" element={<AuthPage register/>}/>
    <Route path="/dashboard" element={<Protected><Dashboard/></Protected>}/>
    <Route path="/profile" element={<Protected anyRole><Dashboard profile/></Protected>}/>
    <Route path="/admin" element={<Protected admin><Dashboard admin/></Protected>}/>
    <Route path="*" element={<div className="state-screen"><h1>Page not found</h1><Link to="/">Return to CareSlot</Link></div>}/>
  </Routes>;
}
ReactDOM.createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><AuthProvider><App/></AuthProvider></BrowserRouter></React.StrictMode>);
