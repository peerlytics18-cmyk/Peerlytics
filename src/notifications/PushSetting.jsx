// "Notifications on this device" in Settings, for every role (PEER-45). When push can't be offered
// here it says why, and when the browser blocks it, how to allow it (PEER-46).
import React, { useEffect, useState } from 'react';
import { sendTestNotification } from '../api';
import { useFlag } from '../flags/FlagsProvider';
import { PUSH_REASONS, disablePush, enablePush, pushUnavailableReason, storedToken, systemHint, unblockSteps } from './push';

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY || '';
const inAppWindow = () => !!window.matchMedia?.('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)').matches;
const readPermission = () => globalThis.Notification?.permission;

/** The browser's answer, kept up to date while the person changes it in the browser's settings. */
function usePermission() {
  const [permission, setPermission] = useState(readPermission);
  useEffect(() => {
    const update = () => setPermission(readPermission());
    let status;
    let gone = false;
    navigator.permissions?.query({ name: 'notifications' }).then((s) => {
      if (gone) return;
      status = s;
      status.addEventListener('change', update);
    }).catch(() => {}); // the focus event below still notices
    window.addEventListener('focus', update);
    return () => {
      gone = true;
      status?.removeEventListener('change', update);
      window.removeEventListener('focus', update);
    };
  }, []);
  return [permission, () => setPermission(readPermission())];
}

export default function PushSetting({ uid, onMessage }) {
  const flag = useFlag('push_enabled');
  const [permission, refreshPermission] = usePermission();
  const [on, setOn] = useState(() => Boolean(storedToken()));
  const [tested, setTested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reason = pushUnavailableReason({ flag, vapidKey: VAPID_KEY });

  // Blocking ends the browser's subscription, so it has to be turned on again afterwards.
  useEffect(() => {
    if (permission !== 'denied' || !storedToken()) return;
    setOn(false);
    disablePush(uid);
  }, [permission, uid]);

  const run = async (action, failed) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      const known = {
        'push/denied': '', // the steps take its place
        'push/dismissed': 'Your browser asked a question and it was closed. Click Turn on again and choose Allow.',
        TOO_MANY_TRIES: err?.message,
      };
      setError(known[err?.code] ?? failed);
    } finally {
      refreshPermission();
      setBusy(false);
    }
  };
  const toggle = () => run(async () => {
    if (on) await disablePush(uid);
    else await enablePush(uid, VAPID_KEY);
    setOn(!on);
    setTested(false);
    onMessage(on ? 'Notifications are off on this device.' : 'Notifications are on. Send a test to check.');
  }, 'Push notifications could not be changed. Try again.');
  const test = () => run(async () => {
    await sendTestNotification();
    setTested(true);
    onMessage('Sent. It should reach the bell and this device within a few seconds.');
  }, 'The test could not be sent. Try again.');

  return (
    <section className="st-card" aria-labelledby="push-title">
      <h3 id="push-title">
        Notifications on this device
        {!reason && on && <span className="st-tag">On</span>}
        {reason === 'blocked' && <span className="st-tag is-warn">Blocked</span>}
      </h3>
      <p>See new notifications here even when Peerlytics is closed. The bell keeps all of them either way.</p>
      {reason === 'blocked' ? (
        <div className="st-note" role="note">
          <strong>{PUSH_REASONS.blocked}</strong>
          <ol className="st-steps">
            {unblockSteps({ ua: navigator.userAgent, appWindow: inAppWindow() }).map((step) => <li key={step}>{step}</li>)}
          </ol>
          <span>This page changes by itself once they are allowed. If it doesn’t, reload it.</span>
        </div>
      ) : reason ? (
        <p className="st-hint" role="note">{PUSH_REASONS[reason]}</p>
      ) : (
        <div className="st-row">
          {on && <button type="button" className="pd-btn is-main" onClick={test} disabled={busy}>Send a test notification</button>}
          <button type="button" className={`pd-btn ${on ? '' : 'is-main'}`} onClick={toggle} disabled={busy}>
            {busy && !on ? 'Turning on…' : on ? 'Turn off' : 'Turn on'}
          </button>
        </div>
      )}
      {!reason && !on && permission === 'default' && <p className="st-hint" style={{ marginTop: 10 }}>Your browser will ask. Choose Allow.</p>}
      {!reason && on && tested && <p className="st-hint" style={{ marginTop: 10 }}>{systemHint(navigator.userAgent)}</p>}
      {error && !reason && <p role="alert" className="pd-err">{error}</p>}
    </section>
  );
}
