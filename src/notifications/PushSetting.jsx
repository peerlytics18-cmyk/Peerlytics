// PEER-43: "Notifications on this device" in Profile settings. Nothing shows while the
// push_enabled flag is off, so there is never a switch that does nothing.
import React, { useState } from 'react';
import { useFlag } from '../flags/FlagsProvider';
import { PUSH_REASONS, disablePush, enablePush, pushUnavailableReason, storedToken } from './push';

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY || '';

export default function PushSetting({ uid, darkMode = false }) {
  const flag = useFlag('push_enabled');
  const [on, setOn] = useState(() => Boolean(storedToken()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reason = pushUnavailableReason({ flag, vapidKey: VAPID_KEY });
  if (reason === 'off' || !uid) return null;

  const sub = darkMode ? 'text-ink-400' : 'text-slate-600';
  const toggle = async () => {
    setBusy(true);
    setError('');
    try {
      if (on) await disablePush(uid);
      else await enablePush(uid, VAPID_KEY);
      setOn(!on);
    } catch (err) {
      setError(err?.code === 'push/denied' ? PUSH_REASONS.blocked : 'Push notifications could not be changed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`mt-6 pt-5 border-t ${darkMode ? 'border-ink-700' : 'border-slate-200'}`} aria-labelledby="push-title">
      <h3 id="push-title" className="m-0 mb-2 text-sm font-bold">Notifications on this device</h3>
      {reason ? (
        <p className={`m-0 text-xs ${sub}`}>{PUSH_REASONS[reason]}</p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={on} disabled={busy} onChange={toggle} />
            Show new notifications here, also when Peerlytics is closed
          </label>
          <p className={`mt-1 mb-0 text-xs ${sub}`}>The bell keeps every notification either way. Turn this on for each device you use.</p>
        </>
      )}
      {error && <p role="alert" className="mt-2 mb-0 text-xs text-rose-600">{error}</p>}
    </section>
  );
}
