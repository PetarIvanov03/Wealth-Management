import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { formatMoney, formatMoneyParts, maskedMoney, type SignOptions } from './format';
import { numberDuration, tweenAt } from './motion';
import { usePreferences } from './preferences';
import { useReducedMotion } from './useReducedMotion';

// ui-design.md §5.2. The value itself is tweened (0 → 5 shows 0, 1, 2, 3, 4, 5),
// formatted on every frame with the normal formatter.

/** Numbers that mount within this window after the session starts count up from 0. */
const COUNT_UP_WINDOW_MS = 1500;
const FLASH_MS = 600;

interface CountUpSession {
  /** performance.now() when the data became visible (unlock, or the demo loaded). */
  startedAt: number;
}

const CountUpContext = createContext<CountUpSession | null>(null);

/**
 * Marks the start of a session (unlock / demo load). Numbers that appear right
 * after it count up from 0 once; later navigation shows values directly.
 * Remount (change `sessionKey`) on every unlock.
 */
export function CountUpProvider({ children }: { children: ReactNode }) {
  const [session] = useState<CountUpSession>(() => ({ startedAt: performance.now() }));
  return <CountUpContext.Provider value={session}>{children}</CountUpContext.Provider>;
}

export interface AnimatedNumberProps {
  value: number;
  /** Formats any intermediate value. */
  format: (n: number) => string;
  /** Optional custom rendering of the formatted value (e.g. a smaller € in the hero). */
  render?: (n: number) => ReactNode;
  /** Masked in privacy mode (default true: amounts are sensitive). */
  sensitive?: boolean;
  /** What to show when masked. Default `€ ••••`. */
  maskText?: string;
  /** Brief green/red tint when the value changes after first render. Default true. */
  flash?: boolean;
  className?: string;
  /** Announce the final value to screen readers (the hero uses this). */
  live?: boolean;
}

export function AnimatedNumber({
  value,
  format,
  render,
  sensitive = true,
  maskText,
  flash = true,
  className,
  live = false,
}: AnimatedNumberProps) {
  const reduced = useReducedMotion();
  const session = useContext(CountUpContext);
  const { privacy } = usePreferences();

  const [shown, setShown] = useState<number>(() => {
    const countUp = session != null && performance.now() - session.startedAt < COUNT_UP_WINDOW_MS && !reduced;
    return countUp ? 0 : value;
  });
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const mounted = useRef(false);
  const [tint, setTint] = useState<'up' | 'down' | null>(null);
  const [fadeKey, setFadeKey] = useState(0);
  const flashTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  useEffect(() => {
    const from = shownRef.current;
    const isChange = mounted.current;
    mounted.current = true;
    if (from === value) return;

    if (isChange && flash) {
      setTint(value > from ? 'up' : 'down');
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setTint(null), FLASH_MS);
    }

    if (reduced) {
      setShown(value);
      setFadeKey((k) => k + 1);
      return;
    }

    const duration = numberDuration(from, value);
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const next = tweenAt(from, value, now - start, duration);
      setShown(next);
      if (next !== value) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced, flash]);

  // Width follows the final value, so growing digits widen smoothly instead of jumping.
  const measureRef = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const masked = sensitive && privacy;
  const finalText = masked ? (maskText ?? maskedMoney()) : format(value);
  useLayoutEffect(() => {
    if (measureRef.current) setWidth(measureRef.current.getBoundingClientRect().width);
  }, [finalText]);

  const classes = ['anum', tint ? `anum--${tint}` : '', className ?? ''].filter(Boolean).join(' ');

  return (
    <span className={classes} style={width != null ? { width: `${Math.ceil(width)}px` } : undefined}>
      <span ref={measureRef} className="anum__measure" aria-hidden="true">
        {masked ? finalText : render ? render(value) : finalText}
      </span>
      {masked ? (
        <span key="masked" className="anum__value anum__value--masked" aria-hidden="true">
          {finalText}
        </span>
      ) : (
        <span key={`v${fadeKey}`} className={`anum__value${reduced ? ' anum__value--fade' : ''}`} aria-hidden="true">
          {render ? render(shown) : format(shown)}
        </span>
      )}
      <span className="visually-hidden" aria-live={live ? 'polite' : undefined}>
        {masked ? 'Hidden amount' : finalText}
      </span>
    </span>
  );
}

/** Animated money amount, e.g. `€48,215.37`. */
export function Money({
  value,
  currency = 'EUR',
  sign,
  ...rest
}: { value: number; currency?: string } & SignOptions & Omit<AnimatedNumberProps, 'value' | 'format'>) {
  return <AnimatedNumber value={value} format={(n) => formatMoney(n, currency, { sign })} maskText={maskedMoney(currency)} {...rest} />;
}

/** Hero rendering: the currency sign at 60 % size, top-aligned (ui-design.md §2.4). */
export function renderHeroMoney(n: number, currency = 'EUR'): ReactNode {
  const p = formatMoneyParts(n, currency);
  return (
    <>
      {p.sign}
      <span className="hero-currency">{p.symbol}</span>
      {p.number}
    </>
  );
}
