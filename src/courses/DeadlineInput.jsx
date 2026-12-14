// PEER-43: a workspace deadline, picked with the same dd/mm/yyyy calendar and hh:mm chooser as an
// assignment's, instead of the browser's own picker (mm/dd/yyyy in some browsers). The value
// keeps its old shape, "yyyy-mm-ddThh:mm" in local time; it is null while the text is not a date.
import React, { useEffect, useRef, useState } from 'react';
import { DateField, TimeField } from './DeadlinePicker';
import { joinLocalValue, splitLocalValue } from './deadline';
import { courseTheme } from './courseTheme';
import { courseText } from './strings';

export default function DeadlineInput({ id, value, onChange, darkMode = false, language = 'en', disabled = false }) {
  const ui = courseTheme(darkMode);
  const t = courseText(language);
  const [parts, setParts] = useState(() => splitLocalValue(value));
  const sent = useRef(value ?? '');

  // A value set from outside (cleared after creating, or loaded) replaces the text.
  useEffect(() => {
    if ((value ?? '') === sent.current) return;
    sent.current = value ?? '';
    setParts(splitLocalValue(value));
  }, [value]);

  const change = (next) => {
    const merged = { ...parts, ...next };
    setParts(merged);
    const out = joinLocalValue(merged.date, merged.time);
    sent.current = out ?? '';
    onChange(out);
  };

  const bad = joinLocalValue(parts.date, parts.time) === null;
  const hint = `${id}-hint`;
  return (
    <fieldset disabled={disabled} className="m-0 p-0 border-0 min-w-0" aria-describedby={hint}>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,8rem)] gap-2">
        <DateField
          inputProps={{ id: `${id}-date`, 'aria-label': t('deadlineDate'), 'aria-invalid': bad || undefined, placeholder: 'dd/mm/yyyy' }}
          value={parts.date}
          onChange={(date) => change({ date })}
          t={t}
          ui={ui}
        />
        <TimeField
          inputProps={{ id: `${id}-time`, 'aria-label': t('deadlineTime'), placeholder: 'hh:mm' }}
          value={parts.time}
          onChange={(time) => change({ time })}
          t={t}
          ui={ui}
        />
      </div>
      <p id={hint} role={bad ? 'alert' : undefined} className={`m-0 mt-1 text-xs ${bad ? ui.error : ui.sub}`}>
        {bad ? 'Use a date as dd/mm/yyyy and a time as hh:mm.' : 'Optional. Without a time it is due at 23:59.'}
      </p>
    </fieldset>
  );
}
