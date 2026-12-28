import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Category } from '../data/types';
import { formatMoneyShort, formatPercent } from './format';
import { usePreferences } from './preferences';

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

/**
 * Fills the width of its panel. One series is a line with an area that fades down, several are stacked. The value under
 * the finger is shown by the parent (`onPick`), in the big number.
 */
export function AreaChart({ series, onPick, picked, grid, ariaLabel }: { series: AreaSeries[]; onPick: (index: number | null) => void; picked: number | null; grid?: boolean; ariaLabel: string }) {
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

  const n = series[0]?.values.length ?? 0;
  const stacked = series.length > 1;
  // Each layer lies on the sum of the ones before it.
  const layers = useMemo(() => {
    const base = Array.from({ length: n }, () => 0);
    return series.map((s) => {
      const lower = [...base];
      const upper = s.values.map((v, i) => (v == null ? null : (base[i]! += v)));
      return { key: s.key, tone: s.tone, lower, upper };
    });
  }, [series, n]);
  const top = layers.at(-1)?.upper ?? [];
  const known = top.flatMap((v, i) => (v == null ? [] : [i]));
  const values = known.map((i) => top[i]!);
  const lo = stacked ? 0 : Math.min(...values);
  const hi = Math.max(...values);
  const right = width - (grid ? GRID_W : 6);
  const bottom = stacked ? height : height - PAD_BOTTOM;
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * right);
  const y = (v: number) => (hi === lo ? (PAD_TOP + bottom) / 2 : PAD_TOP + ((hi - v) / (hi - lo)) * (bottom - PAD_TOP));
  const at = (i: number, list: (number | null)[]) => `${x(i).toFixed(1)} ${y(list[i]!).toFixed(1)}`;

  const pick = (e: React.PointerEvent) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    onPick(known.reduce((best, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), known[0]!));
  };
  const end = known.at(-1);
  const point = picked ?? end;
  const ticks = grid && !privacy ? niceTicks(lo, hi, 3).filter((t) => (stacked ? t > 0 : t >= lo) && t <= hi) : [];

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
            <g key={t}>
              <line className="area-chart__grid" x1={0} x2={right} y1={y(t)} y2={y(t)} />
              <text className="area-chart__axis" x={width - 8} y={y(t)} dy="0.34em" textAnchor="end">
                {formatMoneyShort(t, 'EUR', 2)}
              </text>
            </g>
          ))}
          {stacked ? (
            layers.map((l) => (
              <path key={l.key} className={l.tone} d={`M${known.map((i) => at(i, l.upper)).join('L')}L${[...known].reverse().map((i) => at(i, l.lower)).join('L')}Z`} />
            ))
          ) : (
            <>
              <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity=".62" />
                <stop offset=".55" stopColor="#fff" stopOpacity=".2" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
              <path fill={`url(#${fillId})`} d={`M${known.map((i) => at(i, top)).join('L')}L${x(end)} ${height}L${x(known[0]!)} ${height}Z`} />
              {known.slice(1).map((i, k) => (
                <path key={i} className={`area-chart__line${i - known[k]! > 1 ? ' area-chart__line--gap' : ''}`} d={`M${at(known[k]!, top)}L${at(i, top)}`} />
              ))}
            </>
          )}
          {point != null && top[point] != null && (
            <>
              {picked != null && <line className="area-chart__cursor" x1={x(point)} x2={x(point)} y1={4} y2={height} />}
              <rect className="area-chart__point" x={x(point) - 4.5} y={y(top[point]!) - 4.5} width={9} height={9} rx={3} />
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
