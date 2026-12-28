// PEER-45: Settings, the same screen for students, lecturers, college admins and super admins
// (it replaced ProfilePanel and AdminProfile). Opened from the name chip and from the bell.
import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { changeMyName } from '../api';
import ChangePasswordForm from '../components/ChangePasswordForm';
import DeleteAccountForm from '../components/DeleteAccountForm';
import Dialog, { ConfirmDialog } from '../components/Dialog';
import { useAuth } from '../context/AuthContext';
import PushSetting from '../notifications/PushSetting';
import { getAvatarColor, getInitials } from '../utils/avatarHelpers';
import { NAME_CHANGE_DAYS, nextNameChange } from '../utils/nameChange';
import { MAX_NAME, cleanName } from '../utils/ownership';
import { THEMES, THEME_LABELS } from '../utils/theme';
import TwoStepSetting from './TwoStepSetting';
import { DownloadMyData, SignOutEverywhere } from './AccountTools';
import WeeklyDigestSetting from './WeeklyDigestSetting';
import { settingsTabs } from './settingsTabs';

const ROLE_LABEL = { student: 'Student', lecturer: 'Lecturer', collegeAdmin: 'Institution admin', superAdmin: 'Super admin' };
const LANGUAGE_LABELS = { en: 'English', dz: 'རྫོང་ཁ (Dzongkha)' };
const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function NameSetting({ user, darkMode, onMessage }) {
  const { refreshProfile } = useAuth();
  const [name, setName] = useState(user.name || '');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clean = cleanName(name);
  const waitUntil = nextNameChange(user.nameChangedAt);

  const submit = (e) => {
    e.preventDefault();
    if (!clean) return setError(`Use 1 to ${MAX_NAME} characters.`);
    setError('');
    return setAsking(true);
  };
  const save = async () => {
    setBusy(true);
    try {
      await changeMyName(clean);
      onMessage(`Your name is now ${clean}.`);
      await refreshProfile();
    } catch (err) {
      setError(err.message || 'Your name could not be changed. Try again.');
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  return (
    <form className="st-card" onSubmit={submit} aria-label="Change your name">
      <h3><label htmlFor="settings-name">Your name</label></h3>
      <p id="settings-name-hint">
        {waitUntil
          ? `You changed your name recently. You can change it again on ${day(waitUntil)}.`
          : `This is how classmates and lecturers see you. You can change it once every ${NAME_CHANGE_DAYS} days.`}
      </p>
      <input
        id="settings-name"
        className="st-in"
        value={name}
        maxLength={MAX_NAME}
        disabled={Boolean(waitUntil) || busy}
        onChange={(e) => setName(e.target.value)}
        aria-describedby="settings-name-hint"
        autoComplete="name"
      />
      {error && <p className="pd-err" role="alert">{error}</p>}
      {!waitUntil && (
        <div className="st-row">
          <button type="submit" className="pd-btn is-main" disabled={busy || name.trim() === user.name}>Change name</button>
        </div>
      )}
      {asking && (
        <ConfirmDialog title="Change your name?" confirmLabel={busy ? 'Saving…' : 'Change name'} busy={busy} darkMode={darkMode} onClose={() => setAsking(false)} onConfirm={save}>
          <p>From <strong>{user.name}</strong> to <strong>{clean}</strong>.</p>
          <p>You can’t change it again for {NAME_CHANGE_DAYS} days, so check the spelling.</p>
        </ConfirmDialog>
      )}
    </form>
  );
}

/**
 * @param {{ user: object, darkMode: boolean, theme: string, language?: string, initialTab?: string,
 *   onPreferences: (change: { theme?: string, language?: string }) => void, onClose: () => void }} props
 *   language is left out on the admin screens, which are in English only.
 */
export default function SettingsPanel({ user, darkMode, theme, language, initialTab = 'profile', onPreferences, onShowTour = null, onClose }) {
  const tabs = settingsTabs(user.role);
  const [tab, setTab] = useState(initialTab);
  const [message, setMessage] = useState('');
  const [languageDialogOpen, setLanguageDialogOpen] = useState(false);
  const refs = useRef({});
  const initials = getInitials(user.name);
  const open = (id) => {
    setTab(id);
    setMessage('');
  };
  const onKey = (e, i) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = tabs[(i + step + tabs.length) % tabs.length];
    open(next.id);
    refs.current[next.id]?.focus();
  };

  return (
    <Dialog title="Settings" size="large" darkMode={darkMode} onClose={onClose}>
      <div className="st">
        <div className="st-nav" role="tablist" aria-label="Settings sections">
          {tabs.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => { refs.current[t.id] = el; }}
              id={`st-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              aria-controls="st-panel"
              tabIndex={tab === t.id ? 0 : -1}
              data-autofocus={tab === t.id ? true : undefined}
              onClick={() => open(t.id)}
              onKeyDown={(e) => onKey(e, i)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="st-main" id="st-panel" role="tabpanel" aria-labelledby={`st-tab-${tab}`}>
          <div role="status">{message && <p className="st-ok">{message}</p>}</div>

          {tab === 'profile' && (
            <>
              <div className="st-card st-who">
                <span className="st-face" style={{ background: getAvatarColor(initials) }} aria-hidden="true">{initials}</span>
                <div><strong>{user.name}</strong><span>{user.email} · {ROLE_LABEL[user.role] || 'Member'}</span></div>
              </div>
              <NameSetting key={user.name} user={user} darkMode={darkMode} onMessage={setMessage} />
              {user.role === 'student' && (
                <p className="st-hint">
                  Do you run a college, university or school?{' '}
                  <Link to="/register-institution" style={{ color: 'var(--accent)', fontWeight: 600 }}>Register your institution</Link>
                </p>
              )}
              <DownloadMyData onMessage={setMessage} />
            </>
          )}

          {tab === 'security' && (
            <>
              <section className="st-card" aria-labelledby="password-title">
                <h3 id="password-title">Password</h3>
                <ChangePasswordForm user={user} darkMode={darkMode} />
              </section>
              <TwoStepSetting user={user} darkMode={darkMode} onMessage={setMessage} />
              <SignOutEverywhere darkMode={darkMode} />
            </>
          )}

          {tab === 'notifications' && (
            <>
              <PushSetting uid={user.uid} onMessage={setMessage} />
              {user.role === 'lecturer' && <WeeklyDigestSetting user={user} onMessage={setMessage} />}
            </>
          )}

          {tab === 'appearance' && (
            <>
              <fieldset className="st-choices st-card">
                <legend>Theme</legend>
                {THEMES.map((value) => (
                  <label key={value} className={theme === value ? 'on' : ''}>
                    <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => onPreferences({ theme: value })} />
                    {THEME_LABELS[value]}
                  </label>
                ))}
              </fieldset>
              {language && (
                <section className="st-card">
                  <h3>{language === 'dz' ? 'སྐད་ཡིག།' : 'App language'}</h3>
                  <p className="st-hint">{language === 'dz'
                    ? 'Peerlytics གི་མཐོང་སྣང་སྐད་ཡིག་སོར་བསྒྱུར་འབད།'
                    : 'Choose the language used for Peerlytics menus and screens.'}</p>
                  <p className="st-hint">{language === 'dz'
                    ? 'རྫོང་ཁ་འབྲི་ནི་ལུ་རྫོང་ཁའི་ཀི་བོརཌ་སྤྱོད། འབྲི་བའི་དུས་ཡུན་དང་པར་སྐྲུན་གྱི་བྱ་བ་ཚུ་བཀོད་འདི་འོང་། རྫོང་ཁའི་ཚིག་ཡིག་ལུ་རང་འགུལ་དབྱེ་ཞིབ་མེད།'
                    : 'You can write Dzongkha with a Dzongkha keyboard. Writing time and recorded paste events are tracked; automated language analysis is not available for Dzongkha.'}</p>
                  <button type="button" className="pd-btn" onClick={() => setLanguageDialogOpen(true)}>
                    {LANGUAGE_LABELS[language] || LANGUAGE_LABELS.en} · {language === 'dz' ? 'སོར་བསྒྱུར' : 'Change'}
                  </button>
                </section>
              )}
              <p className="st-hint">Saved to your account, so it follows you to other devices.</p>
              {onShowTour && (
                <section className="st-card">
                  <h3>Tour</h3>
                  <p className="st-hint">The short tour from your first sign-in.</p>
                  <button type="button" className="pd-btn" onClick={onShowTour}>Show the tour again</button>
                </section>
              )}
            </>
          )}

          {tab === 'account' && (
            <section className="st-card" aria-labelledby="delete-title">
              <h3 id="delete-title">Delete my account</h3>
              <DeleteAccountForm user={user} darkMode={darkMode} />
            </section>
          )}
        </div>
      </div>
      {languageDialogOpen && (
        <Dialog title={language === 'dz' ? 'སྐད་ཡིག་གདམ་ཁ' : 'Choose app language'} size="small" darkMode={darkMode} onClose={() => setLanguageDialogOpen(false)}>
          <p className="st-hint">{language === 'dz' ? 'མཐོང་སྣང་གི་སྐད་ཡིག་གདམ།' : 'The language preference is saved to your account.'}</p>
          <div className="st-row" role="group" aria-label="App language">
            {Object.entries(LANGUAGE_LABELS).map(([value, label]) => (
              <button key={value} type="button" className={`pd-btn ${language === value ? 'is-main' : ''}`} aria-pressed={language === value}
                onClick={() => { onPreferences({ language: value }); setLanguageDialogOpen(false); }}>
                {label}
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </Dialog>
  );
}
