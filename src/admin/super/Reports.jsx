// Super admin: revenue by month (approved payments), approved money per plan (PEER-36), active
// subscriptions, the pending total and a CSV export of every payment. Each chart has a table view.
import React, { useState } from 'react';
import { getAllPayments, getPaymentTotals, getPaymentTotalsByPlan, subscribePaymentSettings, subscribePlans, subscribeSubscriptions } from '../../firebase/firestoreService';
import { formatNu } from '../../utils/billing.js';
import { downloadCsv } from '../csv';
import { PAYMENT_CSV_COLUMNS, paymentCsvRows, planTotals, reportStats } from '../adminLogic';
import Icon from '../icons';
import { Button, Card, Empty, ErrorNote, Kpi, Loading, Page, useApi, useLive } from '../ui';

const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
};

function RevenueChart({ months }) {
  const W = 640;
  const H = 240;
  const pad = { l: 16, r: 16, t: 24, b: 28 };
  const top = Math.max(1, ...months.map((m) => m.total));
  const slot = (W - pad.l - pad.r) / months.length;
  const barW = Math.min(56, slot * 0.6);
  const plotH = H - pad.t - pad.b;
  return (
    <figure className="chart" style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Revenue by month: ${months.map((m) => `${monthLabel(m.month)} ${formatNu(m.total)}`).join(', ')}`}>
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="var(--line)" />
        {months.map((m, i) => {
          const h = (m.total / top) * plotH;
          const x = pad.l + i * slot + (slot - barW) / 2;
          const y = H - pad.b - h;
          return (
            <g key={m.month}>
              <rect x={x} y={y} width={barW} height={Math.max(h, m.total ? 2 : 0)} rx="6" fill="var(--accent)" />
              {m.total > 0 && <text x={x + barW / 2} y={y - 6} textAnchor="middle">{Number(m.total).toLocaleString('en-IN')}</text>}
              <text x={x + barW / 2} y={H - 8} textAnchor="middle">{monthLabel(m.month)}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Approved money per plan: one hue, horizontal bars, the value written at each bar's end. */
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
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Approved money by plan: ${rows.map((r) => `${r.name} ${formatNu(r.total)}`).join(', ')}`}>
        {rows.map((r, i) => {
          const y = 4 + i * rowH;
          const w = Math.max(r.total ? 3 : 0, (r.total / top) * plotW);
          return (
            <g key={r.id}>
              <title>{`${r.name}: ${formatNu(r.total)} from ${r.count} payment${r.count === 1 ? '' : 's'}`}</title>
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
  const totals = useApi(() => getPaymentTotals(), []);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const subscriptions = useLive((cb) => subscribeSubscriptions(cb), []);
  const settings = useLive((cb) => subscribePaymentSettings(cb), []);
  const plans = useLive((cb) => subscribePlans(cb), []);
  const planIds = (plans.data || []).map((pl) => pl.id).join(',');
  const byPlan = useApi(() => (plans.data ? getPaymentTotalsByPlan(plans.data) : Promise.resolve([])), [planIds]);
  if (totals.loading || subscriptions.loading || settings.loading) return <Loading />;
  // Zeros would look like real numbers, so show only the error.
  if (!totals.data) return <Page title="Reports"><ErrorNote error={totals.error} /></Page>;
  const error = subscriptions.error || exportError;
  const s = reportStats({ totals: totals.data, subs: subscriptions.data || [], graceDays: Number(settings.data?.graceDays) || 0 });

  const exportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      downloadCsv('peerlytics-payments', paymentCsvRows(await getAllPayments()), PAYMENT_CSV_COLUMNS);
    } catch (err) {
      setExportError(err);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Page
      title="Reports"
      intro="Revenue counts approved payments in the month they were approved."
      actions={<Button variant="secondary" onClick={exportCsv} disabled={exporting}><Icon name="download" size={18} /> Export CSV</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={error} />
        <div className="grid4">
          <Kpi label="Revenue this month" value={formatNu(s.revenueThisMonth)} />
          <Kpi label="Active subscriptions" value={s.active} detail={s.endingSoon ? `${s.endingSoon} end within 7 days` : 'None end this week'} />
          <Kpi label="Payments waiting" value={s.pendingCount} />
          <Kpi label="Waiting total" value={formatNu(s.pendingTotal)} />
        </div>
        <Card title="Revenue by month">
          {s.months.every((m) => m.total === 0) ? (
            <Empty title="No approved payments in the last 6 months" />
          ) : (
            <>
              <RevenueChart months={s.months} />
              <TableView caption="Revenue by month" head={['Month', 'Approved']} rows={s.months.map((m) => [m.month, formatNu(m.total)])} />
            </>
          )}
        </Card>
        <Card title="Approved money by plan">
          <ErrorNote error={byPlan.error} />
          {byPlan.error ? null : byPlan.loading || plans.loading ? (
            <Loading />
          ) : planTotals(byPlan.data || []).length === 0 ? (
            <Empty title="No approved payments yet" />
          ) : (
            <>
              <p className="hint" style={{ marginTop: 0 }}>All time. Hover a bar to see how many payments it counts.</p>
              <PlanChart rows={planTotals(byPlan.data)} />
              <TableView caption="Approved money by plan" head={['Plan', 'Payments', 'Approved']} rows={planTotals(byPlan.data).map((r) => [r.name, r.count, formatNu(r.total)])} />
            </>
          )}
        </Card>
      </div>
    </Page>
  );
}
