// The Modules tab. A student joins one class with a code and sees that class's modules; a
// lecturer runs classes (1IT, 4EE...) and adds modules to them. Opening a module shows CoursePage.
// `api` is courseApi from src/api.
import React, { useCallback, useEffect, useId, useState } from 'react';
import { formatDateTime } from '../utils/workspaceHelpers';
import { isCourseApiReady } from './courseApi';
import { courseText } from './strings';
import { bannerStyle, courseTheme } from './courseTheme';
import { errorText, listViewState } from './viewState';
import { readPendingJoinCode, savePendingJoinCode } from './joinCode';
import { filterCourses, upcomingDeadlines } from './courseList';
import { CreateCourseForm } from './CourseForms';
import { CreateClassForm, JoinClassForm } from './ClassForms';
import ClassCard from './ClassCard';
import CoursePage from './CoursePage';
import GroupPicker from './GroupPicker';

function UnavailableNotice({ t, ui }) {
  return (
    <div role="status" className={`border border-l-4 border-l-amber-400 rounded-xl px-4 py-3 mb-5 ${ui.notice}`}>
      <span className={`inline-block text-[11px] font-bold uppercase tracking-[0.06em] rounded-full px-2 py-0.5 ${ui.noticeBadge}`}>
        {t('notAvailableYet')}
      </span>
      <p className="m-0 mt-2 text-sm">{t('unavailableBody')}</p>
    </div>
  );
}

function ModuleCards({ courses, t, ui, onOpen }) {
  return (
    <ul className="m-0 p-0 list-none grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {courses.map((c) => (
        <li key={c.id}>
          <button
            type="button"
            onClick={() => onOpen(c.id)}
            aria-label={t('openCourse', { title: `${c.title} (${c.className})` })}
            className={`w-full h-full text-left border rounded-xl overflow-hidden p-0 cursor-pointer transition hover:shadow-soft hover:-translate-y-0.5 ${ui.tabBar} ${ui.focus}`}
          >
            <span className="flex items-end justify-between gap-2 h-20 px-4 py-3 text-white" style={bannerStyle(c.code)}>
              <span className="text-lg font-extrabold tracking-wide truncate">{c.code}</span>
              <span className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold rounded-full px-2 py-0.5 bg-black/35">{c.className}</span>
                {c.archived && <span className="text-[11px] font-bold rounded-full px-2 py-0.5 bg-white/20">{t('archived')}</span>}
              </span>
            </span>
            <span className="block px-4 py-3">
              <span className={`block text-sm font-bold ${ui.txt}`}>{c.title}</span>
              <span className={`block text-xs mt-1 truncate ${ui.sub}`}>{c.lecturerName || t('noLecturer')}</span>
              {c.nextAssignment && (
                <span className={`block text-xs mt-2 ${ui.sub}`}>
                  {t('nextDue', { title: c.nextAssignment.title, date: formatDateTime(c.nextAssignment.deadline) })}
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Upcoming({ courses, t, ui, onOpen }) {
  const items = upcomingDeadlines(courses);
  return (
    <section aria-labelledby="upcoming-heading" className={ui.card}>
      <h2 id="upcoming-heading" className="m-0 mb-3 text-base font-bold">{t('upcoming')}</h2>
      {items.length === 0 ? <p className={`m-0 text-sm ${ui.sub}`}>{t('noUpcoming')}</p> : (
        <ul className="m-0 p-0 list-none grid gap-2">
          {items.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onOpen(c.id)} className={`w-full text-left bg-transparent border-0 p-1 rounded cursor-pointer ${ui.txt} ${ui.focus}`}>
                <span className="block text-sm font-semibold">{c.nextAssignment.title}</span>
                <span className={`block text-xs ${ui.sub}`}>{c.code} · {c.className} · {formatDateTime(c.nextAssignment.deadline)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function CoursesPanel({
  api = null, language = 'en', darkMode = false, isLecturer = false, uid = null, pushToast = () => {}, onOpenWorkspace, onClassJoined,
  // PEER-42: the dashboard keeps the open module in the address, so Back returns to it.
  openCourseId: shownCourseId, onOpenCourse,
}) {
  const t = courseText(language);
  const ui = courseTheme(darkMode);
  const ready = isCourseApiReady(api);
  const searchId = useId();
  const [classes, setClasses] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(ready);
  const [error, setError] = useState(null);
  const [ownCourseId, setOwnCourseId] = useState(null);
  const openCourseId = onOpenCourse ? shownCourseId : ownCourseId;
  const setOpenCourseId = onOpenCourse || setOwnCourseId;
  const [classId, setClassId] = useState('');
  const [search, setSearch] = useState('');
  const [opened, setOpened] = useState(null); // { code, assignment } after an assignment code
  // From a join link or the sign-up form. Kept in state, so it is used once and then forgotten.
  const [pendingCode] = useState(() => readPendingJoinCode());
  useEffect(() => { savePendingJoinCode(''); }, []);

  const load = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    setError(null);
    try {
      const [myClasses, myCourses] = await Promise.all([api.listClasses(), api.listMyCourses()]);
      setClasses(myClasses);
      setCourses(myCourses);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [api, ready]);

  useEffect(() => { load(); }, [load]);

  if (ready && openCourseId) {
    return (
      <CoursePage
        api={api}
        courseId={openCourseId}
        t={t}
        ui={ui}
        uid={uid}
        isLecturer={isLecturer}
        pushToast={pushToast}
        onOpenWorkspace={onOpenWorkspace}
        onBack={() => { setOpenCourseId(null); load(); }}
      />
    );
  }

  const putClass = (next) => setClasses((list) => (list.some((c) => c.id === next.id) ? list.map((c) => (c.id === next.id ? next : c)) : [...list, next]));

  const onJoin = async (code) => {
    const joined = await api.useCode(code);
    if (joined.kind === 'assignment') {
      setOpened({ code, assignment: joined });
      return;
    }
    putClass(joined);
    pushToast(t('joined', { title: joined.name }));
    onClassJoined?.();
    load();
  };
  // PEER-43: a student leaves their class.
  const onLeave = async (klass) => {
    await api.leaveClass(klass.id);
    setClasses((list) => list.filter((c) => c.id !== klass.id));
    pushToast(t('leftClass', { name: klass.name }));
    onClassJoined?.();
    load();
  };
  const onPickGroup = async (groupId) => {
    const { code, assignment } = opened;
    try {
      const group = await api.joinGroup(assignment.id, groupId ? { groupId, code } : { code });
      pushToast(group.individual ? t('ownWorkStarted') : t('joinedGroup', { name: group.name }));
      onOpenWorkspace(group.id);
    } catch (err) {
      const fresh = await api.useCode(code).catch(() => null); // someone else may have taken the place
      if (fresh) setOpened({ code, assignment: fresh });
      throw err;
    }
  };
  const onCreateClass = async (body) => {
    const made = await api.createClass(body);
    putClass(made);
    pushToast(t('classCreated', { name: made.name }));
  };
  const onCreateCourse = async (body) => {
    const made = await api.createCourse(body);
    setCourses((list) => [...list, made]);
    pushToast(t('created'));
  };

  const heading = (
    <>
      <h1 className="m-0 mb-1.5 text-[26px] font-bold tracking-tight">{t('title')}</h1>
      <p className={`m-0 mb-5 text-[13px] ${ui.sub}`}>{isLecturer ? t('subtitleLecturer') : t('subtitleStudent')}</p>
    </>
  );
  const state = listViewState({ ready, loading: loading && !classes.length && !courses.length, error, items: courses });

  if (state === 'unavailable' || state === 'loading' || state === 'error') {
    return (
      <div className={`p-4 sm:p-8 overflow-auto ${ui.txt}`}>
        {heading}
        {state === 'unavailable' && <UnavailableNotice t={t} ui={ui} />}
        {state === 'loading' && <p role="status" className={`m-0 text-sm ${ui.sub}`}>{t('loading')}</p>}
        {state === 'error' && (
          <div role="alert" className={`${ui.card} grid gap-3`}>
            <p className={`m-0 text-sm font-medium ${ui.error}`}>{errorText(t, error)}</p>
            <div><button type="button" onClick={load} className={ui.ghostBtn}>{t('retry')}</button></div>
          </div>
        )}
      </div>
    );
  }

  if (opened) {
    const { assignment } = opened;
    const mine = assignment.groups.find((g) => g.members.some((m) => m.uid === uid));
    return (
      <div className={`p-4 sm:p-8 overflow-auto ${ui.txt}`}>
        <button type="button" onClick={() => setOpened(null)} className={`${ui.ghostBtn} mb-4`}><span aria-hidden="true">←</span> {t('back')}</button>
        <section className={`${ui.card} max-w-3xl`}>
          <div className={`text-xs font-semibold ${ui.sub}`}>{assignment.courseCode}</div>
          <h1 className="m-0 text-xl font-bold break-words">{assignment.title}</h1>
          <p className={`m-0 mt-1 mb-4 text-xs font-semibold ${ui.sub}`}>{t('due', { date: formatDateTime(assignment.deadline) })}</p>
          <p className="m-0 mb-5 text-sm whitespace-pre-wrap break-words">{assignment.brief}</p>
          {mine ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">{assignment.individual ? t('yourWork') : t('yourGroup', { name: mine.name })}</span>
              <button type="button" className={ui.primaryBtn} onClick={() => onOpenWorkspace(mine.id)}>{t('openWorkspace')}</button>
            </div>
          ) : (
            <GroupPicker assignment={assignment} groups={assignment.groups} t={t} ui={ui} onJoin={onPickGroup} />
          )}
        </section>
      </div>
    );
  }

  const myClass = isLecturer ? null : classes[0];
  if (!isLecturer && !myClass) {
    return (
      <div className={`p-4 sm:p-8 overflow-auto ${ui.txt}`}>
        {heading}
        <section className={`${ui.card} max-w-lg`}>
          <p className="m-0 text-lg font-bold">{t('noClassTitle')}</p>
          <p className={`m-0 mt-1 mb-5 text-sm ${ui.sub}`}>{t('noClassBody')}</p>
          <JoinClassForm t={t} ui={ui} title={t('haveCode')} initialCode={pendingCode} onSubmit={onJoin} />
        </section>
      </div>
    );
  }

  const shown = filterCourses(courses, { classId, search });
  const modules = (
    <section aria-labelledby="my-courses-heading" className={ui.card}>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <h2 id="my-courses-heading" className="m-0 text-base font-bold">{t('myCourses')}</h2>
        {courses.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {classes.length > 1 && (
              <select aria-label={t('filterByClass')} value={classId} onChange={(e) => setClassId(e.target.value)} className={`${ui.input} !w-auto`}>
                <option value="">{t('allClasses')}</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            <input id={searchId} type="search" aria-label={t('searchModules')} placeholder={t('searchModules')} value={search} onChange={(e) => setSearch(e.target.value)} className={`${ui.input} !w-48`} />
          </div>
        )}
      </div>
      {courses.length === 0
        ? <p className={`m-0 text-sm ${ui.sub}`}>{t(isLecturer ? 'myCoursesEmptyLecturer' : 'myCoursesEmptyStudent')}</p>
        : shown.length === 0
          ? <p role="status" className={`m-0 text-sm ${ui.sub}`}>{t('noMatches')}</p>
          : <ModuleCards courses={shown} t={t} ui={ui} onOpen={setOpenCourseId} />}
    </section>
  );

  return (
    <div className={`p-4 sm:p-8 overflow-auto ${ui.txt}`}>
      {heading}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,1.3fr)] items-start">
        <div className="grid gap-5">
          {modules}
          {isLecturer && (
            <section aria-labelledby="my-classes-heading">
              <h2 id="my-classes-heading" className="m-0 mb-3 text-base font-bold">{t('myClasses')}</h2>
              {classes.length === 0
                ? <p className={`m-0 text-sm ${ui.sub}`}>{t('noClasses')}</p>
                : (
                  <ul className="m-0 p-0 list-none grid gap-4">
                    {classes.map((c) => (
                      <ClassCard
                        key={c.id}
                        api={api}
                        item={c}
                        t={t}
                        ui={ui}
                        uid={uid}
                        pushToast={pushToast}
                        onChange={putClass}
                        onGone={(id) => { setClasses((list) => list.filter((x) => x.id !== id)); setClassId(''); }}
                      />
                    ))}
                  </ul>
                )}
            </section>
          )}
        </div>
        <div className="grid gap-5">
          {myClass && (
            <section className={ui.card}>
              <div className={`text-xs font-semibold ${ui.sub}`}>{t('yourClass')}</div>
              <div className="text-2xl font-extrabold">{myClass.name}</div>
              <p className={`m-0 mt-1 text-xs ${ui.sub}`}>{t('classLecturers', { names: myClass.lecturerNames.join(', ') })}</p>
              <LeaveClass klass={myClass} t={t} ui={ui} onLeave={onLeave} />
            </section>
          )}
          {myClass && <section className={ui.card}><JoinClassForm t={t} ui={ui} title={t('haveCode')} initialCode={pendingCode} onSubmit={onJoin} /></section>}
          <Upcoming courses={courses} t={t} ui={ui} onOpen={setOpenCourseId} />
          {isLecturer && (
            <>
              <section className={ui.card}><CreateCourseForm t={t} ui={ui} classes={classes} onSubmit={onCreateCourse} /></section>
              <section className={ui.card}><CreateClassForm t={t} ui={ui} onSubmit={onCreateClass} /></section>
              <section className={ui.card}><JoinClassForm t={t} ui={ui} isLecturer initialCode={pendingCode} onSubmit={onJoin} /></section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** PEER-43: "Leave class", with one confirming step. */
function LeaveClass({ klass, t, ui, onLeave }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!asking) {
    return <button type="button" className={`${ui.ghostBtn} mt-3`} onClick={() => setAsking(true)}>{t('leaveClass')}</button>;
  }
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await onLeave(klass);
    } catch (err) {
      setError(errorText(t, err));
      setBusy(false);
    }
  };
  return (
    <div role="group" aria-label={t('leaveClass')} className={`mt-3 rounded-lg border p-3 ${ui.notice}`}>
      <p className="m-0 text-sm font-semibold">{t('leaveClassSure', { name: klass.name })}</p>
      <p className="m-0 mt-1 text-xs">{t('leaveClassHelp')}</p>
      {error && <p role="alert" className={`m-0 mt-2 text-xs font-medium ${ui.error}`}>{error}</p>}
      <div className="mt-2 flex gap-2">
        <button type="button" className={ui.primaryBtn} disabled={busy} onClick={go}>{t('leaveClassConfirm')}</button>
        <button type="button" className={ui.ghostBtn} disabled={busy} onClick={() => setAsking(false)}>{t('cancel')}</button>
      </div>
    </div>
  );
}
