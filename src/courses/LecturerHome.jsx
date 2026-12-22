// PEER-37: the top of a lecturer's home page. Their classes with student counts, work waiting
// for review and the next deadlines, each with a way to go there. Shown only when the course
// API is available; the counts come from the same calls as the Modules tab. PEER-74: a fourth tile
// shows the lecturer's own AI-check words this semester; it is left out if that call fails.
import React, { useEffect, useState } from 'react';
import { formatDateTime } from '../utils/workspaceHelpers';
import { courseText } from './strings';
import { courseTheme } from './courseTheme';
import { aiWordsSummary, lecturerSummary } from './courseList';
import { errorText } from './viewState';

function Tile({ ui, title, children, action }) {
  return (
    <section className={`${ui.card} flex flex-col gap-3`} aria-label={title}>
      <h2 className="m-0 text-sm font-bold">{title}</h2>
      <div className="flex-1 text-sm">{children}</div>
      {action}
    </section>
  );
}

export default function LecturerHome({ api, language = 'en', darkMode = false, submissions = [], onGo = () => {} }) {
  const t = courseText(language);
  const ui = courseTheme(darkMode);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [aiWords, setAiWords] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([api.listClasses(), api.listMyCourses()])
      .then(([classes, courses]) => active && setData({ classes, courses }))
      .catch((err) => active && setError(err));
    api.getMyAiWords?.()
      .then((out) => active && setAiWords(out))
      .catch(() => {}); // only this tile is left out
    return () => { active = false; };
  }, [api]);

  if (error) return <p role="alert" className={`m-0 mb-6 text-sm ${ui.error}`}>{errorText(t, error)}</p>;
  if (!data) return <p role="status" className={`m-0 mb-6 text-sm ${ui.sub}`}>{t('loading')}</p>;
  const s = lecturerSummary({ ...data, submissions });
  const ai = aiWordsSummary(aiWords, data.courses);
  const n = (v) => Number(v || 0).toLocaleString('en-IN');
  const go = (tab, label) => <div><button type="button" className={ui.ghostBtn} onClick={() => onGo(tab)}>{label}</button></div>;

  return (
    <div className={`mb-8 ${ui.txt}`}>
      <h2 className="m-0 mb-3 text-lg font-bold">{t('homeTitle')}</h2>
      <div className={`grid gap-4 md:grid-cols-2 ${ai ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
        <Tile ui={ui} title={t('homeClasses')} action={go('courses', t('homeOpenModules'))}>
          {s.classes.length === 0 ? (
            <p className={`m-0 ${ui.sub}`}>{t('homeNoClasses')}</p>
          ) : (
            <>
              <p className="m-0 mb-2 text-2xl font-bold tabular-nums">{s.students}</p>
              <p className={`m-0 mb-2 text-xs ${ui.sub}`}>{t('homeStudentsIn', { count: s.classes.length })}</p>
              <ul className="m-0 p-0 list-none grid gap-1">
                {s.classes.map((c) => (
                  <li key={c.id} className="flex justify-between gap-2">
                    <span className="font-semibold">{c.name}</span>
                    <span className={`tabular-nums ${ui.sub}`}>{c.students === 1 ? t('studentCountOne') : t('studentCount', { count: c.students })}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Tile>
        <Tile ui={ui} title={t('homeWaiting')} action={go('storage', t('homeReview'))}>
          <p className="m-0 mb-2 text-2xl font-bold tabular-nums">{s.waiting}</p>
          <p className={`m-0 text-xs ${ui.sub}`}>{s.waiting === 0 ? t('homeNothingWaiting') : t('homeWaitingHelp')}</p>
          {s.waiting > 0 && <p className={`m-0 mt-2 text-xs ${ui.sub}`}>Open the inbox to review and release grades.</p>}
        </Tile>
        <Tile ui={ui} title={t('upcoming')} action={go('calendar', t('homeCalendar'))}>
          {s.deadlines.length === 0 ? (
            <p className={`m-0 ${ui.sub}`}>{t('noUpcoming')}</p>
          ) : (
            <ul className="m-0 p-0 list-none grid gap-2">
              {s.deadlines.map((c) => (
                <li key={c.id}>
                  <span className="block font-semibold break-words">{c.nextAssignment.title}</span>
                  <span className={`block text-xs ${ui.sub}`}>{c.code} · {c.className} · {formatDateTime(c.nextAssignment.deadline)}</span>
                </li>
              ))}
            </ul>
          )}
        </Tile>
        {ai && (
          <Tile ui={ui} title={t('homeAiWords')}>
            {!ai.running ? (
              <p className={`m-0 ${ui.sub}`}>{t('homeAiNoSub')}</p>
            ) : (
              <>
                <p className="m-0 mb-1 text-2xl font-bold tabular-nums">{n(ai.words)}</p>
                <p className={`m-0 mb-2 text-xs ${ui.sub}`}>{t('homeAiWordsHelp', { checks: n(ai.checks) })}</p>
                {ai.modules.length > 0 && (
                  <ul className="m-0 mb-2 p-0 list-none grid gap-1">
                    {ai.modules.map((m) => (
                      <li key={m.id} className="flex justify-between gap-2"><span className="font-semibold">{m.name}</span><span className={`tabular-nums ${ui.sub}`}>{n(m.words)}</span></li>
                    ))}
                  </ul>
                )}
                <p className={`m-0 text-xs ${ai.low ? ui.error : ui.sub}`}>{ai.low ? t('homeAiPoolLow') : t('homeAiPool', { left: n(ai.left), total: n(ai.total), percent: ai.percent })}</p>
              </>
            )}
          </Tile>
        )}
      </div>
    </div>
  );
}
