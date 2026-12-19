// PEER-54: is email set up on the server? Sends one test email to the super admin who asks
// (POST /api/billing/test-email). Without SMTP_USER/SMTP_PASS invitations and reminders are not emailed.
import React, { useState } from 'react';
import { billingApi } from '../../api';
import { Banner, Button, Card } from '../ui';
import { isFreeMail } from './freeMail';

export const EMAIL_RESULT = {
  NOT_CONFIGURED: ['bad', 'Email is not set up', 'The server has no BREVO_API_KEY (or SMTP_USER and SMTP_PASS), so invitations, reminders and the weekly email are not sent. Add them on Render (Environment); see docs/firebase-setup.md.'],
  NO_ADDRESS: ['warn', 'Your account has no email address', 'Sign in with an email account to receive the test.'],
  SEND_FAILED: ['bad', 'The email could not be sent', 'With Brevo: check BREVO_API_KEY and that the sender (SMTP_FROM) is verified in Brevo. With SMTP: check SMTP_USER and SMTP_PASS (an app password for Gmail). A "Connection timeout" means the host blocks email ports: use BREVO_API_KEY.'],
};

export default function EmailCheck() {
  const [state, setState] = useState({ busy: false, result: null, error: '' });
  const send = async () => {
    setState({ busy: true, result: null, error: '' });
    try {
      setState({ busy: false, result: await billingApi.sendTestEmail(), error: '' });
    } catch (err) {
      setState({ busy: false, result: null, error: err?.message || 'The server did not answer.' });
    }
  };
  const r = state.result;
  const [tone, title, text] = r && !r.sent ? EMAIL_RESULT[r.reason] || EMAIL_RESULT.SEND_FAILED : [];
  return (
    <Card title="Email" actions={<Button size="sm" variant="secondary" onClick={send} disabled={state.busy}>{state.busy ? 'Sending…' : 'Send a test email'}</Button>}>
      {!r && !state.error && <p className="hint" style={{ margin: 0 }}>Check that invitations and deadline reminders can be emailed: a test email is sent to you.</p>}
      {r?.sent && (
        <Banner tone="ok" title="Email works">
          A test email was sent to {r.to}{r.from ? <> from {r.from}</> : null}. If it is not in the inbox, look in spam.
        </Banner>
      )}
      {r?.sent && isFreeMail(r.from) && (
        <Banner tone="warn" title="The email may show a brevosend.com sender">
          {r.from} is a free email address. Brevo can’t sign mail for it, so it shows one of its own brevosend.com addresses
          as the sender. To send as your own address, authenticate a domain you own in Brevo (Senders, Domains &amp; Dedicated IPs),
          then set SMTP_FROM to an address at that domain on Render.
        </Banner>
      )}
      {r && !r.sent && <Banner tone={tone} title={title}>{text}{r.detail ? ` (${r.detail})` : ''}</Banner>}
      {state.error && <Banner tone="bad" title="Could not check">{state.error}</Banner>}
    </Card>
  );
}
