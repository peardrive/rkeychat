// STAGED COPY, to delete: PearKit develop (0ed7202, feat/chat-guides) useReducedMotion.ts, copied 2026-12-16 only because the
// app's PearKit (feat/chat-shell) is not on develop yet. Guy chose release first, swap after: when develop has both
// branches, point the app at it and delete this folder (AddMenu/USING.md, "Ways it has been got wrong" 4).
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Whether the device asks for reduced motion, kept current. Internal: pieces use it to skip their animations. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let on = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((v) => on && setReduced(!!v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => setReduced(!!v));
    return () => {
      on = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}
