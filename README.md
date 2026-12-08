# Oriven — Solana Ownership X-Ray & 1-Tap Wallet Consolidator

**Oriven** is a sub-second (<1s load) consumer Solana application built for the **CoinGecko × Solana "Long Tail: Consumer Apps"** hackathon.

Oriven answers the two questions everyday Solana users actually care about — in plain English, without ten-tab pro-trader clutter:

1. **Token Ownership X-Ray ("Who actually holds this coin?")** — Paste any Solana mint address or search any long-tail token to immediately see:
   - Who holds supply (`Top 10`, `11–20`, `21–40`, `Everyone Else`) and the ranked Top 10 wallets with Solscan links.
   - Real Solana DEX liquidity, 24h volume, FDV, CoinGecko GT Score, Mint/Freeze authority, Honeypot status, and developer holdings.
   - **30-Day Holders Topping Up vs. Topping Down** plotted directly against 30-day OHLCV price peak-to-now drawdown.
   - Live DEX Buy vs. Sell pressure and recent whale swaps, plus 1-click **Solana Blink** sharing.
2. **My Wallet X-Ray & 1-Tap Consolidator ("Sweep into SOL, USDC, or USDT")** — Connect Phantom/Solflare or paste any Solana address (read-only audit mode) to:
   - Scan both **SPL Token** and **Token-2022** accounts on Solana.
   - Batch-price and liquidity-check every holding with live CoinGecko data across 4 actionable buckets (`Empty Accounts`, `Dead / Illiquid Tokens`, `Liquid Long-Tail Dust`, `Core Holdings`).
   - **1-Tap Burn & Close** empty and dead token accounts to reclaim locked `~0.00204 SOL` rent deposits.
   - **Sweep Liquid Dust** directly into **SOL, USDC, or USDT** on Solana.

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

- **Dual-Program Wallet Scanning (`@solana/web3.js`):** Queries both the standard **SPL Token Program** (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) and **Token-2022 Program** (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) via `getParsedTokenAccountsByOwner` plus native `SOL` balance, supporting both connected wallets (Phantom / Solflare) and instant read-only address audits.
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

# Transaction execution network: 'devnet' (safe memo preview) or 'mainnet-beta' (live Jupiter swaps)
NEXT_PUBLIC_SOLANA_NETWORK=devnet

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
- `src/lib/solana-consolidate.ts` — Pure `@solana/web3.js` `Burn + CloseAccount` batcher, Jupiter Swap API v1 / Devnet sweep builder, and Solana Actions v2.1.3 transaction builder.
- `src/components/` — `TokenXRayView`, `OwnershipMap`, `HolderTrendChart`, `WalletScanView`, `ConsolidatePanel`, `WalletProvider`, `CoinGeckoBadge`.
- `src/app/api/` — `/api/xray`, `/api/token-search`, `/api/prices`, `/api/wallet/scan`, `/api/wallet/reclaim`, `/api/wallet/sweep`, `/api/actions/trade`, `/api/actions/icon`, and `/actions.json`.
- `docs/spec.md` — Full product and technical architecture specification.

---

*Data by [CoinGecko](https://www.coingecko.com/en/api).*
