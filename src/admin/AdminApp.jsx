// The dashboard for college admins and super admins. It shares the dark mode setting with the
// student and lecturer screens (localStorage 'peerlytics-theme').
import React, { lazy, Suspense, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { logOut } from '../firebase/authService';
import { useThemePreference } from '../hooks/useThemePreference';

const AdminShell = lazy(() => import('./AdminShell'));

export default function AdminApp() {
  const navigate = useNavigate();
  const { user, isSuperAdmin } = useAuth();
  const { theme, setTheme, darkMode, toggleTheme } = useThemePreference();
  // The theme saved in the profile follows the person to every device (AdminProfile.jsx).
  useEffect(() => {
    if (user?.theme) setTheme(user.theme);
  }, [user?.uid, user?.theme, setTheme]);

  const onLogout = async () => {
    try {
      sessionStorage.removeItem('peerlytics-admin-view');
    } catch {
      /* private mode */
    }
    await logOut();
    navigate('/login');
  };

  return (
    <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }} role="status">Loading…</div>}>
      <AdminShell
        role={isSuperAdmin ? 'superAdmin' : 'collegeAdmin'}
        user={user}
        darkMode={darkMode}
        theme={theme}
        setTheme={setTheme}
        onToggleDark={toggleTheme}
        onLogout={onLogout}
      />
    </Suspense>
  );
}
