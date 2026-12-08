# Oriven — Task Breakdown & Checklist

## Task 1: Rebrand workspace to Oriven, clean EchoFi modules, and create shared contracts

**Description:** Transform the existing workspace cleanly from EchoFi to **Oriven** while keeping `node_modules`, Next.js 15, Tailwind, Vitest, and `.env.local` intact. Remove obsolete voice, local Whisper, microphone, and price-alert files, update `package.json` metadata, and define canonical TypeScript types (`src/types/oriven.ts`) and Solana token constants (`src/lib/solana-constants.ts` covering `SOL`, `USDC`, `USDT`, and curated featured tokens for instant 1-click X-Ray demos).

**Acceptance criteria:**
- [x] Obsolete voice/Whisper/alert source files and `public/workers/whisper-worker.mjs` are deleted cleanly (`src/hooks/useVoiceAssistant.ts`, `src/hooks/useMicVolume.ts`, `src/lib/audio-recorder.ts`, `src/lib/speech.ts`, `src/lib/intent-parser.ts`, `src/lib/alerts.ts`, `src/components/AudioWaveform.tsx`, `src/components/AlertsDrawer.tsx`, `src/components/ActivityFeed.tsx`, and their obsolete unit tests).
- [x] `package.json` is updated with `"name": "oriven"` without altering installed dependency versions.
- [x] `src/types/oriven.ts` defines complete strict TypeScript contracts for `TokenXRayReport`, `HolderSlice`, `HolderTrendPoint`, `OhlcvPoint`, `RecentDexTrade`, `OwnershipVerdict`, `WalletScanResponse`, `WalletTokenHolding`, `HoldingBucket`, `SweepTargetSymbol` (`'SOL' | 'USDC' | 'USDT'`), and `FiatCurrency` (`'usd' | 'ngn' | 'eur' | 'gbp'`).
- [x] `src/lib/solana-constants.ts` defines `SWEEP_TARGETS` (`SOL`, `USDC`, `USDT` with exact Solana mints and decimals), `FEATURED_XRAY_TOKENS` (e.g., `WIF`, `BONK`, `JUP`, `SOL`), `SPL_TOKEN_PROGRAM_ID`, `TOKEN_2022_PROGRAM_ID`, and `RENT_PER_TOKEN_ACCOUNT_SOL` (`0.00203928`).

**Verification:**
- [x] Typecheck passes for new shared modules: `npx tsc --noEmit src/types/oriven.ts src/lib/solana-constants.ts`
- [x] Manual check: confirm `.env.local` is untouched and still gitignored (`git check-ignore -v .env.local`)

**Dependencies:** None

**Files likely touched:**
- `package.json`
- `src/types/oriven.ts`
- `src/lib/solana-constants.ts`
- Removal of obsolete EchoFi modules listed above

**Estimated scope:** Medium (3 created/updated files + cleanup)

---

## Checkpoint 1: After Task 1
- [x] Obsolete EchoFi voice/alert files removed cleanly
- [x] `src/types/oriven.ts` and `src/lib/solana-constants.ts` compile cleanly
- [x] `.env.local` intact and ignored by Git

---

## Task 2: Build Oriven CoinGecko 6-Endpoint Ownership X-Ray Engine

**Description:** Build the core CoinGecko Analyst Onchain service (`src/lib/oriven-coingecko.ts`) and API routes (`/api/xray` and `/api/token-search`) that fetch all 6 live CoinGecko Onchain endpoints in parallel for any Solana mint, compute an honest plain-English Ownership & Liquidity Verdict, track "Topped Up vs. Topped Down" holder changes against 30-day OHLCV price peaks, and coalesce requests with server-side TTL caching.

**Acceptance criteria:**
- [x] `getTokenOwnershipXRay(mintOrQuery)` fetches `tokens/{mint}?include=top_pools`, `tokens/{mint}/info`, `tokens/{mint}/top_holders`, `tokens/{mint}/holders_chart?days=30`, `tokens/{mint}/trades`, and `pools/{topPool}/ohlcv/day?limit=30` using `Promise.allSettled` so missing optional fields degrade gracefully to `null` (never fabricated).
- [x] Computes accurate ownership metrics: `top10Pct`, `band11To20Pct`, `band21To40Pct`, `restPct`, `holderCount`, `holderDelta30dPct` (`"topped_up"` / `"topped_down"` / `"flat"`), `drawdownFrom30dPeakPct`, live DEX `buyVolumeSharePct` from recent trades, and plain-English verdict (`safe` / `caution` / `high_risk`) citing exact percentages, liquidity, mint/freeze authority, and `gtScore`.
- [x] `GET /api/xray?mint=...` (or `?q=...`) returns `TokenXRayReport` with `30s` single-flight TTL cache, `tier` (`pro`/`demo`/`public`), and CoinGecko attribution; `GET /api/token-search?q=...` returns top 6 Solana pool/token matches; `GET /api/prices` continues returning live `SOL`, `USDC`, `USDT` fiat rates (`usd,ngn,eur,gbp`).
- [x] Unit tests in `src/lib/__tests__/oriven-coingecko.test.ts` cover all 6 endpoint mappings, graceful partial 404 degradation, Topped Up/Down math, verdict rules, and cache coalescing.

**Verification:**
- [x] Tests pass: `npx vitest run src/lib/__tests__/oriven-coingecko.test.ts`
- [x] Typecheck passes: `npm run typecheck` (once UI imports align in Task 3/6)

**Dependencies:** Task 1

**Files likely touched:**
- `src/lib/oriven-coingecko.ts`
- `src/app/api/xray/route.ts`
- `src/app/api/token-search/route.ts`
- `src/lib/__tests__/oriven-coingecko.test.ts`

**Estimated scope:** Medium (4 files)

---

## Task 3: Build Ownership X-Ray UI Visualizations

**Description:** Create clean, zero-jargon React + SVG components that make token ownership and holder history instantly understandable in <1 second on both desktop and mobile without heavy chart dependencies.

**Acceptance criteria:**
- [x] `src/components/OwnershipMap.tsx` renders a stacked distribution bar (`Top 10` vs `11–20` vs `21–40` vs `Everyone Else`) plus ranked Top 10 holder rows showing exact `%`, USD value (privacy-maskable), and Solscan address link.
- [x] `src/components/HolderTrendChart.tsx` renders a crisp dual-series SVG chart comparing 30-day **Total Holders ("Topping Up vs Topping Down")** against **30-day Price Peak-to-Now**, with interactive hover/tap readout and an honest fallback banner when CoinGecko lacks history for brand-new mints.
- [x] `src/components/TokenXRayView.tsx` combines the instant search/paste bar + featured token pills, Plain-English Verdict card, Authority & GT Score pills (`Mint Authority`, `Freeze Authority`, `Honeypot`, `Developer %`), `OwnershipMap`, `HolderTrendChart`, Live DEX Buy vs. Sell pressure bar + recent whale trades, `"Data by CoinGecko"` badge, and 1-tap **"Share as Solana Blink"** / **"Swap via Blink"** action.

**Verification:**
- [x] Typecheck passes cleanly against `src/types/oriven.ts`
- [x] Manual check: mobile (390px) and desktop (1440px) layouts have zero horizontal overflow

**Dependencies:** Task 1, Task 2

**Files likely touched:**
- `src/components/OwnershipMap.tsx`
- `src/components/HolderTrendChart.tsx`
- `src/components/TokenXRayView.tsx`

**Estimated scope:** Medium (3 files)

---

## Checkpoint 2: After Tasks 2-3 (Vertical Slice 1)
- [x] Live `GET /api/xray?mint=EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm` returns real CoinGecko Pro data across all 6 endpoints
- [x] Ownership X-Ray components compile cleanly and visualize real holder bands, 30d holder trend, and liquidity verdict

---

## Task 4: Build Solana Wallet Scanner & 4-Bucket Classifier

**Description:** Build the server-side Solana wallet scanner (`src/lib/wallet-scanner.ts`, `GET /api/wallet/scan`) that inspects any Solana wallet's SPL Token and Token-2022 accounts via Solana RPC, batch-prices every discovered mint using CoinGecko's `/onchain/networks/solana/tokens/multi/{mints}` + pool liquidity check, and classifies every account into actionable plain-English buckets (`empty_rent`, `dead_or_risky`, `liquid_dust`, `core_holding`).

**Acceptance criteria:**
- [x] `scanSolanaWallet(address, network)` validates `PublicKey`, queries both `SPL_TOKEN_PROGRAM_ID` and `TOKEN_2022_PROGRAM_ID` parsed token accounts plus native SOL balance, and handles empty wallets gracefully.
- [x] Batch-fetches token prices, 24h changes, and liquidity from CoinGecko `/onchain/networks/solana/tokens/multi/{mints}` (chunked in groups of 30 mints) plus `/simple/price` fiat conversions (`usd`, `ngn`, `eur`, `gbp`).
- [x] Classifies each holding deterministically:
  - `empty_rent`: `uiAmount === 0` (safe to close and reclaim `0.00203928 SOL` rent).
  - `dead_or_risky`: `uiAmount > 0` and `(liquidityUsd < 5000 || valueUsd < 0.05 || no pool)` (safe to burn & close for SOL rent).
  - `liquid_dust`: `uiAmount > 0`, `liquidityUsd >= 5000`, and `0.05 <= valueUsd < 25` (forgotten liquid dust ready to sweep into SOL, USDC, or USDT).
  - `core_holding`: `valueUsd >= 25` or core `SOL`/`USDC`/`USDT` (keep or inspect with Ownership X-Ray).
- [x] Unit tests in `src/lib/__tests__/wallet-scanner.test.ts` verify Token + Token-2022 parsing, multi-mint batching, 4-bucket classification, and total reclaimable SOL + dust USD/NGN math.

**Verification:**
- [x] Tests pass: `npx vitest run src/lib/__tests__/wallet-scanner.test.ts`
- [x] `GET /api/wallet/scan?address=...` returns clean JSON with CoinGecko attribution

**Dependencies:** Task 1, Task 2

**Files likely touched:**
- `src/lib/wallet-scanner.ts`
- `src/app/api/wallet/scan/route.ts`
- `src/lib/__tests__/wallet-scanner.test.ts`

**Estimated scope:** Medium (3 files)

---

## Task 5: Build SPL Rent-Reclaim, SOL/USDC/USDT Consolidator & Oriven Blinks

**Description:** Build pure `@solana/web3.js` transaction builders (`src/lib/solana-consolidate.ts`) for burning dead SPL tokens and closing empty token accounts to reclaim locked SOL rent, plus Jupiter v6 (Mainnet) / Memo Preview (Devnet) sweep transactions into **SOL, USDC, or USDT**, and update Oriven's spec-compliant Solana Actions (`actions.json`, `/api/actions/trade`, `/api/actions/icon`) to serve shareable Ownership X-Ray Blinks.

**Acceptance criteria:**
- [x] `buildReclaimRentTransactions({ owner, items, network })` constructs batched legacy `Transaction`s (max 10 account closures per tx to stay well below Solana's 1232-byte limit) with SPL `Burn` (only when `rawAmount > 0`) + `CloseAccount` instructions for both SPL Token and Token-2022 programs.
- [x] `buildSweepToTargetTransaction({ owner, inputMint, rawAmount, targetSymbol, network })` builds a live Jupiter v6 swap (`inputMint` -> `SOL` / `USDC` / `USDT`, `wrapAndUnwrapSol: true`) on `mainnet-beta` or a real Phantom-signable SPL Memo consolidation preview on `devnet`, returning exact quoted output amount + base64 tx.
- [x] `GET /api/actions/trade` enriches any Solana Blink card with live CoinGecko Ownership X-Ray data (Top 10 %, liquidity, `gt_score`, verdict) + `"Data by CoinGecko"`, and `POST /api/actions/trade` builds a valid unsigned transaction with full `ACTIONS_CORS_HEADERS` + `X-Action-Version: 2.1.3`.
- [x] `src/app/api/actions/icon/route.ts` serves an Oriven-branded `512x512` SVG icon and `src/app/actions.json/route.ts` maps `/api/actions/**`.
- [x] Unit tests in `src/lib/__tests__/solana-consolidate.test.ts` verify SPL `Burn` + `CloseAccount` byte layouts & batch chunking, Jupiter/Devnet swap builders, and Blink `GET`/`POST`/`OPTIONS` compliance.

**Verification:**
- [x] Tests pass: `npx vitest run src/lib/__tests__/solana-consolidate.test.ts`

**Dependencies:** Task 1, Task 2

**Files likely touched:**
- `src/lib/solana-consolidate.ts`
- `src/app/api/actions/trade/route.ts`
- `src/app/api/actions/icon/route.ts`
- `src/app/actions.json/route.ts`
- `src/lib/__tests__/solana-consolidate.test.ts`

**Estimated scope:** Medium (5 files)

---

## Task 6: Build Unified Oriven App Shell & Wallet Consolidator UI

**Description:** Replace the old EchoFi landing page with **Oriven**'s clean two-mode workspace (`src/app/page.tsx`, `src/app/layout.tsx`, `src/components/WalletScanView.tsx`, `src/components/ConsolidatePanel.tsx`): **Token X-Ray** first for instant <1s inspection, and **My Wallet & Sweep** right beside it to scan any wallet, inspect every holding's ownership safety, reclaim locked SOL rent, and sweep liquid dust into **SOL, USDC, or USDT**.

**Acceptance criteria:**
- [x] `src/app/layout.tsx` and `src/app/page.tsx` load instantly (<1s, zero heavy downloads, zero hydration errors) with Oriven branding, `CG PRO` tier pill, `USD/NGN/EUR/GBP` selector, **Privacy Mode** toggle (`•••` masking), Wallet Connect button, and mandatory `"Data by CoinGecko"` attribution.
- [x] `src/components/WalletScanView.tsx` supports both **Connected Wallet** and **Paste Any Solana Address** (read-only audit mode with Mainnet/Devnet scan switcher), grouping holdings into the 4 actionable buckets with 1-click **"X-Ray This Token"** deep links into `TokenXRayView`.
- [x] `src/components/ConsolidatePanel.tsx` lets connected users select target currency (**SOL**, **USDC**, or **USDT**), preview exact recoverable SOL rent + sweepable dust value in USD/NGN, sign batched `Burn & Close` rent-reclaim transactions, and execute 1-tap dust swaps with Solscan explorer confirmation links.
- [x] Old EchoFi-specific references (`EchoFi`, `BlinkCard` if replaced/updated) are cleanly removed or updated so zero broken imports exist.

**Verification:**
- [x] Typecheck passes: `npm run typecheck`
- [x] Build passes: `npm run build`

**Dependencies:** Task 3, Task 4, Task 5

**Files likely touched:**
- `src/app/layout.tsx`
- `src/components/WalletScanView.tsx`
- `src/components/ConsolidatePanel.tsx`
- `src/app/page.tsx`

**Estimated scope:** Medium (4 files)

---

## Checkpoint 3: After Tasks 4-6 (Vertical Slice 2)
- [x] `npm run typecheck`, `npm test`, and `npm run build` all pass with exit code `0`
- [x] Token X-Ray, Wallet Scan, Burn/Close Rent preview, Sweep to SOL/USDC/USDT, and Solana Blinks all work end-to-end

---

## Task 7: Live Verification, Performance Audit, Screenshots & Hackathon Docs

**Description:** Run end-to-end automated and live browser verification of Oriven against the active CoinGecko Pro API key, verify sub-second load time and zero console/hydration errors on desktop and mobile viewports, capture fresh screenshots, and write submission-ready `docs/spec.md` and `README.md` for Superteam Earn.

**Acceptance criteria:**
- [x] `npm run typecheck`, `npm test`, and `npm run build` all exit `0`.
- [x] Live production server (`npx next start -p 3000`) returns `200` on `/`, `/actions.json`, `/api/xray`, `/api/token-search`, `/api/wallet/scan`, and `/api/actions/trade` with zero leaked secrets in repo or responses.
- [x] Playwright desktop (`1440x900`) and mobile (`390x844`) audit confirms <1s DOM load, zero console/page/hydration errors, working Token X-Ray, Holder Top-Up/Top-Down chart, Wallet Scan (paste address), Consolidate target switcher (`SOL`/`USDC`/`USDT`), Privacy Mode masking, and visible `"Data by CoinGecko"` attribution.
- [x] Fresh screenshots saved in `public/screenshots/` (`01-oriven-xray.png`, `02-holder-trend-and-verdict.png`, `03-wallet-consolidator.png`) and embedded in `README.md` alongside setup instructions, `.env.example`, **`## How CoinGecko API is used`**, and **`## How Solana is used`**.

**Verification:**
- [x] Full test & build suite green after final edit
- [x] Manual check: `git status` confirms `.env.local` is ignored and zero secrets exist in tracked files

**Dependencies:** Task 6

**Files likely touched:**
- `public/screenshots/01-oriven-xray.png`
- `public/screenshots/02-holder-trend-and-verdict.png`
- `public/screenshots/03-wallet-consolidator.png`
- `docs/spec.md`
- `README.md`

**Estimated scope:** Medium (3 doc/spec files + screenshots)

---

## Checkpoint 4: Final Complete
- [x] All acceptance criteria across Tasks 1–7 passed
- [x] Ready for user testing (and live HTTPS tunnel if testing on phone)
