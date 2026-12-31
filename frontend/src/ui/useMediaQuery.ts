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

// The widths of ui-design.md §3. The same numbers stand in the stylesheets.
export const MOBILE_QUERY = '(max-width: 767px)';
/** Tablet: the tabs stand in the top bar, two columns, tables. */
export const WIDE_QUERY = '(min-width: 768px)';
/** Computer: the side menu. */
export const DESKTOP_QUERY = '(min-width: 1024px)';
/** Room for an open asset beside the list. */
export const SPLIT_QUERY = '(min-width: 1280px)';

/** May a field take the focus by itself? Not where that opens a keyboard over the screen. */
export const focusesFields = () => window.matchMedia('(min-width: 768px) and (pointer: fine)').matches;
