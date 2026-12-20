// PEER-69: a small looping animation on each demo card that shows what the control does, drawn
// with plain HTML and CSS (demoClips.css). Decorative only (aria-hidden): the card's text says
// the same. Nothing here is real data. Under prefers-reduced-motion each clip shows its last frame.
import React from 'react';
import './demoClips.css';

const Line = ({ w = 100, className = '' }) => <span className={`dc-line ${className}`} style={{ '--w': `${w}%` }} />;

function Page({ children, className = '' }) {
  return <span className={`dc-page ${className}`}>{children}</span>;
}

const CLIPS = {
  // Writing together: two people's lines grow, each with a named caret.
  type: () => (
    <Page>
      <span className="dc-row"><Line w={86} className="dc-typing" /><span className="dc-caret dc-caret-a"><b>You</b></span></span>
      <span className="dc-row"><Line w={64} className="dc-typing is-late" /><span className="dc-caret dc-caret-b"><b>Group</b></span></span>
      <Line w={40} className="dc-faint" />
    </Page>
  ),
  save: () => (
    <span className="dc-center">
      <span className="dc-pill dc-saving">● Saving…</span>
      <span className="dc-pill dc-saved">✓ All changes saved</span>
    </span>
  ),
  sections: () => (
    <span className="dc-tabs">
      <span className="dc-tab is-on">1 Introduction <i>You</i></span>
      <span className="dc-tab dc-pop">2 Method <i>Group</i></span>
      <span className="dc-tab dc-add">+ Section</span>
    </span>
  ),
  format: () => (
    <Page>
      <span className="dc-mini-tb"><span className="dc-key dc-flash">B</span><span className="dc-key"><i>I</i></span><span className="dc-key"><u>U</u></span><span className="dc-key">H1 ▾</span></span>
      <span className="dc-word dc-grow">Results</span>
      <Line w={80} />
    </Page>
  ),
  slash: () => (
    <Page>
      <span className="dc-row"><span className="dc-slash">/</span></span>
      <span className="dc-menu">
        <span className="dc-menu-item dc-hl">Heading</span>
        <span className="dc-menu-item">Bulleted list</span>
        <span className="dc-menu-item">Table</span>
      </span>
    </Page>
  ),
  lists: () => (
    <Page>
      <span className="dc-li dc-pop">• First point</span>
      <span className="dc-li dc-pop is-late">• Second point</span>
      <span className="dc-li dc-pop is-later">☑ Task done</span>
    </Page>
  ),
  cite: () => (
    <Page>
      <span className="dc-row"><Line w={58} /><span className="dc-chip dc-pop">(Author, 2024)</span></span>
      <Line w={72} />
      <span className="dc-refs dc-pop is-later">References</span>
    </Page>
  ),
  insert: () => (
    <Page className="dc-split">
      <span className="dc-table dc-pop">{Array.from({ length: 9 }, (_, i) => <span key={i} />)}</span>
      <span className="dc-image dc-pop is-late"><span className="dc-sun" /><span className="dc-hill" /></span>
    </Page>
  ),
  page: () => (
    <span className="dc-center">
      <span className="dc-sheet">
        <span className="dc-sheet-head dc-pop">Header</span>
        <Line w={90} /><Line w={84} /><Line w={70} />
        <span className="dc-sheet-num dc-pop is-late">1</span>
      </span>
      <span className="dc-badge dc-pop is-later">APA 7</span>
    </span>
  ),
  find: () => (
    <Page>
      <span className="dc-search"><span className="dc-search-text">data</span></span>
      <span className="dc-row">The <mark className="dc-mark">data</mark> shows <mark className="dc-mark is-late">data</mark> use</span>
    </Page>
  ),
  keys: () => (
    <span className="dc-center dc-keys">
      <span className="dc-cap dc-press">Ctrl</span>
      <span className="dc-plus">+</span>
      <span className="dc-cap dc-press is-late">/</span>
    </span>
  ),
  comment: () => (
    <Page className="dc-split">
      <span className="dc-col"><Line w={90} /><span className="dc-row"><span className="dc-hl-text">this part</span></span><Line w={70} /></span>
      <span className="dc-bubble dc-pop is-late"><Line w={90} /><Line w={60} /></span>
    </Page>
  ),
  versions: () => (
    <span className="dc-center dc-timeline">
      <span className="dc-tl-line" />
      {[0, 1, 2, 3].map((i) => <span key={i} className={`dc-tl-dot${i === 1 ? ' dc-tl-pick' : ''}`} />)}
      <span className="dc-tl-label">Restore this version</span>
    </span>
  ),
  preview: () => (
    <span className="dc-center dc-merge">
      <span className="dc-part dc-in-l">1</span>
      <span className="dc-part dc-in-r">2</span>
      <span className="dc-whole">One document</span>
    </span>
  ),
  download: () => (
    <span className="dc-center dc-dl">
      <span className="dc-doc dc-drop" />
      <span className="dc-tray" />
      <span className="dc-fmt dc-word">W</span>
      <span className="dc-fmt dc-pdf">PDF</span>
    </span>
  ),
  ai: () => (
    <span className="dc-center dc-ai">
      <span className="dc-meter"><span className="dc-needle" /></span>
      <span className="dc-ai-note">A signal, not proof</span>
    </span>
  ),
  submit: () => (
    <span className="dc-center">
      <span className="dc-sheet dc-send"><Line w={80} /><Line w={70} /><Line w={60} /></span>
      <span className="dc-stamp">✓ Handed in</span>
    </span>
  ),
  paste: () => (
    <span className="dc-center dc-paste">
      <span className="dc-clip">📋<span className="dc-flag dc-pop is-late">Paste noted</span></span>
      <span className="dc-lock">⌨ Keys never recorded</span>
    </span>
  ),
  people: () => (
    <span className="dc-center dc-people">
      {['A', 'B', 'C'].map((l, i) => <span key={l} className={`dc-avatar dc-pop${i ? (i === 1 ? ' is-late' : ' is-later') : ''}`}>{l}</span>)}
      <span className="dc-live">● live</span>
    </span>
  ),
  join: () => (
    <span className="dc-center dc-code">
      {['A', 'B', '7', 'K', '2'].map((c, i) => <span key={c} className="dc-box" style={{ '--i': i }}>{c}</span>)}
    </span>
  ),
  stats: () => (
    <span className="dc-center dc-bars">
      {[60, 85, 40, 70].map((h, i) => <span key={i} className="dc-bar" style={{ '--h': `${h}%`, '--i': i }} />)}
    </span>
  ),
  report: () => (
    <Page>
      <span className="dc-row dc-grade"><b>8.5</b><span>/ 10</span></span>
      <Line w={80} /><Line w={60} />
    </Page>
  ),
  calendar: () => (
    <span className="dc-center">
      <span className="dc-cal">{Array.from({ length: 14 }, (_, i) => <span key={i} className={i === 9 ? 'dc-due' : ''} />)}</span>
    </span>
  ),
  bell: () => (
    <span className="dc-center"><span className="dc-bell">🔔<span className="dc-count">3</span></span></span>
  ),
  settings: () => (
    <span className="dc-center dc-settings">
      <span className="dc-gear">⚙</span>
      <span className="dc-toggles"><span className="dc-toggle is-on" /><span className="dc-toggle dc-flip" /></span>
    </span>
  ),
  classes: () => (
    <span className="dc-center dc-stack">
      <span className="dc-card dc-pop">1IT</span>
      <span className="dc-card dc-pop is-late">Module</span>
      <span className="dc-card dc-pop is-later">Assignment</span>
    </span>
  ),
  inbox: () => (
    <span className="dc-center dc-inbox">
      <span className="dc-letter dc-in-r" />
      <span className="dc-letter dc-in-r is-late" />
      <span className="dc-tray" />
    </span>
  ),
  grade: () => (
    <span className="dc-center dc-bars dc-rubric">
      {['Time', 'Edits', 'Writing', 'Tasks'].map((t, i) => (
        <span key={t} className="dc-rub"><i>{t}</i><span className="dc-bar-h" style={{ '--h': `${[70, 55, 85, 60][i]}%`, '--i': i }} /></span>
      ))}
    </span>
  ),
  done: () => (
    <span className="dc-center dc-done">
      <span className="dc-tick">✓</span>
      {Array.from({ length: 10 }, (_, i) => <span key={i} className="dc-confetti" style={{ '--i': i }} />)}
    </span>
  ),
};

/** The clip names, for tests. */
export const CLIP_NAMES = Object.freeze(Object.keys(CLIPS));

export default function DemoClip({ name }) {
  const Clip = CLIPS[name];
  if (!Clip) return null;
  return (
    <span className={`dc dc-${name}`} aria-hidden="true">
      <Clip />
    </span>
  );
}
