import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUSH_REASONS, pushUnavailableReason } from './pushSupport.js';

const browser = (permission = 'default') => ({ Notification: { permission }, PushManager: function PushManager() {}, navigator: { serviceWorker: {} } });

test('PEER-43: push is offered only with the flag, a key and a browser that can show it', () => {
  assert.equal(pushUnavailableReason({ flag: false, vapidKey: 'k', win: browser() }), 'off');
  assert.equal(pushUnavailableReason({ flag: true, vapidKey: '', win: browser() }), 'not-configured');
  assert.equal(pushUnavailableReason({ flag: true, vapidKey: 'k', win: { navigator: {} } }), 'unsupported');
  assert.equal(pushUnavailableReason({ flag: true, vapidKey: 'k', win: browser('denied') }), 'blocked');
  assert.equal(pushUnavailableReason({ flag: true, vapidKey: 'k', win: browser('granted') }), null);
  for (const reason of ['not-configured', 'unsupported', 'blocked']) assert.ok(PUSH_REASONS[reason]);
});

test('PEER-46: blocked notifications come with steps for the browser in use', async () => {
  const { unblockSteps, systemHint } = await import('./pushSupport.js');
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
  const cases = [
    [{ ua: chrome }, /left of the web address/],
    [{ ua: chrome, appWindow: true }, /three dots/], // an installed window has no address bar
    [{ ua: 'Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0' }, /crossed-out/],
    [{ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15' }, /Safari/],
    [{ ua: 'Mozilla/5.0 (Linux; Android 15) Chrome/140.0.0.0 Mobile Safari/537.36' }, /^Tap/],
    [{ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', appWindow: true }, /Settings app/],
    [{}, /web address/],
  ];
  for (const [where, first] of cases) {
    assert.equal(unblockSteps(where).length, 3);
    assert.match(unblockSteps(where)[0], first);
  }
  assert.match(systemHint(chrome), /In Windows/);
});
