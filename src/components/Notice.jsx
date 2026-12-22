import React from 'react';
import './notice.css';

const paths = {
  success: <path d="m5 12 4 4L19 6" />,
  error: <><path d="m8 8 8 8m0-8-8 8" /></>,
  info: <><path d="M12 11v5" /><path d="M12 8h.01" /></>,
  warning: <><path d="M12 8v5" /><path d="M12 16h.01" /></>,
};

export function NoticeIcon({ type = 'info' }) {
  return (
    <span className="pn-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {paths[type] || paths.info}
      </svg>
    </span>
  );
}

export default function Notice({ type = 'info', message, title, darkMode = false, onDismiss }) {
  if (!message) return null;
  return (
    <div className="pn-notice" data-type={type} data-theme={darkMode ? 'dark' : 'light'} role={type === 'error' ? 'alert' : 'status'}>
      <NoticeIcon type={type} />
      <div className="pn-copy">
        {title && <strong>{title}</strong>}
        <span>{message}</span>
      </div>
      {onDismiss && <button className="pn-dismiss" type="button" onClick={onDismiss} aria-label="Dismiss message">×</button>}
    </div>
  );
}

// Older callers supply only a message. Give failures their own visual treatment.
export function noticeType(message) {
  return typeof message === 'string' && /^(could not|couldn't|failed|error|network error|check |enter |a name needs|workspace name is required|file needs|folder needs|only |you cannot|you can only)|\b(failed|could not be updated)\b/i.test(message)
    ? 'error' : 'success';
}
