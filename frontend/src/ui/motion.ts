// Pure helpers for value tweening (ui-design.md §5.2). Kept free of React so they can be unit tested.

/** cubic-bezier(.22, 1, .36, 1), the shared --ease-out: fast start, gentle settle. */
export function easeOut(t: number): number {
  return cubicBezier(0.22, 1, 0.36, 1, t);
}

/** Evaluates a CSS cubic-bezier timing function at progress t (0…1). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const bez = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  // Solve x(s) = t for s by bisection (monotonic in s for valid CSS curves).
  let lo = 0;
  let hi = 1;
  let s = t;
  for (let i = 0; i < 30; i++) {
    s = (lo + hi) / 2;
    if (bez(x1, x2, s) < t) lo = s;
    else hi = s;
  }
  return bez(y1, y2, s);
}

export const NUMBER_DURATION_MS = 800;
export const MIN_NUMBER_DURATION_MS = 300;

/**
 * Duration for a value change: the full 800 ms for big changes, scaled down
 * for tiny ones (min 300 ms). "Big" is relative to the larger of the two values.
 */
export function numberDuration(from: number, to: number): number {
  const delta = Math.abs(to - from);
  if (delta === 0) return 0;
  const scale = Math.max(Math.abs(from), Math.abs(to), 1);
  const ratio = Math.min(1, delta / scale / 0.05); // a 5% change or more gets the full duration
  return Math.round(MIN_NUMBER_DURATION_MS + (NUMBER_DURATION_MS - MIN_NUMBER_DURATION_MS) * ratio);
}

/** The intermediate value at elapsed ms: passes through every value between from and to. */
export function tweenAt(from: number, to: number, elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0 || elapsedMs >= durationMs) return to;
  return from + (to - from) * easeOut(Math.max(0, elapsedMs) / durationMs);
}
