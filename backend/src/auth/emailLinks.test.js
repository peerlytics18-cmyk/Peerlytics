// PEER-67: our own password-reset and verify-your-email messages. Firebase (link making) and the
// mailer are stubbed; nothing is sent.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import express from 'express';
import { allowedOrigins, counter, createEmailLinkRouter, ownContinueUrl } from './emailLinks.js';

const SITE = 'https://peerlytics.example';
const ENV = { APP_URL: SITE, CORS_ORIGIN: `${SITE},http://localhost:3000` };

function authError(code) {
  return Object.assign(new Error(code), { code });
}

let state;
let server;
let baseUrl;

function fresh({ mailer = 'ok', users = ['known@example.com'], refuseContinue = false } = {}) {
  const sent = [];
  const made = [];
  const make = (kind) => async (email, settings) => {
    if (refuseContinue && settings) throw authError('auth/unauthorized-continue-uri');
    if (!users.includes(email)) throw authError('auth/email-not-found');
    made.push({ kind, email, settings });
    return `https://peerlytics-4367c.firebaseapp.com/__/auth/action?mode=${kind}&oobCode=CODE&apiKey=k`;
  };
  const auth = {
    async verifyIdToken(token) {
      const users = {
        newTok: { uid: 'u1', email: 'new@example.com', email_verified: false },
        doneTok: { uid: 'u2', email: 'done@example.com', email_verified: true },
      };
      if (!users[token]) throw authError('auth/argument-error');
      return users[token];
    },
    generatePasswordResetLink: make('resetPassword'),
    generateEmailVerificationLink: make('verifyEmail'),
  };
  const mail = mailer === null ? null : {
    kind: 'brevo',
    async send(to, subject, text, html) {
      if (mailer === 'fail') throw new Error('Brevo said no');
      sent.push({ to, subject, text, html });
    },
  };
  let clock = 0;
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/api', createEmailLinkRouter({ getClients: () => ({ auth }), mailer: mail, env: ENV, now: () => clock, log: { warn() {} } }));
  return { app, sent, made, tick: (ms) => { clock += ms; } };
}

async function start(options) {
  if (server) await new Promise((resolve) => server.close(resolve));
  state = fresh(options);
  await new Promise((resolve) => { server = state.app.listen(0, resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
}

async function call(path, body, { token, ip } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (ip) headers['X-Forwarded-For'] = ip;
  const res = await fetch(`${baseUrl}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json(), retryAfter: res.headers.get('retry-after') };
}

before(() => start());
after(() => new Promise((resolve) => server.close(resolve)));

describe('POST /api/auth/password-reset', () => {
  beforeEach(() => start());

  test('sends our branded email with Firebase\'s link, back to our own site', async () => {
    const r = await call('/api/auth/password-reset', { email: ' Known@Example.com ', continueUrl: `${SITE}/login` });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { handled: true });
    assert.deepEqual(state.made, [{ kind: 'resetPassword', email: 'known@example.com', settings: { url: `${SITE}/login` } }]);
    assert.equal(state.sent.length, 1);
    const [mail] = state.sent;
    assert.equal(mail.to, 'known@example.com');
    assert.equal(mail.subject, 'Reset your Peerlytics password');
    assert.match(mail.html, /mode=resetPassword&amp;oobCode=CODE/);
    assert.match(mail.html, /Reset Password/);
    assert.match(mail.html, /email-logo\.png/);
    assert.match(mail.text, /mode=resetPassword&oobCode=CODE/);
    assert.doesNotMatch(mail.html, /%LINK%|%EMAIL%/);
  });

  test('an unknown address gets the same answer and no email', async () => {
    const r = await call('/api/auth/password-reset', { email: 'nobody@example.com' });
    assert.deepEqual(r.body, { handled: true });
    assert.equal(state.sent.length, 0);
  });

  test('a continue address on another site is dropped, not put in the email', async () => {
    await call('/api/auth/password-reset', { email: 'known@example.com', continueUrl: 'https://evil.example/login' });
    assert.equal(state.made[0].settings, undefined);
  });

  test('Firebase refusing the continue address: the link is made without one', async () => {
    await start({ refuseContinue: true });
    const r = await call('/api/auth/password-reset', { email: 'known@example.com', continueUrl: `${SITE}/login` });
    assert.deepEqual(r.body, { handled: true });
    assert.equal(state.made[0].settings, undefined);
    assert.equal(state.sent.length, 1);
  });

  test('no mailer, or the mailer failing, hands it back to Firebase', async () => {
    await start({ mailer: null });
    assert.deepEqual((await call('/api/auth/password-reset', { email: 'known@example.com' })).body, { handled: false });
    await start({ mailer: 'fail' });
    assert.deepEqual((await call('/api/auth/password-reset', { email: 'known@example.com' })).body, { handled: false });
  });

  test('a bad body is refused', async () => {
    assert.equal((await call('/api/auth/password-reset', { email: 'not-an-email' })).status, 400);
    assert.equal((await call('/api/auth/password-reset', { email: 'known@example.com', role: 'x' })).status, 400);
  });

  test('three emails an hour per address; more say "sent" but send nothing', async () => {
    for (let i = 0; i < 5; i += 1) {
      const r = await call('/api/auth/password-reset', { email: 'known@example.com' }, { ip: `10.0.0.${i}` });
      assert.deepEqual(r.body, { handled: true });
    }
    assert.equal(state.sent.length, 3);
    state.tick(60 * 60_000);
    await call('/api/auth/password-reset', { email: 'known@example.com' }, { ip: '10.0.1.1' });
    assert.equal(state.sent.length, 4);
  });

  test('ten tries per IP in 15 minutes, then 429 with Retry-After', async () => {
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await call('/api/auth/password-reset', { email: `a${i}@example.com` }, { ip: '10.9.9.9' })).status, 200);
    }
    const r = await call('/api/auth/password-reset', { email: 'b@example.com' }, { ip: '10.9.9.9' });
    assert.equal(r.status, 429);
    assert.equal(r.body.error?.code ?? r.body.code, 'TOO_MANY_TRIES');
    assert.ok(Number(r.retryAfter) > 0);
  });
});

describe('POST /api/auth/send-verification', () => {
  beforeEach(() => start({ users: ['new@example.com'] }));

  test('needs a sign-in', async () => {
    assert.equal((await call('/api/auth/send-verification', {})).status, 401);
  });

  test('sends the branded confirm email to the signed-in address only', async () => {
    const r = await call('/api/auth/send-verification', { continueUrl: `${SITE}/dashboard` }, { token: 'newTok' });
    assert.deepEqual(r.body, { handled: true });
    assert.deepEqual(state.made, [{ kind: 'verifyEmail', email: 'new@example.com', settings: { url: `${SITE}/dashboard` } }]);
    assert.equal(state.sent[0].to, 'new@example.com');
    assert.equal(state.sent[0].subject, 'Confirm your email for Peerlytics');
    assert.match(state.sent[0].html, /Confirm Email/);
  });

  test('an address already confirmed gets nothing', async () => {
    const r = await call('/api/auth/send-verification', {}, { token: 'doneTok' });
    assert.deepEqual(r.body, { handled: true, alreadyVerified: true });
    assert.equal(state.sent.length, 0);
  });

  test('the body takes nothing but continueUrl', async () => {
    assert.equal((await call('/api/auth/send-verification', { email: 'other@example.com' }, { token: 'newTok' })).status, 400);
  });

  test('five per 15 minutes per account', async () => {
    for (let i = 0; i < 5; i += 1) assert.equal((await call('/api/auth/send-verification', {}, { token: 'newTok' })).status, 200);
    assert.equal((await call('/api/auth/send-verification', {}, { token: 'newTok' })).status, 429);
  });

  test('mailer failing hands it back to Firebase', async () => {
    await start({ users: ['new@example.com'], mailer: 'fail' });
    assert.deepEqual((await call('/api/auth/send-verification', {}, { token: 'newTok' })).body, { handled: false });
  });
});

test('allowed sites come from APP_URL and CORS_ORIGIN; others are dropped', () => {
  assert.deepEqual(allowedOrigins(ENV), [SITE, SITE, 'http://localhost:3000']);
  assert.equal(ownContinueUrl(`${SITE}/login`, ENV), `${SITE}/login`);
  assert.equal(ownContinueUrl('https://peerlytics.example.evil.com/login', ENV), undefined);
  assert.equal(ownContinueUrl('javascript:alert(1)', ENV), undefined);
  assert.equal(ownContinueUrl(undefined, ENV), undefined);
});

test('counter resets after its window', () => {
  let t = 0;
  const c = counter({ max: 1, windowMs: 1000, now: () => t });
  assert.equal(c('a'), 0);
  assert.equal(c('a'), 1);
  t = 1000;
  assert.equal(c('a'), 0);
});
