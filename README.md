<div align="center">

# Wealth Management

**A private, single-user net worth tracker.**<br />
ETFs, gold, cash and other assets in one place, encrypted in the browser before they ever reach the database.

![Status: planning](https://img.shields.io/badge/status-planning-8a8f98?style=for-the-badge)

React &nbsp;·&nbsp; Vite &nbsp;·&nbsp; Supabase &nbsp;·&nbsp; Web Crypto &nbsp;·&nbsp; GitHub Pages

</div>

<br />

> [!NOTE]
> Early stage: the design and the database schema are done, the app is not built yet. Screenshots will come from a demo build with made-up data.

## ✨ Highlights

**What it tracks**
- 📈 **ETFs:** buys and sells entered by hand; current value from live market prices, including instruments quoted in GBP.
- 🥇 **Gold bars:** grams × spot price in EUR/g, minus the dealer's buyback discount per bar size, so the value is what you would actually get.
- 💶 **Cash, a car and other assets:** manual values with history. The car can be left out of the total.
- 📉 **Liabilities:** loans and leasing, subtracted from the total.
- 🥧 **Pies:** groups of ETFs with target weights; the dashboard compares current weights with the targets.

**What it shows**
- 🧮 **Net worth** = all assets + cash − liabilities, plus the investments subtotal.
- ± **Profit and loss** against the purchase price (average cost).
- 📅 **Monthly snapshots** for a net worth chart over time.

**Built to be trusted**
- 🔐 **End-to-end encrypted amounts:** quantities, prices, amounts, names and notes are encrypted with AES-GCM in the browser. The database only stores ciphertext.
- 🔑 **Separate passphrase:** the encryption key comes from its own passphrase, not the login password, and lives only in memory.
- ⏱️ **Auto-lock** when the tab closes and after 15 minutes of inactivity.
- 🛡️ **Row Level Security** on every table; sign-ups are turned off once the account exists.
- 🚫 **No keys in the browser:** market data API keys live in Supabase secrets, behind an Edge Function.

## 🧱 How it is built

| Layer | Choice |
| :-- | :-- |
| Frontend | React + Vite, `HashRouter` (static hosting) |
| Encryption | Web Crypto API: AES-GCM, PBKDF2-SHA256 |
| Backend | Supabase: Postgres, Auth, Row Level Security, Edge Functions |
| Market data | EODHD (ETFs), Yahoo Finance (fallback), MetalCharts (gold), Frankfurter (FX) |
| Hosting | GitHub Pages |

```mermaid
flowchart LR
  B[Browser<br/>React + Web Crypto] -->|email + password| A[Supabase Auth]
  B -->|ciphertext only| P[(Postgres<br/>Row Level Security)]
  B -->|get-quotes| F[Edge Function]
  F -->|30-min cache| P
  F -->|API keys from secrets| M[Price and FX APIs]
```

There is no server of our own. The browser decrypts the data, fetches prices and computes every total itself.

<details>
<summary><b>Design decisions</b></summary>
<br />

- **Encrypt in the browser.** Sensitive fields go into one `payload` column per row, stored as `v1:<iv>:<ciphertext>`. Tickers, asset types, dates, market prices and ids stay in plain text, because queries and sorting need them.
- **Two keys.** A random data key (DEK) encrypts the data. It is itself encrypted with a key derived from the passphrase (KEK, PBKDF2-SHA256, 600,000 iterations, random salt). Changing the passphrase re-encrypts only the DEK. A wrong passphrase fails to decrypt, and a forgotten one means the data is gone.
- **Totals in the browser.** The server cannot read the numbers, so it cannot add them up. The monthly snapshot is created by the app on the first open of a new month, not by a cron job.
- **No price history.** Prices are fetched on open through the `get-quotes` Edge Function and kept as a 30-minute cache, one row per symbol. Order: fresh cache → new price from the API → stale cache (shown with its time) → a manual price.
- **Average cost.** A sale reduces the quantity and keeps the average price. Prices quoted in pence (GBX) are divided by 100 and treated as GBP.

</details>

## 🚀 Getting started

<details>
<summary><b>1. Local database</b></summary>
<br />

Needs Docker Desktop and Node.js. The Supabase CLI runs through `npx`.

```bash
npx supabase start      # local Postgres, Auth, API, Edge Functions and Studio
npx supabase db reset   # apply supabase/migrations/ and the made-up supabase/seed.sql
npx supabase stop
```

Studio (the database UI) is at http://127.0.0.1:54323. The local seed creates a test user; its login is in [`supabase/seed.sql`](supabase/seed.sql).

</details>

<details>
<summary><b>2. Production Supabase project</b></summary>
<br />

1. Create a new Supabase project.
2. Apply the migrations: `npx supabase link --project-ref <ref>`, then `npx supabase db push`.
3. Create the account: **Authentication → Users → Add user**.
4. In **Authentication**, turn off *Allow new users to sign up*.
5. Turn on 2FA for Supabase and GitHub.

Never run `supabase/seed.sql` on production: it is made-up data for local development.

</details>

<details>
<summary><b>3. Frontend</b></summary>
<br />

Not built yet. It will live in `frontend/` and deploy to GitHub Pages.

</details>

## 📚 Documentation

| File | For | What is in it |
| :-- | :-- | :-- |
| [README.md](README.md) | everyone | This page |
| [CLAUDE.md](CLAUDE.md) | AI-assisted development | Architecture, rules and conventions in detail |
| [supabase/migrations/](supabase/migrations/) | setup | Tables and Row Level Security, as migrations |
| [supabase/seed.sql](supabase/seed.sql) | local development | Made-up data for the local database |

## 📁 Project structure

```
supabase/            config.jsonc (local stack), migrations/, seed.sql (made-up)
docs/                logo and screenshots for the docs (made-up data only)
frontend/            the app (not yet)
```

## 🗺️ Roadmap

1. Check that the price APIs cover every exchange needed (Xetra, LSE, Euronext Amsterdam).
2. Encryption module.
3. Frontend: login → unlock → dashboard → trade entry → history.
4. Demo build with made-up data, then screenshots.
5. Later: import positions from the broker's API.

<br />

<p align="center"><sub>Built with AI assistance (Claude Code). <a href="CLAUDE.md">CLAUDE.md</a> documents the conventions it follows.</sub></p>
