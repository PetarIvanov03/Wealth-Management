import { useEffect, useRef } from 'react';
import { useToast } from '../ui/Toast';

export const AUTO_LOCK_MS = 5 * 60_000;
export const WARN_BEFORE_MS = 30_000;
const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
const TOAST_ID = 'auto-lock';

/**
 * Locks after 5 minutes without a tap, key or scroll. A background tab counts as
 * inactive (the check uses wall-clock time, so throttled timers do not delay it).
 * 30 s before, a toast with a countdown ring warns; any interaction dismisses it.
 */
export function useAutoLock(enabled: boolean, onLock: () => void): void {
  const toast = useToast();
  const last = useRef(Date.now());
  const warned = useRef(false);
  const onLockRef = useRef(onLock);
  onLockRef.current = onLock;

  useEffect(() => {
    if (!enabled) return;
    last.current = Date.now();
    warned.current = false;
    const activity = () => {
      if (document.visibilityState !== 'visible') return;
      last.current = Date.now();
      if (warned.current) {
        warned.current = false;
        toast.dismiss(TOAST_ID);
      }
    };
    const check = () => {
      const idle = Date.now() - last.current;
      if (idle >= AUTO_LOCK_MS) {
        toast.dismiss(TOAST_ID);
        onLockRef.current();
        return;
      }
      if (idle >= AUTO_LOCK_MS - WARN_BEFORE_MS && !warned.current && document.visibilityState === 'visible') {
        warned.current = true;
        toast.show({
          id: TOAST_ID,
          durationMs: 0,
          leading: <CountdownRing seconds={Math.round((AUTO_LOCK_MS - idle) / 1000)} />,
          message: 'Locking soon. Unsaved changes will be lost.',
          action: { label: 'Stay unlocked', onClick: () => (last.current = Date.now(), (warned.current = false)) },
        });
      }
    };
    EVENTS.forEach((e) => window.addEventListener(e, activity, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 1000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, activity, { capture: true }));
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(timer);
      toast.dismiss(TOAST_ID);
    };
  }, [enabled, toast]);
}

/** Circular countdown that empties over `seconds` (CSS animation). */
export function CountdownRing({ seconds }: { seconds: number }) {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" className="countdown-ring" aria-label={`Locking in ${seconds} seconds`} role="img">
      <circle cx="14" cy="14" r="11" className="countdown-ring__track" />
      <circle cx="14" cy="14" r="11" className="countdown-ring__value" pathLength={1} style={{ animationDuration: `${seconds}s` }} />
    </svg>
  );
}
