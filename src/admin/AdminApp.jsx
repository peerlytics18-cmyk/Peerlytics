// The dashboard for college admins and super admins. It shares the dark mode setting with the
// student and lecturer screens (localStorage 'peerlytics-theme').
import React, { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { logOut } from '../firebase/authService';
import { updateUserPreferences } from '../firebase/firestoreService';
import { useThemePreference } from '../hooks/useThemePreference';

const AdminShell = lazy(() => import('./AdminShell'));

export default function AdminApp() {
  const navigate = useNavigate();
  const { user, isSuperAdmin } = useAuth();
  const { theme, setTheme, darkMode } = useThemePreference();
  const [language, setLanguage] = useState(user?.language || 'en');
  // The theme saved in the profile follows the person to every device (settings/SettingsPanel.jsx).
  useEffect(() => {
    if (user?.theme) setTheme(user.theme);
  }, [user?.uid, user?.theme, setTheme]);
  useEffect(() => {
    setLanguage(user?.language || 'en');
  }, [user?.uid, user?.language]);

  const onPreferences = (change) => {
    if (change.theme) setTheme(change.theme);
    if (change.language) setLanguage(change.language);
    // Without a connection it still applies on this device.
    updateUserPreferences(user.uid, change).catch(() => {});
  };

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
        language={language}
        onPreferences={onPreferences}
        onLogout={onLogout}
      />
    </Suspense>
  );
}
