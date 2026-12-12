import { LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import {
  COINGECKO_ATTRIBUTION,
  getCoinGeckoConfig,
  getCorePrices,
  getSolanaTokensBatchWithStatus,
  type MultiTokenMarketData,
} from '@/lib/oriven-coingecko';
import {
  CORE_STABLE_OR_NATIVE_MINTS,
  RENT_PER_TOKEN_ACCOUNT_SOL,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  findKnownTokenByMint,
} from '@/lib/solana-constants';
import {
  getConfiguredExecutionNetwork,
  getSolanaRpcEndpoint,
  isRateLimitError,
  withSolanaRpcFallback,
} from '@/lib/solana-rpc';
import type {
  HoldingBucket,
  SolanaNetwork,
  TokenProgramKind,
  WalletScanResponse,
  WalletScanSummary,
  WalletTokenHolding,
} from '@/types/oriven';

export { getConfiguredExecutionNetwork, getSolanaRpcEndpoint };

const WALLET_SCAN_CACHE_TTL_MS = 15_000;
const MIN_LIQUID_POOL_USD = 5_000;
const MIN_SWEEPABLE_VALUE_USD = 0.05;
const CORE_HOLDING_THRESHOLD_USD = 25;
const MIN_SIGNIFICANT_IMPACT_RATIO = 0.01;
const THIN_EXIT_WARNING_RATIO = 0.05;

export class InvalidWalletAddressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidWalletAddressError';
  }
}

export interface RawParsedTokenAccount {
  tokenAccount: string;
  mint: string;
  program: TokenProgramKind;
  rawAmount: string;
  decimals: number;
  uiAmount: number;
  rentSol: number;
  isFrozen: boolean;
}

const walletScanCache = new Map<string, WalletScanResponse>();
const inFlightScanPromises = new Map<string, Promise<WalletScanResponse>>();

export function resetWalletScannerCache(): void {
  walletScanCache.clear();
  inFlightScanPromises.clear();
}

/**
 * Estimate constant-product AMM realizable exit value for a holding given pool TVL (`liquidityUsd`).
 * For a 50/50 pool with total reserve L, the quote side is R = L / 2, so selling spot value V yields:
 *   realizable = V / (1 + V / R) = V / (1 + 2V / L)
 *
 * Core native/stablecoins (WSOL, USDC, USDT) are exempt due to deep multi-venue liquidity.
 * Dead/risky holdings return 0 realizable and 0 haircut here because their full value is tracked in `trappedPaperUsd`.
 */
export function estimateRealizableExitValue(params: {
  mint: string;
  bucket: HoldingBucket;
  valueUsd: number | null;
  liquidityUsd: number | null;
  pricingFailed?: boolean;
  isFrozen?: boolean;
  /** Optional combined spot value across all accounts of this mint in the same wallet. */
  combinedMintValueUsd?: number | null;
}): {
  realizableValueUsd: number | null;
  liquidityHaircutUsd: number;
  impactRatio: number | null;
} {
  if (params.bucket === 'empty_rent') {
    return { realizableValueUsd: 0, liquidityHaircutUsd: 0, impactRatio: 0 };
  }
  if (params.bucket === 'dead_or_risky') {
    return { realizableValueUsd: 0, liquidityHaircutUsd: 0, impactRatio: null };
  }
  if (params.valueUsd === null || !Number.isFinite(params.valueUsd)) {
    return { realizableValueUsd: null, liquidityHaircutUsd: 0, impactRatio: null };
  }
  if (params.valueUsd <= 0) {
    return { realizableValueUsd: 0, liquidityHaircutUsd: 0, impactRatio: 0 };
  }
  if (params.isFrozen) {
    // Frozen accounts are trapped by issuer freeze rather than AMM pool-depth slippage;
    // computeWalletScanSummary routes frozen holdings into trappedPaperUsd.
    return {
      realizableValueUsd: 0,
      liquidityHaircutUsd: 0,
      impactRatio: null,
    };
  }
  if (CORE_STABLE_OR_NATIVE_MINTS.has(params.mint) || params.pricingFailed) {
    return { realizableValueUsd: params.valueUsd, liquidityHaircutUsd: 0, impactRatio: 0 };
  }
  if (params.liquidityUsd === null || !Number.isFinite(params.liquidityUsd) || params.liquidityUsd <= 0) {
    return {
      realizableValueUsd: 0,
      liquidityHaircutUsd: params.valueUsd,
      impactRatio: Number.POSITIVE_INFINITY,
    };
  }

  const quoteReserveUsd = params.liquidityUsd / 2;
  const effectivePositionUsd =
    typeof params.combinedMintValueUsd === 'number' &&
    Number.isFinite(params.combinedMintValueUsd) &&
    params.combinedMintValueUsd > params.valueUsd
      ? params.combinedMintValueUsd
      : params.valueUsd;
  const impactRatio = effectivePositionUsd / quoteReserveUsd;
  if (impactRatio < MIN_SIGNIFICANT_IMPACT_RATIO) {
    return { realizableValueUsd: params.valueUsd, liquidityHaircutUsd: 0, impactRatio };
  }

  const realizableValueUsd = params.valueUsd / (1 + impactRatio);
  const liquidityHaircutUsd = Math.max(0, params.valueUsd - realizableValueUsd);
  return { realizableValueUsd, liquidityHaircutUsd, impactRatio };
}

export function parseTokenAccountEntry(
  entry: {
    pubkey: PublicKey;
    account: {
      lamports?: number;
      data: unknown;
    };
  },
  program: TokenProgramKind
): RawParsedTokenAccount | null {
  const data = entry.account?.data as
    | {
        parsed?: {
          info?: {
            mint?: unknown;
            state?: unknown;
            tokenAmount?: {
              amount?: unknown;
              decimals?: unknown;
              uiAmount?: unknown;
              uiAmountString?: unknown;
            };
          };
        };
      }
    | undefined;

  const info = data?.parsed?.info;
  if (!info || typeof info.mint !== 'string' || !info.mint.trim()) {
    return null;
  }

  const rawAmount =
    typeof info.tokenAmount?.amount === 'string' ? info.tokenAmount.amount : '0';
  const decimals =
    typeof info.tokenAmount?.decimals === 'number' &&
    Number.isInteger(info.tokenAmount.decimals)
      ? info.tokenAmount.decimals
      : 0;

  let uiAmount = 0;
  if (typeof info.tokenAmount?.uiAmount === 'number' && Number.isFinite(info.tokenAmount.uiAmount)) {
    uiAmount = info.tokenAmount.uiAmount;
  } else if (typeof info.tokenAmount?.uiAmountString === 'string') {
    const parsed = Number(info.tokenAmount.uiAmountString);
    uiAmount = Number.isFinite(parsed) ? parsed : 0;
  } else if (rawAmount !== '0') {
    uiAmount = Number(rawAmount) / 10 ** decimals;
  }

  const lamports =
    typeof entry.account?.lamports === 'number' && entry.account.lamports > 0
      ? entry.account.lamports
      : Math.round(RENT_PER_TOKEN_ACCOUNT_SOL * LAMPORTS_PER_SOL);

  return {
    tokenAccount: entry.pubkey.toBase58(),
    mint: info.mint.trim(),
    program,
    rawAmount,
    decimals,
    uiAmount,
    rentSol: lamports / LAMPORTS_PER_SOL,
    isFrozen: typeof info.state === 'string' && info.state.toLowerCase() === 'frozen',
  };
}

export function isLikelyNftAccount(
  account: Pick<RawParsedTokenAccount, 'decimals' | 'rawAmount'>,
  market?: MultiTokenMarketData
): boolean {
  return (
    account.decimals === 0 &&
    account.rawAmount === '1' &&
    (!market || market.liquidityUsd === null)
  );
}

export function classifyWalletHolding(
  account: RawParsedTokenAccount,
  market: MultiTokenMarketData | undefined,
  options?: { pricingFailed?: boolean; combinedMintValueUsd?: number | null }
): WalletTokenHolding {
  const known = findKnownTokenByMint(account.mint);
  const symbol = market?.symbol ?? known?.symbol ?? account.mint.slice(0, 6);
  const name = market?.name ?? known?.name ?? symbol;
  const imageUrl = market?.imageUrl ?? null;
  const priceUsd = market?.priceUsd ?? null;
  const liquidityUsd = market?.liquidityUsd ?? null;
  const volume24hUsd = market?.volume24hUsd ?? null;
  const valueUsd =
    account.uiAmount === 0
      ? 0
      : priceUsd !== null && Number.isFinite(priceUsd)
        ? account.uiAmount * priceUsd
        : null;

  let bucket: HoldingBucket;
  let bucketReason: string;
  let canCloseForRent = false;
  let canSweep = false;

  if (account.rawAmount === '0' || account.uiAmount === 0) {
    bucket = 'empty_rent';
    if (account.isFrozen) {
      bucketReason = 'Empty account, but frozen by token issuer and cannot be closed.';
      canCloseForRent = false;
    } else {
      bucketReason = `Empty token account — close to reclaim ${account.rentSol.toFixed(5)} SOL rent.`;
      canCloseForRent = true;
    }
  } else if (isLikelyNftAccount(account, market)) {
    bucket = 'core_holding';
    bucketReason =
      'Likely Solana NFT / collectible (0 decimals, qty 1) — protected from burn & sweep.';
  } else if (
    CORE_STABLE_OR_NATIVE_MINTS.has(account.mint) ||
    (valueUsd !== null && valueUsd >= CORE_HOLDING_THRESHOLD_USD)
  ) {
    bucket = 'core_holding';
    bucketReason = CORE_STABLE_OR_NATIVE_MINTS.has(account.mint)
      ? 'Core Solana currency or stablecoin.'
      : 'Core holding ($25+ value) — inspect ownership or hold.';
  } else if (options?.pricingFailed) {
    bucket = 'core_holding';
    bucketReason =
      'CoinGecko liquidity check temporarily unavailable — protected from burn & sweep until verified.';
  } else if (
    liquidityUsd === null ||
    liquidityUsd < MIN_LIQUID_POOL_USD ||
    valueUsd === null ||
    valueUsd < MIN_SWEEPABLE_VALUE_USD
  ) {
    bucket = 'dead_or_risky';
    if (account.isFrozen) {
      bucketReason = 'Illiquid/dust token, but account is frozen by issuer.';
      canCloseForRent = false;
    } else if (liquidityUsd === null || liquidityUsd < MIN_LIQUID_POOL_USD) {
      bucketReason = `No real DEX liquidity (<$5K pool) — burn & close to reclaim ${account.rentSol.toFixed(5)} SOL rent.`;
      canCloseForRent = true;
    } else {
      bucketReason = `Value under $0.05 (less than swap fees) — burn & close to reclaim ${account.rentSol.toFixed(5)} SOL rent.`;
      canCloseForRent = true;
    }
  } else {
    bucket = 'liquid_dust';
    if (account.isFrozen) {
      bucketReason = 'Liquid dust, but account is frozen by issuer.';
      canSweep = false;
    } else {
      bucketReason = 'Liquid long-tail dust ($5K+ DEX liquidity) — ready to sweep into SOL, USDC, or USDT.';
      canSweep = true;
    }
  }

  const { realizableValueUsd, liquidityHaircutUsd, impactRatio } = estimateRealizableExitValue({
    mint: account.mint,
    bucket,
    valueUsd,
    liquidityUsd,
    pricingFailed: options?.pricingFailed,
    isFrozen: account.isFrozen,
    combinedMintValueUsd: options?.combinedMintValueUsd,
  });

  if (bucket === 'core_holding' && account.isFrozen) {
    bucketReason =
      'Account is frozen by token issuer and cannot be sold or transferred.';
  } else if (
    bucket === 'core_holding' &&
    !CORE_STABLE_OR_NATIVE_MINTS.has(account.mint) &&
    !options?.pricingFailed &&
    !isLikelyNftAccount(account, market) &&
    valueUsd !== null &&
    valueUsd > 0
  ) {
    if (liquidityUsd === null || liquidityUsd <= 0) {
      bucketReason =
        'Protected ($25+ paper value), but no indexed DEX liquidity — likely unexitable at spot.';
    } else if (impactRatio !== null && impactRatio >= THIN_EXIT_WARNING_RATIO) {
      const haircutPct = Math.round((liquidityHaircutUsd / valueUsd) * 100);
      bucketReason = `Thin exit depth (~${haircutPct}% est. AMM slippage vs. $${Math.round(liquidityUsd).toLocaleString('en-US')} pool) — real cash-out lower than spot.`;
    }
  } else if (
    bucket === 'liquid_dust' &&
    canSweep &&
    valueUsd !== null &&
    valueUsd > 0 &&
    liquidityUsd !== null &&
    impactRatio !== null &&
    impactRatio >= THIN_EXIT_WARNING_RATIO
  ) {
    const haircutPct = Math.round((liquidityHaircutUsd / valueUsd) * 100);
    bucketReason = `Liquid dust, but ~${haircutPct}% est. exit slippage vs. $${Math.round(liquidityUsd).toLocaleString('en-US')} pool.`;
  }

  return {
    tokenAccount: account.tokenAccount,
    mint: account.mint,
    program: account.program,
    symbol,
    name,
    imageUrl,
    decimals: account.decimals,
    rawAmount: account.rawAmount,
    uiAmount: account.uiAmount,
    priceUsd,
    valueUsd,
    realizableValueUsd,
    liquidityHaircutUsd,
    liquidityUsd,
    volume24hUsd,
    rentSol: account.rentSol,
    bucket,
    bucketReason,
    isFrozen: account.isFrozen,
    canCloseForRent,
    canSweep,
  };
}

export function computeWalletScanSummary(
  holdings: WalletTokenHolding[],
  solValueUsd: number,
  solPriceUsd: number
): WalletScanSummary {
  let emptyRentCount = 0;
  let deadOrRiskyCount = 0;
  let liquidDustCount = 0;
  let coreHoldingCount = 0;
  let reclaimableEmptyRentSol = 0;
  let reclaimableDeadRentSol = 0;
  let sweepableDustUsd = 0;
  let realizableSweepableDustUsd = 0;
  let coreHoldingsUsd = 0;
  let realizableCoreHoldingsUsd = 0;
  let liquidityHaircutUsd = 0;
  let trappedPaperUsd = 0;

  for (const h of holdings) {
    if (h.bucket === 'empty_rent') {
      emptyRentCount += 1;
      if (h.canCloseForRent) reclaimableEmptyRentSol += h.rentSol;
    } else if (h.bucket === 'dead_or_risky') {
      deadOrRiskyCount += 1;
      if (h.canCloseForRent) reclaimableDeadRentSol += h.rentSol;
      if (h.valueUsd !== null && Number.isFinite(h.valueUsd)) {
        trappedPaperUsd += h.valueUsd;
      }
    } else if (h.bucket === 'liquid_dust') {
      liquidDustCount += 1;
      if (h.valueUsd !== null && Number.isFinite(h.valueUsd)) {
        if (h.canSweep) {
          sweepableDustUsd += h.valueUsd;
          const realVal =
            h.realizableValueUsd !== undefined && h.realizableValueUsd !== null
              ? h.realizableValueUsd
              : h.valueUsd;
          realizableSweepableDustUsd += realVal;
          liquidityHaircutUsd += Math.max(0, h.valueUsd - realVal);
        } else {
          trappedPaperUsd += h.valueUsd;
        }
      }
    } else {
      coreHoldingCount += 1;
      if (h.valueUsd !== null && Number.isFinite(h.valueUsd)) {
        if (h.isFrozen) {
          trappedPaperUsd += h.valueUsd;
        } else {
          coreHoldingsUsd += h.valueUsd;
          const realVal =
            h.realizableValueUsd !== undefined && h.realizableValueUsd !== null
              ? h.realizableValueUsd
              : h.valueUsd;
          realizableCoreHoldingsUsd += realVal;
          liquidityHaircutUsd += Math.max(0, h.valueUsd - realVal);
        }
      }
    }
  }

  const totalReclaimableSol = reclaimableEmptyRentSol + reclaimableDeadRentSol;
  const totalReclaimableUsd = totalReclaimableSol * solPriceUsd;
  const totalPortfolioUsd = solValueUsd + coreHoldingsUsd + sweepableDustUsd;
  const realizablePortfolioUsd =
    solValueUsd + realizableCoreHoldingsUsd + realizableSweepableDustUsd;

  return {
    totalAccounts: holdings.length,
    emptyRentCount,
    deadOrRiskyCount,
    liquidDustCount,
    coreHoldingCount,
    reclaimableEmptyRentSol,
    reclaimableDeadRentSol,
    totalReclaimableSol,
    totalReclaimableUsd,
    sweepableDustUsd,
    realizableSweepableDustUsd,
    coreHoldingsUsd,
    realizableCoreHoldingsUsd,
    realizablePortfolioUsd,
    liquidityHaircutUsd,
    trappedPaperUsd,
    totalPortfolioUsd,
  };
}

const BUCKET_SORT_ORDER: Record<HoldingBucket, number> = {
  empty_rent: 0,
  dead_or_risky: 1,
  liquid_dust: 2,
  core_holding: 3,
};

async function performWalletScan(
  owner: PublicKey,
  network: SolanaNetwork
): Promise<WalletScanResponse> {
  const splProgramId = new PublicKey(SPL_TOKEN_PROGRAM_ID);
  const token2022ProgramId = new PublicKey(TOKEN_2022_PROGRAM_ID);

  const [lamportsSettled, splSettled, token2022Settled, corePricesSettled] =
    await Promise.allSettled([
      withSolanaRpcFallback(network, (connection) => connection.getBalance(owner, 'confirmed')),
      withSolanaRpcFallback(network, (connection) =>
        connection.getParsedTokenAccountsByOwner(owner, { programId: splProgramId })
      ),
      withSolanaRpcFallback(network, (connection) =>
        connection.getParsedTokenAccountsByOwner(owner, { programId: token2022ProgramId })
      ),
      getCorePrices(),
    ]);

  if (lamportsSettled.status === 'rejected') {
    if (isRateLimitError(lamportsSettled.reason)) {
      throw new Error(
        `Solana public ${network} RPC is currently rate-limiting requests (HTTP 429). Retry in a moment or configure SOLANA_MAINNET_RPC_URL (e.g. Helius, QuickNode, or Alchemy) in .env.local.`
      );
    }
    throw new Error(
      `Solana RPC error on ${network}: ${
        lamportsSettled.reason instanceof Error
          ? lamportsSettled.reason.message
          : String(lamportsSettled.reason)
      }`
    );
  }

  if (splSettled.status === 'rejected' && token2022Settled.status === 'rejected') {
    const rateLimited =
      isRateLimitError(splSettled.reason) || isRateLimitError(token2022Settled.reason);
    throw new Error(
      rateLimited
        ? `Solana public ${network} RPC rate-limited token account lookup (HTTP 429). Retry shortly or configure SOLANA_MAINNET_RPC_URL / SOLANA_MAINNET_RPC_FALLBACK_URLS in .env.local.`
        : `Unable to fetch Solana token accounts on ${network}. Configure SOLANA_MAINNET_RPC_URL or retry in a moment.`
    );
  }

  const solBalance = lamportsSettled.value / LAMPORTS_PER_SOL;

  const parsedAccounts: RawParsedTokenAccount[] = [];
  if (splSettled.status === 'fulfilled') {
    for (const entry of splSettled.value.value) {
      const parsed = parseTokenAccountEntry(entry, 'spl-token');
      if (parsed) parsedAccounts.push(parsed);
    }
  }
  if (token2022Settled.status === 'fulfilled') {
    for (const entry of token2022Settled.value.value) {
      const parsed = parseTokenAccountEntry(entry, 'token-2022');
      if (parsed) parsedAccounts.push(parsed);
    }
  }

  const allDiscoveredMints = Array.from(new Set(parsedAccounts.map((a) => a.mint)));
  // For large wallets (>60 unique mints), skip CoinGecko pricing for zero-balance and NFT-like accounts
  const mintsToPrice =
    allDiscoveredMints.length > 60
      ? Array.from(
          new Set(
            parsedAccounts
              .filter(
                (a) =>
                  a.rawAmount !== '0' &&
                  a.uiAmount > 0 &&
                  !(a.decimals === 0 && a.rawAmount === '1')
              )
              .map((a) => a.mint)
          )
        )
      : allDiscoveredMints;

  const { data: marketMap, failedMints } = await getSolanaTokensBatchWithStatus(mintsToPrice);

  const corePrices =
    corePricesSettled.status === 'fulfilled' ? corePricesSettled.value : null;
  const solPriceUsd = corePrices?.prices.SOL.usd ?? 0;
  const fiatRates = corePrices?.fiatRates ?? { usd: 1, ngn: 1, eur: 1, gbp: 1 };
  const solValueUsd = solBalance * solPriceUsd;

  // Aggregate combined spot value per mint across multiple SPL accounts so split bags
  // cannot understate constant-product AMM pool impact.
  const combinedMintValueUsdMap = new Map<string, number>();
  for (const acc of parsedAccounts) {
    if (acc.isFrozen || acc.uiAmount <= 0) continue;
    const price = marketMap.get(acc.mint)?.priceUsd;
    if (typeof price === 'number' && Number.isFinite(price) && price > 0) {
      combinedMintValueUsdMap.set(
        acc.mint,
        (combinedMintValueUsdMap.get(acc.mint) ?? 0) + acc.uiAmount * price
      );
    }
  }

  const holdings = parsedAccounts
    .map((acc) =>
      classifyWalletHolding(acc, marketMap.get(acc.mint), {
        pricingFailed: failedMints.has(acc.mint),
        combinedMintValueUsd: combinedMintValueUsdMap.get(acc.mint) ?? null,
      })
    )
    .sort((a, b) => {
      const orderDiff = BUCKET_SORT_ORDER[a.bucket] - BUCKET_SORT_ORDER[b.bucket];
      if (orderDiff !== 0) return orderDiff;
      return (b.valueUsd ?? -1) - (a.valueUsd ?? -1);
    });

  const summary = computeWalletScanSummary(holdings, solValueUsd, solPriceUsd);
  const { tier } = getCoinGeckoConfig();

  const response: WalletScanResponse = {
    address: owner.toBase58(),
    network,
    solBalance,
    solValueUsd,
    solPriceUsd,
    fiatRates,
    holdings,
    summary,
    fetchedAt: Date.now(),
    tier,
    attribution: { ...COINGECKO_ATTRIBUTION },
  };

  walletScanCache.set(`${network}:${owner.toBase58()}`, response);
  return response;
}

/**
 * Scan any Solana wallet's SPL Token + Token-2022 accounts, batch-price every mint via CoinGecko,
 * and classify accounts into 4 actionable buckets (with 15s single-flight TTL cache).
 */
export async function scanSolanaWallet(
  address: string,
  network: SolanaNetwork = 'mainnet-beta',
  options?: { forceRefresh?: boolean }
): Promise<WalletScanResponse> {
  const trimmed = address.trim();
  if (!trimmed) {
    throw new InvalidWalletAddressError('Solana wallet address is required.');
  }

  let owner: PublicKey;
  try {
    owner = new PublicKey(trimmed);
  } catch {
    throw new InvalidWalletAddressError(`Invalid Solana wallet address: "${trimmed}".`);
  }

  const cacheKey = `${network}:${owner.toBase58()}`;
  if (!options?.forceRefresh) {
    const cached = walletScanCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < WALLET_SCAN_CACHE_TTL_MS) {
      return cached;
    }
  }

  const existing = inFlightScanPromises.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      return await performWalletScan(owner, network);
    } finally {
      inFlightScanPromises.delete(cacheKey);
    }
  })();

  inFlightScanPromises.set(cacheKey, promise);
  return promise;
}
