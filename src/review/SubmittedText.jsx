// The handed-in document as its reader should see it (PEER-49): the frozen HTML with its
// footnotes numbered, its equations drawn and its reference list at the end.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { finishHtml, followInside } from '../editor/finish';
import { hasMath, loadMath } from '../editor/math';
import { normalizePageSetup } from '../utils/pageSetup';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import './review.css';

/** references: { sources, notes } frozen with the submission, or null for older ones. */
export default function SubmittedText({ html, references = null }) {
  const root = useRef(null);
  const clean = useMemo(() => sanitizeHtml(html || ''), [html]);
  const [mathReady, setMathReady] = useState(false);
  const needsMath = hasMath(clean);
  useEffect(() => {
    if (needsMath) loadMath().then(() => setMathReady(true), () => {}); // without it, the LaTeX text shows
  }, [needsMath]);
  const done = useMemo(
    () => finishHtml(clean, { setup: normalizePageSetup({ citeStyle: references?.style }), refs: references }).html,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mathReady: draw the equations once they can be
    [clean, references, mathReady]
  );
  return <div ref={root} className="pl-submitted" onClick={(e) => followInside(e, root.current)} dangerouslySetInnerHTML={{ __html: done }} />;
}
