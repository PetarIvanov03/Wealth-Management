import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes } from 'react-router';
import { PortfolioProvider } from '../app/PortfolioContext';
import type { DataSource } from '../data/DataSource';
import { DataSourceProvider } from '../data/DataSourceContext';
import { generateDemoSnapshots } from '../data/demo/demoSnapshots';
import { loadDemo } from '../data/demo/loadDemo';
import type { Asset, Entry } from '../data/types';
import { Assets } from '../screens/Assets';
import { AssetSheet } from '../screens/AssetSheet';
import { EntrySheet } from '../screens/EntrySheet';
import { History } from '../screens/History';
import { Overview } from '../screens/Overview';
import { SurfaceProvider, type Surface } from '../screens/shared';
import type { SheetState } from '../screens/useDraft';
import { Appearance } from '../ui/Appearance';
import { AppShell } from '../ui/AppShell';
import { CountUpProvider } from '../ui/AnimatedNumber';
import { Callout, Card, Skeleton } from '../ui/components';
import { formatDate } from '../ui/format';
import { ReportLink, Version } from '../ui/ReportLink';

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
          <Skeleton height={44} width="62%" />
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
  const [entrySheet, setEntrySheet] = useState<SheetState & { assetId?: string; entry?: Entry }>({ open: false });
  const [assetSheet, setAssetSheet] = useState<SheetState & { asset?: Asset }>({ open: false });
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
        {(location) => (
          <Routes location={location}>
            <Route index element={<Overview />} />
            <Route path="assets" element={<Assets />} />
            <Route path="assets/:id" element={<Assets />} />
            <Route path="groups/:id" element={<Assets />} />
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
        )}
      </AppShell>
      <EntrySheet {...entrySheet} onClose={() => setEntrySheet((s) => ({ ...s, open: false }))} onReopen={() => setEntrySheet((s) => ({ ...s, open: true, resumed: true }))} />
      <AssetSheet {...assetSheet} onClose={() => setAssetSheet((s) => ({ ...s, open: false }))} onReopen={() => setAssetSheet((s) => ({ ...s, open: true, resumed: true }))} />
    </SurfaceProvider>
  );
}

function DemoSettings() {
  return (
    <div className="page settings">
      <Appearance />
      <Card title="About">
        <p>Wealth Management demo. Every name, ticker and amount is made up, and prices are fixed demo values.</p>
        <p className="muted">Changes you make here live only in this tab and are lost on reload. The demo has no login, backup or import.</p>
        <ReportLink />
        <Version />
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
