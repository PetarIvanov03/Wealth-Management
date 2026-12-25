import {
  CircleAlert,
  Info,
  Loader2,
  Pencil,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import type { Category } from '../data/types';
import { AnimatedNumber, type AnimatedNumberProps } from './AnimatedNumber';
import { formatDayMonth, formatDate, formatMoney, formatPercent, formatTime, maskedMoney } from './format';
import { usePreferences } from './preferences';
import { useReducedMotion } from './useReducedMotion';

const cx = (...parts: unknown[]) => parts.filter((p): p is string => typeof p === 'string' && p !== '').join(' ');

// ----- Card / StatTile -----

export function Card({
  title,
  action,
  children,
  className,
  as: Tag = 'section',
}: {
  title?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}) {
  return (
    <Tag className={cx('card', className)}>
      {(title || action) && (
        <header className="card__header">
          {title && <h2 className="label">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </Tag>
  );
}

export function StatTile({
  label,
  value,
  format,
  caption,
  tone,
  sensitive = true,
}: {
  label: ReactNode;
  value: number;
  format: (n: number) => string;
  caption?: ReactNode;
  tone?: 'positive' | 'negative' | null;
  sensitive?: boolean;
}) {
  return (
    <div className={cx('card', 'stat-tile', tone && `stat-tile--${tone}`)}>
      <div className="label">{label}</div>
      <div className="stat-tile__value num">
        <AnimatedNumber value={value} format={format} sensitive={sensitive} />
      </div>
      {caption && <div className="stat-tile__caption">{caption}</div>}
    </div>
  );
}

// ----- Badges and chips -----

/** Result pill: ▲ +€1,204.10 (+6.88%). Colour is never the only signal. */
export function ResultBadge({
  value,
  percent,
  currency = 'EUR',
  animate = true,
  size = 'md',
}: {
  value: number;
  percent?: number | null;
  currency?: string;
  animate?: boolean;
  size?: 'sm' | 'md';
}) {
  const tone = Math.abs(value) < 0.005 ? 'neutral' : value > 0 ? 'positive' : 'negative';
  const arrow = tone === 'positive' ? '▲' : tone === 'negative' ? '▼' : '';
  const money = (n: number) => formatMoney(n, currency, { sign: true });
  const { privacy } = usePreferences();
  return (
    <span className={cx('badge', 'result-badge', `result-badge--${tone}`, size === 'sm' && 'badge--sm')}>
      {arrow && <span aria-hidden="true">{arrow}</span>}
      <span className="num">
        {animate ? <AnimatedNumber value={value} format={money} maskText={maskedMoney(currency)} flash={false} /> : privacy ? maskedMoney(currency) : money(value)}
      </span>
      {percent != null && Number.isFinite(percent) && <span className="num result-badge__pct">({formatPercent(percent, { sign: true })})</span>}
      <span className="visually-hidden">{tone === 'positive' ? 'up' : tone === 'negative' ? 'down' : 'unchanged'}</span>
    </span>
  );
}

const SOURCE_NAMES: Record<string, string> = {
  yahoo: 'Yahoo',
  xaus: 'xaus',
  eodhd: 'EODHD',
  alphavantage: 'Alpha Vantage',
  metalcharts: 'MetalCharts',
  apininjas: 'API Ninjas',
  frankfurter: 'ECB',
  manual: 'Manual',
  Demo: 'Demo',
};

export function sourceName(source: string): string {
  return SOURCE_NAMES[source] ?? source;
}

export interface PriceInfo {
  source: string;
  priceTime: string | null;
  fetchedAt: string;
  stale: boolean;
  manual: boolean;
}

/** Text of a price chip: "Yahoo · 14:32" today, "EODHD · close 19 Dec" for an older close. */
export function priceLabel(info: PriceInfo, now: Date = new Date()): string {
  const time = info.priceTime ?? info.fetchedAt;
  const name = sourceName(info.manual ? 'manual' : info.source);
  if (formatDate(new Date(time)) === formatDate(now)) return `${name} · ${formatTime(time)}`;
  return info.manual ? `${name} · ${formatDayMonth(formatDate(new Date(time)))}` : `${name} · close ${formatDayMonth(formatDate(new Date(time)))}`;
}

export function PriceChip({ info, now }: { info: PriceInfo | null | undefined; now?: Date }) {
  if (!info) {
    return (
      <span className="chip chip--negative">
        <CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
        No price
      </span>
    );
  }
  const Icon: LucideIcon | null = info.manual ? Pencil : info.stale ? TriangleAlert : null;
  return (
    <span className={cx('chip', info.stale && 'chip--warning')} title={info.stale ? 'Stale price' : undefined}>
      {Icon && <Icon size={14} strokeWidth={1.75} aria-hidden="true" />}
      {priceLabel(info, now)}
      {info.stale && <span className="visually-hidden"> (stale)</span>}
    </span>
  );
}

export const CATEGORY_LABELS: Record<Category, string> = {
  investment: 'Investment',
  cash: 'Cash',
  other: 'Other',
  liability: 'Liability',
};

export function CategoryDot({ category }: { category: Category }) {
  return <span className={`dot dot--${category}`} aria-hidden="true" />;
}

export function CategoryChip({ category, label }: { category: Category; label?: string }) {
  return (
    <span className="chip">
      <CategoryDot category={category} />
      {label ?? CATEGORY_LABELS[category]}
    </span>
  );
}

export function Chip({ children, icon: Icon, tone }: { children: ReactNode; icon?: LucideIcon; tone?: 'warning' | 'negative' | 'accent' }) {
  return (
    <span className={cx('chip', tone && `chip--${tone}`)}>
      {Icon && <Icon size={14} strokeWidth={1.75} aria-hidden="true" />}
      {children}
    </span>
  );
}

// ----- Button -----

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  variant = 'secondary',
  compact,
  loading,
  icon: Icon,
  iconOnly,
  children,
  className,
  disabled,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  compact?: boolean;
  loading?: boolean;
  icon?: LucideIcon;
  /** Icon-only button; `aria-label` is required then. */
  iconOnly?: boolean;
}) {
  return (
    <button
      type={type}
      className={cx('btn', `btn--${variant}`, compact && 'btn--compact', iconOnly && 'btn--icon', className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <Loader2 className="spin" size={18} strokeWidth={1.75} aria-hidden="true" />
      ) : (
        Icon && <Icon size={iconOnly ? 20 : 18} strokeWidth={1.75} aria-hidden="true" />
      )}
      {!iconOnly && children}
    </button>
  );
}

// ----- Inputs -----

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  htmlFor: string;
}) {
  return (
    <div className={cx('field', error && 'field--error')}>
      <label className="field__label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <div className="field__error" id={`${htmlFor}-msg`} role="alert">
          {error}
        </div>
      ) : hint ? (
        <div className="field__hint" id={`${htmlFor}-msg`}>
          {hint}
        </div>
      ) : null}
    </div>
  );
}

export function Input({
  label,
  hint,
  error,
  prefix,
  numeric,
  id,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> & {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Shown inside the field, e.g. a currency sign. */
  prefix?: ReactNode;
  /** Right-aligned, tabular digits. */
  numeric?: boolean;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <Field label={label} hint={hint} error={error} htmlFor={inputId}>
      <div className={cx('input', numeric && 'input--numeric', className)}>
        {prefix && <span className="input__prefix">{prefix}</span>}
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${inputId}-msg` : undefined}
          inputMode={numeric ? 'decimal' : undefined}
          {...rest}
        />
      </div>
    </Field>
  );
}

export function Select({
  label,
  hint,
  error,
  id,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { label: ReactNode; hint?: ReactNode; error?: ReactNode }) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <Field label={label} hint={hint} error={error} htmlFor={selectId}>
      <div className="input input--select">
        <select id={selectId} aria-invalid={error ? true : undefined} {...rest}>
          {children}
        </select>
      </div>
    </Field>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className={cx('switch', disabled && 'switch--disabled')}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch__track" aria-hidden="true">
        <span className="switch__thumb" />
      </span>
      <span className="switch__label">{label}</span>
    </label>
  );
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: ReactNode }) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

// ----- Segmented control -----

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  size = 'md',
}: {
  options: readonly { value: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  size?: 'sm' | 'md';
}) {
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = (index + (e.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length;
    onChange(options[next]!.value);
  };
  return (
    <div
      className={cx('segmented', size === 'sm' && 'segmented--sm', options.length > 3 && 'segmented--many')}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKey}
      style={{ '--seg-count': options.length, '--seg-index': index } as React.CSSProperties}
    >
      <span className="segmented__thumb" aria-hidden="true" />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className={cx('segmented__item', o.value === value && 'segmented__item--active')}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ----- Bars -----

/** Grows from 0 on first show, then tweens to new widths (CSS transition). */
function useGrowFromZero(target: number): number {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced ? target : 0);
  useEffect(() => {
    if (reduced) {
      setShown(target);
      return;
    }
    const f = requestAnimationFrame(() => setShown(target));
    return () => cancelAnimationFrame(f);
  }, [target, reduced]);
  return shown;
}

const clampPct = (n: number) => Math.min(100, Math.max(0, n));

/** Track 0–100 %, filled to `value`; optional target tick (group weights). */
export function RangeBar({
  value,
  target,
  category = 'investment',
  label,
}: {
  value: number;
  target?: number | null;
  category?: Category;
  label?: string;
}) {
  const width = useGrowFromZero(clampPct(value));
  return (
    <div
      className="range-bar"
      role="img"
      aria-label={label ?? `${formatPercent(value)}${target != null ? `, target ${formatPercent(target)}` : ''}`}
    >
      <div className={`range-bar__fill fill--${category}`} style={{ transform: `scaleX(${width / 100})` }} />
      {target != null && <div className="range-bar__target" style={{ left: `${clampPct(target)}%` }} />}
    </div>
  );
}

// ----- Table -----

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right';
  /** Hidden on mobile cards. */
  desktopOnly?: boolean;
}

export function Table<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  caption,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  caption?: string;
}) {
  return (
    <div className="table-wrap">
      <table className={cx('table', onRowClick && 'table--clickable')}>
        {caption && <caption className="visually-hidden">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx(c.align === 'right' && 'num-cell', c.desktopOnly && 'desktop-only')}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr
              key={rowKey(row)}
              className="stagger"
              style={{ '--i': Math.min(i, 10) } as React.CSSProperties}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={onRowClick ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onRowClick(row)) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
            >
              {columns.map((c) => (
                <td key={c.key} data-label={typeof c.header === 'string' ? c.header : undefined} className={cx(c.align === 'right' && 'num-cell', c.desktopOnly && 'desktop-only')}>
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ----- Callout / EmptyState / Skeleton -----

export function Callout({
  tone = 'info',
  children,
  action,
  title,
}: {
  tone?: 'info' | 'warning' | 'danger';
  children: ReactNode;
  action?: ReactNode;
  title?: ReactNode;
}) {
  const Icon = tone === 'info' ? Info : tone === 'warning' ? TriangleAlert : CircleAlert;
  return (
    <div className={`callout callout--${tone}`} role={tone === 'info' ? 'note' : 'alert'}>
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" className="callout__icon" />
      <div className="callout__body">
        {title && <div className="callout__title">{title}</div>}
        <div>{children}</div>
      </div>
      {action && <div className="callout__action">{action}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <Icon size={48} strokeWidth={1.5} aria-hidden="true" className="empty-state__icon" />
      <h3 className="empty-state__title">{title}</h3>
      {children && <p className="empty-state__text">{children}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ width = '100%', height = 16, radius = 8 }: { width?: number | string; height?: number | string; radius?: number }) {
  return <span className="skeleton" aria-hidden="true" style={{ width, height, borderRadius: radius }} />;
}

export type { AnimatedNumberProps };
