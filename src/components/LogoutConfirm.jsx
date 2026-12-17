// The same question before signing out, for every role (PEER-45).
import React from 'react';
import { ConfirmDialog } from './Dialog';

export default function LogoutConfirm({ darkMode, children, onClose, onConfirm }) {
  return (
    <ConfirmDialog title="Log out?" confirmLabel="Log out" danger darkMode={darkMode} onClose={onClose} onConfirm={onConfirm}>
      <p>{children}</p>
    </ConfirmDialog>
  );
}
