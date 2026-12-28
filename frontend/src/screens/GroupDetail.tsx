import { Link } from 'react-router';
import { usePortfolio } from '../app/PortfolioContext';
import { Money } from '../ui/AnimatedNumber';
import { Card, RangeBar, ResultBadge, RowContent } from '../ui/components';
import { formatPercent, formatPoints } from '../ui/format';
import { Change, Hero } from '../ui/Hero';
import { useMoney } from '../ui/preferences';
import { NotFound } from './AssetDetail';
import { useSurface } from './shared';

export function GroupDetail({ id }: { id: string }) {
  const { data, portfolio, byId } = usePortfolio();
  const { base } = useSurface();
  const money = useMoney();
  if (!data || !portfolio) return null;
  const group = data.groups.find((g) => g.id === id);
  const gv = portfolio.groups.get(id);
  if (!group || !gv) return <NotFound what="Group" />;
  const account = byId.account(group.accountId);
  return (
    <div className="page">
      <Hero small title={group.name} value={gv.value} detail={gv.invested > 0 && <Change amount={gv.result} percent={gv.resultPct} />}>
        <dl className="facts">
          <div className="line">
            <dt>Type</dt>
            <dd>{group.kind === 'pie' ? 'Pie' : group.kind}</dd>
          </div>
          {account && (
            <div className="line">
              <dt>Account</dt>
              <dd>{account.name}</dd>
            </div>
          )}
          <div className="line">
            <dt>Invested</dt>
            <dd className="num">{money(gv.invested)}</dd>
          </div>
          <div className="line">
            <dt>Sold or received</dt>
            <dd className="num">{money(gv.sold)}</dd>
          </div>
        </dl>
      </Hero>
      <Card title="Weights" flush>
        {gv.members.map((m) => {
          const asset = byId.asset(m.assetId)!;
          const v = portfolio.assets.get(m.assetId)!;
          return (
            <Link key={m.memberId} to={`${base}/assets/${m.assetId}`} className="weight weight--link">
              <RowContent
                name={asset.payload.name}
                value={<Money value={m.value} flash={false} />}
                note={`${formatPercent(m.weightPct, { decimals: 1 })}${m.targetPct == null ? '' : ` of ${formatPercent(m.targetPct, { decimals: m.targetPct % 1 ? 1 : 0 })}`}${m.deviationPp == null ? '' : ` · ${formatPoints(m.deviationPp)}`}`}
                valueNote={v.invested > 0 && <ResultBadge value={v.result} percent={v.resultPct} />}
              />
              <RangeBar value={m.weightPct} target={m.targetPct} />
            </Link>
          );
        })}
      </Card>
    </div>
  );
}
