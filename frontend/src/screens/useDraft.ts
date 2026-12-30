import { useEffect, useMemo, useRef } from 'react';
import { useToast } from '../ui/Toast';

export interface SheetState {
  open: boolean;
  /** Opened again after it was closed by mistake: what was typed is still there. */
  resumed?: boolean;
}

const TOAST_ID = 'draft';
const BACK_MS = 7000;

/**
 * A sheet closes easily: Back, a pull, a tap beside it. So nothing is asked, but for a few seconds what was typed can be
 * opened again. It stays in memory only, and a lock takes it away together with the sheet.
 */
export function useDraft(onClose: () => void, onReopen: () => void) {
  const toast = useToast();
  const typed = useRef(false);
  const latest = useRef({ onClose, onReopen });
  useEffect(() => {
    latest.current = { onClose, onReopen };
  });
  useEffect(() => () => toast.dismiss(TOAST_ID), [toast]);
  return useMemo(
    () => ({
      touch: () => {
        typed.current = true;
      },
      /** A fresh sheet, or one that is being saved (a second save would write it twice): nothing to come back to. */
      clean: () => {
        typed.current = false;
        toast.dismiss(TOAST_ID);
      },
      close: () => {
        latest.current.onClose();
        if (typed.current) toast.show({ id: TOAST_ID, message: 'Closed without saving', durationMs: BACK_MS, action: { label: 'Continue', onClick: () => latest.current.onReopen() } });
      },
    }),
    [toast],
  );
}
