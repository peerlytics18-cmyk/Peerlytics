// Super admin home (PEER-36): what is waiting (payments, institution requests), plans ending soon
// or in grace, this month's approved money and AI checks, and how many institutions and accounts
// there are. Every item opens the screen where it is handled.
import React from 'react';
import {
  getPaymentTotals,
  getPlatformMonth,
  subscribeColleges,
  subscribePaymentSettings,
  subscribePendingPayments,
  subscribePendingRequests,
  subscribeSubscriptions,
} from '../../firebase/firestoreService';
import { formatNu, toMillis } from '../../utils/billing.js';
import { superHome, waitingFor } from '../adminLogic';
import EmailCheck from './EmailCheck';
import { Banner, Button, Card, Empty, ErrorNote, Kpi, Loading, Page, Pill, formatDate, useApi, useLive } from '../ui';

export default function Overview({ go, user }) {
  const pending = useLive((cb) => subscribePendingPayments(cb), []);
  const requests = useLive((cb) => subscribePendingRequests(cb), []);
  const subs = useLive((cb) => subscribeSubscriptions(cb), []);
  const colleges = useLive((cb) => subscribeColleges(cb), []);
  const settings = useLive((cb) => subscribePaymentSettings(cb), []);
  const totals = useApi(() => getPaymentTotals({ months: 1 }), []);
  const collegeIds = (colleges.data || []).map((c) => c.id).sort().join(',');
  const month = useApi(() => (colleges.data ? getPlatformMonth(colleges.data.map((c) => c.id)) : Promise.resolve(null)), [collegeIds]);

  if (pending.loading || requests.loading || subs.loading || colleges.loading || settings.loading) return <Loading />;

  const now = Date.now();
  const home = superHome({ pending: pending.data || [], requests: requests.data || [], subs: subs.data || [], graceDays: Number(settings.data?.graceDays) || 0, now });
  const approved = totals.data?.months?.[0]?.total;
  const first = (user?.name || '').split(/\s+/)[0];

  return (
    <Page title={first ? `Hello, ${first}` : 'Overview'} intro="What is waiting for you, and how Peerlytics is doing this month.">
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={pending.error || requests.error || subs.error || colleges.error || totals.error || month.error} />
        {!settings.data && (
          <Banner tone="warn" title="Payments are not set up yet." action={<Button size="sm" onClick={() => go('sa-payment')}>Set up payments</Button>}>
            Nobody can pay until the bank account is saved.
          </Banner>
        )}

        <div className="grid4">
          <Kpi label="Payments waiting" value={home.payments.length} detail={home.payments.length ? `oldest ${waitingFor(home.payments[0].submittedAt, now)}` : 'None'} />
          <Kpi label="Institution requests" value={home.requests.length} detail={home.requests.length ? `oldest ${waitingFor(home.requests[0].requestedAt, now)}` : 'None'} />
          <Kpi label="Approved this month" value={approved == null ? '…' : formatNu(approved)} detail={totals.data ? `${formatNu(totals.data.pendingTotal)} waiting` : ' '} />
          <Kpi label="AI checks this month" value={month.data ? month.data.checks.toLocaleString('en-IN') : '…'} detail={`${(colleges.data || []).length} institutions · ${month.data ? month.data.accounts.toLocaleString('en-IN') : '…'} accounts`} />
        </div>

        <div className="grid2">
          <Card title="Needs you now">
            {home.todo.length === 0 ? (
              <Empty title="All clear">No payments, requests or ending plans need you.</Empty>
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

          <Card title="Oldest payments waiting" actions={<Button size="sm" variant="secondary" onClick={() => go('sa-queue')}>Open</Button>}>
            {home.payments.length === 0 ? (
              <Empty title="Nothing to check" />
            ) : (
              <ul className="mini">
                {home.payments.slice(0, 5).map((p) => (
                  <li key={p.id}>
                    <span><strong>{p.collegeName}</strong><span className="s">{p.plan?.name} · <span className="mono">{p.journalNo}</span></span></span>
                    <span className="num">{formatNu(p.amount)}<span className="s">{waitingFor(p.submittedAt, now)}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card title="Plans ending soon or in grace" actions={<Button size="sm" variant="secondary" onClick={() => go('sa-subs')}>Subscriptions</Button>}>
          {home.plans.length === 0 ? (
            <Empty title="No plans end in the next 14 days" />
          ) : (
            <ul className="mini">
              {home.plans.map((s) => (
                <li key={s.id}>
                  <span><strong>{s.collegeName || s.id}</strong><span className="s">{s.planName}</span></span>
                  <span className="num">
                    {s.state.status === 'grace' ? <Pill tone="bad">In grace</Pill> : <Pill tone="warn">{s.state.daysLeft === 1 ? '1 day left' : `${s.state.daysLeft} days left`}</Pill>}
                    <span className="s">ends {formatDate(toMillis(s.endsAt))}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <EmailCheck />
      </div>
    </Page>
  );
}
