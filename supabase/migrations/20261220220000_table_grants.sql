-- Wealth Management: explicit table privileges for the Data API roles.
--
-- The initial schema relied on Supabase's automatic grants for new tables in
-- `public` (on locally by default). The production project does not grant them,
-- so `authenticated` had no SELECT/INSERT/UPDATE/DELETE and every request failed
-- with "permission denied" before RLS was even checked. This migration grants
-- exactly what the RLS policies allow, and nothing more. RLS stays the same.
--
-- It also removes TRUNCATE (which bypasses RLS), REFERENCES and TRIGGER from
-- `anon` and `authenticated`: the app never needs them.
--
-- GRANT and REVOKE are idempotent, so this is safe on databases that already
-- had the automatic grants (local Docker).

-- ===== Start from nothing for the client roles =====
revoke all privileges on all tables in schema public from anon, authenticated;

-- ===== Signed-in users (RLS limits every row to user_id = auth.uid()) =====
-- Soft-delete tables: no DELETE (soft delete goes through public.soft_delete).
grant select, insert, update on
  public.user_keys,
  public.accounts,
  public.asset_types,
  public.instruments,
  public.assets,
  public.entries,
  public.groups,
  public.group_members
to authenticated;

-- Snapshots are immutable.
grant select, insert on public.snapshots to authenticated;

-- Manual prices are a per-user cache, not history.
grant select, insert, update, delete on public.manual_prices to authenticated;

-- Shared market data and the audit log (admin_read policy: admins only).
grant select on public.price_cache, public.fx_cache, public.audit_log to authenticated;

-- `anon` gets no table access at all; it can only call public.keepalive().

-- ===== Edge Functions (get-quotes writes the shared cache, admin reads for the full backup) =====
grant all privileges on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
