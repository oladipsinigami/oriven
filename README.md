# Oriven — Solana Exit Reality X-Ray & 1-Tap Wallet Recovery

**Oriven** is a sub-second consumer Solana application built for the **CoinGecko × Solana "Long Tail: Consumer Apps"** hackathon.

Spot prices lie. Oriven answers the two questions everyday Solana users actually care about — in plain English, without ten-tab pro-trader clutter:

1. **Living Home & Live Solana Pulse** — Start on a live Luxury Espresso & Cream launchpad featuring:
   - **Live Solana Pulse (`Trending` & `New Pools`):** Real-time CoinGecko Solana pools graded by exit depth (`Clean exit`, `Thin pool`, `High risk`) — tap any coin for a full X-Ray.
   - **Live Spotlight Reality Card:** Quotes the live spotlight coin through Jupiter Swap v1 (`$500` spot vs. real executable payout) and lets you toggle straight to a live Mainnet **Wallet Check** preview.
   - **Interactive 3-Step Beginner Guide:** Accessible from the header (`Guide`) or hero (`How it works`) with one-click jumps into a live Coin X-Ray, Top Holders view, or Sample Wallet Audit.
2. **Check Coin — Exit Reality, Ownership & Authority Footprint** — Search any long-tail Solana ticker or paste any mint/wallet address:
   - **Live Exit Reality Check & Retention Gauge (Jupiter Swap v1):** Simulates selling `$100` / `$500` / `$2,500` right now to show **real executable USDC/SOL payout vs. spot value**, an **Exit Retention Gauge**, price impact %, active AMM routes (or flags `"No executable DEX route"`), and **Top-10 accounts vs. pool liquidity overhang**.
   - **Onchain Metadata Authority & Holder Holdings:** Decodes Metaplex Token Metadata PDAs (`Mutable` vs. `Immutable`), explicitly distinguishes **Program/PDA** authorities from user wallets, and lets you inspect the current Mainnet SPL holdings of any authority or Top-10 holder (clearly framed as a current holdings snapshot, not a full historical burner-wallet trace).
   - **Distribution, 30-Day Holder Trend & Trades:** Shows `Top 10`, `11–20`, `21–40`, and `Others` share alongside 30-day recorded holder count vs. daily OHLCV price, DEX buy/sell volume share, contract authority flags, **Solana Blinks**, and **Oriven Reality Card** sharing.
3. **My Wallet — Real Cashable Value & 1-Tap SOL Recovery** — Connect Phantom/Solflare or paste any Solana address (100% read-only audit mode) to:
   - Compare **Paper Balance** against **Real Cashable Value** — applying a transparent constant-product AMM liquidity-depth haircut (`V / (1 + 2V/L)`) whenever a bag is large relative to its DEX pool reserve, alongside trapped/illiquid bags (`<$5K` DEX pool).
   - Scan both **SPL Token** and **Token-2022** accounts with live CoinGecko batch pricing across 4 buckets (`Empty accounts`, `Liquid dust`, `Dead / illiquid tokens`, `Protected & core holdings`).
   - Close empty token accounts (`Burn + CloseAccount`) to reclaim locked `~0.00204 SOL` rent per account, or sweep liquid dust into **SOL, USDC, or USDT** on Solana Mainnet.
4. **Oriven Reality Card (PNG & X Export)** — Generate and download crisp `1200×675` Luxury Espresso & Cream PNG receipts (rendered with `Plus Jakarta Sans` & `JetBrains Mono` via Canvas), copy plain-English summaries, or post straight to **X** for any Coin Exit Reality Check or Wallet Reality Receipt.

---

## Screenshots

### 1. Living Home, Token Exit Reality & Plain-English Verdict
![Oriven Token Exit Reality X-Ray](./public/screenshots/01-oriven-xray.png)

### 2. Ownership Distribution, Onchain Authority & 30-Day Holder Trend
![Oriven Ownership Map and 30-Day Holder Trend](./public/screenshots/02-holder-trend-and-verdict.png)

### 3. Wallet Reality Audit, Liquidity-Adjusted Cashable Value & SOL Rent Recovery
![Oriven Wallet Consolidator](./public/screenshots/03-wallet-consolidator.png)

---

## How CoinGecko API is used

Oriven integrates **11 live CoinGecko endpoints** server-side (auto-detecting `COINGECKO_PRO_API_KEY` for Analyst/Pro, `COINGECKO_DEMO_API_KEY` for Demo, or falling back to public CoinGecko + GeckoTerminal endpoints):

1. `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` — Live price, DEX liquidity USD, 24h volume, FDV, top pool address, and pool creation timestamp.
2. `GET /onchain/networks/solana/tokens/{mint}/info` — `gt_score`, `mint_authority`, `freeze_authority`, `is_honeypot`, `developer_holding_percentage`, total holder count, and `holders.distribution_percentage` (`top_10`, `11_20`, `21_40`, `rest`).
3. `GET /onchain/networks/solana/tokens/{mint}/top_holders` — Top 10 ranked holder addresses, labels, token amounts, supply `%`, and USD values.
4. `GET /onchain/networks/solana/tokens/{mint}/holders_chart?days=30` — 30-day daily holder count history used to classify whether holders are **Topping Up**, **Topping Down**, or **Holding Steady**.
5. `GET /onchain/networks/solana/tokens/{mint}/trades` — Live DEX buy vs. sell volume share, trade counts, and largest recent swaps.
6. `GET /onchain/networks/solana/pools/{poolAddr}/ohlcv/day?limit=30` — 30-day daily OHLCV candles to compute peak-to-now price drawdown alongside holder growth.
7. `GET /onchain/networks/solana/tokens/multi/{mints}` — Batch wallet pricing and real DEX liquidity checks (chunked in groups of 30 mints) to separate liquid dust (`>= $5,000` DEX liquidity) from dead/illiquid tokens and compute AMM liquidity-depth exit haircuts.
8. `GET /onchain/search/pools?query={q}&network=solana` — Live long-tail Solana token search across DEX pools.
9. `GET /onchain/networks/solana/trending_pools?include=base_token` — Live Solana **Trending** feed on the Living Home screen graded by exit depth.
10. `GET /onchain/networks/solana/new_pools?include=base_token` — Live Solana **New Pools** feed on the Living Home screen for early exit-risk screening.
11. `GET /simple/price?ids=solana,usd-coin,tether&vs_currencies=usd,ngn,eur,gbp` — Live `SOL`, `USDC`, `USDT` pricing and real-time `USD / NGN / EUR / GBP` fiat conversion.

All upstream requests use single-flight coalescing with server-side TTL caching (`60s` for Market Pulse, `30s` for Ownership X-Rays, `15s` for fiat rates/search/wallet pricing). Optional endpoints degrade gracefully via `Promise.allSettled` — Oriven never fabricates missing data. Every screen displays clear **"Data by CoinGecko"** attribution.

---

## How Solana is used

- **Resilient Mainnet RPC Failover (`src/lib/solana-rpc.ts`):** Supports dedicated server-side RPC (`SOLANA_MAINNET_RPC_URL`), comma-separated fallback lists (`SOLANA_MAINNET_RPC_FALLBACK_URLS`), automatic retry with backoff on HTTP `429`/`5xx`, and failover across configured + public fallback endpoints so public Mainnet rate limits degrade gracefully without crashing.
- **Dual-Program Wallet & Metadata Resolution (`@solana/web3.js`):** Queries both **SPL Token** and **Token-2022** accounts via `getParsedTokenAccountsByOwner` plus native `SOL` balance, and decodes Metaplex Token Metadata PDAs (`metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s`) to surface onchain creators, update authority, mutability, and Program/PDA vs. wallet classification.
- **Pure `@solana/web3.js` SPL `Burn` & `CloseAccount` Builder:** Encodes SPL Token & Token-2022 `Burn` (opcode `8`) and `CloseAccount` (opcode `9`) instructions directly, batching up to 10 account closures per transaction (<1,232-byte Solana MTU) to reclaim locked `~0.00203928 SOL` rent per closed account.
- **Live Exit Quotes & 1-Tap Sweep Into `SOL`, `USDC`, or `USDT`:** Routes sell-reality simulations and liquid dust sweeps through **Jupiter Swap API v1** (`lite-api.jup.ag/swap/v1/quote` + `/swap`, `wrapAndUnwrapSol: true`) on `mainnet-beta`, or builds real wallet-signable **SPL Memo** preview transactions on `devnet` for safe testing.
- **Spec-Compliant Solana Actions / Blinks (`v2.1.3`):**
  - `GET /actions.json` maps `/api/actions/**`.
  - `GET /api/actions/icon` serves Oriven's `512×512` SVG emblem.
  - `GET / POST / OPTIONS /api/actions/trade` serves shareable Ownership X-Ray Blinks enriched with live CoinGecko liquidity, Top-10 concentration, GT Score, and `X-Action-Version: 2.1.3` CORS headers.

---

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and add your API keys (never commit `.env.local`):

```bash
cp .env.example .env.local
```

```env
COINGECKO_PRO_API_KEY=your_coingecko_analyst_or_pro_key
# Or use COINGECKO_DEMO_API_KEY=... (or leave both blank for public fallback)

# Transaction execution network: 'mainnet-beta' (default — live Jupiter swaps & rent reclaim) or 'devnet'
NEXT_PUBLIC_SOLANA_NETWORK=mainnet-beta

# Recommended for reliable Mainnet wallet audits (avoids public api.mainnet-beta.solana.com HTTP 429 limits;
# e.g. Helius, QuickNode, or Alchemy). Server-side variables are never exposed to the browser:
SOLANA_MAINNET_RPC_URL=
SOLANA_MAINNET_RPC_FALLBACK_URLS=

# Optional public RPC overrides (also supports comma-separated URLs server-side):
NEXT_PUBLIC_SOLANA_RPC_URL=
NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL=

# Public application URL used for Solana Actions / Blinks
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

### 3. Run locally

```bash
npm run dev
```

Or build and start the optimized production server:

```bash
npm run build
npm run start
```

### 4. Verify types, tests & build

```bash
npm run typecheck
npm test
npm run build
```

---

## Project Structure

- `src/types/oriven.ts` — Strict TypeScript contracts for Ownership X-Ray, Market Pulse, Exit Reality, Authority Context, Wallet Scan, and Consolidation.
- `src/lib/solana-constants.ts` — Solana `SOL`/`USDC`/`USDT` mints, featured X-Ray tokens, SPL/Token-2022 program IDs, and rent constants.
- `src/lib/solana-rpc.ts` — Multi-endpoint Solana RPC resolver, HTTP 429/403/5xx retry backoff, and automatic failover helper.
- `src/lib/oriven-coingecko.ts` — 11-endpoint CoinGecko Analyst/Onchain engine (Ownership X-Ray, Live Market Pulse, multi-mint batch pricer, pool search, fiat rates, and verdict engine).
- `src/lib/wallet-scanner.ts` — Resilient Solana SPL + Token-2022 scanner, 4-bucket classifier, and constant-product AMM liquidity-depth exit haircut calculator.
- `src/lib/exit-reality.ts` — Real-time Jupiter Swap v1 sell-quote simulator and Top-10 vs. pool overhang calculator.
- `src/lib/token-creator.ts` — Pure Metaplex Token Metadata PDA binary decoder + PDA/Program/Wallet authority classifier.
- `src/lib/solana-consolidate.ts` — Pure `@solana/web3.js` `Burn + CloseAccount` batcher, Jupiter Swap API v1 / Devnet sweep builder, and Solana Actions v2.1.3 transaction builder.
- `src/components/` — `LivingHomeView`, `TokenXRayView`, `ExitRealityCard`, `RealityCardModal`, `BeginnerGuideModal`, `OwnershipMap`, `WalletFootprintDrawer`, `HolderTrendChart`, `WalletScanView`, `ConsolidatePanel`, `WalletProvider`, `CoinGeckoBadge`.
- `src/app/api/` — `/api/market-pulse`, `/api/xray`, `/api/exit-reality`, `/api/token-creator`, `/api/token-search`, `/api/prices`, `/api/wallet/scan`, `/api/wallet/reclaim`, `/api/wallet/sweep`, `/api/actions/trade`, `/api/actions/icon`, and `/actions.json`.
- `docs/spec.md` — Full product and technical architecture specification.

---

*Data by [CoinGecko](https://www.coingecko.com/en/api).*
