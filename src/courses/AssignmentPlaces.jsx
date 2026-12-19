// What a lecturer sees under an assignment: places taken, work submitted, and the one code or
// link students use.
import React, { useState } from 'react';
import { placesOf } from './courseList';
import { joinLink } from './joinCode';
import { ConfirmButton } from './formParts';
import { errorText } from './viewState';

export default function AssignmentPlaces({ assignment: a, groups, closed, t, ui, onUpdate, onAddGroup, pushToast }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const { taken, places, submitted } = placesOf(a, groups);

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

  return (
    <div className={`mt-3 pt-3 border-t grid gap-3 ${ui.divider}`}>
      <p className="m-0 text-sm font-semibold">
        {a.individual
          ? <>{t('studentsStarted', { count: taken })} · {t('studentsSubmitted', { submitted, total: groups.length })}</>
          : <>{t('placesTaken', { taken, places })} · {t('groupsSubmitted', { submitted, total: groups.length })}</>}
      </p>
      {!closed && (
        <div>
          <div className={`text-xs font-semibold ${ui.sub}`}>{t('assignmentCode')}</div>
          <div className="font-mono text-lg font-bold tracking-[0.15em] select-all">{a.joinCode}</div>
          <p className={`m-0 text-xs ${ui.sub}`}>{t(!a.joinOpen ? 'joiningOff' : a.individual ? 'assignmentCodeHelpIndividual' : 'assignmentCodeHelp')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={ui.ghostBtn} onClick={() => copy(a.joinCode)}>{t('copyCode')}</button>
            <button type="button" className={ui.ghostBtn} onClick={() => copy(joinLink(window.location.origin, import.meta.env.BASE_URL, a.joinCode))}>{t('copyLink')}</button>
            <button type="button" className={ui.ghostBtn} disabled={busy} onClick={() => run(() => onUpdate({ joinOpen: !a.joinOpen }))}>
              {t(a.joinOpen ? 'stopJoining' : 'allowJoining')}
            </button>
            <ConfirmButton ui={ui} disabled={busy} label={t('newCode')} confirmLabel={t('newCodeConfirm')} onConfirm={() => run(() => onUpdate({ newCode: true }))} />
            {!a.individual && <button type="button" className={ui.ghostBtn} disabled={busy} onClick={() => run(onAddGroup)}>{t('addGroup')}</button>}
          </div>
        </div>
      )}
      {/* PEER-65: may change at any time, also after the deadline, while the work is marked. */}
      <div className="flex flex-wrap items-center gap-2">
        <p className={`m-0 text-xs ${ui.sub}`}>{t(a.anonymousMarking === false ? 'anonOff' : 'anonOn')}</p>
        <button type="button" className={ui.ghostBtn} disabled={busy} onClick={() => run(() => onUpdate({ anonymousMarking: a.anonymousMarking === false }))}>
          {t(a.anonymousMarking === false ? 'anonTurnOn' : 'anonTurnOff')}
        </button>
      </div>
      {error && <p role="alert" className={`m-0 text-sm font-medium ${ui.error}`}>{error}</p>}
    </div>
  );
}
