<div align="center">

<img src="frontend/public/favicon.svg" width="88" alt="" />

# Wealth Management

**A private net worth tracker for a few people, encrypted in the browser.**<br />
ETFs, gold, cash, savings, a car, loans: all in one place. The database only ever sees ciphertext.

[![Try the demo](https://img.shields.io/badge/▶_try_the_demo-2456d6?style=for-the-badge)](https://petarivanov03.github.io/wealth-management/#/demo)
&nbsp;
[![Release](https://img.shields.io/github/v/release/PetarIvanov03/wealth-management?style=for-the-badge&color=62d08c)](https://github.com/PetarIvanov03/wealth-management/releases)
&nbsp;
[![Deploy](https://github.com/PetarIvanov03/wealth-management/actions/workflows/deploy.yml/badge.svg)](https://github.com/PetarIvanov03/wealth-management/actions/workflows/deploy.yml)

React &nbsp;·&nbsp; Vite &nbsp;·&nbsp; Supabase &nbsp;·&nbsp; Web Crypto &nbsp;·&nbsp; GitHub Pages

</div>

<br />

> [!IMPORTANT]
> **Beta.** Still being built: screens and calculations can change. Keep your own record of anything important.

> [!NOTE]
> **Try the demo** (made-up data, no login): **https://petarivanov03.github.io/wealth-management/#/demo**. The real app on the same site needs an account created by the admin.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png" />
    <img src="docs/screenshots/overview-light.png" width="250" alt="Overview: net worth, its parts, and what was invested against what it is worth now" />
  </picture>
  &nbsp;&nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/assets-dark.png" />
    <img src="docs/screenshots/assets-light.png" width="250" alt="Assets: groups and every holding with its value and its result" />
  </picture>
  &nbsp;&nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/history-dark.png" />
    <img src="docs/screenshots/history-light.png" width="250" alt="History: net worth over a year from the monthly snapshots" />
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/desktop-dark.png" />
    <img src="docs/screenshots/desktop-light.png" width="780" alt="The overview on a wide screen: menu on the left, net worth over a year, its parts, groups and the result" />
  </picture>
</p>

<p align="center"><sub>Pictures from the demo: made-up holdings and amounts.</sub></p>

## ✨ Highlights

**What it tracks**
- 🧩 **Flexible asset types:** ETFs, gold bars, cash, savings accounts with interest, vehicles and liabilities out of the box. Each type is a rules document (valuation method, fields, allowed entries), so a new type that fits an existing method (silver, crypto, stocks) needs no code change.
- 📈 **Market-priced assets:** quantity × live price, including instruments quoted in GBP.
- 🥇 **Gold and other metals:** grams × spot price in EUR/g, minus a buyback discount per bar size, so the value is what you would actually get.
- 💶 **Savings with interest:** deposits, withdrawals, rate changes and balance sync points; interest accrues daily.
- 🚗 **Manual valuations and liabilities:** a car (optionally left out of the total), loans and leasing.
- 🥧 **Groups:** assets with target weights (e.g. a pie); current vs. target weights at a glance.

**What it shows**
- 🧮 **Net worth** with a breakdown into investments, cash, other and liabilities.
- ± **Results**, per asset and in total: Invested, Sold/received, Current value, and Result = current value + sold − invested.
- 🔎 **What changed:** one tap on the change since the last month lists it asset by asset, with the reason.
- 📅 **Monthly snapshots** for a net worth chart over time, in total or by category.
- 🎨 **Your own look:** light, dark or like the device, the net worth on the full screen or as a card, and separate colours for the background, the card and the portions. Saved on the device.
- 👆 **Under the finger:** on a phone the screens are pulled left and right and the forms down, Back closes what is open first, a deleted entry comes back with "Undo", and a form closed by mistake comes back too.
- 🖥️ **On every screen:** its own layout for a phone, a tablet and a computer, where the asset opens beside the list.
- 🎮 **Demo** at `#/demo`: the full app on made-up data, with no database, no login and no price calls.

**Built to be trusted**
- 🔐 **Encrypted in the browser:** names, quantities, prices, amounts and notes are encrypted with AES-GCM before they leave the device.
- 🔑 **Separate passphrase and a recovery code:** the data key comes from its own passphrase (not the login password) and lives only in memory. A one-time recovery code is the only way back if the passphrase is forgotten.
- ⏱️ **Auto-lock** on reload and after 5 minutes of inactivity.
- 👥 **Multi-user with an admin area:** the admin creates users and resets login passwords, but can never read anyone's data.
- 🗑️ **Soft delete and an audit log:** nothing is hard-deleted by users; every change is logged as ciphertext.
- 💾 **Backup and export:** encrypted backup and restore, plus a readable export in the import format.
- 🛡️ **Row Level Security** on every table, no public sign-ups, strict Content Security Policy, no third-party scripts at runtime.

## 🧱 How it is built

| Layer | Choice |
| :-- | :-- |
| Frontend | React + Vite, `HashRouter` (static hosting) |
| Data access | One data-source interface: `SupabaseDataSource` (real) and `DemoDataSource` (in memory) |
| Encryption | Web Crypto API: AES-GCM, PBKDF2-SHA256 |
| Backend | Supabase: Postgres, Auth, Row Level Security, Edge Functions |
| Market data | Freshness layer: Yahoo Finance, xaus.com. Official base: EODHD, Alpha Vantage, MetalCharts, API Ninjas, Frankfurter (ECB) |
| Hosting | GitHub Pages, deployed by GitHub Actions |

```mermaid
flowchart LR
  B[Browser<br/>React + Web Crypto] -->|username + password| A[Supabase Auth]
  B -->|ciphertext only| P[(Postgres<br/>Row Level Security)]
  B -->|get-quotes| F[Edge Function]
  F -->|shared cache| P
  F -->|keys from secrets| M[Price and FX APIs]
  D[Demo<br/>DemoDataSource] -.->|no network| B
```

There is no server of our own. The browser decrypts the data, fetches prices and computes every total itself.

<details>
<summary><b>Design decisions</b></summary>
<br />

- **Encrypt in the browser.** Sensitive values go into one `payload` column per row, stored as `v1:<iv>:<ciphertext>`. Type codes, dates, ids, tickers and market prices stay in plain text, because queries and sorting need them.
- **Two keys plus recovery.** A random data key (DEK) encrypts the data. It is wrapped twice: with a key derived from the passphrase (PBKDF2-SHA256, 600,000 iterations, random salt) and with a key derived from the recovery code. Changing the passphrase re-wraps only the DEK.
- **Rules, not tables, per asset type.** Holdings live in one `assets` table and everything that happens to them in one `entries` table. Each type's `rules` pick one of a few built-in valuation methods (`fixed_amount`, `quantity_x_price`, `quantity_x_price_discount`, `manual_valuation`, `interest_accrual`, `liability`). Optional formulas run in a sandboxed expression evaluator, never `eval()`. Forms are generated from the rules.
- **Totals in the browser.** The server cannot read the numbers, so it cannot add them up. The monthly snapshot is created by the app on the first open of a month when all prices are there, and never changes afterwards.
- **Prices: freshness layer + official base.** Each symbol is tried in this order: fresh cache → freshness layer (near-live, best effort) → official base (always available, end-of-day or hourly) → stale cache with its time → a manual price. Every asset shows the source and the time of its price, and the overview says when a price is missing or old. Prices in pence (GBX) are divided by 100.
- **Usernames, no e-mail.** Users log in with a username that maps to a placeholder address. No e-mails are ever sent.
- **Keep-alive.** A weekly scheduled action calls a tiny database function so the free production project never pauses.

</details>

## 🚀 Getting started

<details>
<summary><b>1. Local stack (Docker)</b></summary>
<br />

Every branch except `main` runs against the local Supabase stack. Needs Docker Desktop and Node.js; the Supabase CLI runs through `npx`.

```bash
npx supabase start      # local Postgres, Auth, API, Edge Functions and Studio
npx supabase db reset   # apply supabase/migrations/ and supabase/seed.sql
npx supabase stop
```

- Studio (the database UI): http://127.0.0.1:54323.
- [`supabase/seed.sql`](supabase/seed.sql) creates two local test users (`admin` and `user`); their local-only logins are in the file. It creates no portfolio data.
- Portfolio test data: import [`sample-data/demo.json`](sample-data/demo.json) through the Import screen with a local test passphrase.
- Edge Functions: `npx supabase functions serve` (keys: copy [`supabase/functions/.env.example`](supabase/functions/.env.example) to `supabase/functions/.env`; Yahoo and Frankfurter work without keys).
- Sign in at http://localhost:5173 as `admin` or `user`, set a local test passphrase, then import `sample-data/demo.json` from the Import screen.

</details>

<details>
<summary><b>2. Production</b></summary>
<br />

One-time setup, by hand:

1. **Supabase project** (free plan). In **Authentication → Sign In / Providers**: turn off "Allow new users to sign up" and "Confirm email". Turn on 2FA for your Supabase account.
2. **First admin**: Authentication → Users → *Add user* with e-mail `<username>@wm.local` and a password, *Auto Confirm* on. Then in the SQL editor, once:
   ```sql
   update auth.users
      set raw_app_meta_data = raw_app_meta_data || '{"role":"admin","must_change_password":false}'
    where email = '<username>@wm.local';
   ```
   Further users are created from the admin area (`#/admin`).
3. **Price API keys** (free plans: EODHD, Alpha Vantage, MetalCharts, API Ninjas), as Edge Function secrets:
   ```bash
   npx supabase secrets set --project-ref <ref> EODHD_API_KEY=... ALPHA_VANTAGE_API_KEY=... METALCHARTS_API_KEY=... API_NINJAS_API_KEY=...
   ```
   Yahoo Finance and Frankfurter need no key.
4. **GitHub repository settings**:
   - *Secrets → Actions*: `SUPABASE_ACCESS_TOKEN` (account → Access Tokens), `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`.
   - *Variables → Actions*: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (Project Settings → API; public by design).
   - *Pages*: Source = **GitHub Actions**. Turn on 2FA for GitHub.
5. **Release**: merge `develop` into `main`. The *Deploy* workflow tests, applies the migrations (`supabase db push`), deploys the Edge Functions and publishes the app. The *Keep-alive* workflow pings the project weekly.
6. Sign in as the admin, set your encryption passphrase and store it and the recovery code in a password manager.

Never run `supabase/seed.sql` on production.

</details>

<details>
<summary><b>3. Frontend</b></summary>
<br />

Vite + React + TypeScript in `frontend/`. Needs Node.js 22.22 or newer.

```bash
cd frontend
npm ci
cp .env.example .env.local   # then paste the anon key from `npx supabase status`
npm run dev                  # http://localhost:5173  (demo: http://localhost:5173/#/demo)
npm test                     # unit tests (also run in CI)
npm run test:local           # integration tests against the local Docker stack
npm run build                # typecheck + production build (adds the CSP meta tag)
npm run screenshots          # the pictures above, from the demo
```

</details>

### Where secrets live

| Secret | Production | Local (Docker) |
| :-- | :-- | :-- |
| Price API keys | Supabase project secrets | `supabase/functions/.env` (git-ignored) |
| Service role key | only inside Supabase | printed by `supabase start` |
| Supabase URL + anon key (public by design) | GitHub Actions variables | `frontend/.env.local` (git-ignored) |
| Access token + project ref (for `db push`) | GitHub Actions secrets | not needed |

## 🔁 Workflow

- **Git flow:** `feature/*` → `develop` → `release/*` → `main`, plus `hotfix/*` from `main`.
- **CI/CD:** every branch runs the tests; a merge to `main` builds and deploys to GitHub Pages and applies the migrations to production.
- **Versions:** each release gets a number by itself, `2026.12.1`, with a page under [Releases](https://github.com/PetarIvanov03/wealth-management/releases).
- **Migrations:** schema changes are files in `supabase/migrations/`, checked with `supabase db reset` before merging to `develop`.

## 📚 Documentation

| File | For | What is in it |
| :-- | :-- | :-- |
| [README.md](README.md) | everyone | This page |
| [CLAUDE.md](CLAUDE.md) | AI-assisted development | Architecture, rules and conventions in detail |
| [SECURITY.md](SECURITY.md) | everyone | How to report a weakness |
| [supabase/migrations/](supabase/migrations/) | setup | Tables, Row Level Security, audit log, keep-alive |
| [supabase/seed.sql](supabase/seed.sql) | local development | Local test users |
| [sample-data/demo.json](sample-data/demo.json) | demo, local testing | Made-up data in the import format |

## 📁 Project structure

```
supabase/
  config.jsonc         local stack configuration
  migrations/          the schema, as migrations
  seed.sql             local test users (Docker only)
  functions/           Edge Functions: get-quotes (prices), admin (users, backup); .env.example
sample-data/           demo.json: made-up data in the import format
docs/screenshots/      pictures of the demo
frontend/              the app: Vite + React + TypeScript (src/data, domain, crypto, screens, ui)
.github/               template for pull requests; test (every branch), deploy (main), keep-alive (weekly)
```

## 🗺️ Roadmap

1. Verify the price sources with real keys: every exchange needed, GBX vs. GBP on each source, and the xaus.com and MetalCharts adapters (their endpoints are still to be confirmed).
2. Editing in the app for what only the import can set today: groups (members and target weights), instruments, and deleting an asset.
3. Clear the remaining Supabase advisor notes for `keepalive()` (make it `security invoker`, execute for `anon` only).
4. Later, if needed: EODHD paid plan for guaranteed near-live prices.

## ⚠️ Known limits

1. It is a beta. Check the numbers before you decide anything by them.
2. Totals are in EUR only. Instruments quoted in GBP are converted.
3. Without the passphrase and the recovery code the data cannot be read again. Nobody can reset them, not even the admin.
4. A month in which the app was never opened has no snapshot; the chart bridges it with a dashed line.

The font is [Inter](https://github.com/rsms/inter), under the [Open Font License](frontend/public/licenses/inter.txt).

<br />

<p align="center"><sub>Built with AI assistance (Claude Code). <a href="CLAUDE.md">CLAUDE.md</a> documents the conventions it follows.</sub></p>
