// PEER-60: Settings → Profile "Download my data" and Settings → Security "Sign out on all devices".
import React, { useState } from 'react';
import { exportMyData, signOutEverywhere } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { logOut } from '../firebase/authService';
import { SIGN_OUT_EVERYWHERE_TEXT, dataFileName } from './accountText';

export function DownloadMyData({ onMessage }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const download = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await exportMyData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = dataFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onMessage?.('Your data was downloaded.');
    } catch (err) {
      setError(err?.message || 'Could not make the file. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="st-card" aria-labelledby="my-data-title">
      <h3 id="my-data-title">Your data</h3>
      <p className="st-hint">
        A JSON file with everything Peerlytics holds about you: your profile, class, workspaces with your own
        writing time, edits, tasks and pastes, hand-ins, released grades, notifications and the feedback you sent.
        Other people are left out. Your documents themselves open in the app.
      </p>
      <button type="button" className="pd-btn" disabled={busy} onClick={download}>{busy ? 'Preparing…' : 'Download my data'}</button>
      {error && <p role="alert" className="pd-err">{error}</p>}
    </section>
  );
}

export function SignOutEverywhere({ darkMode }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await signOutEverywhere();
      await logOut();
    } catch (err) {
      setError(err?.message || 'Could not sign out everywhere. Try again.');
      setBusy(false);
      setAsking(false);
    }
  };
  return (
    <section className="st-card" aria-labelledby="sign-out-all-title">
      <h3 id="sign-out-all-title">Sign out on all devices</h3>
      <p className="st-hint">Use this if you signed in on a shared or lost computer or phone.</p>
      <button type="button" className="pd-btn" onClick={() => setAsking(true)}>Sign out everywhere</button>
      {error && <p role="alert" className="pd-err">{error}</p>}
      {asking && (
        <ConfirmDialog title="Sign out on all devices?" confirmLabel={busy ? 'Signing out…' : 'Sign out everywhere'} busy={busy} danger darkMode={darkMode}
          onConfirm={go} onClose={() => !busy && setAsking(false)}>
          <p style={{ margin: 0 }}>{SIGN_OUT_EVERYWHERE_TEXT}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
