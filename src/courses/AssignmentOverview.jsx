// PEER-59: a lecturer's view of one assignment across its groups: who started, writing time and
// edits, tasks, hand-in, graded and released. Counts only; the work itself opens after hand-in.
import React, { useCallback, useState } from 'react';
import { ConfirmButton } from './formParts';
import { errorText } from './viewState';
import { minutesText, overviewSummary } from './overview';

const yes = (on, t) => (on ? t('ovYes') : t('ovNo'));

export default function AssignmentOverview({ assignment, t, ui, actions }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await actions.overview(assignment.id));
    } catch (err) {
      setError(errorText(t, err));
    }
  }, [actions, assignment.id, t]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) load();
  };

  const releaseAll = async () => {
    setBusy(true);
    setError(null);
    try {
      await actions.releaseAll(assignment.id);
      await load();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const sum = data ? overviewSummary(data) : null;
  const cell = 'px-2 py-1.5 text-left align-top';
  return (
    <div className={`mt-3 pt-3 border-t ${ui.divider}`}>
      <button type="button" className={ui.ghostBtn} aria-expanded={open} onClick={toggle}>
        {open ? t('ovHide') : t('ovShow')}
      </button>
      {open && (
        <div className="mt-3 grid gap-3">
          {error && <p role="alert" className={`m-0 text-xs font-medium ${ui.error}`}>{error}</p>}
          {!data && !error && <p role="status" className={`m-0 text-xs ${ui.sub}`}>{t('loading')}</p>}
          {sum && (
            <>
              <p className="m-0 text-sm" data-testid="overview-summary">
                {t('ovSummary', { handedIn: sum.handedIn, groups: sum.groups, graded: sum.graded, students: sum.students, released: sum.released })}
              </p>
              {sum.waitingRelease > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <ConfirmButton ui={ui} disabled={busy} label={t('ovRelease', { count: sum.waitingRelease })} confirmLabel={t('ovReleaseConfirm')} onConfirm={releaseAll} />
                  <span className={`text-xs ${ui.sub}`}>{t('ovReleaseHelp')}</span>
                </div>
              )}
              {sum.notStarted.length > 0 && (
                <section aria-label={t('ovNotStarted')}>
                  <h3 className="m-0 mb-1 text-sm font-semibold">{t('ovNotStarted')} ({sum.notStarted.length})</h3>
                  <p className={`m-0 mb-1 text-xs ${ui.sub}`}>{t('ovNotStartedHelp')}</p>
                  <ul className="m-0 pl-5 text-sm">
                    {sum.notStarted.map((s) => <li key={s.uid}>{s.name}{s.group && <span className={ui.sub}> · {s.group}</span>}</li>)}
                  </ul>
                </section>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <caption className="sr-only">{t('ovCaption', { title: assignment.title })}</caption>
                  <thead>
                    <tr className={`border-b ${ui.divider}`}>
                      {['ovStudent', 'ovStarted', 'ovTime', 'ovEdits', 'ovTasks', 'ovHandedIn', 'ovGraded', 'ovReleased'].map((k) => (
                        <th key={k} scope="col" className={`${cell} font-semibold`}>{t(k)}</th>
                      ))}
                    </tr>
                  </thead>
                  {data.groups.map((g) => (
                    <tbody key={g.id}>
                      {!g.individual && (
                        <tr><th scope="rowgroup" colSpan={8} className={`${cell} pt-3 font-semibold`}>{g.name}</th></tr>
                      )}
                      {g.students.map((s) => (
                        <tr key={s.uid} className={`border-b ${ui.divider}`}>
                          <th scope="row" className={`${cell} font-normal`}>{s.name}</th>
                          <td className={cell}>{yes(s.started, t)}</td>
                          <td className={cell}>{minutesText(s.minutes)}</td>
                          <td className={cell}>{s.edits}</td>
                          <td className={cell}>{s.tasksAssigned ? `${s.tasksDone} / ${s.tasksAssigned}` : '–'}</td>
                          <td className={cell}>{yes(g.handedIn, t)}</td>
                          <td className={cell}>{g.handedInToYou ? yes(s.graded, t) : '–'}</td>
                          <td className={cell}>{g.handedIn ? yes(g.released, t) : '–'}</td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
              <p className={`m-0 text-xs ${ui.sub}`}>{t('ovPrivacy')}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
