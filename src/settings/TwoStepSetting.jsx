// PEER-45: two-step sign-in in Settings, Security. Turning it on or off asks for the password
// first. Firebase keeps the secret; Peerlytics never stores it.
import React, { useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { useFlag } from '../flags/FlagsProvider';
import Dialog, { ConfirmDialog } from '../components/Dialog';
import { PasswordInput } from '../components/AuthFields';
import { useCodePrompt } from '../components/useCodePrompt';
import { reauthenticate, resendVerificationEmail } from '../firebase/authService';
import { beginTwoStep, confirmTwoStep, endTwoStep, twoStepStatus } from '../firebase/twoStep';
import { cleanCode, twoStepMessage } from '../utils/secondStep';
import { triesLeftText } from '../utils/tryLimit';

function QrCode({ text }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y += 1) {
      for (let x = 0; x < n; x += 1) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    }
    return { size: n, path: d };
  }, [text]);
  return (
    <svg className="st-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code for your authenticator app" shapeRendering="crispEdges">
      <path d={path} fill="#000" />
    </svg>
  );
}

export default function TwoStepSetting({ user, darkMode, onMessage }) {
  const available = useFlag('mfa_enabled');
  const { withCode, codePrompt } = useCodePrompt(darkMode);
  const [status, setStatus] = useState(twoStepStatus);
  const [step, setStep] = useState(null); // 'password' | 'scan' | 'confirm-off' | 'off'
  const [password, setPassword] = useState('');
  const [setup, setSetup] = useState(null); // { secret, key, url }
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => {
    setStep(null);
    setPassword('');
    setSetup(null);
    setCode('');
    setError('');
  };
  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(twoStepMessage(err) + triesLeftText(err));
    } finally {
      setBusy(false);
    }
  };

  const begin = (e) => {
    e.preventDefault();
    if (user.hasPassword && !password) return setError('Type your password.');
    return run(async () => {
      await reauthenticate(user.hasPassword ? password : null);
      setPassword('');
      setSetup(await beginTwoStep());
      setStep('scan');
    });
  };
  const finish = (e) => {
    e.preventDefault();
    const digits = cleanCode(code);
    if (!digits) return setError('Type the 6 digits from your app.');
    return run(async () => {
      await confirmTwoStep(setup.secret, digits);
      setStatus(twoStepStatus());
      close();
      onMessage('Two-step sign-in is on. You will be asked for a code when you sign in.');
    });
  };
  const turnOff = (e) => {
    e.preventDefault();
    if (user.hasPassword && !password) return setError('Type your password.');
    return run(async () => {
      await withCode((askCode) => reauthenticate(user.hasPassword ? password : null, askCode));
      await endTwoStep();
      setStatus(null);
      close();
      onMessage('Two-step sign-in is off.');
    });
  };
  const sendLink = () => run(async () => {
    await resendVerificationEmail();
    onMessage(`We sent a link to ${user.email}.`);
  });

  const passwordForm = (onSubmit, label, danger) => (
    <form onSubmit={onSubmit} noValidate>
      {user.hasPassword
        ? <PasswordInput id="two-step-password" label="Your password" value={password} onChange={setPassword} autoComplete="current-password" darkMode={darkMode} disabled={busy} />
        : <p>You will be asked to choose your Google account again.</p>}
      {error && <p className="pd-err" role="alert">{error}</p>}
      <div className="st-row">
        <button type="submit" className={`pd-btn ${danger ? 'is-danger' : 'is-main'}`} disabled={busy}>{busy ? 'Checking…' : label}</button>
        <button type="button" className="pd-btn" onClick={close} disabled={busy}>Cancel</button>
      </div>
    </form>
  );

  return (
    <section className="st-card" aria-labelledby="two-step-title">
      {codePrompt}
      <h3 id="two-step-title">Two-step sign-in {status && <span className="st-tag">On</span>}</h3>
      <p>After your password, you type a code from an app on your phone. Someone who learns your password still can’t get in.</p>
      {status ? (
        <button type="button" className="pd-btn is-danger-line" onClick={() => setStep('confirm-off')}>Turn off</button>
      ) : !available ? (
        <p className="st-hint">It isn’t available for Peerlytics yet.</p>
      ) : !user.emailVerified ? (
        <>
          <p className="st-hint">Verify your email address first, then sign in again.</p>
          <button type="button" className="pd-btn" disabled={busy} onClick={sendLink}>Send me the link</button>
          {error && <p className="pd-err" role="alert">{error}</p>}
        </>
      ) : (
        <button type="button" className="pd-btn is-main" onClick={() => setStep('password')}>Turn on</button>
      )}

      {step === 'password' && (
        <Dialog title="First, check it’s you" darkMode={darkMode} onClose={close}>{passwordForm(begin, 'Continue')}</Dialog>
      )}
      {step === 'scan' && (
        <Dialog title="Add Peerlytics to your app" darkMode={darkMode} onClose={close}>
          <form onSubmit={finish} noValidate>
            <ol className="st-steps">
              <li>Install an authenticator app, such as Google Authenticator or Microsoft Authenticator.</li>
              <li>
                In the app, add an account and scan this code.
                <div style={{ margin: '10px 0' }}><QrCode text={setup.url} /></div>
                Can’t scan it? Type this key instead: <span className="st-key">{setup.key}</span>
              </li>
              <li>
                <label htmlFor="two-step-first">Type the 6-digit code the app shows.</label>
                <input id="two-step-first" data-autofocus className="pd-code" style={{ marginTop: 8 }} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} disabled={busy} />
              </li>
            </ol>
            {error && <p className="pd-err" role="alert">{error}</p>}
            <div className="st-row">
              <button type="submit" className="pd-btn is-main" disabled={busy}>{busy ? 'Checking…' : 'Turn on'}</button>
              <button type="button" className="pd-btn" onClick={close} disabled={busy}>Cancel</button>
            </div>
          </form>
        </Dialog>
      )}
      {step === 'confirm-off' && (
        <ConfirmDialog title="Turn off two-step sign-in?" confirmLabel="Turn off" danger darkMode={darkMode} onClose={close} onConfirm={() => setStep('off')}>
          <p>Your password alone will be enough to sign in to your account.</p>
        </ConfirmDialog>
      )}
      {step === 'off' && (
        <Dialog title="Check it’s you" darkMode={darkMode} onClose={close}>{passwordForm(turnOff, 'Turn off', true)}</Dialog>
      )}
    </section>
  );
}
