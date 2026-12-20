import { useEffect, useState } from 'react';
import type { DataSource } from '../data/DataSource';
import { DataSourceProvider, useDataSource } from '../data/DataSourceContext';
import { loadDemo } from '../data/demo/loadDemo';

/** #/demo: the app on DemoDataSource. No login, no unlock, no Supabase, no price APIs. */
export function DemoRoot() {
  const [ds, setDs] = useState<DataSource | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    <>
      <div className="demo-banner" role="status">Demo — data is made up and not saved</div>
      <main className="placeholder">
        {error ? <p>{error}</p> : ds ? (
          <DataSourceProvider value={ds}>
            <DemoSummary />
          </DataSourceProvider>
        ) : (
          <p>Loading demo…</p>
        )}
      </main>
    </>
  );
}

function DemoSummary() {
  const ds = useDataSource();
  const [counts, setCounts] = useState<string | null>(null);
  useEffect(() => {
    void Promise.all([ds.accounts.list(), ds.assets.list(), ds.entries.list(), ds.groups.list()]).then(([a, s, e, g]) =>
      setCounts(`${a.length} accounts · ${s.length} assets · ${e.length} entries · ${g.length} groups`),
    );
  }, [ds]);
  return (
    <>
      <h1>Wealth Management</h1>
      <p>Demo data loaded: {counts ?? '…'}</p>
      <p className="muted">Screens come in a later step.</p>
    </>
  );
}
