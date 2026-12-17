// The line between the tabs and the page: who else is writing, when it last changed and its
// length. PEER-43: the saved/unsaved state is the pill in the header only; showing it here too
// said "Unsaved changes" twice and announced it twice to screen readers. A problem also shows as a banner with what
// happens to the writer's text, and a retry when one helps.
import React, { useEffect, useState } from 'react';
import { formatNames, timeAgo } from './docStatus';
import { goalProgress } from '../utils/wordGoal';

export default function DocStatusStrip({ status, others = [], lastEdited = null, words = 0, goal = null, onRetry }) {
  // Re-render each minute so "5 min ago" stays true.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  const progress = goalProgress(words, goal); // PEER-50: the lecturer's range, guidance only
  const showBanner = status.detail && (status.tone === 'error' || status.tone === 'pending');
  return (
    <>
      <div className="pe-strip">
        {others.length > 0 && (
          <span>
            Also editing: <strong>{formatNames(others)}</strong>
          </span>
        )}
        {lastEdited?.at && (
          <span>
            Last edited: <strong>{timeAgo(lastEdited.at)}</strong>
            {lastEdited.by ? ` by ${lastEdited.by}` : ''}
          </span>
        )}
        <span className="pe-strip-end">
          {progress ? (
            <span className={`pe-goal pe-goal-${progress.state}`}>
              <span className="pe-goal-bar" aria-hidden="true"><span style={{ width: `${Math.round(progress.share * 100)}%` }} /></span>
              {progress.label} ({progress.hint})
            </span>
          ) : (
            `${words} ${words === 1 ? 'word' : 'words'}`
          )}
        </span>
      </div>
      {showBanner && (
        <div className={`pe-banner pe-banner-${status.tone}`} role="alert">
          <span>{status.detail}</span>
          {status.canRetry && onRetry && (
            <button type="button" className="pe-text-btn" onClick={onRetry}>
              Retry now
            </button>
          )}
        </div>
      )}
    </>
  );
}
