import { SegmentedControl } from './components';
import { usePreferences, type ThemePreference } from './preferences';

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

export function ThemeSelect() {
  const { theme, setTheme } = usePreferences();
  return <SegmentedControl label="Theme" options={OPTIONS} value={theme} onChange={setTheme} />;
}
