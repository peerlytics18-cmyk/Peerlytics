// College admin home: days left on the plan, seats, lecturers, classes and students, AI checks,
// what needs attention, quick actions and the latest activity (PEER-36).
import React from 'react';
import { collegeApi } from '../../api';
import { needsAttention, planHeadline, STATUS_PILL } from '../adminLogic';
import { Banner, Button, Card, Empty, ErrorNote, Kpi, Loading, Meter, Page, Pill, formatDate, useApi } from '../ui';
import { toMillis } from '../../utils/billing.js';
import Icon from '../icons';
import { useCollegePlan } from './useCollegePlan';

export default function Overview({ go, user }) {
  const plan = useCollegePlan(user?.collegeId);
  const overview = useApi(() => collegeApi.getCollegeOverview(), []);
  const classes = useApi(() => collegeApi.getCollegeClasses(), []);
  const activity = useApi(() => collegeApi.getCollegeActivity(), []);

  if (!user?.collegeId) {
    return (
      <Page title="Overview">
        <Banner tone="warn" title="Your account is not linked to an institution.">Ask a Peerlytics super admin to appoint you again.</Banner>
      </Page>
    );
  }
  if (plan.loading || overview.loading) return <Loading />;

  const o = overview.data;
  const seats = plan.subscription?.seats || 0;
  const seatsUsed = o?.seatsUsed || 0;
  const items = needsAttention({
    state: plan.state,
    withoutSeat: o?.withoutSeat || [],
    pendingPayment: plan.pendingPayment,
    seatsFree: Math.max(0, seats - seatsUsed),
    usage: o,
  });
  const pill = STATUS_PILL[plan.state.status];
  const headline = planHeadline(plan.state, plan.subscription?.planName);
  const classList = classes.data?.classes || [];
  const latest = (activity.data?.entries || []).slice(0, 5);

  return (
    <Page
      title={plan.college?.name || 'Your institution'}
      intro="Seats, students and AI checks for your institution. You never see student documents or grades."
      actions={<Pill tone={pill.tone}>{pill.label}</Pill>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={plan.error || overview.error} />
        {/* Without a plan, "Needs attention" and the Plan card already say so. */}
        {plan.subscription && <Banner
          tone={headline.tone}
          title={headline.title}
          action={<Button size="sm" variant={headline.tone === 'ok' ? 'secondary' : 'primary'} onClick={() => go(plan.subscription ? 'ca-plan' : 'ca-renew')}>{headline.action}</Button>}
        >
          {headline.text}
        </Banner>}
        <div className="quick" role="group" aria-label="Quick actions">
          <Button variant="secondary" onClick={() => go('ca-lecturers')}><Icon name="users" size={18} /> Invite or manage lecturers</Button>
          <Button variant="secondary" onClick={() => go('ca-classes')}><Icon name="building" size={18} /> See classes</Button>
          <Button variant="secondary" onClick={() => go('ca-usage')}><Icon name="chart" size={18} /> AI check usage</Button>
          <Button variant="secondary" onClick={() => go('ca-activity')}><Icon name="list" size={18} /> Activity log</Button>
        </div>
        <div className="grid4">
          <Kpi label="Seats in use" value={seats ? `${seatsUsed} / ${seats}` : seatsUsed} detail={seats ? `${Math.max(0, seats - seatsUsed)} free` : 'No plan yet'} />
          <Kpi label="Lecturers" value={o?.lecturers ?? 0} detail={o?.withoutSeat?.length ? `${o.withoutSeat.length} without a seat` : 'All have seats'} />
          <Kpi label="Classes" value={classes.loading ? '…' : classList.length} detail={classes.loading ? ' ' : `${(classes.data?.students ?? 0).toLocaleString('en-IN')} students in them`} />
          <Kpi label="AI checks used" value={o?.checks ?? 0} detail={o?.limit ? `of ${o.limit.toLocaleString('en-IN')}, until ${formatDate(o.checksUntil)}` : 'None in your plan'} />
        </div>

        <div className="grid2">
          <Card title="Needs attention">
            {items.length === 0 ? (
              <Empty title="All clear">Nothing needs your attention right now.</Empty>
            ) : (
              <div className="stack">
                {items.map((item) => (
                  <Banner
                    key={item.title}
                    tone={item.tone}
                    title={item.title}
                    action={item.action && <Button size="sm" variant="secondary" onClick={() => go(item.go)}>{item.action}</Button>}
                  >
                    {item.text}
                  </Banner>
                ))}
              </div>
            )}
          </Card>

          <Card title="Plan" actions={<Button size="sm" variant="secondary" onClick={() => go('ca-plan')}>Open</Button>}>
            {plan.subscription ? (
              <div className="stack">
                <div className="mrow">
                  <span>{plan.subscription.planName}</span>
                  <span className="num">Ends {formatDate(toMillis(plan.subscription.endsAt))}</span>
                </div>
                <div className="mrow"><span>Seats</span><span className="num">{seatsUsed} of {seats}</span></div>
                <Meter value={seatsUsed} max={seats} label="Seats in use" />
                {o?.studentLimit > 0 && (
                  <>
                    <div className="mrow"><span>Students this year</span><span className="num">{o.students} of {o.studentLimit}</span></div>
                    <Meter value={o.students} max={o.studentLimit} label="Students this year" />
                  </>
                )}
                {o?.limit > 0 && (
                  <>
                    <div className="mrow"><span>AI checks until {formatDate(o.checksUntil)}</span><span className="num">{o.checks} of {o.limit}</span></div>
                    <Meter value={o.checks} max={o.limit} label="AI checks this plan month" />
                  </>
                )}
              </div>
            ) : (
              <Empty title="No plan yet">
                <p>Choose a plan to give your lecturers seats.</p>
                <Button onClick={() => go('ca-renew')}>Choose a plan</Button>
              </Empty>
            )}
          </Card>
        </div>

        <div className="grid2">
          <Card title="Classes" actions={<Button size="sm" variant="secondary" onClick={() => go('ca-classes')}>See all</Button>}>
            <ErrorNote error={classes.error} />
            {classes.loading ? (
              <Loading />
            ) : classList.length === 0 ? (
              <Empty title="No classes yet">Classes appear when your lecturers make them.</Empty>
            ) : (
              <ul className="mini">
                {[...classList].sort((a, b) => b.students - a.students).slice(0, 5).map((c) => (
                  <li key={c.id}>
                    <span><strong>{c.name}</strong><span className="s">{c.lecturers.join(', ') || 'No lecturer'} · {c.modules.length} module{c.modules.length === 1 ? '' : 's'}</span></span>
                    <span className="num">{c.students} student{c.students === 1 ? '' : 's'}</span>
                  </li>
                ))}
              </ul>
            )}
            {o?.studentLimit > 0 && <p className="hint" style={{ marginBottom: 0 }}>{o.students.toLocaleString('en-IN')} of {o.studentLimit.toLocaleString('en-IN')} students on your plan this year.</p>}
          </Card>

          <Card title="Latest activity" actions={<Button size="sm" variant="secondary" onClick={() => go('ca-activity')}>See all</Button>}>
            <ErrorNote error={activity.error} />
            {activity.loading ? (
              <Loading />
            ) : latest.length === 0 ? (
              <Empty title="Nothing yet">Invitations, seats and payments appear here.</Empty>
            ) : (
              <ul className="mini">
                {latest.map((e) => (
                  <li key={e.id}>
                    <span><strong>{e.action}</strong><span className="s">{e.target}{e.actorName ? ` · by ${e.actorName}` : ''}</span></span>
                    <span className="s num">{formatDate(e.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </Page>
  );
}
