import { X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './components';
import { goesOn, listenDrag, rubber } from './drag';
import { useBackCloses } from './useBackCloses';
import { focusesFields, MOBILE_QUERY, useMediaQuery } from './useMediaQuery';
import { useReducedMotion } from './useReducedMotion';

/** As long as the closing animations in ui.css. */
const EXIT_MS = { sheet: 460, dialog: 380 };

const FIELD = 'input:not([disabled], [type=date], [type=checkbox], [type=file]), textarea:not([disabled])';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Dialog on desktop and tablet (centered, 520 px), bottom sheet on mobile
 * (pull it down to close). Esc and Back close it, focus is trapped inside and
 * restored on close, the scrim closes on click. With a mouse the first field is
 * ready to type; on a phone nothing is chosen, so the keyboard stays closed.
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
  useBackCloses(open, onClose);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const first = focusesFields() ? (panel?.querySelector<HTMLElement>(FIELD) ?? panel?.querySelector<HTMLElement>(FOCUSABLE)) : null;
    (first ?? panel)?.focus({ preventScroll: true });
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
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );

  // The sheet follows the finger: by the bar and the title always, by its contents when they are scrolled to the top.
  const scrimRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = panelRef.current;
    const scrim = scrimRef.current;
    if (!open || kind !== 'sheet' || !panel || !scrim) return;
    const put = (y: number, ms: number) => {
      const t = ms ? `${ms}ms var(--ease-soft)` : '0s';
      panel.style.transition = `transform ${t}`;
      scrim.style.transition = `opacity ${t}`;
      panel.style.transform = y ? `translateY(${y}px)` : '';
      scrim.style.opacity = y > 0 ? String(1 - (y / panel.offsetHeight) * 0.9) : '';
    };
    put(0, 0);
    panel.style.animationDuration = '';
    const bar = (t: Element) => !!t.closest('.overlay__handle, .overlay__header');
    const off = listenDrag(
      panel,
      {
        claim: (dx, dy, target) => {
          if (Math.abs(dy) <= Math.abs(dx)) return false;
          if (bar(target)) return true;
          if (dy < 0 || target.closest('input[type=range]')) return false;
          for (let e: Element | null = target; e && e !== panel; e = e.parentElement) if (e.scrollTop > 0) return false;
          return true;
        },
        move: (_, dy) => put(dy > 0 ? dy : rubber(dy, 28), 0),
        end: (_, dy, __, vy, cancelled) => {
          if (!cancelled && goesOn(dy, vy, panel.offsetHeight, 0.3)) {
            // Closing goes on from where the finger left the sheet.
            panel.style.animationDuration = `${Math.round(EXIT_MS.sheet * Math.max(0.5, 1 - dy / panel.offsetHeight))}ms`;
            onCloseRef.current();
          } else {
            put(0, reduced ? 0 : 320);
          }
        },
      },
      bar,
    );
    return off;
  }, [open, kind, reduced]);

  // What is inside often goes away together with `open`; it stays in sight until the panel has left.
  const shown = useRef({ title, children, footer });
  if (open) shown.current = { title, children, footer };

  if (!open && !mounted) return null;

  return createPortal(
    <div className={`overlay overlay--${kind}${closing ? ' overlay--closing' : ''}`} onKeyDown={onKeyDown}>
      <div ref={scrimRef} className="overlay__scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className="overlay__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={kind === 'dialog' ? { maxWidth: `${width}px` } : undefined}
      >
        {kind === 'sheet' && (
          <div className="overlay__handle" aria-hidden="true">
            <span />
          </div>
        )}
        <div className="overlay__header">
          <h2 id={titleId} className="overlay__title">
            {shown.current.title}
          </h2>
          <Button variant="ghost" iconOnly icon={X} aria-label="Close" onClick={onClose} />
        </div>
        <div className="overlay__body">{shown.current.children}</div>
        {shown.current.footer && <footer className="overlay__footer">{shown.current.footer}</footer>}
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
