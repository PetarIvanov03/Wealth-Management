import { useId, useState } from 'react';
import { Card, Fold, SegmentedControl, Switch } from './components';
import { colour, COLOURS, type ColourId, type Look } from './look';
import { usePreferences, type ThemePreference } from './preferences';

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
const LAYOUTS: { value: Look['layout']; label: string }[] = [
  { value: 'full', label: 'Full screen' },
  { value: 'card', label: 'Card' },
];

type Choice = 'card' | 'portions' | 'page';

/** Theme, how the net worth is shown and the colours, for this device (ui-design.md §2.1, §4.6). */
export function Appearance() {
  const { theme, setTheme, look, setLook, privacy, setPrivacy } = usePreferences();
  const [open, setOpen] = useState<Choice | null>(null);
  const row = (choice: Choice, label: string) => (
    <ColourRow label={label} value={look[choice]} open={open === choice} onToggle={() => setOpen(open === choice ? null : choice)} onChange={(id) => setLook({ [choice]: id })} />
  );
  return (
    <Card title="Appearance" flush action={<SegmentedControl label="Theme" options={THEMES} value={theme} onChange={setTheme} />}>
      <div className="line line--choice">
        <span className="line__main line__name--plain">Net worth</span>
        <SegmentedControl label="Net worth" options={LAYOUTS} value={look.layout} onChange={(layout) => setLook({ layout })} />
      </div>
      {row('card', look.layout === 'full' ? 'Background' : 'Card')}
      {row('portions', 'Portions')}
      <Fold open={look.layout === 'card'}>{row('page', 'Background')}</Fold>
      <Switch row checked={privacy} onChange={setPrivacy} label="Hide amounts" />
    </Card>
  );
}

function ColourRow({ label, value, open, onToggle, onChange }: { label: string; value: ColourId; open: boolean; onToggle: () => void; onChange: (id: ColourId) => void }) {
  const id = useId();
  const chosen = colour(value);
  const dot = (hex: string) => <i className="colour" style={{ '--dot': hex } as React.CSSProperties} />;
  return (
    <>
      <button type="button" className="line line--link" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="line__main line__name--plain">{label}</span>
        <span className="colour-name">
          {chosen.name}
          {dot(chosen.hex)}
        </span>
      </button>
      <Fold open={open} id={id}>
        <div className="colours" role="radiogroup" aria-label={label}>
          {COLOURS.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={c.id === value} aria-label={c.name} title={c.name} onClick={() => onChange(c.id)}>
              {dot(c.hex)}
            </button>
          ))}
        </div>
      </Fold>
    </>
  );
}
