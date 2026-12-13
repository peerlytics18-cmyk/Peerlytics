// The line between the tabs and the page: the state of what is on screen, who else is
// writing, when it last changed and its length. A problem also shows as a banner with what
// happens to the writer's text, and a retry when one helps.
import React, { useEffect, useState } from 'react';
import { formatNames, timeAgo } from './docStatus';

export default function DocStatusStrip({ status, others = [], lastEdited = null, words = 0, onRetry }) {
  // Re-render each minute so "5 min ago" stays true.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  const showBanner = status.detail && (status.tone === 'error' || status.tone === 'pending');
  return (
    <>
      <div className="pe-strip" role="status" aria-live="polite">
        <span className="pe-strip-state">
          <span className={`pe-dot pe-dot-${status.tone}`} aria-hidden="true" />
          <strong>{status.label}</strong>
        </span>
        <span>
          Currently editing: <strong>{others.length ? formatNames(others) : 'only you'}</strong>
        </span>
        {lastEdited?.at && (
          <span>
            Last edited: <strong>{timeAgo(lastEdited.at)}</strong>
            {lastEdited.by ? ` by ${lastEdited.by}` : ''}
          </span>
        )}
        <span className="pe-strip-end">
          {words} {words === 1 ? 'word' : 'words'}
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
