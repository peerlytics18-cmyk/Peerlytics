// PEER-57: the first-time tour, one card at a time. "Skip the tour" and closing the box count as
// seen, the same as finishing it; Settings can show it again.
import React, { useState } from 'react';
import Dialog from '../components/Dialog';
import { tourFor } from './tourSteps';

export default function FirstTour({ role, darkMode, onDone }) {
  const steps = tourFor(role);
  const [at, setAt] = useState(0);
  if (!steps.length) return null;
  const step = steps[at];
  const last = at === steps.length - 1;
  return (
    <Dialog
      title={step.title}
      darkMode={darkMode}
      onClose={onDone}
      footer={
        <>
          {!last && <button type="button" className="pd-btn" onClick={onDone}>Skip the tour</button>}
          {at > 0 && <button type="button" className="pd-btn" onClick={() => setAt(at - 1)}>Back</button>}
          <button type="button" className="pd-btn is-main" data-autofocus onClick={() => (last ? onDone() : setAt(at + 1))}>
            {last ? 'Start' : 'Next'}
          </button>
        </>
      }
    >
      <p style={{ margin: '0 0 12px', lineHeight: 1.55 }}>{step.body}</p>
      <p style={{ margin: 0, fontSize: 12, opacity: 0.7 }} aria-live="polite">Step {at + 1} of {steps.length}</p>
    </Dialog>
  );
}
