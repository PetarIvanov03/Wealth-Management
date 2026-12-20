/** True when the build has a Supabase URL and anon key (frontend/.env.local or CI variables). */
export function isSupabaseConfigured(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
}
