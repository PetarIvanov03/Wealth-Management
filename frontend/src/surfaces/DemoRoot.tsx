import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes } from 'react-router';
import { PortfolioProvider } from '../app/PortfolioContext';
import type { DataSource } from '../data/DataSource';
import { DataSourceProvider } from '../data/DataSourceContext';
import { generateDemoSnapshots } from '../data/demo/demoSnapshots';
import { loadDemo } from '../data/demo/loadDemo';
import type { Asset, Entry } from '../data/types';
import { AssetDetail } from '../screens/AssetDetail';
import { Assets } from '../screens/Assets';
import { AssetSheet } from '../screens/AssetSheet';
import { EntrySheet } from '../screens/EntrySheet';
import { GroupDetail } from '../screens/GroupDetail';
import { History } from '../screens/History';
import { Overview } from '../screens/Overview';
import { SurfaceProvider, type Surface } from '../screens/shared';
import { AppShell } from '../ui/AppShell';
import { CountUpProvider } from '../ui/AnimatedNumber';
import { Callout, Card, Skeleton } from '../ui/components';
import { formatDate } from '../ui/format';
import { ReportLink } from '../ui/ReportLink';
import { ThemeSelect } from '../ui/ThemeSelect';

// Component gallery for development only; not part of production builds.
const UiGallery = import.meta.env.DEV ? lazy(() => import('../ui/UiGallery')) : null;

/** #/demo: the app on DemoDataSource. No login, no unlock, no Supabase, no price APIs. */
export function DemoRoot() {
  const [ds, setDs] = useState<DataSource | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const today = formatDate(new Date());
      const d = await loadDemo(today);
      await generateDemoSnapshots(d, today);
      return d;
    })().then(
      (d) => !cancelled && setDs(d),
      (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (error || !ds) {
    return (
      <AppShell basePath="/demo" demo>
        {error ? (
          <Callout tone="danger" title="The demo could not load">
            {error}
          </Callout>
        ) : (
          <Card>
            <Skeleton height={56} width="60%" />
          </Card>
        )}
      </AppShell>
    );
  }

  return (
    <DataSourceProvider value={ds}>
      <PortfolioProvider>
        <CountUpProvider>
          <DemoApp />
        </CountUpProvider>
      </PortfolioProvider>
    </DataSourceProvider>
  );
}

function DemoApp() {
  const [entrySheet, setEntrySheet] = useState<{ open: boolean; assetId?: string; entry?: Entry }>({ open: false });
  const [assetSheet, setAssetSheet] = useState<{ open: boolean; asset?: Asset }>({ open: false });
  const surface = useMemo<Surface>(
    () => ({
      base: '/demo',
      demo: true,
      openEntry: (o) => setEntrySheet({ open: true, ...o }),
      openAsset: (o) => setAssetSheet({ open: true, ...o }),
    }),
    [],
  );

  return (
    <SurfaceProvider value={surface}>
      <AppShell basePath="/demo" demo onAdd={() => surface.openEntry()}>
        <Routes>
          <Route index element={<Overview />} />
          <Route path="assets" element={<Assets />} />
          <Route path="assets/:id" element={<AssetDetail />} />
          <Route path="groups/:id" element={<GroupDetail />} />
          <Route path="history" element={<History />} />
          <Route path="settings" element={<DemoSettings />} />
          {UiGallery && (
            <Route
              path="_ui"
              element={
                <Suspense fallback={null}>
                  <UiGallery />
                </Suspense>
              }
            />
          )}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AppShell>
      <EntrySheet open={entrySheet.open} assetId={entrySheet.assetId} entry={entrySheet.entry} onClose={() => setEntrySheet((s) => ({ ...s, open: false }))} />
      <AssetSheet open={assetSheet.open} asset={assetSheet.asset} onClose={() => setAssetSheet((s) => ({ ...s, open: false }))} />
    </SurfaceProvider>
  );
}

function DemoSettings() {
  return (
    <div className="page settings">
      <h1 className="page-title">Settings</h1>
      <Card title="Appearance">
        <ThemeSelect />
      </Card>
      <Card title="About">
        <p>Wealth Management demo. Every name, ticker and amount is made up, and prices are fixed demo values.</p>
        <p className="muted">Changes you make here live only in this tab and are lost on reload. The demo has no login, backup or import.</p>
        <ReportLink />
      </Card>
    </div>
  );
}

function NotFound() {
  return (
    <Card title="Not found">
      <p>
        This page does not exist. <Link to="/demo">Back to the overview</Link>
      </p>
    </Card>
  );
}
