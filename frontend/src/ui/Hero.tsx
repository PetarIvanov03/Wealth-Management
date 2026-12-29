import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatedNumber } from './AnimatedNumber';
import { AreaChart, type AreaSeries } from './charts';
import { Fold } from './components';
import { formatMoney, formatPercent } from './format';
import { useMoney } from './preferences';

export interface HeroPoint {
  /** What the big number is called while a finger is on this point. */
  label: string;
  value: number | null;
}

/** A change on the field of colour, in a soft pill: ▼ −€136.31 since May. */
export function Change({ amount, percent, children }: { amount: number; percent?: number | null; children?: ReactNode }) {
  const money = useMoney();
  const flat = Math.abs(amount) < 0.005;
  return (
    <>
      <b className="pill num">
        {!flat && <span className={`triangle${amount < 0 ? ' triangle--down' : ''}`} aria-hidden="true" />}
        {money(amount, 'EUR', { sign: true })}
        {percent != null && ` (${formatPercent(percent, { sign: true })})`}
      </b>
      {children}
    </>
  );
}

/**
 * The big value on the field of colour, with its chart, and below it the panel that belongs to it (ui-design.md §3).
 * `points` and `series` go together; without at least two known points there is no chart.
 */
export function Hero({
  title,
  action,
  value,
  small,
  detail,
  detailAt,
  points = [],
  from = 0,
  series,
  stacked,
  chartLabel = '',
  grid,
  legend,
  showLegend = false,
  above,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  value: number;
  /** For one asset: a smaller number. */
  small?: boolean;
  detail?: ReactNode;
  /** The line under the number while a finger is on a point. */
  detailAt?: (index: number) => ReactNode;
  points?: HeroPoint[];
  /** The first point in sight. */
  from?: number;
  /** Layers of the chart, shown instead of the line when `stacked`. */
  series?: AreaSeries[];
  stacked?: boolean;
  chartLabel?: string;
  grid?: boolean;
  legend?: ReactNode;
  showLegend?: boolean;
  /** A title row above, in the card layout. */
  above?: ReactNode;
  children?: ReactNode;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const money = useMoney();
  const at = picked == null ? undefined : points[picked];
  const field = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // Once the big number has scrolled away it goes on in the top bar.
  useEffect(() => {
    setSlot(document.getElementById('topbar-value'));
    const observer = new IntersectionObserver(([e]) => setGone(!e!.isIntersecting && e!.boundingClientRect.top < 100), { rootMargin: '-90px 0px 0px' });
    observer.observe(field.current!);
    return () => observer.disconnect();
  }, []);
  const chart = points.filter((p) => p.value != null).length > 1;
  return (
    <section className="card hero">
      {slot && createPortal(<span className={`topbar__number num${gone ? ' topbar__number--on' : ''}`} aria-hidden="true">{money(value)}</span>, slot)}
      {above}
      <div className="hero__field">
        <div className="hero__head">
          <div className="hero__title">
            <h2>{at?.label ?? title}</h2>
            {action}
          </div>
          <div ref={field} className={`hero__value num${small ? ' hero__value--small' : ''}`}>
            {at?.value != null ? money(at.value) : <AnimatedNumber value={value} format={(n) => formatMoney(n)} flash={false} live />}
          </div>
          {(detail || detailAt) && <div className="hero__detail">{picked != null && detailAt ? detailAt(picked) : detail}</div>}
        </div>
        {chart && (
          <>
            <AreaChart line={points.map((p) => p.value)} layers={series} stacked={stacked} from={from} picked={picked} onPick={setPicked} grid={grid} ariaLabel={chartLabel} />
            <div className="hero__axis">
              <span>{points[from]!.label}</span>
              <span>{points.at(-1)!.label}</span>
            </div>
            {legend && <Fold open={showLegend}>{legend}</Fold>}
          </>
        )}
      </div>
      {children && <div className="hero__rest">{children}</div>}
    </section>
  );
}
