// Super admin: every approval, rejection, grant, revoke, role change and settings change, with
// who, when and why. The log is write-once: firestore.rules allow no client writes, and the
// backend only ever adds entries. PEER-36: filter by action, person and dates, search, and export
// what is shown as CSV. The dates are applied by the query; the rest to the entries it returns.
import React, { useState } from 'react';
import { subscribeAuditLog } from '../../firebase/firestoreService';
import { toMillis } from '../../utils/billing.js';
import { AUDIT_CSV_COLUMNS, auditChoices, auditCsvRows, auditRows, dayRange } from '../adminLogic';
import { downloadCsv } from '../csv';
import Icon from '../icons';
import { Button, Card, Empty, ErrorNote, Loading, Page, formatDateTime, useLive } from '../ui';

const MAX = 500;
const NO_FILTERS = { search: '', action: 'all', person: 'all', from: '', to: '' };

export default function AuditLog() {
  const [f, setF] = useState(NO_FILTERS);
  const range = dayRange(f.from, f.to);
  const log = useLive((cb) => subscribeAuditLog(cb, MAX, range), [range.start, range.end]);
  const set = (key) => (e) => setF((v) => ({ ...v, [key]: e.target.value }));

  const entries = log.data || [];
  const choices = auditChoices(entries);
  const rows = auditRows(entries, f);
  const filtered = Object.keys(NO_FILTERS).some((k) => f[k] !== NO_FILTERS[k]);

  return (
    <Page
      title="Audit log"
      intro={`Who did what, when and why. Entries can't be edited or deleted. Newest first; up to ${MAX} entries are loaded for the dates chosen.`}
      actions={<Button variant="secondary" onClick={() => downloadCsv('peerlytics-audit-log', auditCsvRows(rows), AUDIT_CSV_COLUMNS)} disabled={rows.length === 0}><Icon name="download" size={18} /> Export CSV</Button>}
    >
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={log.error} />
        <Card>
          <div className="filters" role="group" aria-label="Filter the audit log">
            <div className="f-search">
              <label className="sr-only" htmlFor="audit-search">Search the audit log</label>
              <input id="audit-search" className="in" placeholder="Search action, person, subject or reason" value={f.search} onChange={set('search')} />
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
          {range.error && <p className="err" role="alert">{range.error}</p>}
          {log.loading ? (
            <Loading />
          ) : (
            <>
              <p className="hint" aria-live="polite" style={{ margin: '0 0 8px' }}>
                {rows.length === entries.length ? `${entries.length} entries` : `${rows.length} of ${entries.length} entries`}
                {entries.length >= MAX ? ` · only the newest ${MAX} are loaded; choose dates to see older ones` : ''}
              </p>
              {rows.length === 0 ? (
                <Empty title={filtered ? 'No matching entries' : 'Nothing logged yet'}>
                  {filtered ? null : 'Approvals, rejections, grants, revokes, role changes and settings changes appear here.'}
                </Empty>
              ) : (
                <ul className="audit">
                  {rows.map((e) => (
                    <li key={e.id}>
                      <span className="w num">{formatDateTime(toMillis(e.at))}</span>
                      <div>
                        <strong>{e.action}</strong>
                        {e.target ? ` · ${e.target}` : ''}
                        <div className="w">by {e.actorName || e.actorUid || 'system'}</div>
                        {e.reason && <div className="why">“{e.reason}”</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>
      </div>
    </Page>
  );
}
