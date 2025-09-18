# Crypto Momentum Control Center + BrightFunded Coach

Monitor the fastest moving crypto pairs, get AI market commentary, and stay aligned with BrightFunded challenge rules — all from one responsive web app.

![UI preview](docs/overview.svg)

## Features

- **Movers scanner** – Aggregates Binance, CoinCap, Coinbase, and Kraken data with customizable thresholds, volume filters, and watchlist pinning.
- **Screener builder** – Save reusable screening presets and run them with a click.
- **AI Desk** – Chat with an OpenAI-powered market copilot that accepts screenshots or chart uploads (via base64 data URLs).
- **BrightFunded Coach** – Mirrors $25k/$50k prop challenge guardrails, recommends dynamic risk, and logs trades in a structured journal.
- **Settings & portability** – Export/import JSON for all preferences, screeners, and journal data.

## Project structure

```
.
├── index.html                  # Tailwind-powered single page app
├── assets/                     # Browser modules (state, UI, momentum, coach, AI)
├── api/                        # Serverless endpoints (Vercel compatible)
├── docs/overview.svg           # Conceptual UI preview
├── vercel.json                 # Runtime + rewrite config
└── README.md
```

## Getting started

1. **Clone the repo**
   ```bash
   git clone https://github.com/<you>/brightfunded-pass-coach.git
   cd brightfunded-pass-coach
   ```
2. **Install optional dependencies** (only required if you plan to use `vercel dev`).
   ```bash
   npm install --global vercel
   ```
3. **Set environment variables** (locally via `.env` or directly in the shell, and in the Vercel dashboard for production):
   - `OPENAI_API_KEY` – required for the AI Desk `/api/chat` proxy.
   - `COINGECKO_API_KEY` – optional premium CoinGecko access.
   - `CRYPTOCOMPARE_KEY` – optional CryptoCompare API key.
   - `COINAPI_KEY` – placeholder for future upgrades.
   - `CORS_ORIGIN` – comma separated list of origins (e.g. `localhost:3000,*.vercel.app`).
4. **Run locally**
   ```bash
   vercel dev
   ```
   The site is served at `http://localhost:3000` with serverless routes automatically proxied. Without `vercel`, you can deploy static assets via any HTTP server and hit the API routes by running `vercel dev` (or another Node 18 server) in parallel.
5. **Deploy**
   - Push the repository to GitHub and import it into Vercel.
   - Configure the environment variables in the Vercel project settings.
   - Trigger a deployment; the `vercel.json` file routes `/api/*` to the corresponding serverless functions.

## GitHub Pages fallback

The static frontend can be hosted on GitHub Pages for a read-only demo. Pages cannot execute the `/api` routes, so functionality degrades to:

- Movers tab uses CoinCap REST polling and Binance WebSocket (no OpenAI chat, proxies, or premium sources).
- AI Desk shows a disabled state with setup instructions.
- BrightFunded Coach, Screener, and Settings continue to function using `localStorage` only.

To publish on GitHub Pages:

1. Build the site by copying the repository contents into the `gh-pages` branch.
2. Update any links (e.g., use absolute `https://<user>.github.io/<repo>` URLs for docs if desired).
3. Document clearly that API-powered features require the Vercel deployment.

## API overview

| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/movers` | GET | Aggregates real-time movers from enabled exchanges, computes momentum scores, and filters by direction and volume. Caches source responses for ~30s. |
| `/api/price-binance` | GET | Lightweight REST fallback for Binance prices. |
| `/api/price-coinbase` | GET | Coinbase helper for server-side polling. |
| `/api/price-kraken` | GET | Kraken helper for server-side polling. |
| `/api/chat` | POST | Streams OpenAI Responses API replies (text + image inputs). |
| `/api/gecko` | GET | Whitelisted CoinGecko proxy (`/simple/price`, `/coins/markets`). |
| `/api/cryptocompare` | GET | Whitelisted CryptoCompare proxy (`/data/pricemultifull`, `/data/v2/news/`). |

All endpoints respect `CORS_ORIGIN` and respond to `OPTIONS` for preflight requests.

## BrightFunded workflow

- Choose the `$25k` or `$50k` preset (stored in `localStorage`).
- Log trades with datetime, setup, risk %, result R, and notes. The journal automatically updates equity curves, daily drawdown, and risk recommendations.
- Risk engine rules:
  - Base risk `0.5%` (clamped between `0.25%` and `0.75%`).
  - +0.25% if at least 2 of the last 3 trades were winners with average `R ≥ 1.8`.
  - −0.25% if ≤1 win in the last 3 and average `R ≤ 0`.
  - Auto-cut to min risk when ≥80% personal daily cap used, ≥50% firm max drawdown consumed, or within 20% of phase target.
  - `STOP FOR THE DAY` when two full losses occur in a session or the personal daily cap is hit.
- Export/import the journal via JSON for easy backup.

## QA checklist

- Changing the “Results” selector re-requests `/api/movers` with the new limit.
- Bullish/Bearish toggles filter movers immediately.
- Binance WebSocket sparkline updates persistently (REST fallback available via `/api/price-*`).
- `/api/chat` streams responses with text and image payloads when `OPENAI_API_KEY` is configured.
- BrightFunded Coach recalculates risk recommendations after each logged trade and enforces the STOP condition.

## Support

- **Issues / feedback:** Open a GitHub issue.
- **BrightFunded deployments:** Remember to store API keys only in Vercel project settings, never in the browser.
- **Credits:** Built with vanilla JS modules, Tailwind CDN, and Vercel serverless functions.
