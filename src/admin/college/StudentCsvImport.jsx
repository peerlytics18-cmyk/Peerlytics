// PEER-54: add a pilot's students from a CSV file or a pasted list (behind csv_invite_enabled).
// The file is read in the browser and shown first; nothing is sent until the admin presses Add.
import React, { useState } from 'react';
import { collegeApi } from '../../api';
import { BATCH_REASONS, CSV_MAX, parseStudentCsv } from '../studentCsv';
import { Button, Field, Modal, Pill, useAction } from '../ui';

export default function StudentCsvImport({ classes, onClose, onDone }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null); // { added, results }
  const { busy, run } = useAction();
  const { rows, problems } = parseStudentCsv(text, classes);

  const readFile = async (file) => {
    if (!file) return;
    if (file.size > 200_000) return setText('');
    setText(await file.text());
    return undefined;
  };

  const add = async () => {
    const r = await run(() => collegeApi.inviteStudents(rows.map(({ email, classId }) => ({ email, classId }))));
    if (!r.ok) return;
    setResult(r.result);
    onDone();
  };

  if (result) {
    const refused = result.results.filter((x) => !x.ok);
    const notEmailed = result.results.filter((x) => x.ok && !x.emailed).length;
    return (
      <Modal title="Students added" onClose={onClose} wide footer={<Button onClick={onClose}>Done</Button>}>
        <p role="status" style={{ margin: 0 }}>
          {result.added} of {result.results.length} added.
          {notEmailed > 0 && ` ${notEmailed} could not be emailed, so tell them to sign up with that address.`}
        </p>
        {refused.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Not added</caption>
              <thead><tr><th>Email</th><th>Why not</th></tr></thead>
              <tbody>{refused.map((x) => <tr key={x.email}><td>{x.email}</td><td>{BATCH_REASONS[x.code] || x.code}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      title="Add students from a list"
      onClose={onClose}
      wide
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={add} disabled={busy || rows.length === 0}>{rows.length ? `Add ${rows.length} student${rows.length === 1 ? '' : 's'}` : 'Add students'}</Button></>}
    >
      <p style={{ margin: 0 }}>
        One student per line: their email address and, if you like, their class name after a comma. A file saved from Excel as CSV works too.
        Up to {CSV_MAX} at a time.
      </p>
      <Field label="CSV file">
        <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => readFile(e.target.files?.[0])} />
      </Field>
      <Field label="Or paste the list" hint={classes.length ? `Classes: ${classes.map((c) => c.name).join(', ')}` : 'No classes yet, so leave the class out.'}>
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'pema@school.bt, 1IT\nkarma@school.bt'} style={{ width: '100%', fontFamily: 'inherit' }} />
      </Field>
      {(rows.length > 0 || problems.length > 0) && (
        <div className="stack" style={{ gap: 8 }}>
          <p style={{ margin: 0 }}><Pill tone="ok">{rows.length} ready</Pill> {problems.length > 0 && <Pill tone="warn">{problems.length} skipped</Pill>}</p>
          {problems.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Lines that will be skipped</caption>
                <thead><tr><th>Line</th><th>Text</th><th>Why</th></tr></thead>
                <tbody>{problems.slice(0, 50).map((p) => <tr key={p.line}><td>{p.line}</td><td>{p.text}</td><td>{p.reason}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
