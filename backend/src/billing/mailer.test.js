// PEER-63: Brevo's HTTPS API when BREVO_API_KEY is set, SMTP otherwise; a stub replaces Brevo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMailer, parseSender } from './mailer.js';

test('a sender is read from "Name <address>" or a bare address', () => {
  assert.deepEqual(parseSender('Peerlytics <admin@gmail.com>'), { name: 'Peerlytics', email: 'admin@gmail.com' });
  assert.deepEqual(parseSender('admin@gmail.com'), { name: 'Peerlytics', email: 'admin@gmail.com' });
  assert.equal(parseSender('not an address'), null);
  assert.equal(parseSender(''), null);
});

test('nothing set: no mailer; SMTP set: SMTP', () => {
  assert.equal(createMailer({}), null);
  assert.equal(createMailer({ SMTP_USER: 'a@gmail.com', SMTP_PASS: 'abcd efgh' }).kind, 'smtp');
});

test('with BREVO_API_KEY the email goes to Brevo over HTTPS, from SMTP_FROM', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push([url, init]); return { ok: true, json: async () => ({}) }; };
  const mailer = createMailer({ BREVO_API_KEY: 'key-1', SMTP_FROM: 'Peerlytics <admin@gmail.com>', SMTP_USER: 'admin@gmail.com' }, { fetchImpl });
  assert.equal(mailer.kind, 'brevo');
  await mailer.send('lec@x.bt', 'Hello', 'Plain words', '<p>Words</p>');
  const [url, init] = calls[0];
  assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(init.headers['api-key'], 'key-1');
  assert.deepEqual(JSON.parse(init.body), {
    sender: { name: 'Peerlytics', email: 'admin@gmail.com' },
    to: [{ email: 'lec@x.bt' }],
    subject: 'Hello',
    textContent: 'Plain words',
    htmlContent: '<p>Words</p>',
  });
});

test('Brevo refusing says why, without the key; no sender means no mailer', async () => {
  const fetchImpl = async () => ({ ok: false, status: 400, json: async () => ({ code: 'invalid_parameter', message: 'sender is not valid' }) });
  const mailer = createMailer({ BREVO_API_KEY: 'secret-key', BREVO_SENDER: 'admin@gmail.com' }, { fetchImpl });
  await assert.rejects(mailer.send('a@b.c', 's', 't'), (err) => /Brevo refused it \(400: sender is not valid\)/.test(err.message) && !err.message.includes('secret-key'));
  assert.equal(createMailer({ BREVO_API_KEY: 'k' }), null);
});

test('PEER-66: EMAIL_FROM_NAME names the sender; the address in SMTP_FROM goes in the Brevo request', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push(JSON.parse(init.body)); return { ok: true, json: async () => ({}) }; };
  const env = { BREVO_API_KEY: 'key-1', SMTP_FROM: 'Old Name <noreply@peerlytics.example>', EMAIL_FROM_NAME: 'Peerlytics' };
  const mailer = createMailer(env, { fetchImpl });
  assert.deepEqual(mailer.sender, { name: 'Peerlytics', email: 'noreply@peerlytics.example' });
  await mailer.send('a@b.bt', 'S', 'T', '<p>H</p>');
  assert.deepEqual(calls[0].sender, { name: 'Peerlytics', email: 'noreply@peerlytics.example' });
  // Without EMAIL_FROM_NAME the name in SMTP_FROM stays; a name can't break the header.
  assert.equal(createMailer({ ...env, EMAIL_FROM_NAME: '' }, { fetchImpl }).sender.name, 'Old Name');
  assert.equal(createMailer({ ...env, EMAIL_FROM_NAME: 'Peer<lytics>\r\nBcc: x' }, { fetchImpl }).sender.name, 'PeerlyticsBcc: x');
  // The mailer never carries the key where a caller could show it.
  assert.ok(!JSON.stringify(mailer).includes('key-1'));
  assert.deepEqual(createMailer({ SMTP_USER: 'a@gmail.com', SMTP_PASS: 'p', EMAIL_FROM_NAME: 'Peerlytics' }).sender, { name: 'Peerlytics', email: 'a@gmail.com' });
});
