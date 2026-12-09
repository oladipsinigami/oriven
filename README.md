# Oriven — Solana Ownership X-Ray & 1-Tap Wallet Consolidator

**Oriven** is a sub-second (<1s load) consumer Solana application built for the **CoinGecko × Solana "Long Tail: Consumer Apps"** hackathon.

Oriven answers the two questions everyday Solana users actually care about — in plain English, without ten-tab pro-trader clutter:

1. **Explore — Exit Reality & Creator/Whale Footprint** — Paste any Solana mint address or search any long-tail token to answer whether you can actually exit without becoming whale liquidity:
   - **Live Exit Reality Check (Jupiter Swap v1):** Simulates selling `$100` / `$500` / `$2,500` right now to compare **real executable USDC/SOL payout vs. paper spot value**, price impact %, active AMM routes (or flags `"No executable DEX route"`), and **Top-10 accounts vs. pool liquidity overhang**.
   - **Onchain Authority & Whale Footprint:** Resolves Metaplex Token Metadata PDA authority/creators (`Mutable` vs `Immutable`) and lets you inspect any Top-10 holder or authority wallet's other Mainnet SPL holdings (including how many are dead/illiquid `<$5K`).
   - **Distribution & 30-Day Holder Count:** Shows `Top 10`, `11–20`, `21–40`, and `Others` share alongside 30-day recorded holder count vs. daily OHLCV price, DEX buy/sell swaps, contract authority flags, and **Solana Blink** sharing.
2. **My wallet — Cashable Reality & 1-Tap Recovery** — Connect Phantom/Solflare or paste any Solana address (read-only audit mode) to:
   - Distinguish **Cashable Reality** (SOL + liquid holdings + sweepable dust + reclaimable rent) from **Trapped / Illiquid Bags** (`<$5K` DEX pool).
   - Scan both **SPL Token** and **Token-2022** accounts with live CoinGecko batch pricing across 4 buckets (`Empty accounts`, `Liquid dust`, `Dead / illiquid tokens`, `Protected & core holdings`).
   - Review and close empty token accounts (`Burn + CloseAccount`) to reclaim locked `~0.00204 SOL` rent, or sweep liquid dust into **SOL, USDC, or USDT** on Solana.

---

## Screenshots

### 1. Token Ownership X-Ray & Plain-English Verdict
![Oriven Token Ownership X-Ray](./public/screenshots/01-oriven-xray.png)

### 2. Ownership Distribution Bands, 30-Day Holder Trend & Live DEX Buy/Sell Pressure
![Oriven Ownership Map and 30-Day Holder Trend](./public/screenshots/02-holder-trend-and-verdict.png)

### 3. Wallet X-Ray, SOL Rent Reclaim & Sweep into SOL / USDC / USDT
![Oriven Wallet Consolidator](./public/screenshots/03-wallet-consolidator.png)

---

## How CoinGecko API is used

Oriven integrates **9 live CoinGecko endpoints** server-side (auto-detecting `COINGECKO_PRO_API_KEY` for Analyst/Pro, `COINGECKO_DEMO_API_KEY` for Demo, or falling back to public CoinGecko + GeckoTerminal endpoints):

1. `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` — Live price, DEX liquidity USD, 24h volume, FDV, top pool address, and pool creation timestamp.
2. `GET /onchain/networks/solana/tokens/{mint}/info` — `gt_score`, `mint_authority`, `freeze_authority`, `is_honeypot`, `developer_holding_percentage`, total holder count, and `holders.distribution_percentage` (`top_10`, `11_20`, `21_40`, `rest`).
3. `GET /onchain/networks/solana/tokens/{mint}/top_holders` — Top 10 ranked holder addresses, labels, token amounts, supply `%`, and USD values.
4. `GET /onchain/networks/solana/tokens/{mint}/holders_chart?days=30` — 30-day daily holder count history used to classify whether holders are **Topping Up**, **Topping Down**, or **Holding Steady**.
5. `GET /onchain/networks/solana/tokens/{mint}/trades` — Live DEX buy vs. sell volume share, trade counts, and largest recent swaps.
6. `GET /onchain/networks/solana/pools/{poolAddr}/ohlcv/day?limit=30` — 30-day daily OHLCV candles to compute peak-to-now price drawdown alongside holder growth.
7. `GET /onchain/networks/solana/tokens/multi/{mints}` — Batch wallet pricing and real DEX liquidity checks (chunked in groups of 30 mints) to separate liquid dust (`>= $5,000` DEX liquidity) from dead/illiquid tokens.
8. `GET /onchain/search/pools?query={q}&network=solana` — Live long-tail Solana token search across DEX pools.
9. `GET /simple/price?ids=solana,usd-coin,tether&vs_currencies=usd,ngn,eur,gbp` — Live `SOL`, `USDC`, `USDT` pricing and real-time `USD / NGN / EUR / GBP` fiat conversion.

All upstream requests use single-flight coalescing with server-side TTL caching (`30s` for Ownership X-Rays, `15s` for fiat rates/search/wallet pricing). Optional endpoints degrade gracefully via `Promise.allSettled` — Oriven never fabricates missing data. Every screen displays clear **"Data by CoinGecko"** attribution.

---

## How Solana is used

- **Dual-Program Wallet & Metadata Resolution (`@solana/web3.js`):** Queries both **SPL Token** and **Token-2022** accounts via `getParsedTokenAccountsByOwner` plus native `SOL` balance, and decodes Metaplex Token Metadata PDAs (`metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s`) in a single RPC call to surface onchain creators, update authority, and mutability.
- **Pure `@solana/web3.js` SPL `Burn` & `CloseAccount` Builder:** Encodes SPL Token & Token-2022 `Burn` (opcode `8`) and `CloseAccount` (opcode `9`) instructions directly, batching up to 10 account closures per transaction (<1,232-byte Solana MTU) to reclaim locked `~0.00203928 SOL` rent per closed account.
- **1-Tap Sweep Into `SOL`, `USDC`, or `USDT`:** Routes liquid long-tail dust through **Jupiter Swap API v1** (`lite-api.jup.ag/swap/v1/quote` + `/swap`, `wrapAndUnwrapSol: true`) on `mainnet-beta`, or builds real wallet-signable **SPL Memo** consolidation preview transactions on `devnet` for safe testing.
- **Spec-Compliant Solana Actions / Blinks (`v2.1.3`):**
  - `GET /actions.json` maps `/api/actions/**`.
  - `GET /api/actions/icon` serves Oriven's `512x512` SVG emblem.
  - `GET / POST / OPTIONS /api/actions/trade` serves shareable Ownership X-Ray Blinks enriched with live CoinGecko liquidity, Top-10 concentration, GT Score, and `X-Action-Version: 2.1.3` CORS headers.

---

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and add your CoinGecko API key (never commit `.env.local`):

```bash
cp .env.example .env.local
```

```env
COINGECKO_PRO_API_KEY=your_coingecko_analyst_or_pro_key
# Or use COINGECKO_DEMO_API_KEY=... (or leave both blank for public fallback)

# Transaction execution network: 'mainnet-beta' (default — live Jupiter swaps & rent reclaim) or 'devnet' (safe memo preview)
NEXT_PUBLIC_SOLANA_NETWORK=mainnet-beta

# Optional custom RPC URLs for higher rate limits
NEXT_PUBLIC_SOLANA_RPC_URL=
NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL=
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

### 4. Verify tests & types

```bash
npm run typecheck
npm test
```

---

## Project Structure

- `src/types/oriven.ts` — Strict TypeScript contracts for Ownership X-Ray, Wallet Scan, and Consolidation.
- `src/lib/solana-constants.ts` — Solana `SOL`/`USDC`/`USDT` mints, featured X-Ray tokens, SPL/Token-2022 program IDs, and rent constants.
- `src/lib/oriven-coingecko.ts` — 6-endpoint CoinGecko Analyst Ownership X-Ray engine, multi-mint batch pricer, pool search, and verdict engine.
- `src/lib/wallet-scanner.ts` — Solana SPL + Token-2022 scanner and deterministic 4-bucket classifier.
- `src/lib/exit-reality.ts` — Real-time Jupiter Swap v1 sell-quote simulator and Top-10 vs. pool overhang calculator.
- `src/lib/token-creator.ts` — Pure Metaplex Token Metadata PDA binary decoder for onchain authority & creators.
- `src/lib/solana-consolidate.ts` — Pure `@solana/web3.js` `Burn + CloseAccount` batcher, Jupiter Swap API v1 / Devnet sweep builder, and Solana Actions v2.1.3 transaction builder.
- `src/components/` — `TokenXRayView`, `OwnershipMap`, `HolderTrendChart`, `WalletScanView`, `ConsolidatePanel`, `WalletProvider`, `CoinGeckoBadge`.
- `src/app/api/` — `/api/xray`, `/api/token-search`, `/api/prices`, `/api/wallet/scan`, `/api/wallet/reclaim`, `/api/wallet/sweep`, `/api/actions/trade`, `/api/actions/icon`, and `/actions.json`.
- `docs/spec.md` — Full product and technical architecture specification.

---

*Data by [CoinGecko](https://www.coingecko.com/en/api).*
