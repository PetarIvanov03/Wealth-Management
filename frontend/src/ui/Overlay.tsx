import { X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './components';
import { MOBILE_QUERY, useMediaQuery } from './useMediaQuery';
import { useReducedMotion } from './useReducedMotion';

/** As long as the closing animations in ui.css. */
const EXIT_MS = { sheet: 460, dialog: 380 };
const SWIPE_CLOSE_PX = 96;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Dialog on desktop and tablet (centered, 520 px), bottom sheet on mobile
 * (drag handle, swipe down to close). Esc closes, focus is trapped inside and
 * restored on close, the scrim closes on click.
 */
export function Overlay({
  open,
  onClose,
  title,
  children,
  footer,
  variant = 'auto',
  width = 500,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  variant?: 'auto' | 'dialog' | 'sheet';
  width?: number;
}) {
  const mobile = useMediaQuery(MOBILE_QUERY);
  const reduced = useReducedMotion();
  const kind = variant === 'auto' ? (mobile ? 'sheet' : 'dialog') : variant;
  const titleId = useId();

  // Keep mounted while the exit animation runs.
  // The panel renders in the same commit as `open` turns true, so focus can move into it.
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const t = window.setTimeout(() => setMounted(false), reduced ? 0 : EXIT_MS[kind]);
    return () => window.clearTimeout(t);
  }, [open, mounted, reduced, kind]);
  const closing = !open && mounted;

  // Swipe down on the sheet's handle to close.
  const [drag, setDrag] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setDrag(0);
    restoreRef.current = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>('[autofocus], ' + FOCUSABLE);
    (first ?? panel)?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      restoreRef.current?.focus?.({ preventScroll: true });
    };
  }, [open]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );

  const dragStart = useRef<number | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    dragStart.current = e.clientY;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragStart.current != null) setDrag(Math.max(0, e.clientY - dragStart.current));
  };
  const onPointerUp = () => {
    if (dragStart.current == null) return;
    dragStart.current = null;
    // Closing goes on from where the finger left the sheet.
    if (drag > SWIPE_CLOSE_PX) onClose();
    else setDrag(0);
  };

  if (!open && !mounted) return null;

  return createPortal(
    <div className={`overlay overlay--${kind}${closing ? ' overlay--closing' : ''}`} onKeyDown={onKeyDown}>
      <div className="overlay__scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className="overlay__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{
          ...(kind === 'dialog' ? { maxWidth: `${width}px` } : {}),
          ...(drag ? { transform: `translateY(${drag}px)`, ...(dragStart.current != null ? { transition: 'none' } : {}) } : {}),
        }}
      >
        {kind === 'sheet' && (
          <div
            className="overlay__handle"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            aria-hidden="true"
          >
            <span />
          </div>
        )}
        <header className="overlay__header">
          <h2 id={titleId} className="overlay__title">
            {title}
          </h2>
          <Button variant="ghost" iconOnly icon={X} aria-label="Close" onClick={onClose} />
        </header>
        <div className="overlay__body">{children}</div>
        {footer && <footer className="overlay__footer">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

/** Confirmation dialog that names the object ("Delete this buy of 3.2 WRLD on 2026-12-01?"). */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Overlay
      open={open}
      onClose={onCancel}
      title={title}
      variant="dialog"
      width={440}
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Overlay>
  );
}
