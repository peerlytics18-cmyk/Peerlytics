// PEER-54: "Send feedback" in the header of every signed-in screen. It goes to the super admins
// (POST /api/feedback, Feedback screen); the address path is sent so they know where it was.
import React, { useState } from 'react';
import Dialog from '../components/Dialog';
import { sendFeedback } from '../api';
import { FEEDBACK_KINDS, feedbackError } from './feedback';
import '../notifications/notifications.css';
import '../components/dialog.css';

function ChatIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
      <path d="M8.5 10.5h7M8.5 13.5h4.5" />
    </svg>
  );
}

export default function FeedbackButton({ darkMode = false }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('problem');
  const [message, setMessage] = useState('');
  const [state, setState] = useState({ busy: false, error: '', sent: false });

  const close = () => {
    setOpen(false);
    setState({ busy: false, error: '', sent: false });
  };
  const send = async () => {
    const error = feedbackError(message);
    if (error) return setState((s) => ({ ...s, error }));
    setState({ busy: true, error: '', sent: false });
    try {
      await sendFeedback({ kind, message: message.trim() });
      setMessage('');
      setState({ busy: false, error: '', sent: true });
    } catch (err) {
      setState({ busy: false, error: err?.status === 429 ? 'You have sent a lot of feedback this hour. Please try again later.' : err?.message || 'It could not be sent. Try again.', sent: false });
    }
    return undefined;
  };

  return (
    <span className="nb" data-theme={darkMode ? 'dark' : 'light'}>
      <button type="button" className="nb-bell" aria-label="Send feedback" title="Send feedback" onClick={() => setOpen(true)}>
        <ChatIcon />
      </button>
      {open && (
        <Dialog
          title={state.sent ? 'Thank you' : 'Send feedback'}
          darkMode={darkMode}
          onClose={close}
          footer={state.sent
            ? <button type="button" className="pd-btn is-main" onClick={close}>Close</button>
            : <>
                <button type="button" className="pd-btn" onClick={close}>Cancel</button>
                <button type="button" className="pd-btn is-main" onClick={send} disabled={state.busy}>{state.busy ? 'Sending…' : 'Send'}</button>
              </>}
        >
          {state.sent ? (
            <p role="status">Your feedback was sent to the Peerlytics team.</p>
          ) : (
            <>
              <p>Tell us what went wrong or what would help.</p>
              <p role="note" style={{ padding: '10px 12px', borderRadius: 8, background: 'rgba(29,158,117,.1)' }}>
                Anonymous feedback. Your name, email and role are not included. Avoid adding personal details to your message.
              </p>
              <fieldset style={{ border: 0, padding: 0, margin: '0 0 10px', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                <legend className="sr-only">Kind of feedback</legend>
                {FEEDBACK_KINDS.map(([id, label]) => (
                  <label key={id} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--fg)' }}>
                    <input type="radio" name="feedback-kind" value={id} checked={kind === id} onChange={() => setKind(id)} /> {label}
                  </label>
                ))}
              </fieldset>
              <label htmlFor="feedback-text" className="sr-only">Your feedback</label>
              <textarea
                id="feedback-text"
                data-autofocus
                rows={5}
                maxLength={2000}
                value={message}
                onChange={(e) => { setMessage(e.target.value); setState((s) => ({ ...s, error: '' })); }}
                style={{ width: '100%', boxSizing: 'border-box', padding: 10, borderRadius: 8, border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--fg)', font: 'inherit' }}
              />
              {state.error && <p className="pd-err" role="alert">{state.error}</p>}
            </>
          )}
        </Dialog>
      )}
    </span>
  );
}
