// PEER-54: what people sent with "Send feedback", newest first. Marking one handled goes through
// the server (PATCH /api/billing/feedback/:id); nobody else can read these (firestore.rules).
import React, { useState } from 'react';
import { billingApi } from '../../api';
import { subscribeFeedback } from '../../firebase/firestoreService';
import { KIND_LABEL, filterFeedback } from '../../feedback/feedback';
import { Button, Card, Empty, ErrorNote, Loading, Page, Pill, formatDateTime, useAction, useLive } from '../ui';
import { toMillis } from '../../utils/billing.js';

const ROLE = { student: 'Student', lecturer: 'Lecturer', collegeAdmin: 'Institution admin', superAdmin: 'Super admin' };
const TONE = { problem: 'warn', idea: 'ok', other: 'mute' };

export default function Feedback() {
  const feedback = useLive((cb) => subscribeFeedback(cb), []);
  const { busy, run } = useAction();
  const [filters, setFilters] = useState({ status: 'new', kind: 'all', pilot: 'all' });
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  if (feedback.loading) return <Loading />;
  const all = feedback.data || [];
  const shown = filterFeedback(all, filters).filter((f) =>
    (role === 'all' || f.role === role) &&
    [f.message, f.name, f.email, f.collegeName].some((v) => String(v || '').toLowerCase().includes(query.trim().toLowerCase())));
  const newCount = all.filter((f) => (f.status || 'new') === 'new').length;
  const mark = (f, status) => run(() => billingApi.setFeedbackStatus(f.id, status), status === 'done' ? 'Marked as handled.' : 'Marked as new again.');

  return (
    <Page title="Feedback" intro={`What people sent with "Send feedback". ${newCount} new. The latest 300 are shown.`}>
      <div className="stack" style={{ gap: 18 }}>
        <ErrorNote error={feedback.error} />
        <Card>
          <div className="filters" role="group" aria-label="Filter feedback">
            <label className="f-search"><span className="sr-only">Search feedback</span>
              <input className="in" type="search" placeholder="Search feedback" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <label className="f-sel"><span>Role</span>
              <select className="in" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="all">All roles</option>
                {Object.entries(ROLE).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className="f-sel"><span>Status</span>
              <select className="in" value={filters.status} onChange={set('status')}>
                <option value="new">New</option><option value="done">Handled</option><option value="all">All</option>
              </select>
            </label>
            <label className="f-sel"><span>Kind</span>
              <select className="in" value={filters.kind} onChange={set('kind')}>
                <option value="all">All kinds</option>
                {Object.entries(KIND_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className="f-sel"><span>From</span>
              <select className="in" value={filters.pilot} onChange={set('pilot')}>
                <option value="all">Everyone</option><option value="pilot">Pilot institutions</option>
              </select>
            </label>
          </div>
          {shown.length === 0 ? (
            <Empty title={filters.status === 'new' ? 'No new feedback' : 'No feedback here'} />
          ) : (
            <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 12 }}>
              {shown.map((f) => (
                <li key={f.id} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 14 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                    <Pill tone={TONE[f.kind] || 'mute'}>{KIND_LABEL[f.kind] || f.kind}</Pill>
                    {f.pilot && <Pill tone="mute">Pilot</Pill>}
                    {(f.status || 'new') === 'done' && <Pill tone="ok">Handled</Pill>}
                    <span className="hint" style={{ marginLeft: 'auto' }}>{formatDateTime(toMillis(f.createdAt))}</span>
                  </div>
                  <p style={{ margin: '0 0 8px', whiteSpace: 'pre-wrap' }}>{f.message}</p>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className="hint">
                      {f.anonymous ? 'Anonymous feedback' : `${f.name || 'No name'}${f.email ? ` · ${f.email}` : ''} · ${ROLE[f.role] || 'No role'}${f.collegeName ? ` · ${f.collegeName}` : ''}${f.page ? ` · on ${f.page}` : ''}`}
                    </span>
                    <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                      {f.email && <a className="btn sec sm" href={`mailto:${f.email}?subject=${encodeURIComponent('Your Peerlytics feedback')}`}>Reply by email</a>}
                      {(f.status || 'new') === 'new'
                        ? <Button size="sm" onClick={() => mark(f, 'done')} disabled={busy}>Mark handled</Button>
                        : <Button size="sm" variant="secondary" onClick={() => mark(f, 'new')} disabled={busy}>Mark as new</Button>}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Page>
  );
}
