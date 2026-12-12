// Deadline date and time fields with a pop-up calendar and time chooser. Both still accept
// typing (dd/mm/yyyy and hh:mm); picking just fills the same text, which deadline.js checks.
import React, { useEffect, useRef, useState } from 'react';
import { parseDate } from './deadline';
import {
  HOURS, MINUTES, TIME_PRESETS, calendarNames, dayText, isPastDay, monthGrid, openingMonth,
  parseTime, sameDay, shiftMonth, startOfDay, timeText,
} from './pickerDates';

const CalendarIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" />
  </svg>
);
const ClockIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
  </svg>
);

/** Open/close state for a pop-up that closes on Escape and on a click outside it. */
function usePopup() {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('touchstart', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('touchstart', away);
    };
  }, [open]);
  return { open, setOpen, wrap };
}

const popupClass = (ui) => `absolute left-0 top-full z-30 mt-1 w-[19rem] max-w-[calc(100vw-2rem)] rounded-xl border p-3 shadow-lg ${
  ui.dark ? 'bg-ink-800 border-ink-700 text-ink-100' : 'bg-white border-slate-200 text-slate-900'
}`;

const iconBtnClass = (ui) => `absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 ${
  ui.dark ? 'text-ink-300 hover:bg-white/10' : 'text-slate-500 hover:bg-slate-100'
} ${ui.focus}`;

export function DateField({ inputProps, value, onChange, t, ui }) {
  const { open, setOpen, wrap } = usePopup();
  const names = calendarNames(t('calendarLocale'));
  const [view, setView] = useState(() => openingMonth(value));
  const [focused, setFocused] = useState(null);
  const grid = useRef(null);
  const chosen = parseDate(value);
  const today = startOfDay();

  const show = () => {
    const m = openingMonth(value);
    setView(m);
    setFocused(chosen && !isPastDay(chosen) ? chosen : today);
    setOpen(true);
  };
  const pick = (date) => {
    if (isPastDay(date)) return;
    onChange(dayText(date));
    setOpen(false);
  };

  // Keep keyboard focus on the focused day as it moves.
  useEffect(() => {
    if (!open || !focused || !grid.current) return;
    grid.current.querySelector(`[data-day="${dayText(focused)}"]`)?.focus();
  }, [open, focused, view]);

  const moveFocus = (days) => {
    const next = new Date(focused || today);
    next.setDate(next.getDate() + days);
    if (isPastDay(next)) return;
    setFocused(next);
    if (next.getMonth() !== view.month || next.getFullYear() !== view.year) setView({ year: next.getFullYear(), month: next.getMonth() });
  };
  const onGridKey = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step) { e.preventDefault(); moveFocus(step); }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
  };

  const canGoBack = view.year > today.getFullYear() || (view.year === today.getFullYear() && view.month > today.getMonth());
  const dayBtn = (date, inMonth) => {
    const past = isPastDay(date);
    const isChosen = sameDay(date, chosen);
    const isToday = sameDay(date, today);
    const tone = isChosen
      ? 'bg-brand-600 text-white font-semibold'
      : past
        ? (ui.dark ? 'text-ink-600' : 'text-slate-300')
        : `${inMonth ? '' : (ui.dark ? 'text-ink-400' : 'text-slate-400')} ${ui.dark ? 'hover:bg-white/10' : 'hover:bg-brand-50'}`;
    return (
      <button
        key={date.toISOString()}
        type="button"
        data-day={dayText(date)}
        disabled={past}
        tabIndex={sameDay(date, focused) ? 0 : -1}
        aria-pressed={isChosen}
        aria-label={names.dayLabel(date)}
        aria-current={isToday ? 'date' : undefined}
        onClick={() => pick(date)}
        className={`h-9 w-full rounded-lg text-sm transition disabled:cursor-not-allowed ${tone} ${isToday && !isChosen ? 'ring-1 ring-brand-500' : ''} ${ui.focus}`}
      >
        {date.getDate()}
      </button>
    );
  };

  return (
    <div className="relative" ref={wrap} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <input
        {...inputProps}
        className={`${ui.input} pr-10`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={() => { if (!open) show(); }}
        placeholder="dd/mm/yyyy"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
      />
      <button type="button" className={iconBtnClass(ui)} aria-label={t('chooseDate')} aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? setOpen(false) : show())}>
        <CalendarIcon />
      </button>
      {open && (
        <div role="dialog" aria-label={t('chooseDate')} className={popupClass(ui)}>
          <div className="mb-2 flex items-center justify-between">
            <button type="button" className={`rounded-md px-2 py-1 text-lg leading-none disabled:opacity-30 ${ui.dark ? 'hover:bg-white/10' : 'hover:bg-slate-100'} ${ui.focus}`}
              aria-label={t('previousMonth')} disabled={!canGoBack} onClick={() => setView((v) => shiftMonth(v, -1))}>‹</button>
            <span className="text-sm font-semibold" aria-live="polite">{names.monthTitle(view.year, view.month)}</span>
            <button type="button" className={`rounded-md px-2 py-1 text-lg leading-none ${ui.dark ? 'hover:bg-white/10' : 'hover:bg-slate-100'} ${ui.focus}`}
              aria-label={t('nextMonth')} onClick={() => setView((v) => shiftMonth(v, 1))}>›</button>
          </div>
          <div className={`grid grid-cols-7 gap-1 text-center text-[11px] font-semibold ${ui.sub}`} aria-hidden="true">
            {names.weekdays.map((d) => <span key={d}>{d}</span>)}
          </div>
          <div ref={grid} className="mt-1 grid grid-cols-7 gap-1" onKeyDown={onGridKey}>
            {monthGrid(view.year, view.month).flat().map(({ date, inMonth }) => dayBtn(date, inMonth))}
          </div>
          <div className="mt-2 flex justify-end">
            <button type="button" className={ui.ghostBtn} onClick={() => pick(today)}>{t('today')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function TimeField({ inputProps, value, onChange, t, ui }) {
  const { open, setOpen, wrap } = usePopup();
  const current = parseTime(value);
  const list = useRef(null);

  // Scroll the chosen hour and minute into view when the chooser opens.
  useEffect(() => {
    if (!open || !list.current) return;
    list.current.querySelectorAll('[aria-pressed="true"]').forEach((el) => el.scrollIntoView?.({ block: 'center' }));
  }, [open]);

  const setHour = (hour) => onChange(timeText(hour, current ? current.minute : 0));
  const setMinute = (minute) => { onChange(timeText(current ? current.hour : 17, minute)); setOpen(false); };
  const choice = (selected) => `w-full rounded-md px-2 py-1.5 text-sm tabular-nums ${
    selected ? 'bg-brand-600 text-white font-semibold' : (ui.dark ? 'hover:bg-white/10' : 'hover:bg-brand-50')
  } ${ui.focus}`;

  return (
    <div className="relative" ref={wrap} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <input
        {...inputProps}
        className={`${ui.input} pr-10`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={() => setOpen(true)}
        placeholder="hh:mm"
        inputMode="numeric"
        autoComplete="off"
        maxLength={5}
      />
      <button type="button" className={iconBtnClass(ui)} aria-label={t('chooseTime')} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <ClockIcon />
      </button>
      {open && (
        <div role="dialog" aria-label={t('chooseTime')} className={popupClass(ui)}>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {TIME_PRESETS.map((p) => (
              <button key={p} type="button" className={`${ui.ghostBtn} tabular-nums ${value === p ? 'bg-brand-600 !text-white border-brand-600' : ''}`}
                onClick={() => { onChange(p); setOpen(false); }}>{p}</button>
            ))}
          </div>
          <div ref={list} className="grid grid-cols-2 gap-2">
            <div>
              <p className={`m-0 mb-1 text-[11px] font-semibold ${ui.sub}`}>{t('hour')}</p>
              <div className="grid max-h-48 gap-0.5 overflow-y-auto pr-1" role="group" aria-label={t('hour')}>
                {HOURS.map((h) => (
                  <button key={h} type="button" aria-pressed={current?.hour === h} className={choice(current?.hour === h)} onClick={() => setHour(h)}>{String(h).padStart(2, '0')}</button>
                ))}
              </div>
            </div>
            <div>
              <p className={`m-0 mb-1 text-[11px] font-semibold ${ui.sub}`}>{t('minute')}</p>
              <div className="grid max-h-48 gap-0.5 overflow-y-auto pr-1" role="group" aria-label={t('minute')}>
                {MINUTES.map((m) => (
                  <button key={m} type="button" aria-pressed={current?.minute === m} className={choice(current?.minute === m)} onClick={() => setMinute(m)}>{String(m).padStart(2, '0')}</button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
