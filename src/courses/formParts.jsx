// Small pieces shared by the class and module forms.
import React, { useEffect, useState } from 'react';
import { errorText } from './viewState';

export function useSubmit(t) {
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const run = async (fn) => {
    setBusy(true);
    setFormError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setFormError(errorText(t, err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, formError, run };
}

export function Field({ id, label, error, hint, ui, children }) {
  return (
    <div>
      <label htmlFor={id} className={ui.label}>{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className={`mt-1 text-xs ${ui.sub}`}>{hint}</p>}
      {error && <p id={`${id}-error`} className={`mt-1 text-xs font-medium ${ui.error}`}>{error}</p>}
    </div>
  );
}

// aria props for an input inside <Field>
export const describe = (id, { error, hint, extra } = {}) => {
  const ids = [hint && `${id}-hint`, error && `${id}-error`, extra].filter(Boolean).join(' ');
  return { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': ids || undefined };
};

export function FormFooter({ ui, busy, disabled, label, busyLabel, formError, describedBy, children }) {
  return (
    <>
      {formError && <p role="alert" className={`m-0 text-sm font-medium ${ui.error}`}>{formError}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.primaryBtn} disabled={disabled || busy} aria-describedby={describedBy}>
          {busy ? busyLabel : label}
        </button>
        {children}
      </div>
    </>
  );
}

/** A button that asks once more before it acts: the first press only changes its text. */
export function ConfirmButton({ label, confirmLabel, onConfirm, ui, disabled, description, cancelLabel = 'Cancel', 'aria-label': ariaLabel }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return undefined;
    if (description) return undefined;
    const timer = setTimeout(() => setAsking(false), 5000);
    return () => clearTimeout(timer);
  }, [asking, description]);
  if (asking && description) {
    return (
      <div className={`w-full rounded-lg border p-3 ${ui.notice}`} role="group" aria-label={label}>
        <p className="m-0 mb-3 text-sm">{description}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={disabled} className={`${ui.ghostBtn} ${ui.error}`} onClick={() => { setAsking(false); onConfirm(); }}>{confirmLabel}</button>
          <button type="button" disabled={disabled} className={ui.ghostBtn} onClick={() => setAsking(false)}>{cancelLabel}</button>
        </div>
      </div>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={asking || !ariaLabel ? undefined : ariaLabel}
      onClick={() => {
        if (asking) onConfirm();
        setAsking(!asking);
      }}
      className={`${ui.ghostBtn} ${asking ? ui.error : ''}`}
    >
      {asking ? confirmLabel : label}
    </button>
  );
}
