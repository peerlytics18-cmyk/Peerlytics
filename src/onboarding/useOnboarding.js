// PEER-64: what a new student or lecturer has done of the first-time demo. Kept on their own
// profile (users/{uid}.onboarding, markOnboarding) and in this browser, so a failed write does not
// bring the list or the tips back here.
import { useCallback, useMemo, useState } from 'react';
import { useFlag } from '../flags/FlagsProvider';
import { markOnboarding } from '../firebase/firestoreService';
import { cleanOnboarding, hasOnboarding, isNewAccount } from './onboarding';

const key = (uid) => `peerlytics-onboarding-${uid}`;
function readHere(uid) {
  try {
    return cleanOnboarding(JSON.parse(localStorage.getItem(key(uid)) || 'null'));
  } catch {
    return cleanOnboarding(null);
  }
}

/** { enabled, isNew, checklistDone, editorTipsSeen, steps, markSteps, dismissChecklist, seeTips } */
export function useOnboarding(user, role) {
  const enabled = hasOnboarding({ enabled: useFlag('tour_enabled'), role });
  const uid = user?.uid;
  const [local, setLocal] = useState(() => (uid ? readHere(uid) : cleanOnboarding(null)));
  const saved = cleanOnboarding(user?.onboarding);
  const state = useMemo(() => ({
    checklistDone: saved.checklistDone || local.checklistDone,
    editorTipsSeen: saved.editorTipsSeen || local.editorTipsSeen,
    welcomeSeen: saved.welcomeSeen || local.welcomeSeen,
    markingSeen: saved.markingSeen || local.markingSeen,
    steps: [...new Set([...saved.steps, ...local.steps])],
  }), [saved.checklistDone, local.checklistDone, saved.editorTipsSeen, local.editorTipsSeen, saved.welcomeSeen, local.welcomeSeen, saved.markingSeen, local.markingSeen, saved.steps.join(), local.steps.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback((patch) => {
    if (!uid) return;
    setLocal((old) => {
      const next = cleanOnboarding({ ...old, ...patch });
      try {
        localStorage.setItem(key(uid), JSON.stringify(next));
      } catch {
        // private mode: the profile still remembers it
      }
      return next;
    });
    markOnboarding(uid, patch).catch(() => {});
  }, [uid]);

  const markSteps = useCallback((ids) => {
    const steps = [...new Set([...state.steps, ...ids])];
    if (steps.length !== state.steps.length) save({ steps });
  }, [state.steps, save]);

  return {
    enabled,
    isNew: Boolean(uid) && isNewAccount(user?.createdAtMs),
    ...state,
    markSteps,
    dismissChecklist: useCallback(() => save({ checklistDone: true }), [save]),
    seeTips: useCallback(() => save({ editorTipsSeen: true }), [save]),
    seeWelcome: useCallback(() => save({ welcomeSeen: true }), [save]), // PEER-71
    seeMarking: useCallback(() => save({ markingSeen: true }), [save]),
  };
}
