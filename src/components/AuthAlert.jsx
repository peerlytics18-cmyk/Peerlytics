import React from 'react';
import Notice from './Notice';

export default function AuthAlert({ type = 'error', message }) {
  if (!message) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <Notice type={type} message={message} title={type === 'error' ? 'Something went wrong' : undefined} />
    </div>
  );
}
