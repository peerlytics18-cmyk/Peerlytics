// PEER-43/44: the header's menu (phones) and sign-out buttons, the same 36px size as the
// notification bell, each with a name for screen readers. Theme and language are set in
// Profile settings, so the header does not repeat them (PEER-44).
import React from 'react';

const box = (darkMode) => ({
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  height: 36, minWidth: 36, padding: '0 8px', borderRadius: 8, cursor: 'pointer',
  border: `1px solid ${darkMode ? '#2e2e2e' : '#d5ddd9'}`,
  background: darkMode ? '#1c1c1c' : '#fff',
  color: darkMode ? '#ededed' : '#1f2a25',
  fontSize: 12, fontWeight: 600,
});

const Svg = ({ children }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export function SignOutButton({ label, onClick, darkMode }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} style={{ ...box(darkMode), padding: '0 12px' }}>
      <Svg><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></Svg>
      <span className="pl-hide-phone">{label}</span>
    </button>
  );
}

/** Opens the sidebar on a phone; hidden on wider screens (pl-only-phone). */
export function MenuButton({ open, onToggle, darkMode }) {
  const label = open ? 'Close the menu' : 'Open the menu';
  return (
    <button type="button" className="pl-only-phone" onClick={onToggle} aria-label={label} aria-expanded={open} title={label} style={box(darkMode)}>
      <Svg>{open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 6h16M4 12h16M4 18h16" />}</Svg>
    </button>
  );
}
