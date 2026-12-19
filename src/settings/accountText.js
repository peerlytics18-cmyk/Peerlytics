// PEER-60: the file name for "Download my data", and the words for signing out everywhere (AccountTools.jsx).

/** peerlytics-my-data-2026-12-19.json, by the day it was made (UTC). */
export function dataFileName(at = Date.now()) {
  return `peerlytics-my-data-${new Date(at).toISOString().slice(0, 10)}.json`;
}

export const SIGN_OUT_EVERYWHERE_TEXT =
  'Every device and browser where you are signed in, this one too. The app’s server refuses them straight away; a tab left open elsewhere may still show your workspaces for up to an hour, until its sign-in runs out.';
