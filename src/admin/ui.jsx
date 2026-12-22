// Building blocks for the admin screens: page heading, cards, pills, tabs, modals, toasts and
// the data hooks. Styles are in admin.css, under .pl-admin.
import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import Notice from '../components/Notice';

export function Page({ title, intro, crumb, actions, children }) {
  return (
    <>
      <div className="ph">
        <div>
          {crumb}
          <h1>{title}</h1>
          {intro && <p>{intro}</p>}
        </div>
        {actions}
      </div>
      {children}
    </>
  );
}

export function Card({ title, actions, children, className = '', ...rest }) {
  return (
    <section className={`card ${className}`} {...rest}>
      {(title || actions) && (
        <div className="row between" style={{ marginBottom: 14 }}>
          {title && <h2 style={{ margin: 0 }}>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, detail }) {
  return (
    <div className="card kpi">
      <span className="k">{label}</span>
      <span className="v num">{value}</span>
      {detail && <span className="d">{detail}</span>}
    </div>
  );
}

export function Pill({ tone = 'mute', children }) {
  return <span className={`pill p-${tone}`}>{children}</span>;
}

export function Button({ variant = 'primary', size, className = '', type = 'button', ...rest }) {
  const v = { primary: '', secondary: 'sec', danger: 'danger', ghostDanger: 'ghost-d' }[variant];
  return <button type={type} className={`btn ${v} ${size || ''} ${className}`.trim()} {...rest} />;
}

export function Banner({ tone = 'info', title, children, action }) {
  return (
    <div className={`banner b-${tone}`} role={tone === 'bad' ? 'alert' : undefined}>
      <div className="t">
        <strong>{title}</strong>
        {children && <span>{children}</span>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <div>{children}</div>}
    </div>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div className="empty" role="status">
      {label}
    </div>
  );
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return <Banner tone="bad" title="Something went wrong">{errorMessage(error)}</Banner>;
}

export function Meter({ value, max, warnAt = 0.9, label }) {
  const share = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div
      className={`meter${share >= warnAt ? ' w' : ''}`}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max || 0}
      aria-valuenow={value}
    >
      <i style={{ width: `${Math.round(share * 100)}%` }} />
    </div>
  );
}

export function Field({ label, hint, error, children, id: given }) {
  const auto = useId();
  const id = given || auto;
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const control = React.cloneElement(children, {
    id,
    'aria-describedby': [hintId, errId].filter(Boolean).join(' ') || undefined,
    'aria-invalid': error ? true : undefined,
    className: `${children.props.className || 'in'}${error ? ' bad' : ''}`,
  });
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {control}
      {hint && !error && <span className="hint" id={hintId}>{hint}</span>}
      {error && <span className="err" id={errId}>{error}</span>}
    </div>
  );
}

/**
 * PEER-41: who takes over a leaving lecturer's classes and modules. Required when they own any
 * (the server refuses otherwise); with nobody to pick, the admin is told to invite someone first.
 */
export function SuccessorField({ options, value, onChange, required, error }) {
  if (!options.length) {
    return required ? (
      <Banner tone="bad" title="Nobody can take over their classes and modules.">Invite another lecturer first, then come back.</Banner>
    ) : null;
  }
  return (
    <Field
      label={required ? 'Who takes over their classes and modules' : 'Who takes over their classes and modules (optional)'}
      hint="They become the owner, so they can edit or delete them. Students, groups and handed-in work stay as they are."
      error={error}
    >
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{required ? 'Choose a lecturer' : 'Nobody: they own no classes or modules'}</option>
        {options.map((o) => <option key={o.uid} value={o.uid}>{o.name}{o.email ? ` (${o.email})` : ''}</option>)}
      </select>
    </Field>
  );
}

/** Tabs with arrow-key movement (WAI-ARIA tabs pattern). */
export function Tabs({ tabs, value, onChange, label }) {
  const refs = useRef({});
  const onKey = (e, index) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    onChange(next.id);
    refs.current[next.id]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.id}
          ref={(el) => { refs.current[t.id] = el; }}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          tabIndex={value === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {t.label}
          {t.count != null && <span className="c num">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Chips({ options, value, onChange, label }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" className="chipb" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A dialog: focus moves in and back out, Tab stays inside, Escape closes. */
export function Modal({ title, onClose, children, footer, wide = false }) {
  const box = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const before = document.activeElement;
    const first = box.current?.querySelector('input, textarea, select') || box.current?.querySelector(FOCUSABLE);
    first?.focus();
    return () => before?.focus?.();
  }, []);
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...box.current.querySelectorAll(FOCUSABLE)];
    if (!items.length) return;
    const [first, last] = [items[0], items[items.length - 1]];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <h2 id={titleId}>{title}</h2>
        {children}
        {footer && <div className="foot">{footer}</div>}
      </div>
    </div>
  );
}

// ── leaving a screen with unsaved changes (PEER-36) ──
// The shell asks before it switches screens; the browser asks before the tab closes or reloads.
export const LeaveGuardContext = createContext({ current: null });

/** While `dirty`, leaving the screen asks first. */
export function useLeaveGuard(dirty, message = 'You have unsaved changes on this screen. They are lost if you leave now.') {
  const guard = useContext(LeaveGuardContext);
  useEffect(() => {
    if (!dirty) return undefined;
    guard.current = message;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = message; // older browsers show their own text
      return message;
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      if (guard.current === message) guard.current = null;
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [dirty, message, guard]);
}

const ToastContext = createContext(() => {});

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const show = useCallback((message, tone = 'ok') => {
    clearTimeout(timer.current);
    setToast({ message, tone });
    timer.current = setTimeout(() => setToast(null), 3500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && <div className="pn-toast-stack">
        <Notice type={toast.tone === 'bad' ? 'error' : 'success'} message={toast.message} onDismiss={() => setToast(null)} />
      </div>}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

const FIRESTORE_MESSAGES = {
  'failed-precondition': 'These numbers are not ready yet. Try again in a few minutes.',
  'permission-denied': 'Your account may not see this. If it should, log out and sign in again.',
  unavailable: 'The database can’t be reached. Check your connection and try again.',
  'resource-exhausted': 'The database is busy. Try again later.',
};

/** A readable message from an ApiError or any error, with the first validation detail. */
export function errorMessage(err) {
  if (!err) return '';
  const detail = Array.isArray(err.details) && err.details[0]?.message;
  if (err.code === 'INVALID_BODY' && detail) return detail;
  // Firestore's own messages are for developers (one is a long link to make an index).
  if (FIRESTORE_MESSAGES[err.code]) return FIRESTORE_MESSAGES[err.code];
  return err.message || 'Something went wrong. Try again.';
}

/** Live Firestore data: subscribe(callback) returns an unsubscribe function. */
export function useLive(subscribe, deps) {
  const [state, setState] = useState({ data: undefined, error: null });
  useEffect(() => {
    let active = true;
    let unsub = () => {};
    try {
      unsub = subscribe((data, error) => {
        if (active) setState({ data, error: error || null });
      });
    } catch (error) {
      setState({ data: null, error });
    }
    return () => {
      active = false;
      unsub();
    };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return { data: state.data, loading: state.data === undefined, error: state.error };
}

/** A backend GET with reload(): { data, loading, error, reload }. */
export function useApi(load, deps) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    load()
      .then((data) => active && setState({ data, loading: false, error: null }))
      .catch((error) => active && setState({ data: null, loading: false, error }));
    return () => {
      active = false;
    };
  }, [...deps, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: () => setTick((t) => t + 1) };
}

/** Run an action with a busy flag; shows a toast on success or failure. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (action, success) => {
      setBusy(true);
      try {
        const result = await action();
        if (success) toast(success);
        return { ok: true, result };
      } catch (err) {
        toast(errorMessage(err), 'bad');
        return { ok: false, error: err };
      } finally {
        setBusy(false);
      }
    },
    [toast]
  );
  return { busy, run };
}

/** A labelled drop-down for a row of filters: options are { id, label } or { id, name } (PEER-51). */
export function FilterSelect({ label, value, onChange, all, options }) {
  return (
    <label className="f-sel">
      <span>{label}</span>
      <select className="in" value={value} onChange={(e) => onChange(e.target.value)}>
        {all && <option value="all">{all}</option>}
        {options.map((o) => <option key={o.id} value={o.id}>{o.label || o.name}</option>)}
      </select>
    </label>
  );
}

export const formatDate = (ms) =>
  ms == null ? '—' : new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const formatDateTime = (ms) =>
  ms == null
    ? '—'
    : new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
