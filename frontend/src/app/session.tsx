import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { UserKeyMaterial } from '../crypto/crypto';
import { sessionInfo, type SessionInfo } from '../data/supabase/auth';
import { loadUserKeys } from '../data/supabase/keys';
import type { KeyHolder } from '../data/supabase/SupabaseDataSource';

// Session (login) and lock state (the DEK). The login session persists; the DEK
// lives only in memory, so every open or reload starts locked.

interface SessionState {
  db: SupabaseClient;
  status: 'loading' | 'ready';
  session: Session | null;
  info: SessionInfo | null;
  signOut(): Promise<void>;
}

const SessionCtx = createContext<SessionState | null>(null);

export function SessionProvider({ db, children }: { db: SupabaseClient; children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready'>('loading');
  useEffect(() => {
    let alive = true;
    void db.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      setStatus('ready');
    });
    const { data } = db.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setStatus('ready');
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, [db]);
  const signOut = useCallback(async () => {
    await db.auth.signOut();
  }, [db]);
  const value = useMemo(() => ({ db, status, session, info: sessionInfo(session), signOut }), [db, status, session, signOut]);
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession(): SessionState {
  const s = useContext(SessionCtx);
  if (!s) throw new Error('useSession must be used inside a SessionProvider');
  return s;
}

interface LockState {
  /** user_keys row: undefined while loading, null before the first-run setup. */
  keys: UserKeyMaterial | null | undefined;
  keysError: string | null;
  setKeys(keys: UserKeyMaterial): void;
  unlocked: boolean;
  /** Shared with SupabaseDataSource; holds the non-extractable DEK while unlocked. */
  holder: KeyHolder;
  /** Increments on every unlock (remounts the app: count-up, fresh drafts). */
  epoch: number;
  unlock(dek: CryptoKey): void;
  lock(): void;
  reloadKeys(): Promise<void>;
}

const LockCtx = createContext<LockState | null>(null);

export function LockProvider({ children }: { children: ReactNode }) {
  const { db, info } = useSession();
  const holder = useRef<KeyHolder>({ current: null }).current;
  const [keys, setKeysState] = useState<UserKeyMaterial | null | undefined>(undefined);
  const [keysError, setKeysError] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const userId = info?.userId;

  const reloadKeys = useCallback(async () => {
    try {
      setKeysError(null);
      setKeysState(await loadUserKeys(db));
    } catch (e) {
      setKeysError(e instanceof Error ? e.message : String(e));
    }
  }, [db]);

  useEffect(() => {
    holder.current = null;
    setUnlocked(false);
    setKeysState(undefined);
    if (userId) void reloadKeys();
  }, [userId, reloadKeys, holder]);

  const unlock = useCallback(
    (dek: CryptoKey) => {
      holder.current = dek;
      setUnlocked(true);
      setEpoch((e) => e + 1);
    },
    [holder],
  );
  const lock = useCallback(() => {
    holder.current = null;
    setUnlocked(false);
  }, [holder]);

  const value = useMemo(
    () => ({ keys, keysError, setKeys: (k: UserKeyMaterial) => setKeysState(k), unlocked, holder, epoch, unlock, lock, reloadKeys }),
    [keys, keysError, unlocked, holder, epoch, unlock, lock, reloadKeys],
  );
  return <LockCtx.Provider value={value}>{children}</LockCtx.Provider>;
}

export function useLock(): LockState {
  const l = useContext(LockCtx);
  if (!l) throw new Error('useLock must be used inside a LockProvider');
  return l;
}
