// Public page at /privacy. Keep it in step with docs/privacy-notice.md.
import React from 'react';
import { Link } from 'react-router-dom';
import Logo from './Logo';
import AuthThemeToggle from './AuthThemeToggle';
import { useThemePreference } from '../hooks/useThemePreference';
import { authPageStyle, authCardStyle, authTitleStyle, authSubtitleStyle, authLinkStyle } from './authStyles';

const SECTIONS = [
  {
    title: 'What we record',
    items: [
      ['Your account', 'name, email address, role (student or lecturer), the class or classes you joined and, for lecturers, the college that invited you. If you register an institution: its name, size and your position there.'],
      ['Pilot tests', 'if your institution is trying Peerlytics in a free pilot test, its admin can add you by email address. When the pilot is removed, the work in it is deleted, and so are accounts made for it. Keep your own copy of anything you need.'],
      ['Time', 'how long you spend working in a workspace document.'],
      ['Edits', 'how many edits you make, and the saved versions of the document (version history).'],
      ['Saved versions of a section', 'copies of the text with who saved it and when, made while you write or when you save one with a name, so your group can compare and go back.'],
      ['Comments', 'what you write to your group in the margin, with your name and the time.'],
      ['Pastes', 'when you paste text into a document: when it happened, how long it was, where it went and the pasted text itself (up to 20,000 characters), so the lecturer can see what was pasted.'],
      ['Presence', 'which document you have open and when you were last seen, so your group can see who is online.'],
      ['Submissions', 'the submitted document, its analysis report and the suggested grade.'],
    ],
  },
  {
    title: 'What we never record',
    items: [
      ['Your keystrokes', 'we never log which keys you press or what you type letter by letter. We only count edits and measure time.'],
      ['Anything outside Peerlytics', 'such as other tabs, apps or your clipboard when you are not pasting into a Peerlytics document.'],
    ],
  },
  {
    title: 'How the analysis works',
    text: 'When a group submits, the document text is sent to two outside companies: Pangram, which estimates how likely it is that AI wrote it, and OpenAI, which reviews the writing quality. Grammar is checked by LanguageTool on our own server. We send only the text, not your name, email or account, but any name written in the document is part of the text. If the college turns these services off, Hugging Face and Virtual Writing Tutor are used instead. AI detection is a signal, not proof. The lecturer always sees the details and makes the final grade. Penalties apply only to the student who caused them, never to the whole group.',
  },
  {
    title: 'Who can see it',
    items: [
      ['You', 'see your own data.'],
      ['Your classmates', 'see your name and which group you are in. Lecturers of your class also see your email address.'],
      ['Your group', 'sees the shared documents, version history, comments and who is online. Lecturers never see your group\u2019s comments.'],
      ['Lecturers', 'see a workspace only after it is submitted to them.'],
      ['College administrators', 'manage seats and licences; they do not read your documents.'],
      ['Your profile', 'with your name and email can be opened only by you and the Peerlytics super administrators. To add you to a workspace, someone types your email and our server finds your account; they learn only your name.'],
      ['Feedback', 'you send with "Send feedback" is kept with your name, email, role, institution and the page you were on, so the Peerlytics team can answer. Only super administrators read it, and it is deleted with your account.'],
      ['Backups', 'An encrypted copy of the data is made every night and kept for 7 days, so it can be put back after a mistake. Only the Peerlytics owner holds the key that opens it. Backups don\u2019t include passwords.'],
    ],
  },
  {
    title: 'Your choices',
    text: 'You can change your name and password in the app under your profile. To have your account removed, ask your college administrator.',
  },
];

export default function PrivacyNotice() {
  const { darkMode, toggleTheme } = useThemePreference();
  const text = authSubtitleStyle(darkMode);
  const heading = { ...authTitleStyle(darkMode), fontSize: 17, margin: '24px 0 8px' };
  return (
    <div style={{ ...authPageStyle(darkMode), alignItems: 'flex-start' }}>
      <AuthThemeToggle darkMode={darkMode} onToggle={toggleTheme} />
      <main style={{ ...authCardStyle(darkMode), maxWidth: 720, margin: '40px 0' }}>
        <Logo variant="banner" darkMode={darkMode} width={220} height={56} />
        <h1 style={{ ...authTitleStyle(darkMode), marginTop: 20 }}>Privacy notice</h1>
        <p style={{ ...text, lineHeight: 1.6 }}>
          Peerlytics is a shared writing space for group assignments. To suggest a fair grade for each member of a
          group, it records some facts about how each person works. This page says what it records, what it never
          records, and who can see it.
        </p>
        {SECTIONS.map((s) => (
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
          </section>
        ))}
        <p style={{ ...text, marginTop: 28 }}>
          <Link to="/signup" style={authLinkStyle}>Back to sign up</Link>
        </p>
      </main>
    </div>
  );
}
