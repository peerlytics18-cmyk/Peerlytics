// College admin home: the semester subscription, student seats, lecturers, classes, AI-check
// words, what needs attention, quick actions and the latest activity (PEER-36, PEER-73).
import React from 'react';
import { collegeApi } from '../../api';
import { STATUS_PILL, day, needsAttention, planHeadline, words } from '../billingLogic';
import { Banner, Button, Card, Empty, ErrorNote, Kpi, Loading, Meter, Page, Pill, formatDate, useApi } from '../ui';
import Icon from '../icons';
import { useCollegePlan } from './useCollegePlan';
import { ProgressBars, ProgressLayout, ProgressRing } from '../../progress/ProgressCharts';
import { downloadCsv } from '../csv';

export default function Overview({ go, user, darkMode }) {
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
  const summary = o?.subscription || null; // the server's view of the running (or latest) subscription
  const items = needsAttention({ summary, unpaidInvoices: o?.unpaidInvoices || 0 });
  const status = summary?.status || 'none';
  const pill = STATUS_PILL[status] || STATUS_PILL.none;
  const headline = planHeadline(summary);
  const pool = summary?.pool;
  const seats = summary?.seats || 0;
  const counted = summary?.studentsCounted || 0;
  const classList = classes.data?.classes || [];
  const latest = (activity.data?.entries || []).slice(0, 5);

  return (
    <Page
      title={plan.college?.name || 'Your institution'}
      intro="Your semester subscription, students and AI-check words. You never see student documents or grades."
      actions={<Pill tone={pill.tone}>{pill.label}</Pill>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={plan.error || overview.error} />
        {/* Without a subscription, "Needs attention" and the Subscription card already say so. */}
        {summary && (
          <Banner tone={headline.tone} title={headline.title} action={<Button size="sm" variant="secondary" onClick={() => go('ca-plan')}>Subscription</Button>}>
            {headline.text}
          </Banner>
        )}
        <div className="quick" role="group" aria-label="Quick actions">
          <Button variant="secondary" onClick={() => go('ca-lecturers')}><Icon name="users" size={18} /> Invite or manage lecturers</Button>
          <Button variant="secondary" onClick={() => go('ca-classes')}><Icon name="building" size={18} /> See classes</Button>
          <Button variant="secondary" onClick={() => go('ca-usage')}><Icon name="chart" size={18} /> AI-check usage</Button>
          <Button variant="secondary" onClick={() => go('ca-activity')}><Icon name="list" size={18} /> Activity log</Button>
          <Button variant="secondary" disabled={classes.loading || !classList.length} onClick={() => downloadCsv(
            'peerlytics-class-summary', classList.map((c) => ({ name: c.name, students: c.students, modules: c.modules.length })),
            [{ key: 'name', label: 'Class' }, { key: 'students', label: 'Students' }, { key: 'modules', label: 'Modules' }],
          )}><Icon name="download" size={18} /> Export class summary</Button>
        </div>

        <ProgressLayout darkMode={darkMode}>
          <ProgressRing title="Student seats" description="Current semester seat usage."
            center={seats ? `${Math.round(counted / seats * 100)}%` : '—'} caption="used"
            segments={[{ label: 'Taken', value: counted }, { label: 'Available', value: Math.max(0, seats - counted) }]} />
          <ProgressBars title="Students by class" description="Current class enrollment."
            items={[...classList].sort((a, b) => b.students - a.students).map((c) => ({ id: c.id, label: c.name, value: c.students || 0 }))} />
        </ProgressLayout>
        <div className="grid4">
          <Kpi label="Student seats taken" value={seats ? `${counted} / ${seats}` : counted} detail={seats ? `${Math.max(0, seats - counted)} free` : 'No subscription yet'} />
          <Kpi label="Lecturers" value={o?.lecturers ?? 0} detail={summary ? 'All can make assignments while it runs' : 'Need a subscription for assignments'} />
          <Kpi label="Classes" value={classes.loading ? '…' : classList.length} detail={classes.loading ? ' ' : `${(classes.data?.students ?? 0).toLocaleString('en-IN')} students in them`} />
          <Kpi label="AI-check words left" value={pool ? pool.left.toLocaleString('en-IN') : 0} detail={pool?.total ? `of ${pool.total.toLocaleString('en-IN')} · ${words(o?.wordsThisMonth || 0)} this month` : 'None yet'} />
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

          <Card title="Subscription" actions={<Button size="sm" variant="secondary" onClick={() => go('ca-plan')}>Open</Button>}>
            {summary ? (
              <div className="stack">
                <div className="mrow">
                  <span>{summary.planName}</span>
                  <span className="num">{day(summary.startsAt)} to {day(summary.endsAt, { last: true })}</span>
                </div>
                <div className="mrow"><span>AI-check words</span><span className="num">{pool.used.toLocaleString('en-IN')} of {pool.total.toLocaleString('en-IN')}</span></div>
                <Meter value={pool.used} max={pool.total} warnAt={0.8} label="AI-check words used" />
                <div className="mrow"><span>Student seats</span><span className="num">{counted} of {seats}</span></div>
                <Meter value={counted} max={seats} warnAt={0.8} label="Student seats taken" />
                {summary.runsOut && <p className="hint" style={{ margin: 0 }}>At this pace about {words(summary.projected)} would be used by the end of the semester.</p>}
              </div>
            ) : (
              <Empty title="No subscription yet">Peerlytics sends an invoice for a semester, priced per student.</Empty>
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
          </Card>

          <Card title="Latest activity" actions={<Button size="sm" variant="secondary" onClick={() => go('ca-activity')}>See all</Button>}>
            <ErrorNote error={activity.error} />
            {activity.loading ? (
              <Loading />
            ) : latest.length === 0 ? (
              <Empty title="Nothing yet">Invitations, subscriptions and invoices appear here.</Empty>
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
