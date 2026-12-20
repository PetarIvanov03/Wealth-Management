import { Shield } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { PortfolioProvider } from '../app/PortfolioContext';
import { LockProvider, SessionProvider, useLock, useSession } from '../app/session';
import { syncAssetTypes } from '../app/syncAssetTypes';
import { useAutoLock } from '../app/useAutoLock';
import { DataSourceProvider } from '../data/DataSourceContext';
import { getSupabaseClient } from '../data/supabase/client';
import { isSupabaseConfigured } from '../data/supabase/env';
import { SupabaseDataSource } from '../data/supabase/SupabaseDataSource';
import type { Asset, Entry } from '../data/types';
import { AccessLayout, ChangePassword, Login, Recover, Setup, Unlock } from '../screens/access/AccessScreens';
import { AssetDetail } from '../screens/AssetDetail';
import { Assets } from '../screens/Assets';
import { AssetSheet } from '../screens/AssetSheet';
import { EntrySheet } from '../screens/EntrySheet';
import { GroupDetail } from '../screens/GroupDetail';
import { History } from '../screens/History';
import { ImportScreen } from '../screens/ImportScreen';
import { Overview } from '../screens/Overview';
import { Settings } from '../screens/Settings';
import { SurfaceProvider, type Surface } from '../screens/shared';
import { CountUpProvider } from '../ui/AnimatedNumber';
import { AppShell } from '../ui/AppShell';
import { Callout, Card, Skeleton } from '../ui/components';
import { useToast } from '../ui/Toast';

/** The real app: login → (change password) → setup or unlock → app. */
export function RealRoot() {
  if (!isSupabaseConfigured()) {
    return (
      <AccessLayout title="Not configured" subtitle="This build has no Supabase URL or anon key.">
        <Callout tone="warning">Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (frontend/.env.local locally, GitHub Actions variables in production).</Callout>
        <p className="access__foot">
          <Link to="/demo">Open the demo</Link>
        </p>
      </AccessLayout>
    );
  }
  return (
    <SessionProvider db={getSupabaseClient()}>
      <LockProvider>
        <Gate />
      </LockProvider>
    </SessionProvider>
  );
}

function Splash() {
  return (
    <main className="access page" aria-busy="true">
      <Skeleton height={40} width={160} />
      <Skeleton height={48} />
    </main>
  );
}

function Gate() {
  const { status, info } = useSession();
  const { keys, keysError, unlocked } = useLock();
  const location = useLocation();
  if (status === 'loading') return <Splash />;
  if (!info) return <Login />;
  if (info.mustChangePassword) return <ChangePassword />;
  if (keysError) {
    return (
      <AccessLayout title="Something went wrong">
        <Callout tone="danger">{keysError}</Callout>
      </AccessLayout>
    );
  }
  if (keys === undefined) return <Splash />;
  if (keys === null) return <Setup />;
  if (!unlocked) return location.pathname === '/recover' ? <Recover /> : <Unlock />;
  return <UnlockedApp />;
}

function UnlockedApp() {
  const { db, info, signOut } = useSession();
  const { holder, epoch, lock } = useLock();
  const toast = useToast();
  const ds = useMemo(() => new SupabaseDataSource(db, holder), [db, holder]);
  const [ready, setReady] = useState(false);
  const [entrySheet, setEntrySheet] = useState<{ open: boolean; assetId?: string; entry?: Entry }>({ open: false });
  const [assetSheet, setAssetSheet] = useState<{ open: boolean; asset?: Asset }>({ open: false });

  useAutoLock(true, () => {
    lock();
    toast.show({ message: 'Locked after 5 minutes without activity' });
  });

  // Asset types come from code: make sure this account has the current ones.
  useEffect(() => {
    let alive = true;
    syncAssetTypes(ds)
      .catch((e: unknown) => toast.show({ message: `Asset types could not be updated: ${e instanceof Error ? e.message : String(e)}`, tone: 'danger' }))
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [ds, toast]);

  const surface = useMemo<Surface>(
    () => ({ base: '', demo: false, openEntry: (o) => setEntrySheet({ open: true, ...o }), openAsset: (o) => setAssetSheet({ open: true, ...o }) }),
    [],
  );

  const shell = (children: React.ReactNode) => (
    <AppShell basePath="" user={info ? { username: info.username, role: info.role } : null} onLock={lock} onLogout={() => void signOut()} onAdd={() => surface.openEntry()}>
      {children}
    </AppShell>
  );

  if (!ready) return shell(<Card><Skeleton height={56} width="60%" /></Card>);

  return (
    <DataSourceProvider value={ds}>
      <PortfolioProvider key={epoch} autoSnapshot onSnapshotError={(m) => toast.show({ message: m, tone: 'danger' })}>
        <CountUpProvider key={epoch}>
          <SurfaceProvider value={surface}>
            {shell(
              <Routes>
                <Route index element={<Overview />} />
                <Route path="assets" element={<Assets />} />
                <Route path="assets/:id" element={<AssetDetail />} />
                <Route path="groups/:id" element={<GroupDetail />} />
                <Route path="history" element={<History />} />
                <Route path="settings" element={<Settings />} />
                <Route path="import" element={<ImportScreen />} />
                <Route path="admin/*" element={info?.role === 'admin' ? <AdminPlaceholder /> : <Navigate to="/" replace />} />
                <Route path="recover" element={<Navigate to="/" replace />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>,
            )}
            <EntrySheet open={entrySheet.open} assetId={entrySheet.assetId} entry={entrySheet.entry} onClose={() => setEntrySheet((s) => ({ ...s, open: false }))} />
            <AssetSheet open={assetSheet.open} asset={assetSheet.asset} onClose={() => setAssetSheet((s) => ({ ...s, open: false }))} />
          </SurfaceProvider>
        </CountUpProvider>
      </PortfolioProvider>
    </DataSourceProvider>
  );
}

function AdminPlaceholder() {
  return (
    <Card title="Admin">
      <p className="row">
        <Shield size={18} strokeWidth={1.75} aria-hidden="true" /> The admin area needs the admin Edge Function.
      </p>
    </Card>
  );
}
