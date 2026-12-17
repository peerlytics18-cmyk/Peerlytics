// PEER-42: "Delete my account" in Profile settings, for students and lecturers. Admin accounts
// are deleted by another admin. The server refuses a lecturer who still owns classes or modules
// (their institution admin chooses who takes them over) and asks for a fresh sign-in.
import React, { useState } from 'react';
import { PasswordInput, FieldError } from './AuthFields';
import AuthAlert from './AuthAlert';
import { useCodePrompt } from './useCodePrompt';
import { deleteMyAccount } from '../firebase/authService';
import { deleteOwnAccount } from '../api';
import { deleteAccountErrors, deleteAccountMessage } from '../utils/signupLogic';
import { authSubtitleStyle } from './authStyles';

export default function DeleteAccountForm({ user, darkMode, onDeleted }) {
  const hasPassword = Boolean(user?.hasPassword);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { withCode, codePrompt } = useCodePrompt(darkMode);

  const submit = async (e) => {
    e.preventDefault();
    const problems = deleteAccountErrors({ password, confirm, hasPassword });
    setErrors(problems);
    setError('');
    if (Object.keys(problems).length) return;
    setBusy(true);
    try {
      await withCode((askCode) => deleteMyAccount(hasPassword ? password : null, deleteOwnAccount, askCode));
      onDeleted?.();
    } catch (err) {
      setError(deleteAccountMessage(err));
      setBusy(false);
    }
  };

  const input = `w-full px-3 py-2.5 rounded-lg border outline-none ${darkMode ? 'bg-white/5 text-ink-100 border-ink-700' : 'bg-slate-50 text-slate-900 border-slate-200'}`;
  return (
    <form onSubmit={submit} aria-label="Delete my account" className="mt-3 grid gap-3">
      {codePrompt}
      <p style={{ ...authSubtitleStyle(darkMode), fontSize: 13, lineHeight: 1.5, margin: 0 }}>
        Your sign-in, profile and notifications are deleted, and you leave your workspaces and class. Work already handed in stays with
        your group and lecturer, as the privacy notice says. This can’t be undone.
      </p>
      <AuthAlert type="error" message={error} />
      {hasPassword && (
        <div>
          <PasswordInput id="delete-password" label="Your password" value={password} onChange={setPassword} autoComplete="current-password" darkMode={darkMode} error={errors.password} />
        </div>
      )}
      <label className="block text-sm">
        <span className="block mb-1 font-semibold">Type DELETE to confirm</span>
        <input className={input} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" aria-invalid={errors.confirm ? true : undefined} />
        <FieldError message={errors.confirm} />
      </label>
      <button type="submit" disabled={busy} className="px-4 py-2.5 rounded-lg text-sm font-bold text-white bg-rose-700 hover:bg-rose-800 disabled:opacity-60">
        {busy ? 'Deleting…' : hasPassword ? 'Delete my account' : 'Confirm with Google and delete'}
      </button>
    </form>
  );
}
