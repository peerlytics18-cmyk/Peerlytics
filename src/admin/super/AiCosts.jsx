// Super admin (PEER-74): what the paid AI services cost. The prices, the exchange rate with the
// day it is from and the monthly spending cap are typed in here; every analysis writes a usage
// record with its cost at that moment (backend/src/billing/meter.js). Per month, our estimate is
// set beside what Pangram and OpenAI really billed (reconciliation), and per institution beside
// the money received. All numbers are worked out in billingLogic.js.
import React, { useEffect, useMemo, useState } from 'react';
import { billingApi } from '../../api';
import { getAiUsage, getAllInvoices, subscribeAiPricing, subscribeAiSpend } from '../../firebase/firestoreService';
import { capState, formatUsd, hasPrices, rateAge } from '../../utils/aiCost.js';
import { formatNu, isoDay, lastMonths, monthKey } from '../../utils/billing.js';
import { downloadCsv } from '../csv';
import {
  AI_COST_CSV_COLUMNS,
  aiCostCsvRows,
  costMonthView,
  pricingFormErrors,
  pricingPayload,
  pricingToForm,
  providerBilledErrors,
  words,
} from '../billingLogic';
import Icon from '../icons';
import { Banner, Button, Card, Empty, ErrorNote, Field, FilterSelect, Kpi, Loading, Meter, Modal, Page, Pill, formatDateTime, useAction, useApi, useLive } from '../ui';

const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const CAP_PILL = { none: ['mute', 'No limit'], ok: ['ok', 'Under the limit'], near: ['warn', '80% of the limit'], reached: ['bad', 'Limit reached'] };

const rateDate = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function PricingCard({ pricing }) {
  const { busy, run } = useAction();
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (form === null) setForm(pricingToForm(pricing));
  }, [pricing, form]);
  if (!form) return null;
  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };
  const save = async (e) => {
    e.preventDefault();
    const found = pricingFormErrors(form, isoDay(Date.now()));
    setErrors(found);
    if (Object.keys(found).length) return;
    await run(() => billingApi.saveAiPricing(pricingPayload(form)), 'Prices saved. New checks use them; recorded ones keep theirs.');
  };
  const input = (key, label, hint) => (
    <Field label={label} hint={hint} error={errors[key]}>
      <input className="in num" inputMode="decimal" value={form[key]} onChange={set(key)} />
    </Field>
  );
  return (
    <Card title="Prices, exchange rate and monthly limit">
      <form onSubmit={save} noValidate className="stack">
        <p className="hint" style={{ margin: 0 }}>
          Copy the prices from Pangram’s and OpenAI’s own price pages, and the rate from your bank. Every check keeps the prices and rate of its moment, so changing them later never changes what was recorded.
        </p>
        <p className="hint" style={{ margin: 0 }}>
          Official prices and billing · <a href="https://www.pangram.com/pricing" target="_blank" rel="noreferrer">Pangram pricing</a> ·{' '}
          <a href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noreferrer">OpenAI pricing</a> ·{' '}
          <a href="https://platform.openai.com/usage" target="_blank" rel="noreferrer">OpenAI usage dashboard</a>
        </p>
        <div className="grid3">
          {input('pangramUsdPer1000Words', 'Pangram, US$ per 1,000 words')}
          {input('openaiInputUsdPer1M', 'OpenAI input, US$ per 1M tokens')}
          {input('openaiOutputUsdPer1M', 'OpenAI output, US$ per 1M tokens')}
        </div>
        <div className="grid3">
          {input('usdToNu', 'Nu. for US$1')}
          <Field label="Rate from" hint="The day of the bank’s rate." error={errors.rateOn}>
            <input className="in" type="date" max={isoDay(Date.now())} value={form.rateOn} onChange={set('rateOn')} />
          </Field>
          {input('monthlyCapUsd', 'Monthly limit, US$', 'Empty: no limit. At the limit no paid check runs until next month; work is still handed in.')}
        </div>
        {pricing?.updatedByName && <p className="hint" style={{ margin: 0 }}>Last saved by {pricing.updatedByName}{pricing.updatedAt ? ` on ${formatDateTime(pricing.updatedAt?.toMillis?.() ?? pricing.updatedAt)}` : ''}.</p>}
        <div><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save prices'}</Button></div>
      </form>
    </Card>
  );
}

export default function AiCosts() {
  const months = useMemo(() => lastMonths({ count: 12 }).map((m) => m.month).reverse(), []);
  const [month, setMonth] = useState(monthKey(Date.now()));
  const pricing = useLive((cb) => subscribeAiPricing(cb), []);
  const spend = useLive((cb) => subscribeAiSpend(month, cb), [month]);
  const records = useApi(() => getAiUsage(month), [month]);
  const invoices = useApi(() => getAllInvoices(), []);
  const { busy, run } = useAction();
  const [billing, setBilling] = useState(null); // the "record the bills" form
  const [errors, setErrors] = useState({});

  const view = useMemo(
    () => costMonthView({ month, spend: spend.data, records: records.data || [], invoices: invoices.data || [], pricing: pricing.data }),
    [month, spend.data, records.data, invoices.data, pricing.data]
  );
  if (pricing.loading) return <Loading />;

  const p = pricing.data;
  const age = rateAge(p?.rateOn);
  const cap = capState(view.ours.usd, month === monthKey(Date.now()) ? p?.monthlyCapUsd : null);
  const [capTone, capText] = CAP_PILL[cap.level];
  const saveBills = async () => {
    const found = providerBilledErrors(billing);
    setErrors(found);
    if (Object.keys(found).length) return;
    const r = await run(
      () => billingApi.setProviderBilled(month, { pangramUsd: Number(billing.pangramUsd), openaiUsd: Number(billing.openaiUsd), note: billing.note.trim() }),
      `The bills for ${monthLabel(month)} are recorded.`
    );
    if (r.ok) setBilling(null);
  };

  return (
    <Page
      title="AI costs"
      intro="What Pangram and OpenAI cost per month, set beside their bills and the money institutions paid."
      actions={
        <Button variant="secondary" onClick={() => downloadCsv(`peerlytics-ai-costs-${month}`, aiCostCsvRows(view), AI_COST_CSV_COLUMNS)} disabled={view.byCollege.length === 0}>
          <Icon name="download" size={18} /> Export CSV
        </Button>
      }
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={pricing.error || spend.error || records.error || invoices.error} />
        {!hasPrices(p) && (
          <Banner tone="warn" title="The prices are not set yet.">
            Checks are still recorded with their words and tokens, but without a cost, and no monthly limit applies.
          </Banner>
        )}
        {age != null && age > 30 && (
          <Banner tone="warn" title="The exchange rate is old.">
            The US$ to Nu rate is from {rateDate(p.rateOn)}, more than 30 days ago. Enter today’s rate. Costs continue to use the saved rate.
          </Banner>
        )}
        {cap.level === 'reached' && (
          <Banner tone="bad" title="This month’s limit is reached.">
            No paid check runs until next month or until you raise the limit. Work is still handed in, without the AI check.
          </Banner>
        )}

        <div className="filters" role="group" aria-label="Choose the month">
          <FilterSelect label="Month" value={month} onChange={setMonth} options={months.map((m) => ({ id: m, label: monthLabel(m) }))} />
        </div>

        <div className="grid4">
          <Kpi label="Cost (our estimate)" value={formatUsd(view.ours.usd)} detail={view.usdInNu == null ? 'No exchange rate yet' : `${formatNu(view.usdInNu)} at today’s rate`} />
          <Kpi
            label="Monthly limit"
            value={p?.monthlyCapUsd == null ? 'None' : formatUsd(p.monthlyCapUsd)}
            detail={<><Pill tone={capTone}>{capText}</Pill>{p?.monthlyCapUsd != null && <Meter value={view.ours.usd} max={Number(p.monthlyCapUsd)} warnAt={0.8} label="Share of the monthly limit used" />}</>}
          />
          <Kpi label="Checks" value={view.totals.checks.toLocaleString('en-IN')} detail={`${words(view.totals.words)} · ${view.fallbacks} writing only (pool low)`} />
          <Kpi label="Received" value={formatNu(view.totals.receivedNu)} detail="Invoices paid this month" />
        </div>

        <Card
          title="Reconciliation"
          actions={<Button size="sm" variant="secondary" onClick={() => { setBilling({ pangramUsd: String(view.providers[0].billed ?? ''), openaiUsd: String(view.providers[1].billed ?? ''), note: view.billedNote }); setErrors({}); }} disabled={month > monthKey(Date.now())}>Record the bills</Button>}
        >
          <p className="hint" style={{ marginTop: 0 }}>Our estimate comes from the usage records. Type in the totals on Pangram’s and OpenAI’s bills for the month to see the difference.</p>
          <div className="tw">
            <table className="table">
              <thead><tr><th scope="col">Service</th><th scope="col" className="r">Our estimate</th><th scope="col" className="r">Billed</th><th scope="col" className="r">Difference</th></tr></thead>
              <tbody>
                {view.providers.map((row) => (
                  <tr key={row.id}>
                    <td>{row.label}</td>
                    <td className="r num">{formatUsd(row.ours)}</td>
                    <td className="r num">{row.billed == null ? <span className="s">Not recorded</span> : formatUsd(row.billed)}</td>
                    <td className="r num">{row.difference == null ? '—' : <Pill tone={Math.abs(row.difference) <= Math.max(0.01, row.ours * 0.05) ? 'ok' : 'warn'}>{row.difference > 0 ? '+' : ''}{formatUsd(row.difference)}</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {view.unpriced > 0 && <p className="hint">{view.unpriced} check{view.unpriced === 1 ? '' : 's'} this month had no prices yet, so the estimate is low.</p>}
          {view.billedNote && <p className="hint">Note: {view.billedNote}</p>}
        </Card>

        <Card title="By institution">
          {records.loading ? <Loading /> : view.byCollege.length === 0 ? (
            <Empty title="No checks or payments this month" />
          ) : (
            <div className="tw">
              <table className="table">
                <thead><tr><th scope="col">Institution</th><th scope="col" className="r">Checks</th><th scope="col" className="r">Words</th><th scope="col" className="r">Cost</th><th scope="col" className="r">Received</th><th scope="col" className="r">Received − cost</th></tr></thead>
                <tbody>
                  {view.byCollege.map((c) => (
                    <tr key={c.collegeId}>
                      <td><strong>{c.name}</strong></td>
                      <td className="r num">{c.checks}</td>
                      <td className="r num">{c.words.toLocaleString('en-IN')}</td>
                      <td className="r num">{formatUsd(c.usd)}<span className="s">{formatNu(c.nu)}</span></td>
                      <td className="r num">{formatNu(c.receivedNu)}</td>
                      <td className="r num">{c.marginNu == null ? '—' : formatNu(c.marginNu)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="hint" style={{ marginBottom: 0 }}>Received is what was paid this month; a semester’s payment usually covers several months of checks.</p>
        </Card>

        <Card title="Word adjustments">
          {view.adjustments.length === 0 ? (
            <p className="hint" style={{ margin: 0 }}>None this month. Give words back or take them away under Subscriptions.</p>
          ) : (
            <ul className="mini">
              {view.adjustments.map((a) => (
                <li key={a.id}>
                  <span><strong>{a.words > 0 ? '+' : ''}{a.words.toLocaleString('en-IN')} words</strong><span className="s">{a.reason} · {a.byName}</span></span>
                  <span className="num s">{formatDateTime(a.at?.toMillis?.() ?? a.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <PricingCard pricing={p} />
      </div>

      {billing && (
        <Modal
          title={`Bills for ${monthLabel(month)}`}
          onClose={() => setBilling(null)}
          footer={<><Button variant="secondary" onClick={() => setBilling(null)}>Cancel</Button><Button onClick={saveBills} disabled={busy}>Save</Button></>}
        >
          <div className="grid2">
            <Field label="Pangram billed (US$)" error={errors.pangramUsd}><input className="in num" inputMode="decimal" value={billing.pangramUsd} onChange={(e) => setBilling((b) => ({ ...b, pangramUsd: e.target.value }))} /></Field>
            <Field label="OpenAI billed (US$)" error={errors.openaiUsd}><input className="in num" inputMode="decimal" value={billing.openaiUsd} onChange={(e) => setBilling((b) => ({ ...b, openaiUsd: e.target.value }))} /></Field>
          </div>
          <Field label="Note" hint="Optional, e.g. the bills’ numbers." error={errors.note}><textarea value={billing.note} maxLength={500} onChange={(e) => setBilling((b) => ({ ...b, note: e.target.value }))} /></Field>
        </Modal>
      )}
    </Page>
  );
}
