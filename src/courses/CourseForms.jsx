// Module forms. Each one calls a courseApi method passed in as `onSubmit` and shows field errors
// next to the field and API errors under the form.
import React, { useId, useState } from 'react';
import { buildDeadline } from './deadline';
import { DateField, TimeField } from './DeadlinePicker';
import { RUBRIC_CRITERIA, rubricFromPercents, toPercentInputs } from './rubric';
import { Field, FormFooter, describe, useSubmit } from './formParts';
import { MAX_GROUPS, MAX_GROUP_SIZE } from '../utils/billing';
import { readWordGoal } from '../utils/wordGoal';

const capitalise = (s) => s[0].toUpperCase() + s.slice(1);

export function CreateCourseForm({ t, ui, classes, onSubmit }) {
  const id = useId();
  const [values, setValues] = useState({ classId: '', code: '', title: '', description: '' });
  const [errors, setErrors] = useState({});
  const { busy, formError, run } = useSubmit(t);
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  // The chosen class may have just been left or deleted; with one class there is nothing to choose.
  const classId = classes.some((c) => c.id === values.classId) ? values.classId : classes.length === 1 ? classes[0].id : '';

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (!classId) next.classId = t('fieldRequired');
    if (values.code.trim().length < 2) next.code = t('fieldRequired');
    if (values.title.trim().length < 2) next.title = t('fieldRequired');
    setErrors(next);
    if (Object.keys(next).length) return;
    const body = { classId, code: values.code.trim(), title: values.title.trim(), description: values.description.trim() };
    if (await run(() => onSubmit(body))) setValues({ classId, code: '', title: '', description: '' });
  };

  if (classes.length === 0) {
    return (
      <>
        <h2 className="m-0 mb-1 text-base font-bold">{t('createCourse')}</h2>
        <p className={`m-0 text-sm ${ui.sub}`}>{t('needClassFirst')}</p>
      </>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-3">
      <h2 className="m-0 text-base font-bold">{t('createCourse')}</h2>
      <Field id={`${id}-class`} label={t('classLabel')} error={errors.classId} ui={ui}>
        <select {...describe(`${id}-class`, { error: errors.classId })} className={ui.input} value={classId} onChange={set('classId')}>
          {classes.length > 1 && <option value="">—</option>}
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field id={`${id}-code`} label={t('courseCode')} error={errors.code} ui={ui}>
        <input {...describe(`${id}-code`, { error: errors.code })} className={`${ui.input} uppercase`} value={values.code} onChange={set('code')} maxLength={20} autoComplete="off" />
      </Field>
      <Field id={`${id}-title`} label={t('courseTitle')} error={errors.title} ui={ui}>
        <input {...describe(`${id}-title`, { error: errors.title })} className={ui.input} value={values.title} onChange={set('title')} maxLength={200} autoComplete="off" />
      </Field>
      <Field id={`${id}-desc`} label={t('courseDescription')} ui={ui}>
        <textarea {...describe(`${id}-desc`)} className={ui.input} rows={3} value={values.description} onChange={set('description')} maxLength={5000} />
      </Field>
      <FormFooter ui={ui} busy={busy} label={t('createButton')} busyLabel={t('creating')} formError={formError} />
    </form>
  );
}

export function AnnouncementForm({ t, ui, onSubmit }) {
  const id = useId();
  const [body, setBody] = useState('');
  const [error, setError] = useState(null);
  const { busy, formError, run } = useSubmit(t);

  const submit = async (e) => {
    e.preventDefault();
    const problem = body.trim() ? null : t('fieldRequired');
    setError(problem);
    if (problem) return;
    if (await run(() => onSubmit({ body: body.trim() }))) setBody('');
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-3">
      <Field id={`${id}-body`} label={t('announcementLabel')} error={error} ui={ui}>
        <textarea {...describe(`${id}-body`, { error })} className={ui.input} rows={3} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
      </Field>
      <FormFooter ui={ui} busy={busy} label={t('postAnnouncement')} busyLabel={t('posting')} formError={formError} />
    </form>
  );
}

export function AssignmentForm({ t, ui, onSubmit }) {
  const id = useId();
  const empty = () => ({ title: '', brief: '', date: '', time: '', minWords: '', maxWords: '', individual: false, groupCount: '10', groupSize: '5', weights: toPercentInputs(), anonymousMarking: true });
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState({});
  const { busy, formError, run } = useSubmit(t);
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const setWeight = (key) => (e) => setValues((v) => ({ ...v, weights: { ...v.weights, [key]: e.target.value } }));
  const { total } = rubricFromPercents(values.weights);
  const whole = (value, max) => (/^\d{1,3}$/.test(value.trim()) && Number(value) >= 1 && Number(value) <= max ? Number(value) : null);
  const groupCount = whole(values.groupCount, MAX_GROUPS);
  const groupSize = whole(values.groupSize, MAX_GROUP_SIZE);

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (values.title.trim().length < 2) next.title = t('fieldRequired');
    if (!values.brief.trim()) next.brief = t('fieldRequired');
    const { deadline, error } = buildDeadline(values.date, values.time);
    if (error === 'timeInvalid') next.time = t(error);
    else if (error) next.date = t(error);
    const { goal, error: goalError } = readWordGoal(values.minWords, values.maxWords);
    if (goalError) next.wordGoal = t(goalError);
    if (!values.individual && !groupCount) next.groupCount = t('groupCountInvalid', { max: MAX_GROUPS });
    if (!values.individual && !groupSize) next.groupSize = t('groupSizeInvalid', { max: MAX_GROUP_SIZE });
    const { rubric, errors: rubricErrors } = rubricFromPercents(values.weights);
    for (const [k, v] of Object.entries(rubricErrors)) next[k] = t(v);
    setErrors(next);
    if (Object.keys(next).length) return;
    const body = {
      title: values.title.trim(), brief: values.brief.trim(), deadline: deadline.toISOString(), rubric,
      ...(goal ? { wordGoal: goal } : {}),
      ...(values.individual ? { individual: true } : { groupCount, groupSize }),
      anonymousMarking: values.anonymousMarking,
    };
    if (await run(() => onSubmit(body))) setValues(empty());
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-3">
      <h3 className="m-0 text-sm font-bold">{t('newAssignment')}</h3>
      <Field id={`${id}-title`} label={t('assignmentTitle')} error={errors.title} ui={ui}>
        <input {...describe(`${id}-title`, { error: errors.title })} className={ui.input} value={values.title} onChange={set('title')} maxLength={200} />
      </Field>
      <Field id={`${id}-brief`} label={t('instructions')} error={errors.brief} ui={ui}>
        <textarea {...describe(`${id}-brief`, { error: errors.brief })} className={ui.input} rows={4} value={values.brief} onChange={set('brief')} maxLength={20000} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${id}-date`} label={t('deadlineDate')} error={errors.date} ui={ui}>
          <DateField inputProps={describe(`${id}-date`, { error: errors.date })} value={values.date} onChange={(date) => setValues((v) => ({ ...v, date }))} t={t} ui={ui} />
        </Field>
        <Field id={`${id}-time`} label={t('deadlineTime')} error={errors.time} ui={ui}>
          <TimeField inputProps={describe(`${id}-time`, { error: errors.time })} value={values.time} onChange={(time) => setValues((v) => ({ ...v, time }))} t={t} ui={ui} />
        </Field>
      </div>
      <fieldset className="m-0 p-0 border-0 grid gap-2" aria-describedby={`${id}-goal-help`}>
        <legend className={`${ui.label} mb-1`}>{t('wordGoal')}</legend>
        <p id={`${id}-goal-help`} className={`m-0 text-xs ${ui.sub}`}>{t('wordGoalHelp')}</p>
        <div className="grid gap-3 grid-cols-2">
          {[['minWords', 'wordGoalMin'], ['maxWords', 'wordGoalMax']].map(([key, label]) => (
            <Field key={key} id={`${id}-${key}`} label={t(label)} ui={ui}>
              <input {...describe(`${id}-${key}`, { extra: errors.wordGoal ? `${id}-goal-error` : undefined })} aria-invalid={errors.wordGoal ? true : undefined} className={ui.input} value={values[key]} onChange={set(key)} inputMode="numeric" autoComplete="off" maxLength={7} />
            </Field>
          ))}
        </div>
        {errors.wordGoal && <p id={`${id}-goal-error`} className={`m-0 text-xs font-medium ${ui.error}`}>{errors.wordGoal}</p>}
      </fieldset>
      <fieldset className="m-0 p-0 border-0 grid gap-2">
        <legend className={`${ui.label} mb-1`}>{t('workType')}</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {[[false, 'workGroup'], [true, 'workIndividual']].map(([individual, label]) => (
            <label key={label} className="inline-flex items-center gap-2">
              <input type="radio" name={`${id}-work`} checked={values.individual === individual} onChange={() => setValues((v) => ({ ...v, individual }))} />
              {t(label)}
            </label>
          ))}
        </div>
      </fieldset>
      {values.individual ? (
        <p className={`m-0 text-xs font-semibold ${ui.sub}`}>{t('workIndividualHelp')}</p>
      ) : (<>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${id}-groups`} label={t('groupCount')} error={errors.groupCount} ui={ui}>
          <input {...describe(`${id}-groups`, { error: errors.groupCount })} className={ui.input} value={values.groupCount} onChange={set('groupCount')} inputMode="numeric" autoComplete="off" maxLength={2} />
        </Field>
        <Field id={`${id}-size`} label={t('groupSize')} error={errors.groupSize} ui={ui}>
          <input {...describe(`${id}-size`, { error: errors.groupSize })} className={ui.input} value={values.groupSize} onChange={set('groupSize')} inputMode="numeric" autoComplete="off" maxLength={2} />
        </Field>
      </div>
      <p aria-live="polite" className={`m-0 text-xs font-semibold ${ui.sub}`}>
        {groupCount && groupSize ? t('groupTotal', { groups: groupCount, size: groupSize, places: groupCount * groupSize }) : ''}
      </p>
      </>)}
      <fieldset className="m-0 p-0 border-0 grid gap-2" aria-describedby={`${id}-rubric-help ${id}-rubric-total`}>
        <legend className={`${ui.label} mb-1`}>{t('rubricWeights')}</legend>
        <p id={`${id}-rubric-help`} className={`m-0 text-xs ${ui.sub}`}>{t('rubricHelp')}</p>
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
          {RUBRIC_CRITERIA.map((k) => (
            <Field key={k} id={`${id}-w-${k}`} label={t(`criterion${capitalise(k)}`)} error={errors[k]} ui={ui}>
              <input {...describe(`${id}-w-${k}`, { error: errors[k] })} className={ui.input} value={values.weights[k]} onChange={setWeight(k)} inputMode="decimal" autoComplete="off" maxLength={6} />
            </Field>
          ))}
        </div>
        <p id={`${id}-rubric-total`} aria-live="polite" className={`m-0 text-xs font-semibold ${errors.total ? ui.error : ui.sub}`}>
          {t('rubricTotal', { total })}{errors.total ? ` · ${errors.total}` : ''}
        </p>
      </fieldset>
      <div className="grid gap-1">
        <label className="inline-flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={values.anonymousMarking} onChange={(e) => setValues((v) => ({ ...v, anonymousMarking: e.target.checked }))} aria-describedby={`${id}-anon-help`} />
          {t('anonMarking')}
        </label>
        <p id={`${id}-anon-help`} className={`m-0 text-xs ${ui.sub}`}>{t('anonMarkingHelp')}</p>
      </div>
      <details className={`rounded-xl border p-3 ${ui.divider}`}>
        <summary className="cursor-pointer font-semibold text-sm">Preview assignment</summary>
        <div className="mt-3 grid gap-2 text-sm">
          <strong>{values.title.trim() || 'Untitled assignment'}</strong>
          <p className="m-0 whitespace-pre-wrap">{values.brief.trim() || 'Instructions will appear here.'}</p>
          <span className={ui.sub}>{values.date ? `Due ${values.date} ${values.time || '23:59'}` : 'No deadline selected'} · {values.individual ? 'Individual work' : 'Group work'}</span>
        </div>
      </details>
      <FormFooter ui={ui} busy={busy} label={t('createAssignment')} busyLabel={t('creating')} formError={formError} />
    </form>
  );
}


/**
 * PEER-37: change a few text fields of something that exists (a module, an announcement, an
 * assignment). `check(values)` may return { [key]: message }. `fields` is [{ key, label, min, max, rows?, upper? }]; only changed values are sent.
 */
export function EditForm({ t, ui, title, fields, initial, check, onSubmit, onCancel }) {
  const id = useId();
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, initial[f.key] ?? ''])));
  const [errors, setErrors] = useState({});
  const { busy, formError, run } = useSubmit(t);

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    for (const f of fields) if (values[f.key].trim().length < f.min) next[f.key] = t('fieldRequired');
    Object.assign(next, check?.(values));
    setErrors(next);
    if (Object.keys(next).length) return;
    const changed = Object.fromEntries(
      fields.map((f) => [f.key, values[f.key].trim()]).filter(([key, value]) => value !== String(initial[key] ?? '').trim())
    );
    if (Object.keys(changed).length === 0) return onCancel();
    if (await run(() => onSubmit(changed))) onCancel();
    return undefined;
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-3">
      {title && <h2 className="m-0 text-base font-bold">{title}</h2>}
      {fields.map((f) => {
        const fid = `${id}-${f.key}`;
        const props = { ...describe(fid, { error: errors[f.key] }), value: values[f.key], maxLength: f.max, onChange: (e) => setValues((v) => ({ ...v, [f.key]: e.target.value })) };
        return (
          <Field key={f.key} id={fid} label={f.label} error={errors[f.key]} ui={ui}>
            {f.rows
              ? <textarea {...props} className={ui.input} rows={f.rows} />
              : <input {...props} inputMode={f.digits ? 'numeric' : undefined} className={`${ui.input} ${f.upper ? 'uppercase' : ''}`} autoComplete="off" />}
          </Field>
        );
      })}
      <FormFooter ui={ui} busy={busy} label={t('saveChanges')} busyLabel={t('saving')} formError={formError}>
        <button type="button" className={ui.ghostBtn} onClick={onCancel} disabled={busy}>{t('cancel')}</button>
      </FormFooter>
    </form>
  );
}
