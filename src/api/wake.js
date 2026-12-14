// PEER-43: the API runs on Render's free plan, which sleeps after 15 quiet minutes and takes
// about half a minute to start. Asking /api/health as soon as the site opens starts it while
// someone is still signing in, so their first real request doesn't wait. Once per page load;
// a failure is ignored (the app already copes with an unreachable API).
let woken = false;

export function wakeApi(healthCheck) {
  if (woken || typeof healthCheck !== 'function') return false;
  woken = true;
  Promise.resolve()
    .then(healthCheck)
    .catch(() => {});
  return true;
}

/** Tests only. */
export function resetWakeForTests() {
  woken = false;
}
