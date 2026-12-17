// PEER-45: the box that asks for the 6-digit code while signing in or confirming who you are.
//   const { withCode, codePrompt } = useCodePrompt(darkMode);
//   await withCode((askCode) => signIn(email, password, askCode));   // and render {codePrompt}
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Dialog from './Dialog';

function CodeDialog({ message, busy, darkMode, onSubmit, onCancel }) {
  const [code, setCode] = useState('');
  const input = useRef(null);
  useEffect(() => {
    if (busy) return;
    setCode('');
    input.current?.focus();
  }, [busy]);
  const submit = (e) => {
    e.preventDefault();
    e.stopPropagation(); // the sign-in form around it must not send again
    if (!busy) onSubmit(code);
  };
  return (
    <Dialog title="Two-step sign-in" darkMode={darkMode} onClose={onCancel}>
      <form onSubmit={submit} noValidate>
        <label htmlFor="two-step-code" style={{ display: 'block', marginBottom: 10 }}>Type the 6-digit code from your authenticator app.</label>
        <input
          id="two-step-code"
          ref={input}
          data-autofocus
          className="pd-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          disabled={busy}
          aria-invalid={message ? true : undefined}
          aria-describedby="two-step-help"
        />
        {message && !busy && <p className="pd-err" role="alert">{message}</p>}
        <p id="two-step-help" style={{ margin: '10px 0 14px' }}>Lost your phone? Ask a Peerlytics super admin to reset two-step sign-in for you.</p>
        <button type="submit" className="pd-btn is-main" disabled={busy} style={{ width: '100%' }}>{busy ? 'Checking…' : 'Continue'}</button>
      </form>
    </Dialog>
  );
}

export function useCodePrompt(darkMode) {
  const [ask, setAsk] = useState(null); // { message, busy, resolve, reject }
  const askCode = useCallback(
    (message) => new Promise((resolve, reject) => { setAsk({ message, busy: false, resolve, reject }); }),
    []
  );
  const withCode = useCallback(async (action) => {
    try {
      return await action(askCode);
    } finally {
      setAsk(null);
    }
  }, [askCode]);
  const codePrompt = ask && (
    <CodeDialog
      message={ask.message}
      busy={ask.busy}
      darkMode={darkMode}
      onSubmit={(code) => {
        setAsk((a) => ({ ...a, busy: true }));
        ask.resolve(code);
      }}
      onCancel={() => ask.reject(Object.assign(new Error('Cancelled'), { code: 'two-step/cancelled' }))}
    />
  );
  return { withCode, codePrompt };
}
