import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getMe } from '../api';
import { acceptLecturerInvite } from '../firebase/authService';
import { useAuth } from '../context/AuthContext';
import { markRegistration, startedRegistration } from '../utils/registration.js';

const barStyle = (darkMode) => ({
  display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 20px', fontSize: 14,
  background: darkMode ? '#0d2a20' : '#e8f5ef', color: darkMode ? '#b8ecd6' : '#0b4f3e',
  borderBottom: `1px solid ${darkMode ? '#1d5a45' : '#b9dfcf'}`,
});
const mainStyle = { background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 8, padding: '8px 16px', fontSize: 13, fontWeight: 700, cursor: 'pointer' };
const laterStyle = { background: 'none', border: 'none', color: 'inherit', fontSize: 13, textDecoration: 'underline', cursor: 'pointer' };

// What saying yes means, per role. PEER-52: a pilot also invites its admin and students.
const INVITES = {
  lecturer: ['Lecturer invitation', 'invited you as a lecturer. As a lecturer you set and review work, and you can no longer edit in student workspaces.'],
  collegeAdmin: ['Institution admin invitation', 'invited you as its admin. You manage its lecturers and students, and you can no longer write in workspaces with this account.'],
  student: ['Student invitation', 'invited you as a student. Your workspaces stay as they are.'],
};

// Someone who already had an account when a college admin invited them says yes here. It is a
// question, not automatic, because a lecturer can no longer write in student workspaces.
export default function InviteBanner({ darkMode }) {
  const { user, applyProfile } = useAuth();
  const [invite, setInvite] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    getMe()
      .then((me) => { if (live) setInvite(me.invite || null); })
      .catch(() => {}); // the server is down: ask again next time
    return () => { live = false; };
  }, [user?.uid]);

  if (!invite) return user?.role === 'student' ? <RegistrationBanner darkMode={darkMode} /> : null;

  const accept = async () => {
    setBusy(true);
    setError('');
    try {
      applyProfile(await acceptLecturerInvite());
      setInvite(null);
    } catch (err) {
      setError(err.message || 'Could not accept the invitation.');
    } finally {
      setBusy(false);
    }
  };

  const [label, text] = INVITES[invite.role] || INVITES.lecturer;
  return (
    <div role="region" aria-label={label} style={barStyle(darkMode)}>
      <span style={{ flex: 1, minWidth: 220 }}>
        <strong>{invite.collegeName}</strong> {text}
        {error && <span role="alert" style={{ display: 'block', marginTop: 4, color: darkMode ? '#ff9c9c' : '#b3261e' }}>{error}</span>}
      </span>
      <button type="button" onClick={accept} disabled={busy} style={{ ...mainStyle, cursor: busy ? 'wait' : 'pointer' }}>
        {busy ? 'Accepting…' : 'Accept'}
      </button>
      <button type="button" onClick={() => setInvite(null)} disabled={busy} style={laterStyle}>
        Not now
      </button>
    </div>
  );
}

// They began to register their institution before signing up: the way back to it.
function RegistrationBanner({ darkMode }) {
  const [shown, setShown] = useState(startedRegistration);
  if (!shown) return null;
  return (
    <div role="region" aria-label="Institution registration" style={barStyle(darkMode)}>
      <span style={{ flex: 1, minWidth: 220 }}>You started registering a college, university or school.</span>
      <Link to="/register-institution" style={{ ...mainStyle, textDecoration: 'none' }}>Open the registration</Link>
      <button type="button" onClick={() => { markRegistration(false); setShown(false); }} style={laterStyle}>Dismiss</button>
    </div>
  );
}
