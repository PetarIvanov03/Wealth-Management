# Wealth Management

A private, single-user web app that gathers all assets in one place and calculates net worth. Currency: **EUR only** (no conversions except GBP→EUR for GBP-quoted instruments and the gold price if an API returns USD/oz).

Personal data (holdings, seed) lives in `../Wealth-Management-Private/`. Read it when a task needs real positions; never copy it into this repo. The full specification and schema notes are there too (`spec.md`, `db-schema.md`).

## Architecture

- **Frontend**: React + Vite on **GitHub Pages**, `HashRouter` (SPA on static hosting). Planned in `frontend/`.
- **Backend**: **Supabase** (Postgres, Auth, RLS, Edge Functions). No server of our own. A free project pauses after 7 days of inactivity.
- **Auth**: email + password; sign-ups are turned off once the account exists. RLS on every table.
- The repo is **public**. Never commit a `service_role` / secret key, API keys, the passphrase, real holdings or data exports. API keys live only in Supabase secrets.

## Categories

- **ETF**: trades (date, instrument, quantity, unit price). Value = quantity × latest price (× FX rate for GBP).
- **Gold**: bars by product (grams per unit). Value = quantity × grams_per_unit × spot EUR/g × (1 − buyback_discount_pct/100). 1 troy ounce = 31.1035 g. The discount is entered by hand per product.
- **Cash**, **car** (toggle `include_in_total`), **other**: manual values with history (`valuations`).
- **Liabilities**: loans, leasing; subtracted.
- **Pies**: instruments grouped with target weights; positions keep an optional `pie_id`. Dashboard shows pie value, P/L and current vs. target weights.

## Databases and environments

| Where | What | Data | Used by |
| :-- | :-- | :-- | :-- |
| Local Supabase stack (Docker, `npx supabase start`) | development database | made-up, from `supabase/seed.sql` | `feature/*`, `develop`, `release/*` |
| Supabase cloud project | production | real, created in the app; real seed from the private repo | `main` |

- The Supabase CLI runs through `npx supabase ...` (not installed globally). Local Studio: http://127.0.0.1:54323.
- Schema = `supabase/migrations/*.sql`, applied in filename order. `npx supabase db reset` rebuilds the local database from migrations + `supabase/seed.sql`.
- **Until a migration is applied to production it may be edited in place** (the schema is still a draft). After that, every change is a **new** migration file; never edit an applied one.
- Production gets migrations only through `npx supabase db push` (or the SQL Editor), run by the user, before the release merge into `main`.
- `supabase/seed.sql` is made-up data and never runs on production. It includes a local-only test user.
- Do not change `supabase/config.jsonc` without asking.

## Database schema (`supabase/migrations/`; do not change it without asking)

- `user_keys(user_id, kdf_salt, kdf_iterations, wrapped_dek)`
- `accounts(kind: broker|dealer|bank|physical|other)`, `instruments(asset_type: etf|gold, symbol, exchange, api_symbol unique per user, isin, currency)`, `gold_products(grams_per_unit, buyback_discount_pct)`, `pies`, `pie_slices(target_weight_pct)`
- `transactions(account_id, instrument_id, pie_id?, gold_product_id?, tx_type: buy|sell, tx_date, payload)`
- `manual_assets(kind: cash|car|liability|other, include_in_total, is_archived, payload)`, `valuations(asset_id, valuation_date, payload)`
- `snapshots(snapshot_month = 1st of month, unique per user, payload)`
- `manual_prices(user_id, api_symbol, price, currency)`
- `price_cache(api_symbol pk, price, currency, price_time, source)`, `fx_cache(base, quote, rate, rate_date)`: shared, no `user_id`, read-only for `authenticated`, written only by the Edge Function with `service_role`.

RLS: policy `own_rows` (`user_id = (select auth.uid())`) on every personal table. Every insert relies on `user_id default auth.uid()`.

Payload contents (JSON before encryption):
- `transactions`: `{ quantity, unitPrice, priceCurrency, fxRateToEur, totalEur, feesEur, note }`. For gold, `quantity` = number of bars of the product. `unitPrice` is in the instrument's currency; `totalEur` is what was actually paid incl. FX fees.
- `manual_assets`: `{ name, note }` (names are encrypted, so sort/search in the browser)
- `valuations`: `{ amountEur, note }`
- `snapshots`: `{ netWorth, investments, cash, liabilities, byCategory, byInstrument }`

## Encryption (browser, Web Crypto)

- AES-GCM; ciphertext format `v1:<iv base64>:<ciphertext base64>`. The `v1` prefix allows changing the format later.
- **Encrypted**: quantities, grams, purchase prices, cash amounts, car value, liabilities, manual asset names, notes. **Plain**: tickers, asset types, dates, market prices, ids, user_id.
- Separate **passphrase** (not the login password): minimum 12 characters with a strength indicator; recommend 4–5 random words in a password manager. Forgotten = data lost.
- **Two keys**: random DEK encrypts data; KEK = PBKDF2-SHA256(passphrase, random salt from `user_keys`, 600,000 iterations) wraps the DEK. Changing the passphrase re-wraps only the DEK.
- Wrong passphrase → decryption fails → show "Wrong passphrase".
- Key only in memory as a **non-extractable** `CryptoKey`; never in localStorage. Auto-lock on tab close and after 15 min of inactivity.
- Consequence: all totals and aggregations are computed in the browser. The monthly snapshot is created by the client on the first open of a month if none exists (no pg_cron).

## Price flow

- On open the app calls the Edge Function **`get-quotes`**. Cache TTL 30 min (`price_cache`, `fx_cache`, one row per symbol, overwritten in place).
- Priority: fresh cache → new API price → stale cache (show "as of HH:MM") → `manual_prices`.
- Sources: EODHD (ETFs, primary; free 20 req/day), Yahoo Finance (fallback, unofficial), MetalCharts or API Ninjas (gold, EUR/g), Frankfurter (GBP→EUR, ECB).
- The ETF API must cover Xetra, LSE and Euronext Amsterdam.
- **GBX**: if a price comes in pence, divide by 100 and store as GBP.
- No price history. pg_cron is optional, only to keep the project from pausing.

## Calculation rules

- **Average cost**: a sell reduces the quantity; the average price stays the same.
- Investments = ETF + gold (+ car if included). Net worth = ETF + gold + cash + (car if `include_in_total`) − liabilities.
- P/L vs. purchase price, computed on every open.

## Branching (Gitflow)

| Branch | From | Merges into | Purpose |
| :-- | :-- | :-- | :-- |
| `main` | — | — | Production: what is deployed to GitHub Pages. Only release and hotfix merges. |
| `develop` | `main` | — | Integration; the default branch and the base for PRs. |
| `feature/<name>` | `develop` | `develop` | One feature or fix per branch. |
| `release/<version>` | `develop` | `main` and `develop` | Final checks and version bump before a release; tag `v<version>` on `main`. |
| `hotfix/<name>` | `main` | `main` and `develop` | Urgent fix to production. |

- Never commit directly to `main` or `develop`; work on a `feature/*` (or `hotfix/*`) branch and merge through a PR.
- Merges into `main` use merge commits (no squash), so `main` and `develop` stay comparable.
- A release that changes the database needs its migration run in Supabase **before** the merge into `main`. Say so in the PR and wait for the user to confirm.
- After a schema change, the private repo's `seed.sql` must still run against it; update it there in the same step.

## Ask first (always)

1. **Commit.** Never on your own, not even at the end of a task. Show what changed, propose a message, ask. Commit only when the user says so. One approval = one commit.
   **Push** needs no extra approval: push every approved commit right away (`git push -u origin <branch>`), on any branch except `main`. Never push to `main` (a `pre-push` hook and `.claude/settings.json` block it) and never use `--no-verify`. Never open or merge a pull request; the user does that, and a merge into `main` deploys.
2. **Database schema and RLS.** Any change to tables, columns, constraints or policies: explain what breaks and the migration, then wait.
3. **Encryption.** Any change to the algorithm, key derivation, iterations, payload format, the `v1` prefix or what is encrypted: existing ciphertext must stay readable. Explain and wait.
4. **When unsure**, ask one short question with your recommendation first.

Before editing, check `git status`: leave the user's own uncommitted work alone.

## Working with the user

- Reply in Bulgarian, short. Code, comments, commits and docs in English.
- Plan as a task list, then do it. Report honestly what was verified and what was not.
- **No real data in the repo or in screenshots.** Examples use made-up tickers and amounts; screenshots come only from a demo build with made-up data.
- Keep the code small, no speculative features, no extra dependencies without asking.
