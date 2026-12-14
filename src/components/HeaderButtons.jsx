// PEER-43: the dashboard header's language, theme and sign-out buttons, the same 36px size as
// the notification bell, each with a name for screen readers and a tooltip. Before, they were
// text buttons of different widths, and the language one showed tiny Dzongkha script.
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

/** Shows the language you would switch to: EN in Dzongkha, DZ in English. */
export function LanguageButton({ language, onToggle, darkMode }) {
  const toDz = language === 'en';
  const label = toDz ? 'Switch to Dzongkha' : 'Switch to English';
  return (
    <button type="button" onClick={onToggle} aria-label={label} title={label} style={box(darkMode)}>
      <Svg><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Svg>
      <span aria-hidden="true">{toDz ? 'DZ' : 'EN'}</span>
    </button>
  );
}

export function ThemeButton({ darkMode, onToggle }) {
  const label = darkMode ? 'Use the light theme' : 'Use the dark theme';
  return (
    <button type="button" onClick={onToggle} aria-label={label} title={label} style={box(darkMode)}>
      {darkMode
        ? <Svg><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></Svg>
        : <Svg><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></Svg>}
    </button>
  );
}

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
