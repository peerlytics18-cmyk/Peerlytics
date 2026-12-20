// College admin: the institution's semester subscription, its AI-check words and student seats,
// and every invoice (PEER-73). Read-only: Peerlytics issues the invoices; the institution pays by
// bank transfer with the invoice number as the reference. Each invoice opens as a printable bill.
import React, { useState } from 'react';
import { formatNu, toMillis } from '../../utils/billing.js';
import { INVOICE_KIND, INVOICE_PILL, STATUS_PILL, day, isOverdue, periodLabel, planHeadline, words } from '../billingLogic';
import Invoice from '../Invoice';
import { Banner, Button, Card, Empty, ErrorNote, Loading, Meter, Page, Pill } from '../ui';
import { useCollegePlan } from './useCollegePlan';

export default function CollegePlan({ go, user }) {
  const plan = useCollegePlan(user?.collegeId);
  const [viewing, setViewing] = useState(null);
  if (plan.loading) return <Loading />;

  const sub = plan.current;
  const status = sub?.state.status || 'none';
  const headline = planHeadline({ status, daysLeft: sub?.state.daysLeft, planName: sub?.plan?.name, startsAt: sub?.startsAt });
  const pill = STATUS_PILL[status] || STATUS_PILL.none;
  const pool = sub?.pool;
  const running = ['running', 'ending'].includes(status);
  const others = plan.subscriptions.filter((s) => s.id !== sub?.id).sort((a, b) => (toMillis(b.startsAt) ?? 0) - (toMillis(a.startsAt) ?? 0));

  return (
    <Page title="Subscription" intro="Your institution’s semester subscription, its AI-check words and student seats, and its invoices.">
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={plan.error} />
        <Banner tone={headline.tone} title={headline.title}>{headline.text}</Banner>
        {plan.unpaid.length > 0 && (
          <Banner tone={plan.unpaid.some((i) => isOverdue(i)) ? 'bad' : 'warn'} title={`${plan.unpaid.length === 1 ? 'An invoice is' : `${plan.unpaid.length} invoices are`} waiting for payment.`}>
            Pay by bank transfer and put the invoice number in the remarks. Open the invoice for the bank details.
          </Banner>
        )}
        {running && pool.total > 0 && pool.share >= 1 && (
          <Banner tone="bad" title="All AI-check words are used.">Work is still handed in, without the AI check. Ask Peerlytics for extra words.</Banner>
        )}
        {running && pool.total > 0 && pool.share >= 0.8 && pool.share < 1 && (
          <Banner tone="warn" title={`${Math.round(pool.share * 100)}% of the AI-check words are used.`}>{words(pool.left)} are left this semester.</Banner>
        )}

        <Card title="This semester" actions={<Pill tone={pill.tone}>{pill.label}</Pill>}>
          {sub ? (
            <div className="grid2">
              <dl className="kv">
                <dt>Plan</dt><dd>{sub.plan?.name}</dd>
                <dt>Dates</dt><dd>{periodLabel(sub.startsAt, sub.endsAt)}</dd>
                {sub.state.daysLeft != null && running && (<><dt>Days left</dt><dd className="num">{sub.state.daysLeft}</dd></>)}
                <dt>Price</dt><dd className="num">{formatNu(sub.plan?.pricePerStudent)} a student</dd>
                {sub.status === 'suspended' && sub.suspendedReason && (<><dt>Suspended</dt><dd>{sub.suspendedReason}</dd></>)}
              </dl>
              <div className="stack">
                <div className="mrow"><span>AI-check words</span><span className="num">{pool.used.toLocaleString('en-IN')} of {pool.total.toLocaleString('en-IN')}</span></div>
                <Meter value={pool.used} max={pool.total} warnAt={0.8} label="AI-check words used" />
                <div className="mrow"><span>Student seats</span><span className="num">{Number(sub.studentsCounted || 0)} of {sub.seats}</span></div>
                <Meter value={Number(sub.studentsCounted) || 0} max={sub.seats} warnAt={0.8} label="Student seats taken" />
                <p className="hint" style={{ margin: 0 }}>A student takes a seat when they first join an assignment, once a semester. A hand-in uses the words sent to the AI detector and to the writing analysis.</p>
                <Button variant="secondary" size="sm" onClick={() => go('ca-usage')}>See usage</Button>
              </div>
            </div>
          ) : (
            <Empty title="No subscription yet">Peerlytics sends an invoice for a semester, priced per student. It starts once the invoice is paid.</Empty>
          )}
        </Card>

        <Card title="Invoices">
          {plan.invoices.length === 0 ? (
            <Empty title="No invoices yet" />
          ) : (
            <div className="tw">
              <table className="table">
                <thead>
                  <tr><th scope="col">Invoice</th><th scope="col">For</th><th scope="col" className="r">Total</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {plan.invoices.map((i) => {
                    const p = INVOICE_PILL[i.status] || INVOICE_PILL.unpaid;
                    return (
                      <tr key={i.number}>
                        <td className="mono">{i.number}<span className="s">{day(toMillis(i.issuedAt))}</span></td>
                        <td>{INVOICE_KIND[i.kind] || i.kind}<span className="s">{i.planName}</span></td>
                        <td className="r num">{formatNu(i.totalNu)}</td>
                        <td>
                          <Pill tone={isOverdue(i) ? 'bad' : p.tone}>{isOverdue(i) ? 'Overdue' : p.label}</Pill>
                          {i.status === 'unpaid' && <span className="s">Due {day(i.dueOn)}</span>}
                          {i.status === 'paid' && <span className="s">Paid {day(i.payment?.paidOn)}</span>}
                          {i.status === 'void' && i.voidReason && <span className="s">{i.voidReason}</span>}
                        </td>
                        <td><Button size="sm" variant="secondary" onClick={() => setViewing(i)}>{i.status === 'paid' ? 'Invoice and receipt' : 'View'}</Button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {others.length > 0 && (
          <Card title="Other semesters">
            <ul className="plain">
              {others.map((s) => (
                <li key={s.id}>
                  {s.plan?.name} · {periodLabel(s.startsAt, s.endsAt)} · <Pill tone={(STATUS_PILL[s.state.status] || STATUS_PILL.none).tone}>{(STATUS_PILL[s.state.status] || STATUS_PILL.none).label}</Pill>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      {viewing && <Invoice invoice={viewing} onClose={() => setViewing(null)} />}
    </Page>
  );
}
