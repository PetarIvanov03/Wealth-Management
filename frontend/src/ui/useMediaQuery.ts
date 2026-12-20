import { useCallback, useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/** Desktop layout (sidebar) from 1100 px, mobile below 768 px (ui-design.md §3.1). */
export const DESKTOP_QUERY = '(min-width: 1100px)';
export const MOBILE_QUERY = '(max-width: 767px)';
