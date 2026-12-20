import { Inbox, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Money, renderHeroMoney, AnimatedNumber } from './AnimatedNumber';
import {
  Button,
  Callout,
  Card,
  CategoryChip,
  Checkbox,
  EmptyState,
  Input,
  PriceChip,
  RangeBar,
  ResultBadge,
  SegmentedControl,
  Select,
  Skeleton,
  StatTile,
  Switch,
  Table,
} from './components';
import { formatMoney, formatPercent } from './format';
import { ConfirmDialog, Overlay } from './Overlay';
import { ThemeSelect } from './ThemeSelect';
import { useToast } from './Toast';

/** Development-only page (#/demo/_ui) showing every base component. Made-up values. */
export default function UiGallery() {
  const [value, setValue] = useState(48215.37);
  const [seg, setSeg] = useState<'category' | 'asset'>('category');
  const [sw, setSw] = useState(true);
  const [check, setCheck] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [weight, setWeight] = useState(52.4);
  const toast = useToast();
  const now = new Date();
  const yesterday = new Date(now.getTime() - 86400000);

  return (
    <div className="page gallery">
      <Card title="Animated number">
        <div className="gallery-hero num">
          <AnimatedNumber value={value} format={(n) => formatMoney(n)} render={(n) => renderHeroMoney(n)} live />
        </div>
        <div className="gallery-row">
          <Button onClick={() => setValue((v) => v + 1204.1)}>+ €1,204.10</Button>
          <Button onClick={() => setValue((v) => v - 3102.11)}>− €3,102.11</Button>
          <Button onClick={() => setValue(5)}>Set 5</Button>
          <Button onClick={() => setValue(0)}>Set 0</Button>
          <Button onClick={() => setValue(10000)}>Set 10,000</Button>
        </div>
      </Card>

      <div className="gallery-grid">
        <StatTile label="Invested" value={41200} format={(n) => formatMoney(n)} caption="since first buy" />
        <StatTile label="Sold / received" value={1850.5} format={(n) => formatMoney(n)} caption="sells, dividends, interest" />
        <StatTile label="Current value" value={value} format={(n) => formatMoney(n)} caption="at current prices" />
        <StatTile label="Result" value={3102.11} format={(n) => formatMoney(n, 'EUR', { sign: true })} caption="value + sold − invested" tone="positive" />
      </div>

      <Card title="Badges and chips">
        <div className="gallery-row">
          <ResultBadge value={1204.1} percent={6.88} />
          <ResultBadge value={-88.4} percent={-2.4} />
          <ResultBadge value={0} percent={0} size="sm" />
          <CategoryChip category="investment" />
          <CategoryChip category="cash" />
          <CategoryChip category="other" />
          <CategoryChip category="liability" />
        </div>
        <div className="gallery-row">
          <PriceChip info={{ source: 'yahoo', priceTime: now.toISOString(), fetchedAt: now.toISOString(), stale: false, manual: false }} />
          <PriceChip info={{ source: 'eodhd', priceTime: yesterday.toISOString(), fetchedAt: now.toISOString(), stale: false, manual: false }} />
          <PriceChip info={{ source: 'eodhd', priceTime: yesterday.toISOString(), fetchedAt: yesterday.toISOString(), stale: true, manual: false }} />
          <PriceChip info={{ source: 'manual', priceTime: yesterday.toISOString(), fetchedAt: yesterday.toISOString(), stale: false, manual: true }} />
          <PriceChip info={null} />
        </div>
      </Card>

      <Card title="Buttons">
        <div className="gallery-row">
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Delete</Button>
          <Button variant="primary" loading>
            Saving
          </Button>
          <Button compact icon={RefreshCw}>
            Refresh
          </Button>
          <Button iconOnly icon={RefreshCw} aria-label="Refresh prices" />
        </div>
      </Card>

      <Card title="Inputs">
        <div className="gallery-grid">
          <Input label="Name" placeholder="Demo World Equity" />
          <Input label="Total paid" prefix="€" numeric defaultValue="885.00" hint="Fees included" />
          <Input label="Quantity" numeric defaultValue="-1" error="Must be greater than 0" />
          <Select label="Account" defaultValue="b">
            <option value="b">Demo Broker</option>
            <option value="d">Demo Metals</option>
          </Select>
        </div>
        <div className="gallery-row">
          <Switch checked={sw} onChange={setSw} label="Include vehicle in total" />
          <Checkbox checked={check} onChange={setCheck} label="I saved it somewhere safe" />
        </div>
        <SegmentedControl
          label="Allocation"
          options={[
            { value: 'category', label: 'Category' },
            { value: 'asset', label: 'Asset' },
          ]}
          value={seg}
          onChange={setSeg}
        />
        <ThemeSelect />
      </Card>

      <Card title="Range bars">
        <div className="gallery-stack">
          <RangeBar value={weight} target={50} />
          <RangeBar value={100 - weight} target={30} category="cash" />
          <Button compact onClick={() => setWeight((w) => (w > 50 ? 31.2 : 64.8))}>
            Change weights ({formatPercent(weight)})
          </Button>
        </div>
      </Card>

      <Card title="Table">
        <Table
          caption="Example rows"
          rowKey={(r) => r.name}
          columns={[
            { key: 'name', header: 'Name', render: (r) => r.name },
            { key: 'value', header: 'Value', align: 'right', render: (r) => <Money value={r.value} /> },
            { key: 'result', header: 'Result', align: 'right', render: (r) => <ResultBadge value={r.result} size="sm" animate={false} /> },
          ]}
          rows={[
            { name: 'Demo World Equity', value: 1305.15, result: 100.0 },
            { name: 'Demo Europe Equity', value: 574.2, result: 50.4 },
            { name: 'Demo loan', value: -1500, result: 0 },
          ]}
          onRowClick={(r) => toast.show({ message: `Clicked ${r.name}` })}
        />
      </Card>

      <Card title="Overlays and toasts">
        <div className="gallery-row">
          <Button onClick={() => setDialog(true)}>Open dialog / sheet</Button>
          <Button variant="danger" onClick={() => setConfirm(true)}>
            Delete entry…
          </Button>
          <Button onClick={() => toast.show({ message: 'Entry deleted', tone: 'success', action: { label: 'Undo', onClick: () => undefined } })}>
            Show toast
          </Button>
        </div>
      </Card>

      <Callout tone="info">Approximate amount — the provider&apos;s interest timing and rounding may differ.</Callout>
      <Callout tone="warning" title="1 price is stale">
        Using the last close from yesterday.
      </Callout>
      <Callout tone="danger" action={<Button compact>Retry</Button>}>
        Prices could not be fetched.
      </Callout>

      <Card>
        <EmptyState icon={Inbox} title="No assets yet" action={<Button variant="primary">Add your first asset</Button>}>
          Add your first asset or import your data.
        </EmptyState>
      </Card>

      <Card title="Skeleton">
        <div className="gallery-stack">
          <Skeleton height={56} width="60%" />
          <Skeleton height={16} />
          <Skeleton height={16} width="80%" />
        </div>
      </Card>

      <Overlay
        open={dialog}
        onClose={() => setDialog(false)}
        title="Add entry"
        footer={
          <>
            <Button onClick={() => setDialog(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => setDialog(false)}>
              Save
            </Button>
          </>
        }
      >
        <Input label="Date" type="date" defaultValue="2026-12-20" />
        <Input label="Amount" prefix="€" numeric defaultValue="100.00" />
      </Overlay>
      <ConfirmDialog
        open={confirm}
        title="Delete this buy of 3.2 WRLD on 2026-12-01?"
        confirmLabel="Delete"
        danger
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          toast.show({ message: 'Entry deleted', tone: 'success' });
        }}
      >
        <p className="muted">It disappears from your list. The change is kept in the audit log.</p>
      </ConfirmDialog>
    </div>
  );
}
