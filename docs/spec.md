# Oriven — Product & Technical Specification

## 1. Overview

**Oriven** is a sub-second (<1s load) consumer Solana application built for the **CoinGecko × Solana "Long Tail: Consumer Apps"** hackathon. It solves two everyday problems for Solana users without ten-tab pro-trader clutter:

1. **Token Ownership X-Ray ("Who actually holds this coin?")** — Paste any Solana mint or search any long-tail token to inspect:
   - Who holds supply (`Top 10`, `11–20`, `21–40`, `Everyone Else`) plus ranked Top 10 wallets with Solscan links.
   - Real Solana DEX liquidity, 24h volume, FDV, GT Score, Mint/Freeze authority, Honeypot status, and developer holdings.
   - **30-Day Holders Topping Up vs. Topping Down** plotted directly against 30-day OHLCV price peak-to-now drawdown.
   - Live DEX Buy vs. Sell volume pressure and recent onchain swaps.
   - Plain-English **Safe / Caution / High Risk** verdict and 1-click **Solana Blink** sharing.
2. **My Wallet X-Ray & 1-Tap Consolidator ("Sweep into SOL, USDC, or USDT")** — Connect Phantom/Solflare or paste any Solana wallet address (read-only audit mode) to:
   - Scan both **SPL Token** (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) and **Token-2022** (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) accounts.
   - Batch-price and liquidity-check every discovered token via CoinGecko `/onchain/networks/solana/tokens/multi/{mints}`.
   - Classify accounts deterministically into 4 buckets: `empty_rent`, `dead_or_risky`, `liquid_dust`, and `core_holding`.
   - Build pure `@solana/web3.js` batched `Burn + CloseAccount` transactions (max 10 accounts per tx, <1232 bytes) to reclaim locked `~0.00204 SOL` rent per account.
   - Sweep liquid dust directly into **SOL, USDC, or USDT** via Jupiter Swap API v1 (`lite-api.jup.ag/swap/v1` on `mainnet-beta`) or wallet-signable SPL Memo preview (`devnet`).

## 2. CoinGecko API Integration

Oriven auto-detects `COINGECKO_PRO_API_KEY` (`pro-api.coingecko.com/api/v3`), `COINGECKO_DEMO_API_KEY` (`api.coingecko.com/api/v3`), or falls back to public GeckoTerminal + CoinGecko endpoints. All secrets remain server-side only (`.env.local`, gitignored).

| Endpoint | Purpose | Cache TTL |
| --- | --- | --- |
| `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` | Live price, DEX liquidity USD, 24h volume, FDV, top pool address & creation date | 30s single-flight |
| `GET /onchain/networks/solana/tokens/{mint}/info` | GT Score, Mint/Freeze authority, Honeypot check, Developer %, Holder count & distribution bands | 30s single-flight |
| `GET /onchain/networks/solana/tokens/{mint}/top_holders` | Top 10 ranked holder addresses, labels, token balances, `%` of supply, and USD values | 30s single-flight |
| `GET /onchain/networks/solana/tokens/{mint}/holders_chart?days=30` | 30-day daily holder count history (`topped_up` / `topped_down` / `flat`) | 30s single-flight |
| `GET /onchain/networks/solana/tokens/{mint}/trades` | Live DEX buy vs. sell volume share, trade counts, largest recent swap | 30s single-flight |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day?limit=30` | 30-day daily OHLCV price peak-to-now comparison | 30s single-flight |
| `GET /onchain/networks/solana/tokens/multi/{mints}` | Batch wallet pricing & DEX liquidity check (chunked in groups of 30) | 15s per mint |
| `GET /onchain/search/pools?query={q}&network=solana` | Live long-tail Solana token search | 15s single-flight |
| `GET /simple/price?ids=solana,usd-coin,tether&vs_currencies=usd,ngn,eur,gbp` | Core SOL/USDC/USDT prices and live USD/NGN/EUR/GBP fiat rates | 15s single-flight |

Optional sub-endpoints are fetched with `Promise.allSettled`: if CoinGecko has not yet indexed `top_holders`, `holders_chart`, or `ohlcv` for a brand-new mint, Oriven displays an honest `"Unavailable"` state rather than fabricating numbers.

## 3. Solana Architecture

- **Read-Only Audit + Dual-Mode Execution:** Anyone can audit any Solana Mainnet or Devnet wallet without connecting a wallet. Transaction execution uses `NEXT_PUBLIC_SOLANA_NETWORK` (`mainnet-beta` for live Jupiter Swap API v1 swaps & real SPL closures; `devnet` for safe wallet-signable SPL Memo sweep previews & Devnet closures).
- **Pure `@solana/web3.js` SPL Instruction Builders:** Constructs SPL Token & Token-2022 `Burn` (opcode `8`, 9-byte little-endian `u64`) and `CloseAccount` (opcode `9`, 1-byte) instructions directly without `@solana/spl-token` bundle overhead.
- **Solana Actions / Blinks v2.1.3:**
  - `GET /actions.json` maps `/api/actions/**`.
  - `GET /api/actions/icon` serves a `512x512` Oriven SVG emblem.
  - `GET / POST / OPTIONS /api/actions/trade` serves CoinGecko Ownership X-Ray enriched Blinks with full `ACTIONS_CORS_HEADERS` and `X-Action-Version: 2.1.3`.

## 4. API Routes

- `GET /api/xray?mint={mintOrQuery}` — Full 6-endpoint `TokenXRayReport`.
- `GET /api/token-search?q={query}` — Top 6 matching Solana tokens/pools.
- `GET /api/prices` — Batched `SOL`, `USDC`, `USDT` prices & live `USD/NGN/EUR/GBP` FX rates.
- `GET /api/wallet/scan?address={pubkey}&network={mainnet-beta|devnet}` — Full SPL + Token-2022 scan with 4-bucket classification.
- `POST /api/wallet/reclaim` — Batched unsigned SPL `Burn + CloseAccount` transactions (max 10 accounts/tx).
- `POST /api/wallet/sweep` — Unsigned Jupiter Swap API v1 (Mainnet) or SPL Memo (Devnet) sweep transaction into `SOL`, `USDC`, or `USDT`.
- `GET /actions.json`, `GET /api/actions/icon`, `GET / POST / OPTIONS /api/actions/trade` — Spec-compliant Solana Blinks.
