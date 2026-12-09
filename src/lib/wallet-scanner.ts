import { Connection, LAMPORTS_PER_SOL, PublicKey, clusterApiUrl } from '@solana/web3.js';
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
import type {
  HoldingBucket,
  SolanaNetwork,
  TokenProgramKind,
  WalletScanResponse,
  WalletScanSummary,
  WalletTokenHolding,
} from '@/types/oriven';

const WALLET_SCAN_CACHE_TTL_MS = 15_000;
const MIN_LIQUID_POOL_USD = 5_000;
const MIN_SWEEPABLE_VALUE_USD = 0.05;
const CORE_HOLDING_THRESHOLD_USD = 25;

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

export function getConfiguredExecutionNetwork(): SolanaNetwork {
  return process.env.NEXT_PUBLIC_SOLANA_NETWORK?.trim().toLowerCase() === 'devnet'
    ? 'devnet'
    : 'mainnet-beta';
}

export function getSolanaRpcEndpoint(network: SolanaNetwork): string {
  if (network === 'mainnet-beta') {
    const mainnetRpc = process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL?.trim();
    if (mainnetRpc) return mainnetRpc;
  }
  const customRpc = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim();
  if (customRpc && network === getConfiguredExecutionNetwork()) {
    return customRpc;
  }
  return clusterApiUrl(network);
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
  options?: { pricingFailed?: boolean }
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
    liquidityUsd,
    volume24hUsd,
    rentSol: account.rentSol,
    bucket,
    bucketReason,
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
  let coreHoldingsUsd = 0;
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
      if (h.canSweep && h.valueUsd !== null) sweepableDustUsd += h.valueUsd;
    } else {
      coreHoldingCount += 1;
      if (h.valueUsd !== null) coreHoldingsUsd += h.valueUsd;
    }
  }

  const totalReclaimableSol = reclaimableEmptyRentSol + reclaimableDeadRentSol;
  const totalReclaimableUsd = totalReclaimableSol * solPriceUsd;
  const totalPortfolioUsd = solValueUsd + coreHoldingsUsd + sweepableDustUsd;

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
    coreHoldingsUsd,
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
  const endpoint = getSolanaRpcEndpoint(network);
  const connection = new Connection(endpoint, 'confirmed');
  const splProgramId = new PublicKey(SPL_TOKEN_PROGRAM_ID);
  const token2022ProgramId = new PublicKey(TOKEN_2022_PROGRAM_ID);

  const [lamportsSettled, splSettled, token2022Settled, corePricesSettled] =
    await Promise.allSettled([
      connection.getBalance(owner, 'confirmed'),
      connection.getParsedTokenAccountsByOwner(owner, { programId: splProgramId }),
      connection.getParsedTokenAccountsByOwner(owner, { programId: token2022ProgramId }),
      getCorePrices(),
    ]);

  if (lamportsSettled.status === 'rejected') {
    throw new Error(
      `Solana RPC error on ${network}: ${
        lamportsSettled.reason instanceof Error
          ? lamportsSettled.reason.message
          : String(lamportsSettled.reason)
      }`
    );
  }

  if (splSettled.status === 'rejected' && token2022Settled.status === 'rejected') {
    throw new Error(
      `Unable to fetch Solana token accounts on ${network}. Public RPC may be rate-limited; try again or configure NEXT_PUBLIC_SOLANA_RPC_URL.`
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

  const holdings = parsedAccounts
    .map((acc) =>
      classifyWalletHolding(acc, marketMap.get(acc.mint), {
        pricingFailed: failedMints.has(acc.mint),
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
