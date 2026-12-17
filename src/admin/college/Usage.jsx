// College admin: AI checks for a month or a longer period, for everyone or one lecturer (PEER-51),
// against the plan's monthly limit. The numbers shown are worked out in reportFilters.js.
import React, { useState } from 'react';
import { collegeApi } from '../../api';
import { WORDS_PER_CHECK, monthKey } from '../../utils/billing.js';
import { downloadCsv } from '../csv';
import { USAGE_CSV_COLUMNS, usageCsvRows, usageMonths, usageView } from '../reportFilters';
import Icon from '../icons';
import { Button, Card, Empty, ErrorNote, FilterSelect, Kpi, Loading, Meter, Page, formatDate, useApi } from '../ui';

const PERIODS = [
  { id: '3m', label: 'Last 3 months' },
  { id: '6m', label: 'Last 6 months' },
  { id: '12m', label: 'Last 12 months' },
  { id: 'year', label: 'This year' },
];
const EVERYONE = { uid: 'all', name: '' };

const monthName = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

function lastMonths(count) {
  const d = new Date();
  return Array.from({ length: count }, (_, i) => monthKey(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)));
}

/** One bar per row, as long as its share of the largest. */
function Bars({ rows }) {
  const top = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div className="hb" key={r.id}>
          <span>{r.name}</span>
          <Meter value={r.count} max={top} warnAt={2} label={`${r.name}: ${r.count} AI checks`} />
          <span className="num" style={{ textAlign: 'right' }}>{r.count.toLocaleString('en-IN')}</span>
        </div>
      ))}
    </div>
  );
}

export default function Usage() {
  const months = lastMonths(12);
  const [period, setPeriod] = useState(months[0]);
  const [who, setWho] = useState(EVERYONE);
  const { from, to } = usageMonths(period);
  const usage = useApi(() => collegeApi.getCollegeUsage({ from, to }), [from, to]);
  const u = usage.data;
  const view = usageView(u, who.uid);
  const one = who.uid !== 'all';
  const filtered = one || period !== months[0];
  const when = from === to ? monthName(from) : `${monthName(from)} to ${monthName(to)}`;

  // Someone picked stays in the list when they have no checks in the next period.
  const people = (u?.byLecturer || []).map((l) => ({ id: l.uid, name: l.name }));
  if (one && !people.some((p) => p.id === who.uid)) people.push({ id: who.uid, name: who.name });
  people.sort((a, b) => a.name.localeCompare(b.name));
  const csv = usageCsvRows(u, who.uid);

  return (
    <Page
      title="Usage"
      intro={`AI checks your lecturers' students used. One check covers up to ${WORDS_PER_CHECK.toLocaleString('en-IN')} words. When they run out, students can still submit and lecturers grade by hand.`}
      actions={<Button variant="secondary" onClick={() => downloadCsv('peerlytics-usage', csv, USAGE_CSV_COLUMNS)} disabled={usage.loading || csv.length === 0}><Icon name="download" size={18} /> Export CSV</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <Card>
          <div className="filters" role="group" aria-label="Filter the usage">
            <label className="f-sel">
              <span>Period</span>
              <select className="in" value={period} onChange={(e) => setPeriod(e.target.value)}>
                <optgroup label="Several months">{PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</optgroup>
                <optgroup label="One month">{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</optgroup>
              </select>
            </label>
            <FilterSelect label="Lecturer" value={who.uid} all="All lecturers" options={people} onChange={(uid) => setWho(uid === 'all' ? EVERYONE : { uid, name: people.find((p) => p.id === uid)?.name || '' })} />
            {filtered && <Button size="sm" variant="secondary" onClick={() => { setPeriod(months[0]); setWho(EVERYONE); }}>Clear</Button>}
          </div>
        </Card>
        {usage.loading ? (
          <Loading />
        ) : !u ? (
          <ErrorNote error={usage.error} />
        ) : (
          <>
            <div className="grid3">
              <Kpi label={one ? `AI checks for ${who.name}` : 'AI checks'} value={view.checks.toLocaleString('en-IN')} detail={one ? `of ${u.checks.toLocaleString('en-IN')} · ${when}` : when} />
              {/* These two are counted for the institution only, so a lecturer can't narrow them. */}
              <Kpi label="Work checked by AI" value={u.checked.toLocaleString('en-IN')} detail={one ? 'All lecturers' : undefined} />
              <Kpi label="Work handed in without a check" value={u.unchecked.toLocaleString('en-IN')} detail={one ? 'All lecturers' : undefined} />
            </div>
            {u.limit > 0 && (
              <Card>
                <div className="mrow"><span>This plan month{one ? ', all lecturers' : ''}, until {formatDate(u.planMonth.endsAt)}</span><span className="num">{u.planMonth.checks} of {u.limit}</span></div>
                <Meter value={u.planMonth.checks} max={u.limit} label="AI checks this plan month" />
              </Card>
            )}
            {view.months.length > 1 && view.checks > 0 && (
              <Card title="By month">
                <Bars rows={view.months.map((m) => ({ id: m.month, name: monthName(m.month), count: m.count }))} />
              </Card>
            )}
            <Card title="By lecturer">
              {view.people.length === 0 ? (
                <Empty title={one ? `No AI checks for ${who.name} in this period` : 'No AI checks in this period'} />
              ) : (
                <Bars rows={view.people.map((l) => ({ id: l.uid, name: l.name, count: l.count }))} />
              )}
            </Card>
          </>
        )}
      </div>
    </Page>
  );
}
