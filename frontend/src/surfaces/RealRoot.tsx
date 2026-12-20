import { isSupabaseConfigured } from '../data/supabase/env';

/** The real app (login required). Sign-in, setup and unlock come in later steps. */
export function RealRoot() {
  return (
    <main className="placeholder">
      <h1>Wealth Management</h1>
      <p>Sign-in comes in a later step.</p>
      <p className="muted">
        Supabase: {isSupabaseConfigured() ? 'configured' : 'not configured (copy frontend/.env.example to .env.local)'}
      </p>
      <p>
        <a href="#/demo">Open the demo</a>
      </p>
    </main>
  );
}
