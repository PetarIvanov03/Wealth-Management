import { ChevronLeft } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { Money } from '../ui/AnimatedNumber';
import { Card, EmptyState, RangeBar, ResultBadge, Table } from '../ui/components';
import { formatPercent, formatPoints } from '../ui/format';
import { useMoney } from '../ui/preferences';
import { useSurface } from './shared';

export function GroupDetail() {
  const { id } = useParams();
  const { data, portfolio, byId } = usePortfolio();
  const { base } = useSurface();
  const navigate = useNavigate();
  const money = useMoney();
  if (!data || !portfolio) return null;
  const group = data.groups.find((g) => g.id === id);
  const gv = group ? portfolio.groups.get(group.id) : undefined;
  if (!group || !gv) {
    return (
      <Card>
        <EmptyState icon={ChevronLeft} title="Group not found" action={<Link to={`${base}/assets`}>Back to assets</Link>} />
      </Card>
    );
  }
  const rows = gv.members.map((m) => ({ m, asset: byId.asset(m.assetId)!, v: portfolio.assets.get(m.assetId)! }));
  return (
    <div className="page group-detail">
      <Link to={`${base}/assets`} className="back-link">
        <ChevronLeft size={18} strokeWidth={1.75} aria-hidden="true" /> Assets
      </Link>
      <section className="card detail-head">
        <div>
          <h1 className="page-title">{group.name}</h1>
          <p className="muted">
            {group.kind === 'pie' ? 'Pie' : group.kind}
            {byId.account(group.accountId) && ` · ${byId.account(group.accountId)!.name}`}
          </p>
        </div>
        <div className="detail-head__value num">
          <Money value={gv.value} />
        </div>
        <dl className="result-row">
          <div>
            <dt>Invested</dt>
            <dd className="num">{money(gv.invested)}</dd>
          </div>
          <div>
            <dt>Sold / received</dt>
            <dd className="num">{money(gv.sold)}</dd>
          </div>
          <div>
            <dt>Result</dt>
            <dd>
              <ResultBadge value={gv.result} percent={gv.resultPct} size="sm" />
            </dd>
          </div>
        </dl>
      </section>

      <Card title="Current vs target">
        <ul className="pie-members pie-members--large">
          {rows.map(({ m, asset }) => (
            <li key={m.memberId}>
              <div className="pie-members__head">
                <span>{asset.payload.name}</span>
                <span className="num muted">
                  {formatPercent(m.weightPct)}
                  {m.targetPct != null && ` / target ${formatPercent(m.targetPct)}`}
                </span>
              </div>
              <RangeBar value={m.weightPct} target={m.targetPct} label={`${asset.payload.name}: ${formatPercent(m.weightPct)}${m.targetPct != null ? `, target ${formatPercent(m.targetPct)}` : ''}`} />
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Members">
        <Table
          caption={`Members of ${group.name}`}
          rowKey={(r) => r.m.memberId}
          rows={rows}
          onRowClick={(r) => navigate(`${base}/assets/${r.asset.id}`)}
          columns={[
            { key: 'name', header: 'Member', render: (r) => r.asset.payload.name },
            { key: 'target', header: 'Target', align: 'right', render: (r) => (r.m.targetPct == null ? '—' : formatPercent(r.m.targetPct)) },
            { key: 'current', header: 'Current', align: 'right', render: (r) => formatPercent(r.m.weightPct) },
            {
              key: 'dev',
              header: 'Deviation',
              align: 'right',
              render: (r) =>
                r.m.deviationPp == null ? '—' : <span className={Math.abs(r.m.deviationPp) > 5 ? (r.m.deviationPp > 0 ? 'positive' : 'negative') : undefined}>{formatPoints(r.m.deviationPp)}</span>,
            },
            { key: 'value', header: 'Value', align: 'right', render: (r) => money(r.v.currentValue) },
            { key: 'result', header: 'Result', align: 'right', render: (r) => <ResultBadge value={r.v.result} percent={r.v.resultPct} size="sm" animate={false} /> },
          ]}
        />
      </Card>
    </div>
  );
}
