// Super admin home (PEER-36, PEER-73): what is waiting (unpaid invoices, institution requests),
// subscriptions ending soon or close to their word pool, money received this month and AI-check
// words used. Every item opens the screen where it is handled.
import React from 'react';
import {
  getAllInvoices,
  getPlatformMonth,
  subscribeColleges,
  subscribePaymentSettings,
  subscribePendingRequests,
  subscribeSubscriptions,
  subscribeUnpaidInvoices,
} from '../../firebase/firestoreService';
import { formatNu, monthKey, toMillis } from '../../utils/billing.js';
import { superHome, waitingFor, words } from '../billingLogic';
import EmailCheck from './EmailCheck';
import { ProgressBars, ProgressLayout, ProgressRing } from '../../progress/ProgressCharts';
import { downloadCsv } from '../csv';
import { Banner, Button, Card, Empty, ErrorNote, Kpi, Loading, Page, Pill, formatDate, useApi, useLive } from '../ui';

export default function Overview({ go, user, darkMode }) {
  const unpaid = useLive((cb) => subscribeUnpaidInvoices(cb), []);
  const requests = useLive((cb) => subscribePendingRequests(cb), []);
  const subs = useLive((cb) => subscribeSubscriptions(cb), []);
  const colleges = useLive((cb) => subscribeColleges(cb), []);
  const settings = useLive((cb) => subscribePaymentSettings(cb), []);
  const invoices = useApi(() => getAllInvoices(), []);
  const collegeIds = (colleges.data || []).map((c) => c.id).sort().join(',');
  const month = useApi(() => (colleges.data ? getPlatformMonth(colleges.data.map((c) => c.id)) : Promise.resolve(null)), [collegeIds]);

  if (unpaid.loading || requests.loading || subs.loading || colleges.loading || settings.loading) return <Loading />;

  const now = Date.now();
  const semester = (subs.data || []).filter((s) => s.kind === 'semester');
  const home = superHome({ unpaid: unpaid.data || [], requests: requests.data || [], subs: semester, now });
  const thisMonth = monthKey(now);
  const received = invoices.data
    ? invoices.data.filter((i) => i.status === 'paid' && String(i.payment?.paidOn || '').startsWith(thisMonth)).reduce((sum, i) => sum + (Number(i.payment?.amountNu ?? i.totalNu) || 0), 0)
    : null;
  const owed = home.invoices.reduce((sum, i) => sum + (Number(i.totalNu) || 0), 0);
  const first = (user?.name || '').split(/\s+/)[0];
  const today = new Date(now).toISOString().slice(0, 10);
  const revenue = Array.from({ length: 6 }, (_, i) => {
    const date = new Date(now);
    const key = monthKey(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - i, 1));
    const total = (invoices.data || []).filter((inv) => inv.status === 'paid' && String(inv.payment?.paidOn || '').startsWith(key))
      .reduce((sum, inv) => sum + (Number(inv.payment?.amountNu ?? inv.totalNu) || 0), 0);
    return { id: key, label: key, value: total };
  }).reverse();

  return (
    <Page title={first ? `Hello, ${first}` : 'Overview'} intro="What is waiting for you, and how Peerlytics is doing this month.">
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={unpaid.error || requests.error || subs.error || colleges.error || invoices.error || month.error} />
        {!settings.data && (
          <Banner tone="warn" title="Payments are not set up yet." action={<Button size="sm" onClick={() => go('sa-payment')}>Set up payments</Button>}>
            Invoices can’t say where to pay until the bank account is saved.
          </Banner>
        )}

        <div className="grid4">
          <Kpi label="Unpaid invoices" value={home.invoices.length} detail={home.invoices.length ? `${formatNu(owed)} · ${home.overdue.length} overdue` : 'None'} />
          <Kpi label="Institution requests" value={home.requests.length} detail={home.requests.length ? `oldest ${waitingFor(toMillis(home.requests[0].createdAt ?? home.requests[0].requestedAt), now)}` : 'None'} />
          <Kpi label="Received this month" value={received == null ? '…' : formatNu(received)} detail="Invoices marked paid" />
          <Kpi label="AI-check words this month" value={month.data ? words(month.data.words) : '…'} detail={`${(colleges.data || []).length} institutions · ${month.data ? month.data.accounts.toLocaleString('en-IN') : '…'} accounts`} />
        </div>
        {invoices.data && (
          <ProgressLayout darkMode={darkMode}>
            <ProgressBars title="Revenue by month" description="Payments received in the last six months."
              items={revenue} format={formatNu} />
            <ProgressRing title="Invoice status" description="Current invoice totals."
              center={invoices.data.length} caption="invoices" segments={[
                { label: 'Paid', value: invoices.data.filter((i) => i.status === 'paid').length },
                { label: 'Unpaid', value: invoices.data.filter((i) => i.status === 'unpaid').length },
                { label: 'Void', value: invoices.data.filter((i) => i.status === 'void').length },
              ]} />
          </ProgressLayout>
        )}
        <div className="quick" role="group" aria-label="Platform actions">
          <Button variant="secondary" onClick={() => go('sa-feedback')}>Review feedback</Button>
          <Button variant="secondary" onClick={() => go('sa-costs')}>AI costs</Button>
          <Button variant="secondary" onClick={() => go('sa-reports')}>Revenue reports</Button>
          <Button variant="secondary" disabled={!invoices.data} onClick={() => downloadCsv('peerlytics-monthly-revenue', revenue,
            [{ key: 'label', label: 'Month' }, { key: 'value', label: 'Received Nu' }])}>Export monthly revenue</Button>
        </div>

        <div className="grid2">
          <Card title="Needs you now">
            {home.todo.length === 0 ? (
              <Empty title="All clear">No invoices, requests or ending subscriptions need you.</Empty>
            ) : (
              <div className="stack">
                {home.todo.map((t) => (
                  <Banner key={t.title} tone={t.tone} title={t.title} action={<Button size="sm" variant="secondary" onClick={() => go(t.go)}>{t.action}</Button>}>
                    {t.text}
                  </Banner>
                ))}
              </div>
            )}
          </Card>

          <Card title="Unpaid invoices" actions={<Button size="sm" variant="secondary" onClick={() => go('sa-invoices')}>Open</Button>}>
            {home.invoices.length === 0 ? (
              <Empty title="Nothing unpaid" />
            ) : (
              <ul className="mini">
                {home.invoices.slice(0, 5).map((i) => (
                  <li key={i.id || i.number}>
                    <span><strong>{i.collegeName}</strong><span className="s"><span className="mono">{i.number || i.id}</span> · {i.planName || i.kind}</span></span>
                    <span className="num">
                      {formatNu(i.totalNu)}
                      <span className="s">{i.dueOn && i.dueOn < today ? <Pill tone="bad">Overdue</Pill> : `due ${i.dueOn || '—'}`}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="grid2">
          <Card title="Ending within 14 days" actions={<Button size="sm" variant="secondary" onClick={() => go('sa-subs')}>Subscriptions</Button>}>
            {home.ending.length === 0 ? (
              <Empty title="No subscription ends in the next 14 days" />
            ) : (
              <ul className="mini">
                {home.ending.map((s) => (
                  <li key={s.id}>
                    <span><strong>{s.collegeName || s.collegeId}</strong><span className="s">{s.plan?.name}</span></span>
                    <span className="num">
                      <Pill tone="warn">{s.state.daysLeft === 1 ? '1 day left' : `${s.state.daysLeft} days left`}</Pill>
                      <span className="s">ends {formatDate((toMillis(s.endsAt) ?? now) - 1)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Word pools at 80% or more" actions={<Button size="sm" variant="secondary" onClick={() => go('sa-subs')}>Subscriptions</Button>}>
            {home.lowPools.length === 0 ? (
              <Empty title="Every running pool has room" />
            ) : (
              <ul className="mini">
                {home.lowPools.map((s) => (
                  <li key={s.id}>
                    <span><strong>{s.collegeName || s.collegeId}</strong><span className="s">{words(s.pool.used)} of {words(s.pool.total)} words</span></span>
                    <span className="num"><Pill tone={s.pool.share >= 1 ? 'bad' : 'warn'}>{Math.round(s.pool.share * 100)}%</Pill></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <EmailCheck />
      </div>
    </Page>
  );
}
