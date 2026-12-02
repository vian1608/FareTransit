import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

const BackOfficeAuthContext = createContext(null);
const storedProfile = () => { try { return JSON.parse(sessionStorage.getItem('adminSession') || 'null'); } catch { return null; } };

export function BackOfficeAuthProvider({ children }) {
  const [profile, setProfile] = useState(storedProfile);
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('token')));
  const [sessionError, setSessionError] = useState(false);
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) { setProfile(null); setLoading(false); return; }
    fetch('/api/backoffice/me', { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => {
        if (!response.ok) { const error = new Error('Back-office session verification failed'); error.status = response.status; throw error; }
        return response.json();
      })
      .then(result => { const next = result?.data || null; setProfile(next); if (next) sessionStorage.setItem('adminSession', JSON.stringify(next)); })
      .catch(error => {
        setProfile(null);
        if (error.status === 401 || error.status === 403) { localStorage.removeItem('token'); sessionStorage.removeItem('adminSession'); }
        else setSessionError(true);
      }).finally(() => setLoading(false));
  }, []);
  const value = useMemo(() => ({
    profile, loading, sessionError,
    hasPermission(permission) { return Boolean(profile?.permissions?.includes('*') || profile?.permissions?.includes(permission)); },
    scopeFor(permission) { return profile?.permissions?.includes('*') ? 'ALL' : profile?.permissionScopes?.[permission]; },
    logout() { localStorage.removeItem('token'); sessionStorage.removeItem('adminSession'); setProfile(null); window.location.assign('/admin/login'); }
  }), [profile, loading, sessionError]);
  return <BackOfficeAuthContext.Provider value={value}>{children}</BackOfficeAuthContext.Provider>;
}
export const useBackOfficeAuth = () => useContext(BackOfficeAuthContext);
