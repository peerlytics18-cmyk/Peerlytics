// Profile settings for college admins and super admins (PEER-35): their name, the theme and
// their password. Email and role are shown, not edited: roles change only through the backend.
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { updateUserPreferences, updateUserProfile } from '../firebase/firestoreService';
import ChangePasswordForm from '../components/ChangePasswordForm';
import { cleanName, MAX_NAME } from '../utils/ownership';
import { THEMES, THEME_LABELS } from '../utils/theme';
import { Button, Field, Modal, errorMessage, useToast } from './ui';

export default function AdminProfile({ user, roleLabel, theme, setTheme, darkMode, onClose }) {
  const { refreshProfile } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.name || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const saveName = async (e) => {
    e.preventDefault();
    const clean = cleanName(name);
    if (!clean) return setError(`Use 1 to ${MAX_NAME} characters.`);
    setBusy(true);
    try {
      await updateUserProfile(user.uid, { name: clean });
      await refreshProfile?.();
      setError('');
      toast?.('Your name is saved.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const chooseTheme = (value) => {
    setTheme(value);
    updateUserPreferences(user.uid, { theme: value }).catch(() => toast?.('Saved on this device only.'));
  };

  return (
    <Modal title="Profile settings" onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <form onSubmit={saveName}>
        <Field label="Name" error={error}>
          <input value={name} maxLength={MAX_NAME} onChange={(e) => setName(e.target.value)} />
        </Field>
        <p className="s">{user?.email} · {roleLabel}</p>
        <Button type="submit" disabled={busy || cleanName(name) === user?.name}>{busy ? 'Saving…' : 'Save name'}</Button>
      </form>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: '18px 0 0' }}>
        <legend style={{ fontWeight: 700, marginBottom: 8 }}>Theme</legend>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {THEMES.map((value) => (
            <label key={value} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="radio" name="admin-theme" checked={theme === value} onChange={() => chooseTheme(value)} />
              {THEME_LABELS[value]}
            </label>
          ))}
        </div>
      </fieldset>
      <h3 style={{ margin: '20px 0 6px', fontSize: 14 }}>Change password</h3>
      <ChangePasswordForm user={user} darkMode={darkMode} />
    </Modal>
  );
}
