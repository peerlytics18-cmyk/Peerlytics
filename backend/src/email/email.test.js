// PEER-66: the shared email layout and each email built on it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COLOURS, escapeHtml, renderEmail, safeUrl, siteLink, siteOf } from './layout.js';
import { deadlineReminder, firebasePasswordReset, firebaseVerifyEmail, invitation, registrationApproved, registrationRejected, testEmail, weeklyDigest } from './templates.js';

const SITE = 'https://peerlytics.example';

test('the site comes from APP_URL, else the first CORS_ORIGIN, and only if it is http(s)', () => {
  assert.equal(siteOf({ APP_URL: 'https://a.example/', CORS_ORIGIN: 'https://b.example' }), 'https://a.example');
  assert.equal(siteOf({ CORS_ORIGIN: 'https://b.example, http://localhost:3000' }), 'https://b.example');
  assert.equal(siteOf({ CORS_ORIGIN: 'javascript:alert(1)' }), '');
  assert.equal(siteOf({}), '');
  assert.equal(siteLink(SITE, '/signup'), `${SITE}/signup`);
  assert.equal(siteLink('', '/signup'), null);
});

test('links are http(s) only, and text is escaped', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:text/html,x'), null);
  assert.equal(safeUrl('https://x.example/a?b=1&c=2'), 'https://x.example/a?b=1&c=2');
  assert.equal(escapeHtml(`<b onclick="x">'&`), '&lt;b onclick=&quot;x&quot;&gt;&#39;&amp;');
});

test('nothing a person typed can add HTML to an email', () => {
  const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const mails = [
    invitation({ email: 'a@b.bt', collegeName: evil, inviterName: evil, site: SITE }),
    registrationRejected({ name: evil, reason: evil, site: SITE }),
    registrationApproved({ name: evil, site: SITE }),
    deadlineReminder({ name: evil, workspaceName: evil, groupId: 'g"><x', deadlineMs: Date.now() + 3600_000, site: SITE }),
    weeklyDigest({ name: evil, digest: { handedIn: 1, waitingGrade: 0, waitingRelease: 0, upcoming: [{ title: evil, course: evil, at: 0, groups: 1 }] }, when: () => 'x', site: SITE }),
  ];
  for (const { html } of mails) {
    assert.ok(!html.includes('<script>'), 'no script tag');
    assert.ok(!/<img src=x/i.test(html), 'no injected image');
    assert.ok(html.includes('&lt;script&gt;'));
  }
  // An id in a link is encoded, not able to close the attribute.
  assert.match(mails[3].html, /dashboard\?ws=g%22%3E%3Cx/);
});

test('every email has the logo, the brand colours, a footer and a plain-text part', () => {
  const { html, text } = renderEmail({ subject: 'S', heading: 'H', paragraphs: ['P'], site: SITE });
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<img src="https:\/\/peerlytics\.example\/email-logo\.png"[^>]*alt="Peerlytics"/);
  for (const colour of [COLOURS.heading, COLOURS.barFrom, COLOURS.barTo, COLOURS.page]) assert.ok(html.includes(colour), colour);
  assert.match(html, /max-width:600px/);
  assert.match(html, /@media only screen and \(max-width:620px\)/);
  assert.match(html, /Group writing with fair, transparent contribution tracking/);
  assert.equal(text, 'H\n\nP\n\n— Peerlytics');
  // Without a site address the name is written out instead of loading a picture.
  const plain = renderEmail({ subject: 'S', heading: 'H' }).html;
  assert.ok(!plain.includes('<img'));
  assert.match(plain, />Peer<\/span><span[^>]*>LYTICS</);
});

test('the test email says delivery works, from which sender, through which service', () => {
  const mail = testEmail({ to: 'admin@x.bt', service: 'brevo', sender: { name: 'Peerlytics', email: 'noreply@x.bt' }, sentAt: new Date('2026-12-20T04:00:00Z'), site: SITE });
  assert.equal(mail.subject, 'Peerlytics – Test Email');
  assert.match(mail.html, /Your Email Service Is Working!/);
  assert.match(mail.html, /Hello Administrator,/);
  assert.match(mail.html, /Email delivery confirmed/);
  assert.match(mail.html, /&#10003;/);
  assert.match(mail.text, /successfully connected to the Brevo email service/);
  assert.match(mail.text, /Sent from: Peerlytics <noreply@x\.bt>/);
  assert.match(mail.text, /Sent at: 20 Dec 2026, 10:00/); // Asia/Thimphu
});

test('the invitation has an Accept Invitation button to sign up, and says who invited whom', () => {
  const mail = invitation({ email: 'lec@cst.edu.bt', collegeName: 'CST', inviterName: 'Pema', role: 'student', site: SITE });
  assert.equal(mail.subject, "You're invited to Peerlytics by CST");
  assert.match(mail.html, /<a href="https:\/\/peerlytics\.example\/signup"[^>]*>Accept Invitation<\/a>/);
  assert.match(mail.text, /you will be a student at CST/);
  assert.match(mail.text, /Use this email: lec@cst\.edu\.bt/);
  assert.match(mail.text, /stays open until CST withdraws it/);
  // Without a site there is no button, but the words still say what to do.
  assert.ok(!invitation({ email: 'a@b.bt', collegeName: 'CST' }).html.includes('Accept Invitation</a>'));
});

test('registration emails say approved or why not, with the way forward', () => {
  const ok = registrationApproved({ name: 'CST', site: SITE });
  assert.equal(ok.subject, 'CST is registered on Peerlytics');
  assert.match(ok.text, /Registration approved/);
  assert.match(ok.html, /href="https:\/\/peerlytics\.example\/login"/);
  const no = registrationRejected({ name: 'CST', reason: 'Use the college domain', site: SITE });
  assert.equal(no.subject, 'Your Peerlytics registration of CST');
  assert.match(no.text, /Reason: Use the college domain/);
  assert.match(no.html, /href="https:\/\/peerlytics\.example\/register-institution"/);
});

test('the reminder shows the deadline in the deadline time zone and links to the workspace', () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  const mail = deadlineReminder({ name: 'Sonam', workspaceName: 'Group 3', groupId: 'g-3', deadlineMs: now + 3 * 3600_000, nowMs: now, site: SITE });
  assert.equal(mail.subject, 'Reminder: "Group 3" is due in ~3h');
  assert.match(mail.text, /Deadline: Sunday,? 20 December 2026 at 09:00\nabout 3 hours left · Asia\/Thimphu time/);
  assert.match(mail.html, /href="https:\/\/peerlytics\.example\/dashboard\?ws=g-3"/);
  assert.match(mail.text, /Hi Sonam,/);
});

test('the Firebase templates keep Firebase\'s own link and address placeholders', () => {
  const reset = firebasePasswordReset({ site: SITE });
  assert.match(reset.html, /<a href="%LINK%"[^>]*>Reset Password<\/a>/);
  assert.match(reset.html, /%EMAIL%/);
  assert.ok(reset.html.indexOf('Reset Password</a>') < reset.html.indexOf('Keep your account safe'), 'the button comes before the advice');
  assert.match(reset.text, /Didn’t ask for this\?/);
  const verify = firebaseVerifyEmail({ site: SITE });
  assert.match(verify.html, /<a href="%LINK%"[^>]*>Confirm Email<\/a>/);
  // Only that exact placeholder gets through; anything else still has to be http(s).
  assert.equal(renderEmail({ subject: 's', heading: 'h', button: { label: 'Go', url: '%LINK%x' } }).html.includes('>Go</a>'), false);
});
