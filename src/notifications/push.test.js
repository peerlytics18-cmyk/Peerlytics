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
