// PEER-66: the one layout every Peerlytics email uses, in the logo's greens. Tables and inline
// styles, so Gmail, Outlook and phone mail apps show it the same; one <style> block only adds the
// narrow-screen spacing (clients that drop it still get a readable email). Every value put in is
// escaped, and links must be http(s), so nothing a user typed can add HTML or a script.

export const COLOURS = Object.freeze({
  page: '#F3F8F5', // the logo's green, very light
  card: '#FFFFFF',
  line: '#DCEBE4',
  heading: '#0A5544', // brand 800
  brand: '#0F6E56', // brand 700: buttons and links (white text on it is 6:1)
  accent: '#1D9E75', // brand 500
  tint: '#E8F5F0', // brand 50
  text: '#1E293B',
  muted: '#64748B',
  barFrom: '#86C98A', // the logo's green field, top to bottom
  barTo: '#5FBF9E',
  warnBg: '#FFF8E6',
  warnLine: '#F5B83D',
  warnText: '#6B4200',
});

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Text safe inside HTML and attributes. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** The link if it is http(s), else null; a link never becomes javascript: or data:. */
export function safeUrl(value) {
  const text = String(value || '').trim();
  if (!/^https?:\/\//i.test(text)) return null;
  try {
    return new URL(text).toString();
  } catch {
    return null;
  }
}

/**
 * The website's address for links and the logo: APP_URL, else the first CORS_ORIGIN (the site the
 * API already allows). '' when neither is an http(s) address; the email then has no links to it.
 */
export function siteOf(env = process.env) {
  const first = String(env.APP_URL || env.CORS_ORIGIN || '').split(',')[0].trim().replace(/\/+$/, '');
  return safeUrl(first) ? first : '';
}

/** A link into the site, or null without one. */
export const siteLink = (site, path = '/') => (site ? safeUrl(`${site}${path.startsWith('/') ? path : `/${path}`}`) : null);

function logo(site) {
  const src = siteLink(site, '/email-logo.png');
  if (src) {
    return `<img src="${escapeHtml(src)}" width="186" height="61" alt="Peerlytics" style="display:block;border:0;outline:none;width:186px;max-width:100%;height:auto">`;
  }
  // No site to load the picture from: the name in the logo's two styles.
  return `<span style="font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:28px;color:${COLOURS.heading}">Peer</span>` +
    `<span style="font-family:${FONT};font-size:24px;font-weight:700;letter-spacing:2px;color:#111111">LYTICS</span>`;
}

const para = (html) => `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${COLOURS.text}">${html}</p>`;

function statusBox({ text, detail }) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-collapse:separate">
  <tr><td style="background:${COLOURS.tint};border-left:4px solid ${COLOURS.accent};border-radius:8px;padding:14px 16px;font-family:${FONT}">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td valign="top" style="padding-right:12px"><span style="display:inline-block;width:26px;height:26px;line-height:26px;border-radius:13px;background:${COLOURS.accent};color:#ffffff;font-size:15px;font-weight:700;text-align:center">&#10003;</span></td>
      <td valign="top"><strong style="display:block;font-size:15px;line-height:22px;color:${COLOURS.heading}">${escapeHtml(text)}</strong>${
        detail ? `<span style="display:block;font-size:13px;line-height:20px;color:${COLOURS.text}">${escapeHtml(detail)}</span>` : ''
      }</td>
    </tr></table>
  </td></tr>
</table>`;
}

function highlightBox({ label, value, detail }) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-collapse:separate">
  <tr><td style="background:${COLOURS.warnBg};border:1px solid ${COLOURS.warnLine};border-radius:8px;padding:14px 16px;font-family:${FONT}">
    <span style="display:block;font-size:12px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:${COLOURS.warnText}">${escapeHtml(label)}</span>
    <span style="display:block;font-size:20px;line-height:28px;font-weight:700;color:${COLOURS.text}">${escapeHtml(value)}</span>${
      detail ? `<span style="display:block;font-size:13px;line-height:20px;color:${COLOURS.warnText}">${escapeHtml(detail)}</span>` : ''
    }
  </td></tr>
</table>`;
}

function detailsTable(rows) {
  const cells = rows
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v], i) => `<tr>
      <td class="pl-k" style="padding:10px 12px;${i ? `border-top:1px solid ${COLOURS.line};` : ''}font-family:${FONT};font-size:13px;color:${COLOURS.muted};width:40%" valign="top">${escapeHtml(k)}</td>
      <td style="padding:10px 12px;${i ? `border-top:1px solid ${COLOURS.line};` : ''}font-family:${FONT};font-size:14px;font-weight:600;color:${COLOURS.text}" valign="top">${escapeHtml(v)}</td>
    </tr>`)
    .join('');
  return cells
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border:1px solid ${COLOURS.line};border-radius:8px;border-collapse:separate">${cells}</table>`
    : '';
}

function itemList({ title, items }) {
  if (!items?.length) return '';
  const rows = items
    .map((it) => `<tr><td style="padding:10px 0;border-top:1px solid ${COLOURS.line};font-family:${FONT}">
      <span style="display:block;font-size:14px;font-weight:600;color:${COLOURS.text}">${escapeHtml(it.title)}</span>${
        it.meta ? `<span style="display:block;font-size:13px;line-height:20px;color:${COLOURS.muted}">${escapeHtml(it.meta)}</span>` : ''
      }</td></tr>`)
    .join('');
  return `<h2 style="margin:4px 0 4px;font-family:${FONT};font-size:15px;color:${COLOURS.heading}">${escapeHtml(title)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">${rows}</table>`;
}

// Firebase fills in its own secure link where its templates say %LINK% (firebaseTemplates).
export const FIREBASE_LINK = '%LINK%';
const linkOf = (url) => (url === FIREBASE_LINK ? FIREBASE_LINK : safeUrl(url));

function button({ label, url }) {
  const href = linkOf(url);
  if (!href) return '';
  // A table cell with a background, so Outlook draws the button too.
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr>
  <td align="center" bgcolor="${COLOURS.brand}" style="border-radius:8px">
    <a href="${escapeHtml(href)}" target="_blank" rel="noopener" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px">${escapeHtml(label)}</a>
  </td></tr></table>
<p style="margin:0 0 20px;font-family:${FONT};font-size:12px;line-height:18px;color:${COLOURS.muted}">If the button doesn’t work, copy this link into your browser:<br><a href="${escapeHtml(href)}" style="color:${COLOURS.brand};word-break:break-all">${escapeHtml(href)}</a></p>`;
}

/**
 * One email: { subject, html, text }. Every part is optional except subject and heading.
 *  greeting, paragraphs[], status { text, detail }, highlight { label, value, detail },
 *  details [[label, value]], list { title, items [{ title, meta }] } (under the button with
 *  listAfterButton), button { label, url },
 *  after[] (paragraphs under the button), reason (why they got it), preheader (inbox preview).
 * Strings are plain text; they are escaped here.
 */
export function renderEmail({ subject, preheader = '', heading, greeting, paragraphs = [], status, highlight, details, list, listAfterButton = false, button: action, after = [], reason, site = '' }) {
  const url = action ? linkOf(action.url) : null;
  const body = [
    greeting ? para(escapeHtml(greeting)) : '',
    status ? statusBox(status) : '',
    ...paragraphs.map((p) => para(escapeHtml(p))),
    highlight ? highlightBox(highlight) : '',
    details?.length ? detailsTable(details) : '',
    list && !listAfterButton ? itemList(list) : '',
    url ? button({ label: action.label, url }) : '',
    list && listAfterButton ? itemList(list) : '',
    ...after.map((p) => para(escapeHtml(p))),
  ].join('\n');
  const home = siteLink(site, '/');
  const year = new Date().getUTCFullYear();

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
<style>
  @media only screen and (max-width:620px) {
    .pl-card { padding:16px 20px 24px !important; }
    .pl-head { padding:20px 20px 4px !important; }
    .pl-wrap { padding:12px !important; }
    .pl-k { width:auto !important; }
    h1 { font-size:22px !important; line-height:30px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${COLOURS.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(preheader || heading)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOURS.page}">
<tr><td class="pl-wrap" align="center" style="padding:32px 16px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
    <tr><td style="height:6px;line-height:6px;font-size:0;background:${COLOURS.barTo};background-image:linear-gradient(90deg,${COLOURS.barFrom},${COLOURS.barTo});border-radius:12px 12px 0 0">&nbsp;</td></tr>
    <tr><td class="pl-head" style="background:${COLOURS.card};padding:24px 32px 8px;border-left:1px solid ${COLOURS.line};border-right:1px solid ${COLOURS.line}">${logo(site)}</td></tr>
    <tr><td class="pl-card" style="background:${COLOURS.card};padding:16px 32px 28px;border-left:1px solid ${COLOURS.line};border-right:1px solid ${COLOURS.line};border-bottom:1px solid ${COLOURS.line};border-radius:0 0 12px 12px">
      <h1 style="margin:0 0 20px;font-family:${FONT};font-size:24px;line-height:32px;font-weight:700;color:${COLOURS.heading}">${escapeHtml(heading)}</h1>
      ${body}
    </td></tr>
    <tr><td style="padding:20px 8px 0;font-family:${FONT};font-size:12px;line-height:18px;color:${COLOURS.muted};text-align:center">
      ${reason ? `<p style="margin:0 0 8px">${escapeHtml(reason)}</p>` : ''}
      <p style="margin:0 0 8px"><strong style="color:${COLOURS.heading}">Peerlytics</strong> · Group writing with fair, transparent contribution tracking</p>
      <p style="margin:0">${home ? `<a href="${escapeHtml(home)}" style="color:${COLOURS.brand}">${escapeHtml(home.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a> · ` : ''}© ${year} Peerlytics</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;

  // The plain-text part: the same blocks, a blank line between them.
  const rows = (details || []).filter(([, v]) => v !== undefined && v !== null && v !== '');
  const text = [
    heading,
    greeting,
    status ? `✓ ${status.text}${status.detail ? ` - ${status.detail}` : ''}` : null,
    ...paragraphs,
    highlight ? `${highlight.label}: ${highlight.value}${highlight.detail ? `\n${highlight.detail}` : ''}` : null,
    rows.length ? rows.map(([k, v]) => `${k}: ${v}`).join('\n') : null,
    list?.items?.length ? `${list.title}:\n${list.items.map((it) => `- ${it.title}${it.meta ? ` (${it.meta})` : ''}`).join('\n')}` : null,
    url ? `${action.label}: ${url}` : null,
    ...after,
    reason || null,
    '— Peerlytics',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { subject, html, text };
}
