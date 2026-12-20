// Super admin: money received over time and per plan, unpaid invoices, running subscriptions and the
// invoices behind them. PEER-51: period, institution, plan and invoice kind filter all of it at once,
// and the CSV is the list as shown. PEER-73: built from invoices (paid ones count on the day the money
// arrived). The numbers are worked out in reportFilters.js. Each chart has a table view.
import React, { useMemo, useState } from 'react';
import { getAllInvoices, subscribeSubscriptions } from '../../firebase/firestoreService';
import { formatNu } from '../../utils/billing.js';
import { downloadCsv } from '../csv';
import { INVOICE_CSV_COLUMNS, INVOICE_KIND, INVOICE_PILL, invoiceCsvRows } from '../billingLogic';
import { NO_REPORT_FILTERS, PERIODS, invoiceDay, invoiceReport, reportChoices } from '../reportFilters';
import Icon from '../icons';
import { Button, Card, Chips, Empty, ErrorNote, FilterSelect, Kpi, Loading, Page, Pill, formatDate, useApi, useLive } from '../ui';

const PAGE = 50;
const STATUSES = ['unpaid', 'paid', 'void'];
const invoicesN = (n) => `${n} invoice${n === 1 ? '' : 's'}`;
const KINDS = Object.entries(INVOICE_KIND).map(([id, label]) => ({ id, label }));

/** "Nov" for "2026-11", "Nov 2026" in full, and a year as it is. */
const timeLabel = (key, full = false) => {
  if (key.length === 4) return key;
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', ...(full ? { year: 'numeric' } : {}), timeZone: 'UTC' });
};

function RevenueChart({ rows }) {
  const W = 640;
  const H = 240;
  const pad = { l: 16, r: 16, t: 24, b: 28 };
  const top = Math.max(1, ...rows.map((m) => m.total));
  const slot = (W - pad.l - pad.r) / rows.length;
  const barW = Math.min(56, slot * 0.6);
  const plotH = H - pad.t - pad.b;
  return (
    <figure className="chart" style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Money received over time: ${rows.map((m) => `${timeLabel(m.key)} ${formatNu(m.total)}`).join(', ')}`}>
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="var(--line)" />
        {rows.map((m, i) => {
          const h = (m.total / top) * plotH;
          const x = pad.l + i * slot + (slot - barW) / 2;
          const y = H - pad.b - h;
          return (
            <g key={m.key}>
              <title>{`${timeLabel(m.key, true)}: ${formatNu(m.total)}`}</title>
              <rect x={x} y={y} width={barW} height={Math.max(h, m.total ? 2 : 0)} rx="6" fill="var(--accent)" />
              {m.total > 0 && <text x={x + barW / 2} y={y - 6} textAnchor="middle">{Number(m.total).toLocaleString('en-IN')}</text>}
              <text x={x + barW / 2} y={H - 8} textAnchor="middle">{timeLabel(m.key)}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Money received per plan: one hue, horizontal bars, the value written at each bar's end. */
function PlanChart({ rows }) {
  const W = 640;
  const rowH = 40;
  const labelW = 170;
  const valueW = 110;
  const H = rows.length * rowH + 8;
  const top = Math.max(1, ...rows.map((r) => r.total));
  const plotW = W - labelW - valueW;
  return (
    <figure className="chart" style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Money received by plan: ${rows.map((r) => `${r.name} ${formatNu(r.total)}`).join(', ')}`}>
        {rows.map((r, i) => {
          const y = 4 + i * rowH;
          const w = Math.max(r.total ? 3 : 0, (r.total / top) * plotW);
          return (
            <g key={r.id}>
              <title>{`${r.name}: ${formatNu(r.total)} from ${r.count} invoice${r.count === 1 ? '' : 's'}`}</title>
              <text x={labelW - 10} y={y + rowH / 2 + 4} textAnchor="end">{r.name.length > 22 ? `${r.name.slice(0, 21)}…` : r.name}</text>
              <rect x={labelW} y={y + 9} width={w} height={rowH - 18} rx="4" fill="var(--accent)" />
              <text x={labelW + w + 8} y={y + rowH / 2 + 4}>{formatNu(r.total)}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** The same numbers as a table, for screen readers and for copying. */
function TableView({ caption, head, rows }) {
  return (
    <details className="tview">
      <summary>Show as a table</summary>
      <div className="tw">
        <table className="table">
          <caption className="sr-only">{caption}</caption>
          <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={i ? 'r' : undefined}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((cells) => <tr key={cells[0]}>{cells.map((c, i) => <td key={i} className={i ? 'r num' : undefined}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}

export default function Reports() {
  const all = useApi(() => getAllInvoices(), []);
  const subscriptions = useLive((cb) => subscribeSubscriptions(cb), []);
  const [f, setF] = useState(NO_REPORT_FILTERS);
  const [status, setStatus] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const choices = useMemo(() => reportChoices(all.data || [], subscriptions.data || []), [all.data, subscriptions.data]);
  const r = useMemo(
    () => invoiceReport({ invoices: all.data || [], subs: subscriptions.data || [], filters: f }),
    [all.data, subscriptions.data, f]
  );
  if (all.loading || subscriptions.loading) return <Loading />;
  // Zeros would look like real numbers, so show only the error.
  if (!all.data) return <Page title="Reports"><ErrorNote error={all.error} /></Page>;

  const set = (key) => (value) => {
    setF((v) => ({ ...v, [key]: value }));
    setShown(PAGE);
  };
  const filtered = status !== 'all' || Object.keys(NO_REPORT_FILTERS).some((k) => f[k] !== NO_REPORT_FILTERS[k]);
  const clear = () => {
    setF(NO_REPORT_FILTERS);
    setStatus('all');
    setShown(PAGE);
  };
  const listed = status === 'all' ? r.rows : r.rows.filter((p) => p.status === status);
  const statusChips = [{ id: 'all', label: `All (${r.rows.length})` }, ...STATUSES.map((id) => ({ id, label: `${INVOICE_PILL[id]?.label || id} (${r.rows.filter((p) => p.status === id).length})` }))];
  const byYear = r.overTime.unit === 'year';

  return (
    <Page
      title="Reports"
      intro="Paid invoices count on the day the money arrived, the others on the day they were issued. Void invoices are never counted."
      actions={<Button variant="secondary" onClick={() => downloadCsv('peerlytics-invoices', invoiceCsvRows(listed), INVOICE_CSV_COLUMNS)} disabled={listed.length === 0}><Icon name="download" size={18} /> Export CSV</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={subscriptions.error} />
        <Card>
          <div className="filters" role="group" aria-label="Filter the reports">
            <FilterSelect label="Period" value={f.period} onChange={set('period')} options={PERIODS} />
            {f.period === 'custom' && (
              <>
                <label className="f-sel">
                  <span>From</span>
                  <input className="in" type="date" value={f.from} max={f.to || undefined} onChange={(e) => set('from')(e.target.value)} />
                </label>
                <label className="f-sel">
                  <span>To</span>
                  <input className="in" type="date" value={f.to} min={f.from || undefined} onChange={(e) => set('to')(e.target.value)} />
                </label>
              </>
            )}
            <FilterSelect label="Institution" value={f.college} onChange={set('college')} all="All institutions" options={choices.colleges} />
            <FilterSelect label="Plan" value={f.plan} onChange={set('plan')} all="All plans" options={choices.plans} />
            <FilterSelect label="Invoice for" value={f.kind} onChange={set('kind')} all="Anything" options={KINDS} />
            {filtered && <Button size="sm" variant="secondary" onClick={clear}>Clear</Button>}
          </div>
          {r.error && <p className="err" role="alert">{r.error}</p>}
        </Card>
        <div className="grid4">
          <Kpi label="Money received" value={formatNu(r.paidTotal)} detail={`From ${invoicesN(r.paidCount)}`} />
          <Kpi label="Unpaid invoices" value={r.unpaidCount} detail={r.overdueCount ? `${r.overdueCount} overdue` : 'Issued in this period'} />
          <Kpi label="Unpaid total" value={formatNu(r.unpaidTotal)} />
          <Kpi label="Running subscriptions" value={r.running} detail={r.endingSoon ? `Today · ${r.endingSoon} end within 7 days` : 'Today, without pilots'} />
        </div>
        <Card title={byYear ? 'Money received by year' : 'Money received by month'}>
          {r.paidTotal === 0 ? (
            <Empty title="No invoices were paid in this period" />
          ) : (
            <>
              <RevenueChart rows={r.overTime.rows} />
              <TableView caption="Money received over time" head={[byYear ? 'Year' : 'Month', 'Received']} rows={r.overTime.rows.map((m) => [timeLabel(m.key, true), formatNu(m.total)])} />
            </>
          )}
        </Card>
        <Card title="Money received by plan">
          {r.byPlan.length === 0 ? (
            <Empty title="No invoices were paid in this period" />
          ) : (
            <>
              <PlanChart rows={r.byPlan} />
              <TableView caption="Money received by plan" head={['Plan', 'Invoices', 'Received']} rows={r.byPlan.map((p) => [p.name, p.count, formatNu(p.total)])} />
            </>
          )}
        </Card>
        <Card title="Invoices">
          <Chips label="Invoice status" options={statusChips} value={status} onChange={(id) => { setStatus(id); setShown(PAGE); }} />
          {listed.length === 0 ? (
            <Empty title={all.data.length ? 'No matching invoices' : 'No invoices yet'} />
          ) : (
            <>
              <div className="tw" style={{ marginTop: 12 }}>
                <table className="table">
                  <thead><tr><th scope="col">Date</th><th scope="col">Invoice</th><th scope="col">Institution</th><th scope="col">For</th><th scope="col">Status</th><th scope="col" className="r">Amount</th></tr></thead>
                  <tbody>
                    {listed.slice(0, shown).map((p) => (
                      <tr key={p.id || p.number}>
                        <td className="num" style={{ whiteSpace: 'nowrap' }}>{formatDate(invoiceDay(p))}</td>
                        <td className="mono">{p.number || p.id}</td>
                        <td><strong>{p.collegeName || '—'}</strong></td>
                        <td>{INVOICE_KIND[p.kind] || p.kind}<span className="s">{p.planName || ''}</span></td>
                        <td><Pill tone={INVOICE_PILL[p.status]?.tone}>{INVOICE_PILL[p.status]?.label || p.status}</Pill></td>
                        <td className="r num">{formatNu(p.status === 'paid' ? (p.payment?.amountNu ?? p.totalNu) : p.totalNu)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {listed.length > shown && <Button size="sm" variant="secondary" onClick={() => setShown((n) => n + PAGE)}>Show more ({listed.length - shown} left)</Button>}
            </>
          )}
        </Card>
      </div>
    </Page>
  );
}
