// Public page at /about (PEER-38): what Peerlytics does, written only from what the app does today.
// Keep it in step with the app; features behind a flag say so.
import React from 'react';
import { Link } from 'react-router-dom';
import Logo from './Logo';
import AuthThemeToggle from './AuthThemeToggle';
import { useThemePreference } from '../hooks/useThemePreference';
import { authPageStyle, authCardStyle, authTitleStyle, authSubtitleStyle, authLinkStyle } from './authStyles';

export const ABOUT_SECTIONS = [
  {
    title: 'What it is',
    text: 'Peerlytics is a shared writing space for group assignments. Students write together in one workspace, and when the work is handed in, the lecturer gets a suggested grade for each student, based on what that student did. The lecturer always decides the final grade.',
  },
  {
    title: 'How it works',
    items: [
      ['Institutions', 'a college, university or school registers, buys a plan and invites its lecturers.'],
      ['Classes and modules', 'lecturers make classes such as 1IT or 4EE and add modules to them. Students join their class with a code or a link.'],
      ['Assignments', 'a lecturer sets an assignment with a deadline and a rubric. Students pick their own group with one code, or each gets their own workspace for individual work.'],
      ['Writing', 'each group writes in its own workspace with the Peerlytics editor. Where it is turned on, the group can write at the same time, and a document can be split into sections, each with its own owner.'],
      ['Handing in', 'the group hands in once, before the deadline. Work still open at the deadline is handed in automatically.'],
      ['Review', 'the lecturer sees a workspace only after it is handed in. They get a report, a suggested grade for each student, and can change any grade.'],
    ],
  },
  {
    title: 'Fair to each student',
    items: [
      ['Per student', 'time spent, number of edits and pasted text are counted for each person, so one student does not carry the group.'],
      ['Penalties', 'go only to the student who caused them, never to the whole group.'],
      ['AI detection', 'is a signal, not proof. It can take at most 4 points off a suggested grade out of 10, and the lecturer sees the details and decides.'],
      ['Pastes', 'are shown to the lecturer as they happened. Peerlytics does not claim to know where pasted text came from.'],
    ],
  },
  {
    title: 'Your privacy',
    text: 'Peerlytics never records your keystrokes or what you type letter by letter. It counts edits, measures time and keeps pastes and version history. The privacy notice says exactly what is kept and who can see it.',
    link: ['/privacy', 'Read the privacy notice'],
  },
  {
    title: 'For institutions',
    text: 'An institution admin invites lecturers, gives them seats, and sees its classes, usage and activity. Plans are paid through a bank or payment app, and a Peerlytics admin checks the journal number of each payment by hand.',
    link: ['/register-institution', 'Register your institution'],
  },
];

export default function AboutPage() {
  const { darkMode, toggleTheme } = useThemePreference();
  const text = authSubtitleStyle(darkMode);
  const heading = { ...authTitleStyle(darkMode), fontSize: 17, margin: '24px 0 8px' };
  return (
    <div style={{ ...authPageStyle(darkMode), alignItems: 'flex-start' }}>
      <AuthThemeToggle darkMode={darkMode} onToggle={toggleTheme} />
      <main style={{ ...authCardStyle(darkMode), maxWidth: 720, margin: '40px 0' }}>
        <Logo variant="banner" darkMode={darkMode} width={220} height={56} />
        <h1 style={{ ...authTitleStyle(darkMode), marginTop: 20 }}>About Peerlytics</h1>
        {ABOUT_SECTIONS.map((s) => (
          <section key={s.title}>
            <h2 style={heading}>{s.title}</h2>
            {s.text && <p style={{ ...text, lineHeight: 1.6 }}>{s.text}</p>}
            {s.items && (
              <ul style={{ ...text, lineHeight: 1.6, paddingLeft: 20, margin: 0 }}>
                {s.items.map(([k, v]) => (
                  <li key={k} style={{ marginBottom: 6 }}><strong style={{ color: authTitleStyle(darkMode).color }}>{k}:</strong> {v}</li>
                ))}
              </ul>
            )}
            {s.link && <p style={{ ...text, margin: '8px 0 0' }}><Link to={s.link[0]} style={authLinkStyle}>{s.link[1]}</Link></p>}
          </section>
        ))}
        <p style={{ ...text, marginTop: 28 }}>
          <Link to="/login" style={authLinkStyle}>Sign in</Link>
          {' · '}
          <Link to="/signup" style={authLinkStyle}>Create an account</Link>
        </p>
      </main>
    </div>
  );
}
