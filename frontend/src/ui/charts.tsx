import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Category } from '../data/types';
import { formatMoneyShort, formatPercent } from './format';
import { usePreferences } from './preferences';
import { useReducedMotion } from './useReducedMotion';

// Own lightweight SVG charts (ui-design.md §7): no chart library, CSP-safe.

// ----- StackedBar (what the net worth is made of) -----

export function StackedBar({ segments, label }: { segments: { key: string; value: number; category: Category; label: string }[]; label: string }) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  return (
    <div className="stacked-bar" role="img" aria-label={`${label}: ${segments.map((s) => `${s.label} ${formatPercent(total ? (s.value / total) * 100 : 0)}`).join(', ')}`}>
      {segments.map((s) => (
        <span key={s.key} className={`fill--${s.category}`} style={{ width: total ? `${(Math.max(0, s.value) / total) * 100}%` : '0%' }} />
      ))}
    </div>
  );
}

// ----- AreaChart (the net worth, on the field of colour) -----

export interface AreaSeries {
  key: string;
  /** One value per x point; null = no data (a gap). */
  values: (number | null)[];
  /** Class with the colour of the layer, for stacked series. */
  tone?: string;
}

const PAD_TOP = 14;
const PAD_BOTTOM = 22;
const GRID_W = 54;

const MORPH_MS = 480;

/** Numbers that run together to their new values; a new target in the middle goes on from where they are. */
function useTween(target: number[]): number[] {
  const reduced = useReducedMotion();
  const [now, setNow] = useState(target);
  const ref = useRef(target);
  const key = target.join();
  useEffect(() => {
    const from = ref.current;
    if (reduced || from.length !== target.length) {
      ref.current = target;
      setNow(target);
      return;
    }
    if (from.every((v, i) => v === target[i])) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(t) {
      const k = Math.min(1, Math.max(0, (t - start) / MORPH_MS));
      const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      ref.current = k === 1 ? target : from.map((v, i) => v + (target[i]! - v) * e);
      setNow(ref.current);
      if (k < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reduced]);
  return now.length === target.length ? now : target;
}

/**
 * Fills the width of its panel. The net worth is a line, or its layers lie on each other (`stacked`). `from` is the
 * first month in sight. A change of any of them, or of the values, runs over; nothing is drawn anew.
 */
export function AreaChart({ line, layers = [], stacked = false, from = 0, onPick, picked, grid, ariaLabel }: { line: (number | null)[]; layers?: AreaSeries[]; stacked?: boolean; from?: number; onPick: (index: number | null) => void; picked: number | null; grid?: boolean; ariaLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const { privacy } = usePreferences();
  const fillId = useId();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const n = line.length;
  const known = line.flatMap((v, i) => (v == null ? [] : [i]));
  const seen = known.filter((i) => i >= from);
  const sums = line.map((_, i) => layers.reduce((s, l) => s + (l.values[i] ?? 0), 0));
  const shown = seen.map((i) => (stacked ? sums[i]! : line[i]!));
  const goal = { lo: stacked ? 0 : Math.min(...shown), hi: Math.max(...shown) };
  const run = useTween([from, goal.lo, goal.hi, stacked ? 1 : 0, ...line.map((v) => v ?? 0), ...layers.flatMap((l) => l.values.map((v) => v ?? 0))]);
  const [start, lo, hi, mix] = run as [number, number, number, number];
  const value = (row: number, i: number) => run[4 + row * n + i]!;
  const right = width - (grid ? GRID_W : 6);
  const bottom = height - PAD_BOTTOM * (1 - mix);
  const x = (i: number) => (n - 1 <= start ? 0 : ((i - start) / (n - 1 - start)) * right);
  const y = (v: number) => (hi === lo ? (PAD_TOP + bottom) / 2 : PAD_TOP + ((hi - v) / (hi - lo)) * (bottom - PAD_TOP));
  const at = (i: number, v: number) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
  const upTo = (row: number, i: number) => layers.slice(0, row + 1).reduce((s, _, k) => s + value(k + 1, i), 0);

  const pick = (e: React.PointerEvent) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    onPick(seen.reduce((best, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), seen[0]!));
  };
  const end = known.at(-1);
  const point = picked ?? end;
  const pointY = point != null ? y(value(0, point) * (1 - mix) + upTo(layers.length - 1, point) * mix) : 0;
  const ticks = grid && !privacy ? niceTicks(goal.lo, goal.hi, 3).filter((t) => (stacked ? t > 0 : t >= goal.lo) && t <= goal.hi) : [];

  return (
    <div
      ref={ref}
      className="area-chart"
      onPointerDown={pick}
      onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons > 0) && pick(e)}
      onPointerLeave={() => onPick(null)}
      onPointerUp={(e) => e.pointerType !== 'mouse' && onPick(null)}
      onPointerCancel={() => onPick(null)}
    >
      {width > 0 && end != null && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          {ticks.map((t) => (
            <g key={t} className="area-chart__tick">
              <line className="area-chart__grid" x1={0} x2={right} y1={y(t)} y2={y(t)} />
              <text className="area-chart__axis" x={width - 8} y={y(t)} dy="0.34em" textAnchor="end">
                {formatMoneyShort(t, 'EUR', 2)}
              </text>
            </g>
          ))}
          {mix > 0 && (
            <g opacity={mix}>
              {layers.map((l, r) => (
                <path key={l.key} className={l.tone} d={`M${known.map((i) => at(i, upTo(r, i))).join('L')}L${[...known].reverse().map((i) => at(i, upTo(r - 1, i))).join('L')}Z`} />
              ))}
            </g>
          )}
          {mix < 1 && (
            <g opacity={1 - mix}>
              <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity=".62" />
                <stop offset=".55" stopColor="#fff" stopOpacity=".2" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
              <path fill={`url(#${fillId})`} d={`M${known.map((i) => at(i, value(0, i))).join('L')}L${x(end)} ${height}L${x(known[0]!)} ${height}Z`} />
              {known.slice(1).map((i, k) => (
                <path key={i} className={`area-chart__line${i - known[k]! > 1 ? ' area-chart__line--gap' : ''}`} d={`M${at(known[k]!, value(0, known[k]!))}L${at(i, value(0, i))}`} />
              ))}
            </g>
          )}
          {point != null && (
            <>
              {picked != null && <line className="area-chart__cursor" x1={x(point)} x2={x(point)} y1={4} y2={height} />}
              <rect className="area-chart__point" x={x(point) - 4.5} y={pointY - 4.5} width={9} height={9} rx={3} />
            </>
          )}
        </svg>
      )}
    </div>
  );
}

/** Round values from about `min` to about `max`. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.5; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}
