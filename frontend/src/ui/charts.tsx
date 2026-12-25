import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Category } from '../data/types';
import { Money } from './AnimatedNumber';
import { formatMoneyShort, formatPercent, maskedMoney } from './format';
import { usePreferences } from './preferences';
import { useReducedMotion } from './useReducedMotion';

// Own lightweight SVG charts (ui-design.md §7): no chart library, CSP-safe.

// ----- StackedBar (hero category split) -----

export function StackedBar({ segments, label }: { segments: { key: string; value: number; category: Category; label: string }[]; label: string }) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  const reduced = useReducedMotion();
  const [grown, setGrown] = useState(reduced);
  useEffect(() => {
    const f = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(f);
  }, []);
  return (
    <div className="stacked-bar" role="img" aria-label={`${label}: ${segments.map((s) => `${s.label} ${formatPercent(total ? (s.value / total) * 100 : 0)}`).join(', ')}`}>
      {segments
        .filter((s) => s.value > 0)
        .map((s) => (
          <span key={s.key} className={`stacked-bar__seg fill--${s.category}`} style={{ width: grown && total ? `${(s.value / total) * 100}%` : '0%' }} />
        ))}
    </div>
  );
}

// ----- BarList (allocation) -----

export interface BarListRow {
  key: string;
  label: ReactNode;
  value: number;
  category: Category;
  /** 0–3: tint of the category colour (100 / 75 / 55 / 40 %). */
  tint?: number;
}

const TINTS = [1, 0.75, 0.55, 0.4];

export function BarList({ rows }: { rows: BarListRow[] }) {
  const total = rows.reduce((s, r) => s + Math.max(0, r.value), 0);
  const max = Math.max(...rows.map((r) => r.value), 0);
  const reduced = useReducedMotion();
  const [grown, setGrown] = useState(reduced);
  useEffect(() => {
    const f = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(f);
  }, []);
  return (
    <ul className="bar-list">
      {rows.map((r, i) => {
        const share = total > 0 ? (r.value / total) * 100 : 0;
        return (
          <li key={r.key} className="bar-list__row stagger" style={{ '--i': Math.min(i, 10) } as React.CSSProperties}>
            <div className="bar-list__head">
              <span className="bar-list__label">{r.label}</span>
              <span className="bar-list__value num">
                <Money value={r.value} flash={false} />
              </span>
              <span className="bar-list__pct num">{formatPercent(share)}</span>
            </div>
            <div className="bar-list__track">
              <div
                className={`bar-list__fill fill--${r.category}`}
                style={{ transform: `scaleX(${grown && max > 0 ? r.value / max : 0})`, opacity: TINTS[Math.min(r.tint ?? 0, 3)] }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// ----- LineChart (history, vehicle valuations) -----

export interface LineSeries {
  key: string;
  label: string;
  /** One value per x point; null = no data (a gap). */
  values: (number | null)[];
  /** CSS colour, e.g. var(--accent) or var(--cat-cash). */
  color: string;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

function niceTicks(min: number, max: number, count = 4): number[] {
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

/** Width of one month label ("Dec '26") with some air. */
const AXIS_LABEL_W = 50;

/** Which labels fit under the chart: evenly spaced, counted back from the last one, which is always shown. */
export function axisLabelIndexes(n: number, plotW: number): number[] {
  if (n <= 1) return n === 1 ? [0] : [];
  const fit = Math.max(1, Math.floor(plotW / AXIS_LABEL_W));
  const step = Math.max(1, Math.ceil((n - 1) / fit));
  const out: number[] = [];
  for (let i = n - 1; i >= 0; i -= step) out.unshift(i);
  return out;
}

/**
 * Line chart with gaps (null values break the line, joined by a dashed connector),
 * optional stacked areas, a hover/tap crosshair with a tooltip, and a draw-in animation.
 */
export function LineChart({
  labels,
  series,
  stacked = false,
  height = 240,
  formatLabel = (l) => l,
  ariaLabel,
  compact = false,
  formatValue,
}: {
  labels: string[];
  series: LineSeries[];
  stacked?: boolean;
  height?: number;
  formatLabel?: (label: string) => string;
  ariaLabel: string;
  /** Sparkline size: no axes, no tooltip. */
  compact?: boolean;
  /** Full-precision tooltip values. */
  formatValue: (n: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const { privacy } = usePreferences();
  const [hover, setHover] = useState<number | null>(null);
  const n = labels.length;

  // Stacked: each series sits on the sum of the ones before it.
  const layers = useMemo(() => {
    if (!stacked) return series.map((s) => ({ ...s, lower: s.values.map(() => 0 as number | null), upper: s.values }));
    const base = labels.map(() => 0);
    return series.map((s) => {
      const lower = base.map((b, i) => (s.values[i] == null ? null : b));
      const upper = s.values.map((v, i) => (v == null ? null : base[i]! + v));
      s.values.forEach((v, i) => {
        if (v != null) base[i]! += v;
      });
      return { ...s, lower, upper };
    });
  }, [series, stacked, labels]);

  const all = layers.flatMap((l) => [...l.upper, ...(stacked ? l.lower : [])]).filter((v): v is number => v != null);
  const padL = compact ? 4 : 52;
  const padR = compact ? 4 : 12;
  const padT = compact ? 6 : 12;
  const padB = compact ? 6 : 28;
  const ticks = all.length ? niceTicks(Math.min(...all, stacked ? 0 : Infinity), Math.max(...all)) : [0, 1];
  const yMin = compact && all.length ? Math.min(...all) : ticks[0]!;
  const yMax = compact && all.length ? Math.max(...all) : ticks[ticks.length - 1]!;
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;
  const x = (i: number) => padL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => padT + (yMax === yMin ? plotH / 2 : (1 - (v - yMin) / (yMax - yMin)) * plotH);

  const segmentsOf = (values: (number | null)[]) => {
    const segs: { i: number; v: number }[][] = [];
    let cur: { i: number; v: number }[] = [];
    values.forEach((v, i) => {
      if (v == null) {
        if (cur.length) segs.push(cur);
        cur = [];
      } else cur.push({ i, v });
    });
    if (cur.length) segs.push(cur);
    return segs;
  };
  const linePath = (pts: { i: number; v: number }[]) => pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (compact || n === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = Math.round(((px - padL) / Math.max(1, plotW)) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  // A tap keeps the value on screen until the next tap outside the chart; a mouse shows it while it is over the chart.
  useEffect(() => {
    if (hover == null) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setHover(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [hover, ref]);

  const hoverTotal = (i: number) => (stacked ? layers.at(-1)?.upper[i] : layers[0]?.upper[i]) ?? null;
  const prevIndex = (i: number) => {
    for (let k = i - 1; k >= 0; k--) if (hoverTotal(k) != null) return k;
    return null;
  };

  return (
    <div ref={ref} className={`line-chart${compact ? ' line-chart--compact' : ''}`}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} onPointerDown={onMove} onPointerMove={onMove} onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}>
          {!compact &&
            ticks.map((t) => (
              <g key={t}>
                <line className="line-chart__grid" x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} />
                <text className="line-chart__axis" x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end">
                  {privacy ? '••' : formatMoneyShort(t)}
                </text>
              </g>
            ))}
          {!compact &&
            axisLabelIndexes(n, plotW).map((i) => (
              <text key={labels[i]} className="line-chart__axis" x={x(i)} y={height - 8} textAnchor="middle">
                {formatLabel(labels[i]!)}
              </text>
            ))}
          {layers.map((l) => {
            const segs = segmentsOf(l.upper);
            return (
              <g key={l.key}>
                {stacked &&
                  segs.map((seg, k) => {
                    const lower = seg.map((p) => ({ i: p.i, v: l.lower[p.i] ?? 0 })).reverse();
                    const d = `${linePath(seg)}${lower.map((p) => `L${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')}Z`;
                    return <path key={`a${k}`} d={d} className="line-chart__area" style={{ fill: l.color }} />;
                  })}
                {segs.slice(1).map((seg, k) => {
                  const prev = segs[k]!.at(-1)!;
                  const next = seg[0]!;
                  return <line key={`g${k}`} className="line-chart__gap" x1={x(prev.i)} y1={y(prev.v)} x2={x(next.i)} y2={y(next.v)} style={{ stroke: l.color }} />;
                })}
                {segs.map((seg, k) =>
                  seg.length === 1 ? (
                    <circle key={`p${k}`} cx={x(seg[0]!.i)} cy={y(seg[0]!.v)} r={3} style={{ fill: l.color }} />
                  ) : (
                    <path key={`l${k}`} d={linePath(seg)} pathLength={1} className="line-chart__line" style={{ stroke: l.color }} />
                  ),
                )}
              </g>
            );
          })}
          {hover != null && (
            <g>
              <line className="line-chart__crosshair" x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} />
              {layers.map((l) => (l.upper[hover] != null ? <circle key={l.key} cx={x(hover)} cy={y(l.upper[hover]!)} r={4} className="line-chart__dot" style={{ fill: l.color }} /> : null))}
            </g>
          )}
        </svg>
      )}
      {hover != null && width > 0 && (
        <div className="line-chart__tooltip" style={{ left: `${Math.min(Math.max(x(hover), 90), width - 90)}px` }} role="status">
          <div className="line-chart__tooltip-title">{formatLabel(labels[hover]!)}</div>
          {hoverTotal(hover) == null ? (
            <div className="muted">No snapshot</div>
          ) : (
            <>
              {layers.map((l) =>
                series.length > 1 && l.upper[hover] != null ? (
                  <div key={l.key} className="line-chart__tooltip-row">
                    <span className="dot" style={{ background: l.color }} />
                    {l.label}
                    <span className="num">{privacy ? maskedMoney() : formatValue(series.find((s) => s.key === l.key)!.values[hover]!)}</span>
                  </div>
                ) : null,
              )}
              <div className="line-chart__tooltip-row line-chart__tooltip-total">
                <span className="num">{privacy ? maskedMoney() : formatValue(hoverTotal(hover)!)}</span>
                {(() => {
                  const p = prevIndex(hover);
                  if (p == null || privacy) return null;
                  const diff = hoverTotal(hover)! - hoverTotal(p)!;
                  return <span className={`num ${diff >= 0 ? 'positive' : 'negative'}`}>{formatValue(diff).replace(/^(?=[^−-])/, diff > 0 ? '+' : '')} vs {formatLabel(labels[p]!)}</span>;
                })()}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
