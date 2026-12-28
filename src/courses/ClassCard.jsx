// One class as its lecturer sees it: both codes, the invite link, its members and settings.
import React, { useState } from 'react';
import { joinLink } from './joinCode';
import { errorText } from './viewState';
import { ConfirmButton } from './formParts';

function Code({ label, code, hint, ui, children }) {
  return (
    <div className={`rounded-lg border px-3 py-2 ${ui.divider}`}>
      <div className={`text-xs font-semibold ${ui.sub}`}>{label}</div>
      <div className="font-mono text-lg font-bold tracking-[0.15em] select-all">{code}</div>
      {hint && <p className={`m-0 text-xs ${ui.sub}`}>{hint}</p>}
      <div className="mt-2 flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export default function ClassCard({ api, item, t, ui, uid, pushToast, onChange, onGone }) {
  const [members, setMembers] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast(t('copied'));
    } catch {
      pushToast(t('copyFailed'));
    }
  };
  const update = (body) => run(async () => onChange(await api.updateClass(item.id, body)));
  const toggleMembers = () => (members ? setMembers(null) : run(async () => setMembers(await api.listClassMembers(item.id))));
  const removeMember = (m) => run(async () => {
    await api.removeClassMember(item.id, m.uid);
    if (m.uid === uid) {
      pushToast(t('left', { className: item.name }));
      onGone(item.id);
      return;
    }
    setMembers((list) => list.filter((x) => x.uid !== m.uid));
    if (m.role === 'student') onChange({ ...item, studentCount: Math.max(0, item.studentCount - 1) });
    pushToast(t('removed', { name: m.name, className: item.name }));
  });
  const archive = () => run(async () => {
    await api.archiveClass(item.id);
    onChange({ ...item, archived: true, canArchive: false });
    pushToast(t('classArchived', { name: item.name }));
  });
  const restore = () => run(async () => {
    await api.restoreClass(item.id);
    onChange({ ...item, archived: false, canArchive: true });
    pushToast(t('classRestored', { name: item.name }));
  });

  const listId = `class-members-${item.id}`;
  return (
    <li className={ui.card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h3 className="m-0 text-lg font-bold">{item.name}</h3>
        <span className={`text-xs ${ui.sub}`}>
          {item.studentCount === 1 ? t('studentCountOne') : t('studentCount', { count: item.studentCount })}
          {!item.archived && !item.joinEnabled && <> · <strong className={ui.error}>{t('joiningOff')}</strong></>}
        </span>
      </div>
      <p className={`m-0 mb-3 text-xs ${ui.sub}`}>{t('classLecturers', { names: item.lecturerNames.join(', ') })}</p>

      {item.archived ? (
        <div className={`mb-3 rounded-lg border px-3 py-2 text-sm ${ui.pill}`}>
          <strong>{t('archived')}</strong> · {t('archiveRetained')}
        </div>
      ) : <div className="grid gap-3 sm:grid-cols-2">
        <Code label={t('studentCode')} code={item.joinCode} ui={ui}>
          <button type="button" className={ui.ghostBtn} onClick={() => copy(item.joinCode)}>{t('copyCode')}</button>
          <button type="button" className={ui.ghostBtn} onClick={() => copy(joinLink(window.location.origin, import.meta.env.BASE_URL, item.joinCode))}>{t('copyLink')}</button>
        </Code>
        <Code label={t('lecturerCode')} code={item.lecturerCode} hint={t('lecturerCodeHelp')} ui={ui}>
          <button type="button" className={ui.ghostBtn} onClick={() => copy(item.lecturerCode)}>{t('copyCode')}</button>
        </Code>
      </div>}

      {!item.archived && <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={ui.ghostBtn} disabled={busy} onClick={toggleMembers} aria-expanded={members !== null} aria-controls={listId}>
          {t(members ? 'hideMembers' : 'showMembers')}
        </button>
        <button type="button" className={ui.ghostBtn} disabled={busy} onClick={() => update({ joinEnabled: !item.joinEnabled })}>
          {t(item.joinEnabled ? 'stopJoining' : 'allowJoining')}
        </button>
        <ConfirmButton ui={ui} disabled={busy} label={t('newCodes')} confirmLabel={t('newCodesConfirm')} onConfirm={() => update({ newCodes: true })} />
        {item.isOwner
          ? <ConfirmButton ui={ui} disabled={busy} label={t('deleteClass')} confirmLabel={t('deleteConfirm')} description={t('deleteClassWarning')} cancelLabel={t('cancel')} onConfirm={remove} />
          : <ConfirmButton ui={ui} disabled={busy} label={t('leave')} confirmLabel={t('leaveConfirm')} onConfirm={() => removeMember({ uid })} />}
      </div>}
      {!item.archived && item.isOwner && !item.canArchive && <p className={`m-0 mt-2 text-xs ${ui.sub}`}>{t('archiveHelp')}</p>}
      {item.archived && item.isOwner && <button type="button" className={`${ui.ghostBtn} mt-3`} disabled={busy} onClick={restore}>{t('restoreClass')}</button>}
      {error && <p role="alert" className={`m-0 mt-3 text-sm font-medium ${ui.error}`}>{error}</p>}

      {members && (
        <ul id={listId} className={`m-0 mt-3 p-0 pt-3 list-none grid gap-2 border-t ${ui.divider}`}>
          {members.map((m) => (
            <li key={m.uid} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate">{m.name}{m.uid === uid ? ` (${t('you')})` : ''}</span>
                <span className={`block truncate text-xs ${ui.sub}`}>{m.email}</span>
              </span>
              {m.role === 'student'
                ? <ConfirmButton ui={ui} disabled={busy} label={t('remove')} aria-label={`${t('remove')} ${m.name}`} confirmLabel={t('removeConfirm')} onConfirm={() => removeMember(m)} />
                : <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${ui.pill}`}>{t('roleLecturer')}</span>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
