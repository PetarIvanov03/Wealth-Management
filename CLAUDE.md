# Wealth Management

A private web app for a few users: each user gathers all their assets in one place and sees their net worth. Every user's data is encrypted in their own browser; the admin manages accounts but can never read anyone's data. Currency: **EUR only** (GBP→EUR only for GBP-quoted instruments).

Planning documents are kept outside this repo. If they are available in the session, follow them; never copy personal data here.

## Architecture

- **Frontend**: React + Vite on **GitHub Pages**, `HashRouter`. In `frontend/` (TypeScript strict, Vitest; `npm run typecheck`, `npm test`, `npm run test:local` against Docker, `npm run build`).
- **Backend**: **Supabase** (Postgres, Auth, RLS, Edge Functions `get-quotes` and `admin` in `supabase/functions/`). No server of our own. Local: `npx supabase functions serve`.
- **Surfaces** (one site): the app (login required), `#/admin` (admin role only), `#/demo` (no login, no database).
- **Data-source interface**: the app reads and writes only through it. Two implementations: `SupabaseDataSource` (real) and `DemoDataSource` (in memory, loads `sample-data/demo.json`, its dates moved by whole months so that it ends in the current one, changes lost on reload). Demo prices are constants in the `DemoDataSource` code with source "Demo"; the Import format has no price section and is the same for demo and real data. Anything added to one implementation is added to the other.
- **Demo** never calls Supabase or any price API; it shows a "Demo" banner and has no login, unlock, admin or backup.
- The repo is **public**. Never commit a `service_role` key, API keys, passphrases, production passwords, real holdings or data exports.

## Users, roles and secrets

- **Usernames only**: the UI asks for a username, mapped to `<username>@wm.local` for Supabase Auth. Lowercase letters, digits, `.`, `_`, `-`. No SMTP, no e-mails ever.
- Sign-ups are disabled; the **admin creates users**. Roles `user` / `admin` and `must_change_password` live in Auth `app_metadata` (not editable by users). Helper in policies: `(select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'`.
- Admin actions that need the service key (create, activate/deactivate = Auth ban, reset login password to a temporary one, full backup) go through the Edge Function `admin`, which checks the caller's role. Admin can import only into their own account (or test data in Docker), never into another user's.
- Three secrets per user: login password (admin can reset), **encryption passphrase** (only the user; admin cannot reset), **recovery code** (shown once; the only way back).

### Where secrets live

| Secret | Production | Local (Docker) |
| :-- | :-- | :-- |
| Price API keys | Supabase project secrets, `Deno.env.get` in functions | `supabase/functions/.env` (git-ignored; template `.env.example`) |
| Service role key | only inside Supabase | printed by `supabase start` |
| Supabase URL + anon key (public) | GitHub Actions variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | `frontend/.env.local` (git-ignored) |
| Access token + project ref (`db push` in CI) | GitHub Actions secrets | not needed |

## Asset types and valuation

- **Type codes are generic, never provider names**: `etf`, `gold`, `cash`, `savings_account`, `vehicle`, `liability`. The user's own names (e.g. of a broker account) live only in encrypted payloads.
- Asset types are defined **in code** and upserted by the app into `asset_types` (by `code`); never imported or seeded by SQL. Each has a `rules` jsonb: `valuation`, optional `formula`, `category` (investment | cash | other | liability), `sign`, `needsInstrument`, `priceSource`, `assetFields`, `entryTypes` (fields per entry type), `results`, `notice`. Validate rules with zod.
- **Valuation methods** (fixed set in code): `fixed_amount`, `quantity_x_price`, `quantity_x_price_discount`, `manual_valuation`, `interest_accrual`, `liability`. A new type that fits a method or formula needs no code change.
- **Formulas** run in a sandboxed expression library (e.g. filtrex). **Never `eval()` or `new Function()`.** Time-based logic (accrual, summing entries) stays in method code.
- Forms are generated from the rules and validated in the frontend (the database only sees ciphertext).
- Entry types (code): `buy`, `sell`, `deposit`, `withdraw`, `valuation`, `rate_change`, `dividend`, `interest`, `fee`, `split`, `transfer_in`, `transfer_out`.
- **Results wording — never "profit"**: Invested (buys/deposits, EUR incl. fees), Sold/received (sells/withdrawals, dividends, paid-out interest), Current value, **Result** = current value + sold − invested. Standalone fees count as invested.
- Net quantity = Σ buy − Σ sell. Gold value = quantity × gramsPerUnit × price/g × (1 − discountPct/100). `interest_accrual`: latest `valuation` anchor + deposits − withdrawals + interest accrued daily at the rate in effect (`rateKind` `apy`: `(1 + annualRatePct/100)^(1/365) − 1`; `nominal` or missing: `annualRatePct / 100 / 365`), with the type's notice in the UI.
- Net worth = Σ current value × sign over assets with `includeInTotal` (default true).

## Databases and environments

| Where | Used by | Data |
| :-- | :-- | :-- |
| Local Supabase stack in **Docker** (`npx supabase start`) | every branch except `main` | `supabase/seed.sql` test users + imported JSON |
| Supabase cloud project (the only one) | `main` | real, entered in the app or restored from an encrypted backup |

- Supabase CLI via `npx supabase ...`. Local Studio: http://127.0.0.1:54323. Local Edge Functions: `npx supabase functions serve`.
- Schema = `supabase/migrations/*.sql` only (no `schema.sql`). Check every migration with `npx supabase db reset` before merging to `develop`.
- **Migrations are append-only** (`v0.1.0` is released): never edit an applied one; every change is a new file.
- `supabase/seed.sql`: only local test users `admin` and `user` (`<username>@wm.local`, local-only passwords, role in `app_metadata`). Never on production. No portfolio rows (they need encryption).
- Portfolio test data comes from JSON in the **Import format** (`sample-data/demo.json`), loaded through the Import screen or the import script with a local test passphrase.
- Do not change `supabase/config.jsonc` without asking.

## Database schema (`supabase/migrations/`; do not change it without asking)

- `user_keys(user_id, kdf_salt, kdf_iterations, wrapped_dek, recovery_salt, wrapped_dek_recovery)`
- `accounts(name, kind)`, `asset_types(code, name, rules, sort_order)`, `instruments(symbol, exchange, api_symbol, isin, name, currency, price_source)`
- `assets(asset_type_id, account_id?, instrument_id?, payload, is_archived, sort_order)`, `entries(asset_id, entry_type, entry_date, payload)`
- `groups(kind, account_id?, name)`, `group_members(id, group_id, asset_id, target_weight_pct)`, unique `(group_id, asset_id)`
- `snapshots(snapshot_month, payload)`, `manual_prices(api_symbol, price, currency)`
- `price_cache`, `fx_cache`: shared, no `user_id`, read-only for `authenticated`, written only by `get-quotes` with `service_role`.
- `audit_log(user_id, table_name, row_id, action, old_payload, new_payload, changed_at)`: written only by the `security definer` trigger `write_audit_log` on `assets`, `entries`, `groups`, `group_members`, `accounts`, `instruments`, `asset_types` (actions `insert`, `update`, `soft_delete`). Only admins can read it (metadata; payloads stay ciphertext).
- `keepalive()`: `select 1`, executable by `anon`, called weekly by a scheduled GitHub Action.
- No `check` lists on `accounts.kind`, `entries.entry_type`, `groups.kind`: values come from code.
- **Every new table needs explicit `GRANT`s in its migration.** Production does not auto-grant new `public` tables to `anon` / `authenticated` / `service_role` (local Docker does, so a missing grant only fails in production). Grant only what the RLS policies allow; `anon` gets no table access (see `…_table_grants.sql`).
- `instruments.price_source` / `rules.priceSource` name the **official-base** source only (`eodhd`, `metalcharts`). `get-quotes` tries the freshness layer first for every symbol regardless of this value.

**RLS**
- Tables with `deleted_at` (`accounts`, `asset_types`, `instruments`, `assets`, `entries`, `groups`, `group_members`): `own_select` (own and not deleted), `own_insert`, `own_update` (own and not deleted). **No delete policy.**
- **Soft delete goes through `public.soft_delete(p_table text, p_id uuid)`** (`rpc/soft_delete`). A plain update of `deleted_at` fails RLS, because the updated row no longer passes `own_select`. The function is `security definer` with `set search_path = ''`, has a hard allowlist of the tables above, sets `deleted_at = now()` only where `id = p_id and user_id = auth.uid() and deleted_at is null`, and raises (`P0001`, HTTP 400) if no row matched (`42501` for a table outside the allowlist). Execute is revoked from `public` and `anon`, granted to `authenticated`. The audit trigger logs it as `soft_delete` with `user_id` = `auth.uid()`.
- `user_keys`: select, insert, update; no delete. `snapshots`: select, insert only (immutable). `manual_prices`: `own_rows` for all.

**Payloads** (JSON before encryption): `assets` `{ name, …assetFields, note }`; `entries` by type: `buy`/`sell` `{ quantity, unitPrice, priceCurrency, fxRateToEur, totalEur, feesEur, note }`, `deposit`/`withdraw`/`valuation`/`fee` `{ amountEur, note }`, `rate_change` `{ annualRatePct, rateKind, note }` (`rateKind` is `apy` or `nominal`; missing means `nominal`), `dividend`/`interest` `{ amountEur, amountOriginal, currency, note }`, `split` `{ ratio, note }`, `transfer_in`/`transfer_out` `{ quantity | amountEur, fromAccountId | toAccountId, note }`; `snapshots` `{ netWorth, investments, cash, other, liabilities, byCategory, byAsset }`.

## Encryption (browser, Web Crypto)

- AES-GCM; format `v1:<iv base64>:<ciphertext base64>`. The `v1` prefix allows changing the format later.
- **Encrypted**: names, quantities, grams, prices paid, amounts, rates, notes, per-asset settings. **Plain**: type codes, dates, ids, tickers, market prices, rules.
- Random **DEK** encrypts data. Wrapped by a KEK from PBKDF2-SHA256(passphrase, salt, 600,000 iterations) → `wrapped_dek`, and by a key from the **recovery code** (128-bit random, shown once) → `wrapped_dek_recovery`. Changing the passphrase or making a new recovery code re-wraps only the DEK.
- Passphrase: min 12 chars, strength indicator, "I saved it" checkbox. Wrong passphrase → "Wrong passphrase".
- DEK only in memory as a non-extractable `CryptoKey`, never in storage. **Lock** on every open/reload, after **5 min** of inactivity (a background tab counts), and on "Lock". The login session persists. An open or just closed form's draft is discarded on lock.
- **Backup / export** (always produced in the user's browser): encrypted backup (rows as stored, restorable) and plain export in the Import format.
- All totals are computed in the browser. The monthly snapshot is created on the first unlock of a month when the account has assets and no price is missing (`isCompleteForSnapshot`); missing months stay empty; snapshots never change.
- XSS is the main threat: strict CSP (meta tag), no third-party scripts, fonts or CDNs at runtime, minimal dependencies, never render user text as HTML.

## Seed / Import

- JSON with plain values: `accounts`, `instruments`, `assets`, `entries`, `groups` (groups carry their `members`). Every object has a local `key`; references use keys (`"asset": "a-wrld"`), mapped to new ids on import.
- Validated against the type rules (zod), encrypted, written through the data-source interface — like manual entry. No SQL from the browser, no database function that runs arbitrary SQL.
- Re-import only into an empty account, or with an explicit "append" confirmation. No merging.

## Price flow (option B)

- On open the app calls `get-quotes` (requires a signed-in user's JWT; the demo never calls it). Providers sit behind one adapter interface.
- Per symbol: fresh cache → **freshness layer** (Yahoo Finance for ETFs and `GBPEUR=X`, xaus.com for gold EUR/g; short timeout ~3 s, silent back-off ~1 h on failure) → **official base** (ETFs: EODHD, then Alpha Vantage; gold: MetalCharts, then API Ninjas; FX: Frankfurter/ECB) → stale cache with its time → `manual_prices`.
- Cache TTL per source: freshness layer 5–15 min; end-of-day sources at most once a day after the close; gold official ~hourly. The official base is refreshed on its own schedule so a fallback is always cached.
- Normalise every source the same way (GBX → GBP ÷ 100, gold in EUR/g) and sanity-check jumps against the last cached price.
- Each price shows its source and time ("Yahoo · 14:32", "EODHD · close 19 Dec") on the asset's own screen; the overview and the list show one time for all, and only what is wrong (no price, old, manual).
- Quotas scale with distinct instruments across all users (shared cache). Docker shares production quotas if it uses the same keys: call real APIs sparingly there.
- No broker APIs, ever.

## Soft delete and audit log

- Users never hard-delete; a deleted row disappears for them. Editing a past entry is allowed; the previous version stays in `audit_log`.

## CI/CD and keep-alive

- GitHub Actions: tests (valuation methods, rules validation, encryption module) on every branch. Merge to `main` → build + deploy to GitHub Pages and `supabase db push` to production.
- The number of a version (`2026.12.1`) is given by `.github/version.mjs` after a merge into `main`, with a tag and a release.
  Nobody types it, and that file is a copy, the same in all the apps: it is not changed here.
- Weekly scheduled action calls `rpc/keepalive` with the anon key so the free project never pauses.

## Look

- Colours, sizes and times are tokens in `frontend/src/styles/tokens.css`; no colour is written in a component. Light is the default in CSS, dark only under `[data-theme='dark']`: `public/theme.js` sets `data-theme` before the first picture (a file, because the CSP allows no inline script), `ui/preferences.tsx` keeps it and sets `data-layout` (`full` | `card`) and `--H/--P/--B` (card, portions, page) on `<html>`.
- Saved per device in `localStorage`: `wm.theme`, `wm.privacy`, `wm.look`. An unknown or missing value falls back to the default, so old copies keep working.
- Four widths (`ui/useMediaQuery.ts`, the same numbers in the CSS): under 768 px the phone; from 768 the tabs stand in the top bar, two columns, tables; from 1024 a side menu; from 1280 an asset opens beside the list, below that it is its own screen. The addresses are the same.
- Things open, close and change colour gradually, and everything respects `prefers-reduced-motion`.
- The two ends of the gradient (`--h1`, `--h2`, then `--tail-1`, `--tail-2` down the page) stand far apart. White text stands on `--h1` and `--h2`, so neither is lighter than the chosen colour.
- What has a bar can be pulled by it: `ui/drag.ts` is the one place for a finger or a mouse that moves something, `ui/Overlay.tsx` uses it for the sheets.
- Under 1024 px the four screens of the tab bar are pulled left and right (`ui/useScreenSwipe.ts`). The next screen is drawn beside this one, so `AppShell` takes its screens as a function of the address, and `<Routes>` gets that `location`. Nothing happens from the edges of the screen (they mean "back" on a phone), on the chart, in fields and in what scrolls sideways.
- What opens over the screen is a step in the history (`ui/useBackCloses.ts`, used by `ui/Overlay.tsx`): Back closes it first. A sheet closed with something typed in it can be opened again for 7 seconds (`screens/useDraft.ts`); the draft is only in memory and a lock discards it.
- No field takes the focus by itself on a phone (`focusesFields`). A refused save goes to the first wrong field (`focusFirstError`).
- Only fields and `code` can be selected; anything else that has to be copied gets a copy button.
- Deleting an entry asks nothing: "Undo" stands for 7 seconds. A deleted row cannot be reopened, so undo writes the same entry as a new one.

## Formats (UI is English only)

Dates `YYYY-MM-DD` in inputs/tables, `20 Dec 2026` in headings. Numbers `1,234.56`; money `€1,234.56` / `£1,234.56`; percentages 2 decimals. Display precision: money 2, shares up to 6, grams 4, FX 6; stored values keep full precision. Typed numbers (`parseNumber`): one comma or one dot is the decimal sign (`0,125` = `0.125`); thousands only with spaces, with both signs or with two commas.

## Branches

| Branch | From | Merges into | Purpose |
| :-- | :-- | :-- | :-- |
| `main` | — | — | Production: deployed to GitHub Pages, migrations pushed to production. Only release and hotfix merges. |
| `develop` | `main` | — | Integration; the base for PRs. |
| `feature/<name>` | `develop` | `develop` | One feature, fix or docs change per branch. |
| `release/<version>` | `develop` | `main` and `develop` | Stabilisation before a release, when one is needed. |
| `hotfix/<name>` | `main` | `main` and `develop` | Urgent fix to production. |
| `experiment/<name>` | `develop` | never | Trying uncertain ideas; no PR. |

- Never commit directly to `main` or `develop`; work on a `feature/*` (or `hotfix/*`, `experiment/*`) branch.
- **On your own `feature/*` branch commit and push without asking, once the checks pass.** On a `hotfix/*` or `experiment/*` branch ask first. Report what you committed and pushed.
- **Open PRs only into `develop`, and only after the user has said yes.** Before asking, show what changed and what was and was not checked. Never merge your own PRs; the user reviews and merges them. `develop` gets changes only through PRs.
- **`main` is the user's only:** never push to `main`, never open a PR into `main`, never merge into it. Release and hotfix merges into `main` are done by the user.
- Merges into `main` use merge commits (no squash), so `main` and `develop` stay comparable. A merge into `main` deploys and migrates production.
- Never force-push and never use `--no-verify`. Enforced by `.claude/settings.json` (deny rules) and a local `pre-push` hook.
- `.claude/hooks/guard.mjs` asks or refuses before a risky git command; it is a shared copy, not changed here.

## Ask first (always)

1. **Database schema and RLS.** Any change to tables, columns, constraints, policies or functions: explain what breaks and the migration, then wait.
2. **Encryption.** Any change to the algorithm, key derivation, iterations, payload format, the `v1` prefix or what is encrypted: existing ciphertext must stay readable. Explain and wait.
3. **When unsure**, ask one short question with your recommendation first.

Before editing, check `git status`: leave the user's own uncommitted work alone.

## Checks

```sh
cd frontend && npm ci && npm run typecheck && npm test && npm run build
npm run test:local     # against the local Docker stack
```

GitHub runs the tests on every branch (`.github/workflows/test.yml`).

## Documentation

| File | For | Keep in sync when |
| :-- | :-- | :-- |
| `README.md` | everyone, English | a feature, a limit, a setting or a setup step changes |
| `CLAUDE.md` | Claude Code, English | architecture or rules change |

The README has the same look in all the user's apps: centred header (icon, name, one bold line, badges), a note with the link to try it, pictures, then ✨ 🧱 🚀 🔁 📚 📁 🗺️ ⚠️ in this order; long text goes into `<details>`. Pictures come only from the demo, up to 200 KB each: `npm run screenshots` (`scripts/screenshots.mjs` says how), after a visible change.

## Working with the user

- Reply in Bulgarian, short. Code, comments, commits and docs in English.
- Plan as a task list, then do it. Report honestly what was verified and what was not.
- **No real data in this repo or in screenshots.** Examples use made-up tickers, names and amounts; screenshots come only from the demo.
- Keep the code small, no speculative features, no extra dependencies without asking.
