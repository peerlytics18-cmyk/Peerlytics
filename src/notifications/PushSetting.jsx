// "Notifications on this device" in Settings, for every role (PEER-45; PEER-43 showed it to
// students and lecturers only). When push can't be offered here, it says why.
import React, { useState } from 'react';
import { sendTestNotification } from '../api';
import { useFlag } from '../flags/FlagsProvider';
import { PUSH_REASONS, disablePush, enablePush, pushUnavailableReason, storedToken } from './push';

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY || '';

export default function PushSetting({ uid, onMessage }) {
  const flag = useFlag('push_enabled');
  const [on, setOn] = useState(() => Boolean(storedToken()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reason = pushUnavailableReason({ flag, vapidKey: VAPID_KEY });

  const run = async (action, failed) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError({ 'push/denied': PUSH_REASONS.blocked, TOO_MANY_TRIES: err?.message }[err?.code] || failed);
    } finally {
      setBusy(false);
    }
  };
  const toggle = () => run(async () => {
    if (on) await disablePush(uid);
    else await enablePush(uid, VAPID_KEY);
    setOn(!on);
  }, 'Push notifications could not be changed. Try again.');
  const test = () => run(async () => {
    await sendTestNotification();
    onMessage('Sent. It should reach the bell and this device within a few seconds.');
  }, 'The test could not be sent. Try again.');

  return (
    <section className="st-card" aria-labelledby="push-title">
      <h3 id="push-title">Notifications on this device</h3>
      <p>The bell always keeps every notification. Turn this on to see new ones on this device too, even when Peerlytics is closed.</p>
      {reason ? (
        <p className="st-hint" role="note">{PUSH_REASONS[reason]}</p>
      ) : (
        <>
          <label className="st-check">
            <input type="checkbox" checked={on} disabled={busy} onChange={toggle} />
            Show notifications on this device
          </label>
          {on && (
            <div className="st-row">
              <button type="button" className="pd-btn" onClick={test} disabled={busy}>Send a test notification</button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert" className="pd-err">{error}</p>}
    </section>
  );
}
