# Implementation Plan: Oriven — Solana Ownership X-Ray & Wallet Consolidator

## Overview

**Oriven** transforms this existing Next.js 15 + Solana + CoinGecko Analyst workspace in place into a sub-second (<1s load) consumer application for the **CoinGecko × Solana "Long Tail: Consumer Apps"** hackathon.

Oriven solves two linked everyday Solana pain points with plain-English clarity and zero ten-tab trading clutter:

1. **Ownership X-Ray ("Who actually holds this coin?"):** Most token tools show a price chart and leave users blind to whether a coin has real liquidity, whether a few wallets secretly control X% and Y% of supply, or whether holders have been **topping up** vs. **topping down** since the coin peaked. Oriven queries **6 live-verified CoinGecko Analyst Onchain endpoints** (`tokens?include=top_pools`, `info`, `top_holders`, `holders_chart`, `trades`, `ohlcv`) and paints a plain-English ownership picture in under a second.
2. **Wallet X-Ray & 1-Tap Consolidator ("Sweep into SOL, USDC, or USDT"):** Trading on Solana leaves wallets cluttered with locked `~0.00204 SOL` rent deposits, dead/illiquid memecoins, and forgotten long-tail dust. Oriven scans any Solana wallet (via connected Phantom/Solflare or read-only address paste), runs the same CoinGecko liquidity & ownership check across every token held, and lets users **1-tap burn & close dead accounts to reclaim SOL rent** or **sweep liquid dust directly into SOL, USDC, or USDT** — plus share any token X-Ray as a live **Solana Blink**.

## Architecture Decisions

- **In-place workspace transformation:** Reuse existing `node_modules`, Next.js 15 (`15.1.12`), React 18 (`18.3.1`), Tailwind CSS (`3.4.19`), Vitest (`3.2.7`), `.env.local` (with live `COINGECKO_PRO_API_KEY`), and `@solana/wallet-adapter-*` setup. Remove all obsolete EchoFi voice, local Whisper worker, microphone, and alert-engine modules so bundle size and cold load stay <1s.
- **6 Live-Verified CoinGecko Analyst Onchain Endpoints (plus batch pricing & fiat):**
  - `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` — price, DEX liquidity USD, 24h volume, FDV, top pool address, and `pool_created_at`.
  - `GET /onchain/networks/solana/tokens/{mint}/info` — `gt_score`, `mint_authority`, `freeze_authority`, `is_honeypot`, `developer_holding_percentage`, `holders.count`, and `holders.distribution_percentage` (`top_10`, `11_20`, `21_40`, `rest`).
  - `GET /onchain/networks/solana/tokens/{mint}/top_holders` — top 10 ranked holder addresses, token amounts, `%` of supply, and USD values.
  - `GET /onchain/networks/solana/tokens/{mint}/holders_chart?days=30` — daily holder count history (`"topped up"` vs `"topped down"` trend).
  - `GET /onchain/networks/solana/tokens/{mint}/trades` — live DEX buy/sell ratio, volume pressure, and whale trades.
  - `GET /onchain/networks/solana/pools/{poolAddr}/ohlcv/day?limit=30` — 30-day daily OHLCV price peak-to-now comparison.
  - `GET /onchain/networks/solana/tokens/multi/{mints}` + `GET /simple/price` — batch wallet token pricing and live `USD` / `NGN` / `EUR` / `GBP` conversion.
- **Pure `@solana/web3.js` SPL Burn & CloseAccount Builder:** Construct standard SPL Token (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) and Token-2022 (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) `Burn` and `CloseAccount` instructions directly using `@solana/web3.js` primitives without adding `@solana/spl-token` dependency bloat.
- **Zero Heavy Client Libraries (<1s Load):** Custom responsive SVG visualizations for the Ownership Band Map and 30d Holder-vs-Price Top-Up/Top-Down chart — zero external charting libraries and zero client-side ML models.
- **Single-Flight Server Caching:** Coalesced in-memory TTL caches (`30s` for token X-Rays, `15s` for fiat rates/search/wallet pricing) keep CoinGecko Pro usage far below the `500 RPM` cap and prevent duplicate upstream bursts.
- **Dual-Mode Solana Execution + Read-Only Audit:** Anyone (including judges without a connected wallet) can paste any Mainnet Solana token or wallet address for instant read-only X-Ray inspection. Connected wallets sign real SPL `Burn + CloseAccount` rent-reclaim transactions, Jupiter v6 consolidation swaps into **SOL, USDC, or USDT** (`mainnet-beta`), or safe SPL Memo simulation previews (`devnet`), plus spec-compliant Solana Blinks (`/actions.json`, `/api/actions/trade`).
- **Hackathon Compliance:** `"Data by CoinGecko"` attribution badge on every view, honest `"Unavailable"` states when CoinGecko omits a sub-metric for brand-new tokens (never fabricated), and strict `.env.local` secret hygiene.

## Dependency Graph

```text
Task 1: Cleanup & Oriven Contracts (src/types/oriven.ts, src/lib/solana-constants.ts)
  ├── Task 2: CoinGecko Ownership X-Ray Engine (src/lib/oriven-coingecko.ts + /api/xray + /api/token-search)
  │     └── Task 3: Ownership X-Ray UI (OwnershipMap, HolderTrendChart, TokenXRayView)
  └── Task 4: Solana Wallet Scanner & Bucket Classifier (src/lib/wallet-scanner.ts + /api/wallet/scan)
        └── Task 5: Rent-Reclaim & SOL/USDC/USDT Consolidator + Oriven Blinks (solana-consolidate + /api/actions/*)
              └── Task 6: Unified Oriven App Shell & Wallet Consolidator UI (layout, WalletScanView, ConsolidatePanel, page)
                    └── Task 7: Full Verification, Live Playwright Audit, Screenshots & Hackathon Docs
```

## Task List

### Phase 1: Foundation
- [x] Task 1: Rebrand workspace to Oriven, remove obsolete EchoFi voice/Whisper/alert code, and create shared contracts

### Checkpoint: Foundation
- [x] `npm run typecheck` passes with zero errors and no unused EchoFi voice/alert imports remain

### Phase 2: Token-First Ownership X-Ray (Vertical Slice 1)
- [x] Task 2: Build Oriven CoinGecko 6-endpoint Ownership X-Ray backend (`/api/xray`, `/api/token-search`, tests)
- [x] Task 3: Build Ownership X-Ray visualization components (`OwnershipMap`, `HolderTrendChart`, `TokenXRayView`)

### Checkpoint: Ownership X-Ray
- [x] Live `GET /api/xray` returns real CoinGecko Analyst data across all 6 endpoints and renders in <1s with zero console errors

### Phase 3: My Wallet Scanner, SOL/USDC/USDT Consolidator & Blinks (Vertical Slice 2)
- [x] Task 4: Build Solana Wallet Scanner & 4-bucket classifier (`/api/wallet/scan`, tests)
- [x] Task 5: Build SPL Burn+Close rent-reclaim, SOL/USDC/USDT sweep builder, and Oriven Blinks (`/actions.json`, `/api/actions/trade`, tests)
- [x] Task 6: Build unified Oriven App Shell, `WalletScanView`, and `ConsolidatePanel` (`src/app/page.tsx`)

### Checkpoint: Full Product Flow
- [x] Token X-Ray, Wallet Scan, Burn/Close preview, SOL/USDC/USDT Sweep, Privacy Mode, and Blink endpoints work end-to-end

### Phase 4: Verification & Hackathon Submission Package
- [x] Task 7: Run full build/test/Playwright desktop+mobile audit, refresh screenshots, and update `docs/spec.md` & `README.md`

### Checkpoint: Complete
- [x] All acceptance criteria met (`typecheck`, `vitest`, `next build`, live browser <1s audit, screenshots, README)
- [x] Ready for user review and live testing

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Brand-new micro-cap tokens lack `holders_chart` or `top_holders` | Med | Fetch optional sub-endpoints via `Promise.allSettled`; render honest `"Data unavailable for this new mint"` notice instead of failing or faking data. |
| Public Solana Mainnet RPC rate-limits `getParsedTokenAccountsByOwner` | High | Route wallet scans through server-side `/api/wallet/scan` with optional `NEXT_PUBLIC_SOLANA_RPC_URL`, 15s cache, and clear user-facing error handling. |
| Jupiter v6 swap fails for ultra-illiquid dust tokens | Med | Gate `liquid_dust` vs `dead_or_risky` strictly using live CoinGecko pool liquidity (`>= $5,000` USD & non-honeypot) so illiquid dust routes to `Burn & Reclaim Rent` instead of failing a swap. |
| CoinGecko API burst usage across 6 endpoints per X-Ray | Med | Coalesce in-flight promises and cache X-Ray snapshots for `30s`, keeping burst calls low and well under the `500 RPM` Analyst quota. |
| Leftover EchoFi files break `tsc` or `next build` | Low | Remove obsolete voice/Whisper/alert files atomically in Task 1 and verify `npm run typecheck` immediately at Checkpoint 1. |

## Open Questions

1. **Default Solana network for read-only Wallet X-Ray scans:** Should `My Wallet` default to scanning **`mainnet-beta`** (so pasting or connecting any real Phantom wallet immediately displays real tokens and CoinGecko values, even while `NEXT_PUBLIC_SOLANA_NETWORK=devnet` keeps test execution safe), with a network selector in the Wallet tab? *(Recommended: Yes — read-only scan defaults to `mainnet-beta` with a `Mainnet / Devnet` scan toggle, while transaction execution follows `NEXT_PUBLIC_SOLANA_NETWORK`.)*
