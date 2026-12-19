// PEER-57: whether to show the first-time tour, and marking it seen. Seen is kept on the profile
// (users/{uid}.toursSeen.<role>, markTourSeen) and in this browser, so a failed write does not
// bring it back on the next load here.
import { useCallback, useState } from 'react';
import { useFlag } from '../flags/FlagsProvider';
import { markTourSeen } from '../firebase/firestoreService';
import { shouldShowTour } from './tourSteps';

const key = (uid, role) => `peerlytics-tour-${uid}-${role}`;
const seenHere = (uid, role) => {
  try {
    return localStorage.getItem(key(uid, role)) === 'seen';
  } catch {
    return false;
  }
};

/** { show, done, again }: `again` shows it once more (Settings). */
export function useFirstTour(user, role) {
  const enabled = useFlag('tour_enabled') === true;
  const [seen, setSeen] = useState(() => Boolean(user?.uid && seenHere(user.uid, role)));
  const [forced, setForced] = useState(false);
  const profile = user ? { toursSeen: { ...(user.toursSeen || {}), ...(seen ? { [role]: true } : {}) } } : null;
  const show = Boolean(user?.uid) && (forced || shouldShowTour({ enabled, role, profile }));

  const done = useCallback(() => {
    setForced(false);
    setSeen(true);
    if (!user?.uid) return;
    try {
      localStorage.setItem(key(user.uid, role), 'seen');
    } catch {
      // private mode: the profile still remembers it
    }
    markTourSeen(user.uid, role).catch(() => {});
  }, [user?.uid, role]);

  const again = useCallback(() => setForced(true), []);
  return { show, done, again, enabled, forced };
}
