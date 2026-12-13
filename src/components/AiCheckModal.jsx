// The AI check of one document, for students. Says when AI checking is down, and when no plan
// covers the workspace: how to pay for one check of this document. That check only shows the
// writing and AI result; it never submits. The server decides everything
// (backend/src/billing/singleChecks.js); this only shows what it answers.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getAiCheck, payAiCheck, runAiCheck } from '../api';
import { paymentFormErrors } from '../admin/adminLogic';
import { formatNu, makeReference, paymentAppsOf } from '../utils/billing';
import ReportCard from './ReportCard';

export const AI_OFF_TITLE = 'AI checking is not available right now';
const today = () => new Date().toISOString().slice(0, 10);

export function AiOffNotice({ darkMode }) {
  return (
    <div role="status" className={`mb-4 rounded-lg border border-amber-500/50 bg-amber-400/10 p-3 text-[13px] leading-relaxed ${darkMode ? 'text-amber-200' : 'text-amber-900'}`}>
      <strong>{AI_OFF_TITLE}.</strong> You can still write. Work that can be submitted can still be submitted, and the lecturer grades it by hand.
    </div>
  );
}

export default function AiCheckModal({ groupId, file, status, darkMode, saveFirst, pushToast, onClose }) {
  const [info, setInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState(''); // from paying or checking; a reload keeps it
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reference] = useState(() => makeReference());
  const [form, setForm] = useState({ journalNo: '', amount: '', method: '', paidOn: today(), confirmed: false });
  const [errors, setErrors] = useState({});
  const boxRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setInfo(await getAiCheck(groupId, file.id));
      setLoadError('');
    } catch (err) {
      setLoadError(err.message);
    }
  }, [groupId, file.id]);

  // `status` comes from the live workspace, so an approval shows without reopening this window.
  useEffect(() => { load(); }, [load, status]);
  useEffect(() => { boxRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };

  const act = async (run, done) => {
    setBusy(true);
    setError('');
    try {
      await run();
      await load();
      pushToast?.(done);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const pay = async (e) => {
    e.preventDefault();
    const found = paymentFormErrors({ ...form, reference }, { price: info.price }, today());
    if (found.amount) found.amount = `Enter ${info.price}, the price of one check.`;
    setErrors(found);
    if (Object.keys(found).length) return;
    const ok = await act(
      () => payAiCheck(groupId, file.id, { reference, journalNo: form.journalNo.trim().toUpperCase(), amount: Number(form.amount), method: form.method, paidOn: form.paidOn }),
      'Payment sent for checking.'
    );
    if (ok) setPaying(false);
  };

  const checkOnly = () =>
    act(async () => {
      await saveFirst();
      await runAiCheck(groupId, file.id);
    }, 'The check is done. Nothing was submitted.');

  const text = darkMode ? 'text-ink-100' : 'text-slate-900';
  const soft = darkMode ? 'text-ink-300' : 'text-slate-600';
  const input = `mt-1 w-full rounded-lg border px-3 py-2 text-[13px] ${darkMode ? 'border-ink-700 bg-ink-900 text-ink-100' : 'border-slate-300 bg-white text-slate-900'}`;
  const primary = 'rounded-lg bg-[#0F6E56] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-60';
  const secondary = `rounded-lg border px-4 py-2 text-[13px] font-semibold ${darkMode ? 'border-ink-700 text-ink-100' : 'border-slate-300 text-slate-800'}`;
  const box = `rounded-lg border p-3 text-[13px] leading-relaxed ${darkMode ? 'border-ink-700 bg-ink-900/50' : 'border-slate-200 bg-slate-50'}`;

  const field = (key, label, control) => (
    <label className={`block text-[13px] font-semibold ${text}`}>
      {label}
      {control}
      {errors[key] && <span className="mt-1 block font-normal text-rose-500">{errors[key]}</span>}
    </label>
  );

  // Shown before paying and while waiting, so nobody pays at the last minute.
  const wait = info && (
    <div className={`rounded-lg border border-amber-500/50 bg-amber-400/10 p-3 text-[13px] leading-relaxed ${darkMode ? 'text-amber-200' : 'text-amber-900'}`}>
      <strong>Approval takes {info.approvalTime}.</strong> We check each payment by hand, so you can't check straight away. Pay well before you need the result.
    </div>
  );

  let body = null;
  if (info) {
    const offer = ['none', 'rejected'].includes(info.status);
    if (info.status === 'used') {
      body = info.report ? (
        <>
          <p className={`m-0 ${soft}`}>"{info.report.fileName}", checked by {info.report.checkedByName} on {new Date(info.report.checkedAt).toLocaleString()}. This was a check only: nothing was submitted, and lecturers don't see it.</p>
          <ReportCard report={info.report} documentText="" darkMode={darkMode} compact />
        </>
      ) : <p className={`m-0 ${soft}`}>This document's paid check was used. The result could not be loaded; try again.</p>;
    } else if (!info.available) {
      body = (
        <>
          <AiOffNotice darkMode={darkMode} />
          <p className={`m-0 ${soft}`}>
            {offer
              ? `When it is back, you get AI checks with your institution's plan, or you can pay ${formatNu(info.price)} for one check without a plan. Please don't pay now.`
              : 'Your payment is kept. You can use the check when AI checking is back.'}
          </p>
        </>
      );
    } else if (info.status === 'pending') {
      body = <><p className={`m-0 ${text}`}><strong>Your payment is being checked.</strong> You get a notification when it is approved.</p>{wait}</>;
    } else if (info.status === 'running') {
      body = <p className={`m-0 ${text}`}>The AI check is running. This can take a minute.</p>;
    } else if (info.status === 'ready') {
      body = (
        <>
          <p className={`m-0 ${text}`}><strong>One check of "{info.fileName}" is ready.</strong></p>
          <div className={`${box} ${soft}`}>
            You get the writing feedback and the AI likelihood of this document as it is saved now. It is a check only: nothing is submitted or locked, and lecturers don't see it. It can be used once.
            <div className="mt-3"><button type="button" className={primary} disabled={busy} onClick={checkOnly}>{busy ? 'Checking…' : 'Check writing and AI'}</button></div>
          </div>
        </>
      );
    } else if (info.covered) {
      body = <p className={`m-0 ${soft}`}>Your institution's plan includes the AI check. It runs when the work is submitted, so you don't need to pay.</p>;
    } else {
      body = (
        <>
          {info.status === 'rejected' && <div role="alert" className="rounded-lg border border-rose-500/50 bg-rose-500/10 p-3 text-[13px]">Your payment was not approved: {info.reason}</div>}
          <p className={`m-0 ${text}`}>
            <strong>The AI check needs a plan.</strong> Ask your institution to subscribe, or pay <strong>{formatNu(info.price)}</strong> to check "{info.fileName}" once.
          </p>
          <ul className={`m-0 list-disc space-y-1 pl-5 ${soft}`}>
            <li>It checks the writing and AI of this one document, up to {info.maxWords.toLocaleString('en-IN')} words. Other documents are not checked.</li>
            <li>It is a check only. It cannot be used to submit the work.</li>
            <li>If the writing or AI service fails, you keep the check and can try again.</li>
            <li>The AI result is a signal, not proof.</li>
          </ul>
          {wait}
          {!info.account ? (
            <p className={`m-0 ${soft}`}>Payment details are not set up yet, so please don't pay now.</p>
          ) : !paying ? (
            <div><button type="button" className={primary} onClick={() => setPaying(true)}>Pay {formatNu(info.price)}</button></div>
          ) : (
            <form onSubmit={pay} noValidate className="space-y-3">
              <div className={`${box} ${text}`}>
                <div>{info.account.bank}</div>
                <div>{info.account.name} · <span className="font-mono">{info.account.number}</span></div>
                <div>Amount: <strong>{formatNu(info.price)}</strong></div>
                <div>Write this in the remarks: <strong className="font-mono">{reference}</strong></div>
              </div>
              <p className={`m-0 ${soft}`}>Pay with your bank's app first, then fill this in.</p>
              {field('journalNo', 'Journal number', <input className={input} autoComplete="off" value={form.journalNo} onChange={set('journalNo')} />)}
              {field('amount', 'Amount paid (Nu.)', <input className={input} inputMode="numeric" value={form.amount} onChange={set('amount')} />)}
              {field('method', 'Payment app', (
                <select className={input} value={form.method} onChange={set('method')}>
                  <option value="">Choose the app you paid with</option>
                  {paymentAppsOf({ paymentApps: info.paymentApps }).map((m) => <option key={m}>{m}</option>)}
                </select>
              ))}
              {field('paidOn', 'Date paid', <input className={input} type="date" max={today()} value={form.paidOn} onChange={set('paidOn')} />)}
              {info.account.refundPolicy && <p className={`m-0 text-xs ${soft}`}>{info.account.refundPolicy}</p>}
              <label className={`flex items-start gap-2 text-[13px] ${text}`}>
                <input type="checkbox" className="mt-1" checked={form.confirmed} onChange={set('confirmed')} />
                <span>I have paid, and the details are correct.{errors.confirmed && <span className="block text-rose-500">{errors.confirmed}</span>}</span>
              </label>
              <div className="flex gap-2">
                <button type="submit" className={primary} disabled={busy}>{busy ? 'Sending…' : 'Send for approval'}</button>
                <button type="button" className={secondary} onClick={() => setPaying(false)}>Back</button>
              </div>
            </form>
          )}
        </>
      );
    }
  }

  return (
    <div className="pl-fade-in fixed inset-0 z-[500] flex items-center justify-center bg-black/60 p-5">
      <div ref={boxRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="ai-check-title"
        className={`pl-modal-enter max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-6 outline-none ${darkMode ? 'border-ink-700 bg-[#1c1c1c]' : 'border-slate-200 bg-white'} ${text}`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 id="ai-check-title" className="m-0 text-lg font-bold">AI check</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={`text-xl ${soft}`}>×</button>
        </div>
        <div className="space-y-4 text-[13px] leading-relaxed">
          {(error || loadError) && <div role="alert" className="rounded-lg border border-rose-500/50 bg-rose-500/10 p-3">{error || loadError}</div>}
          {!info && !loadError && <p className={`m-0 ${soft}`}>Loading…</p>}
          {body}
        </div>
      </div>
    </div>
  );
}
