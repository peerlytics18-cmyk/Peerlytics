import React from 'react';
import Notice, { noticeType } from './Notice';

export default function Toast({ toasts, darkMode, onDismiss }) {
  if (!toasts?.length) return null;
  return (
    <div className="pn-toast-stack">
      {toasts.map((toast) => (
        <Notice key={toast.id} type={toast.type || noticeType(toast.message)} message={toast.message}
          darkMode={darkMode} onDismiss={onDismiss ? () => onDismiss(toast.id) : undefined} />
      ))}
    </div>
  );
}
