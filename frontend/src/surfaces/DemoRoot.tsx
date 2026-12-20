import { lazy, Suspense, useEffect, useState } from 'react';
import { Route, Routes } from 'react-router';
import type { DataSource } from '../data/DataSource';
import { DataSourceProvider } from '../data/DataSourceContext';
import { loadDemo } from '../data/demo/loadDemo';
import { AppShell } from '../ui/AppShell';
import { CountUpProvider } from '../ui/AnimatedNumber';
import { Callout, Card, Skeleton } from '../ui/components';
import { ThemeSelect } from '../ui/ThemeSelect';
import { useToast } from '../ui/Toast';

// Component gallery for development only; not part of production builds.
const UiGallery = import.meta.env.DEV ? lazy(() => import('../ui/UiGallery')) : null;

/** #/demo: the app on DemoDataSource. No login, no unlock, no Supabase, no price APIs. */
export function DemoRoot() {
  const [ds, setDs] = useState<DataSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    let cancelled = false;
    loadDemo().then(
      (d) => !cancelled && setDs(d),
      (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AppShell basePath="/demo" demo onAdd={() => toast.show({ message: 'Entry forms come in a later step.' })}>
      {error ? (
        <Callout tone="danger" title="The demo could not load">
          {error}
        </Callout>
      ) : !ds ? (
        <Card>
          <Skeleton height={56} width="60%" />
        </Card>
      ) : (
        <DataSourceProvider value={ds}>
          <CountUpProvider>
            <Routes>
              <Route index element={<Placeholder title="Overview" />} />
              <Route path="assets/*" element={<Placeholder title="Assets" />} />
              <Route path="history" element={<Placeholder title="History" />} />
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
              <Route path="*" element={<Placeholder title="Not found" />} />
            </Routes>
          </CountUpProvider>
        </DataSourceProvider>
      )}
    </AppShell>
  );
}

function Placeholder({ title }: { title: string }) {
  return (
    <div className="page">
      <Card title={title}>
        <p className="muted">This screen comes in a later step.</p>
      </Card>
    </div>
  );
}

function DemoSettings() {
  return (
    <div className="page">
      <Card title="Appearance">
        <ThemeSelect />
      </Card>
    </div>
  );
}
