// College admin: what happened at this institution, from the audit log (PEER-36). The backend
// returns only entries about this college (GET /api/college/activity); the log is write-once.
// The dates are applied by the server (PEER-51), so they reach entries older than the newest 200.
// Entries written before PEER-36 did not record their college, so they are not listed.
import React, { useState } from 'react';
import { collegeApi } from '../../api';
import { AUDIT_CSV_COLUMNS, auditChoices, auditCsvRows, auditRows, dayRange } from '../adminLogic';
import { downloadCsv } from '../csv';
import Icon from '../icons';
import { Button, Card, Empty, ErrorNote, Loading, Page, formatDateTime, useApi } from '../ui';

const NO_FILTERS = { search: '', action: 'all', person: 'all', from: '', to: '' };

export default function Activity() {
  const [f, setF] = useState(NO_FILTERS);
  const { error: wrongDates } = dayRange(f.from, f.to);
  const days = wrongDates ? { from: '', to: '' } : { from: f.from, to: f.to };
  const data = useApi(() => collegeApi.getCollegeActivity(days), [days.from, days.to]);

  const entries = data.data?.entries || [];
  const choices = auditChoices(entries);
  const rows = auditRows(entries, f);
  const dated = Boolean(f.from || f.to);
  const filtered = Object.keys(NO_FILTERS).some((k) => f[k] !== NO_FILTERS[k]);
  const set = (key) => (e) => setF((v) => ({ ...v, [key]: e.target.value }));

  return (
    <Page
      title="Activity log"
      intro="Invitations, lecturers, seats, payments and plan changes at your institution: who did it, when and why. Entries can't be changed."
      actions={
        <div className="row">
          <Button variant="secondary" onClick={data.reload}>Refresh</Button>
          <Button variant="secondary" onClick={() => downloadCsv('peerlytics-activity', auditCsvRows(rows), AUDIT_CSV_COLUMNS)} disabled={rows.length === 0}><Icon name="download" size={18} /> Export CSV</Button>
        </div>
      }
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={data.error} />
        <Card>
          {(entries.length > 0 || filtered) && (
            <div className="filters" role="group" aria-label="Filter the activity log">
              <div className="f-search">
                <label className="sr-only" htmlFor="act-search">Search the activity log</label>
                <input id="act-search" className="in" placeholder="Search action, person or reason" value={f.search} onChange={set('search')} />
              </div>
              <label className="f-sel">
                <span>Action</span>
                <select className="in" value={f.action} onChange={set('action')}>
                  <option value="all">All actions</option>
                  {choices.actions.map((a) => <option key={a}>{a}</option>)}
                </select>
              </label>
              <label className="f-sel">
                <span>By</span>
                <select className="in" value={f.person} onChange={set('person')}>
                  <option value="all">Anyone</option>
                  {choices.people.map((p) => <option key={p}>{p}</option>)}
                </select>
              </label>
              <label className="f-sel">
                <span>From</span>
                <input className="in" type="date" value={f.from} max={f.to || undefined} onChange={set('from')} />
              </label>
              <label className="f-sel">
                <span>To</span>
                <input className="in" type="date" value={f.to} min={f.from || undefined} onChange={set('to')} />
              </label>
              {filtered && <Button size="sm" variant="secondary" onClick={() => setF(NO_FILTERS)}>Clear</Button>}
            </div>
          )}
          {wrongDates && <p className="err" role="alert">{wrongDates}</p>}
          {data.loading ? (
            <Loading />
          ) : rows.length === 0 ? (
            <Empty title={filtered ? 'No matching entries' : 'Nothing logged yet'}>
              {filtered ? null : 'Invitations, removals, seats, payments and plan changes appear here from now on.'}
            </Empty>
          ) : (
            <ul className="audit">
              {rows.map((e) => (
                <li key={e.id}>
                  <span className="w num">{formatDateTime(e.at)}</span>
                  <div>
                    <strong>{e.action}</strong>
                    {e.target ? ` · ${e.target}` : ''}
                    <div className="w">by {e.actorName}</div>
                    {e.reason && <div className="why">“{e.reason}”</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {entries.length >= 200 && <p className="hint">The newest 200 entries{dated ? ' of these days' : ''} are shown. Choose dates to see older ones.</p>}
        </Card>
      </div>
    </Page>
  );
}
