// Toolbar icons: small inline SVGs (24 × 24, drawn with the current text colour).
import React from 'react';

const PATHS = {
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M15 4h-5M14 20H9M14.5 4l-5 16',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
  strike: 'M4 12h16M16.5 7.5C16 5.5 14.2 4.5 12 4.5c-2.6 0-4.5 1.3-4.5 3.4 0 1.5.9 2.4 2.6 3.1M8 16.5c.6 2 2.3 3 4.5 3 2.6 0 4.5-1.3 4.5-3.4',
  textColor: 'm6 16 6-12 6 12M8.5 11h7',
  marker: 'm9 11-6 6v3h3l6-6M22 7l-8 8-5-5 8-8z',
  'align-left': 'M4 6h16M4 10h10M4 14h16M4 18h10',
  'align-center': 'M4 6h16M7 10h10M4 14h16M7 18h10',
  'align-right': 'M4 6h16M10 10h10M4 14h16M10 18h10',
  'align-justify': 'M4 6h16M4 10h16M4 14h16M4 18h16',
  spacing: 'M11 6h9M11 12h9M11 18h9M5 5v14M3 7l2-2 2 2M3 17l2 2 2-2',
  indent: 'M4 5h16M11 10h9M11 14h9M4 19h16M4 9.5l3 2.5-3 2.5',
  outdent: 'M4 5h16M11 10h9M11 14h9M4 19h16M7 9.5 4 12l3 2.5',
  pageBreak: 'M6 3v5h12V3M6 21v-5h12v5M3 12h2M8 12h2M13 12h2M18 12h2',
  pageSetup: 'M6 3h12v18H6zM9 7h6M9 17h6',
  find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  outline: 'M4 6h3M10 6h10M6 12h3M12 12h8M6 18h3M12 18h8',
  keyboard: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
  bullets: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  numbers: 'M10 6h10M10 12h10M10 18h10M4 4h1v4M4 8h2M4 14.5a1 1 0 0 1 2 0c0 .8-2 1.5-2 2.5h2',
  checklist: 'M11 6h9M11 12h9M11 18h9M3.5 6.5l1.5 1.5 3-3M3.5 12.5l1.5 1.5 3-3M4 17h3v3H4z',
  quote: 'M7 7h3v4c0 2-1 4-3 5M14 7h3v4c0 2-1 4-3 5',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  cite: 'M5 4h11l3 3v13H5zM8.5 9h7M8.5 13h7M8.5 17h3',
  footnote: 'M4 19 8.5 7 13 19M5.6 15h5.8M18 4v6M15.4 5.5l5.2 3M20.6 5.5l-5.2 3',
  equation: 'M18 5H7l6 7-6 7h11',
  table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  divider: 'M4 12h16M8 7h8M8 17h8',
  rowAdd: 'M4 5h16v8H4zM12 16v5M9.5 18.5h5',
  colAdd: 'M4 4h9v16H4zM18.5 9.5v5M16 12h5',
  rowDelete: 'M4 5h16v8H4zM9.5 18.5h5',
  colDelete: 'M4 4h9v16H4zM16 12h5',
  header: 'M4 5h16v14H4zM4 10h16',
  tableDelete: 'M4 5h16v14H4zM9 9l6 6M15 9l-6 6',
};

export function Icon({ name, size = 18 }) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
