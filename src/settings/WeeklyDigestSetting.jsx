// PEER-61: lecturers turn the Monday email off or on (users/{uid}.weeklyDigest, read by
// backend/src/jobs/digest). It is sent only when the server has email set up.
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export default function WeeklyDigestSetting({ user, onMessage }) {
  const { refreshProfile } = useAuth();
  const [on, setOn] = useState(user.weeklyDigest !== false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const change = async (next) => {
    setBusy(true);
    setError('');
    setOn(next);
    try {
      const { setWeeklyDigest } = await import('../firebase/firestoreService');
      await setWeeklyDigest(user.uid, next);
      await refreshProfile?.();
      onMessage?.(next ? 'You will get the weekly email.' : 'The weekly email is off.');
    } catch (err) {
      setOn(!next);
      setError(err?.message || 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="st-card" aria-labelledby="digest-title">
      <h3 id="digest-title">Weekly email</h3>
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => change(e.target.checked)} style={{ marginTop: 3 }} />
        <span>Every Monday morning: what was handed in last week, students waiting for a grade, and this week’s deadlines. Sent only when there is something to say.</span>
      </label>
      {error && <p role="alert" className="pd-err">{error}</p>}
    </section>
  );
}
