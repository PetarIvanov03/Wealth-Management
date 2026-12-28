import { CircleAlert, CircleCheck, Info, X, type LucideIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

const AUTO_HIDE_MS = 4000;
/** As long as the closing animation in ui.css. */
const EXIT_MS = 500;

export interface ToastOptions {
  message: ReactNode;
  tone?: 'info' | 'success' | 'danger';
  action?: { label: string; onClick: () => void };
  /** 0 = stays until dismissed. Default 4 s. */
  durationMs?: number;
  /** Replaces a visible toast with the same id instead of stacking. */
  id?: string;
  /** Custom leading element (e.g. the auto-lock countdown ring). */
  leading?: ReactNode;
}

interface ToastItem extends ToastOptions {
  key: number;
  leaving: boolean;
}

interface ToastApi {
  show(options: ToastOptions): number;
  dismiss(keyOrId: number | string): void;
}

const ToastContext = createContext<ToastApi | null>(null);

const ICONS: Record<NonNullable<ToastOptions['tone']>, LucideIcon> = { info: Info, success: CircleCheck, danger: CircleAlert };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const timers = useRef(new Map<number, number>());

  const remove = useCallback((key: number) => {
    setItems((list) => list.map((t) => (t.key === key ? { ...t, leaving: true } : t)));
    window.setTimeout(() => setItems((list) => list.filter((t) => t.key !== key)), EXIT_MS);
    window.clearTimeout(timers.current.get(key));
    timers.current.delete(key);
  }, []);

  const dismiss = useCallback(
    (keyOrId: number | string) => {
      setItems((list) => {
        const found = list.find((t) => t.key === keyOrId || (t.id != null && t.id === keyOrId));
        if (found) queueMicrotask(() => remove(found.key));
        return list;
      });
    },
    [remove],
  );

  const show = useCallback(
    (options: ToastOptions) => {
      const key = next.current++;
      setItems((list) => [...list.filter((t) => options.id == null || t.id !== options.id), { ...options, key, leaving: false }]);
      const duration = options.durationMs ?? AUTO_HIDE_MS;
      if (duration > 0) timers.current.set(key, window.setTimeout(() => remove(key), duration));
      return key;
    },
    [remove],
  );

  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((t) => window.clearTimeout(t));
  }, []);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" role="region" aria-label="Notifications">
        {items.map((t) => {
          const Icon = ICONS[t.tone ?? 'info'];
          return (
            <div key={t.key} className={`toast toast--${t.tone ?? 'info'}${t.leaving ? ' toast--leaving' : ''}`} role="status">
              {t.leading ?? <Icon size={20} strokeWidth={1.9} aria-hidden="true" />}
              <div className="toast__message">{t.message}</div>
              {t.action && (
                <button
                  type="button"
                  className="toast__action"
                  onClick={() => {
                    t.action!.onClick();
                    remove(t.key);
                  }}
                >
                  {t.action.label}
                </button>
              )}
              <button type="button" className="toast__close" aria-label="Dismiss" onClick={() => remove(t.key)}>
                <X size={16} strokeWidth={1.9} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside a ToastProvider');
  return api;
}
