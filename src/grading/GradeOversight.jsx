import React, { useState } from 'react';
import '../progress/assignment-browser.css';

export default function GradeOversight({ studentCount, gradedCount, darkMode, onReport, onDocument, canViewDocument }) {
  const [reviewed, setReviewed] = useState({});
  const checks = ['Read the submitted work', 'Review recorded pastes and AI signals', 'Check the final grade and feedback'];
  return <section className="ab-browser" data-theme={darkMode ? 'dark' : 'light'}>
    <h2>Grading oversight</h2>
    <p className="ab-muted">{gradedCount} of {studentCount} grades saved · {Math.max(0, studentCount - gradedCount)} pending</p>
    <progress className="ab-grade-progress" max={Math.max(1, studentCount)} value={gradedCount} aria-label="Grades saved" />
    <div className="ab-actions">
      <button type="button" className="ab-button" onClick={onReport}>Review AI report</button>
      {canViewDocument && <button type="button" className="ab-button" onClick={onDocument}>Who wrote what</button>}
    </div>
    <fieldset className="ab-checklist"><legend>Review checklist</legend>
      {checks.map((label) => <label key={label}><input type="checkbox" checked={Boolean(reviewed[label])}
        onChange={(e) => { const checked = e.target.checked; setReviewed((v) => ({ ...v, [label]: checked })); }} /> {label}</label>)}
    </fieldset>
    <p className="ab-muted">The lecturer sets the final grade. Automated signals need human review.</p>
  </section>;
}
