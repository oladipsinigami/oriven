import {
  CORE_STABLE_OR_NATIVE_MINTS,
  KNOWN_MINTS_BY_SYMBOL,
  SWEEP_TARGET_LIST,
  SWEEP_TARGETS,
  findKnownTokenByMint,
} from '@/lib/solana-constants';
import type {
  AuthorityStatus,
  CoinGeckoAttribution,
  CoinGeckoTier,
  CorePricesResponse,
  CoreTokenPrice,
  DexActivitySummary,
  ExitRiskTier,
  FiatCurrency,
  HolderDistributionBands,
  HolderSlice,
  HolderTrendDirection,
  HolderTrendPoint,
  HoneypotStatus,
  MarketPulseFeed,
  MarketPulseResponse,
  OhlcvPoint,
  OwnershipVerdict,
  RecentDexTrade,
  SolanaPulseToken,
  SweepTargetSymbol,
  TokenSearchMatch,
  TokenXRayReport,
  VerdictSeverity,
} from '@/types/oriven';

export interface CoinGeckoConfig {
  tier: CoinGeckoTier;
  baseUrl: string;
  headers: Record<string, string>;
}

export interface MultiTokenMarketData {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  imageUrl: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  fetchedAt: number;
}

export const COINGECKO_ATTRIBUTION: CoinGeckoAttribution = {
  text: 'Data by CoinGecko',
  url: 'https://www.coingecko.com/en/api',
};

const PRICES_CACHE_TTL_MS = 15_000;
const SEARCH_CACHE_TTL_MS = 15_000;
const MULTI_TOKEN_CACHE_TTL_MS = 15_000;
const XRAY_CACHE_TTL_MS = 30_000;
const MARKET_PULSE_CACHE_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MULTI_TOKEN_CHUNK_SIZE = 30;
const MULTI_TOKEN_CONCURRENCY = 8;

const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidSolanaAddress(value: string): boolean {
  return SOLANA_BASE58_REGEX.test(value.trim());
}

export class InvalidTokenInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTokenInputError';
  }
}

export class TokenNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenNotFoundError';
  }
}

let pricesCache: CorePricesResponse | null = null;
let inFlightPricesPromise: Promise<CorePricesResponse> | null = null;

interface SearchCacheEntry {
  results: TokenSearchMatch[];
  tier: CoinGeckoTier;
  fetchedAt: number;
}

const searchCache = new Map<string, SearchCacheEntry>();
const inFlightSearchPromises = new Map<string, Promise<TokenSearchMatch[]>>();

const multiTokenCache = new Map<string, MultiTokenMarketData>();
const xrayCache = new Map<string, TokenXRayReport>();
const inFlightXrayPromises = new Map<string, Promise<TokenXRayReport>>();
const marketPulseCache = new Map<string, MarketPulseResponse>();
const inFlightPulsePromises = new Map<string, Promise<MarketPulseResponse>>();

/**
 * Auto-detect CoinGecko tier from environment variables.
 * Never logs or exposes API keys.
 */
export function getCoinGeckoConfig(): CoinGeckoConfig {
  const proKey = process.env.COINGECKO_PRO_API_KEY?.trim();
  if (proKey) {
    return {
      tier: 'pro',
      baseUrl: 'https://pro-api.coingecko.com/api/v3',
      headers: { 'x-cg-pro-api-key': proKey },
    };
  }

  const demoKey = process.env.COINGECKO_DEMO_API_KEY?.trim();
  if (demoKey) {
    return {
      tier: 'demo',
      baseUrl: 'https://api.coingecko.com/api/v3',
      headers: { 'x-cg-demo-api-key': demoKey },
    };
  }

  return {
    tier: 'public',
    baseUrl: 'https://api.coingecko.com/api/v3',
    headers: {},
  };
}

export function resetOrivenCoinGeckoCaches(): void {
  pricesCache = null;
  inFlightPricesPromise = null;
  searchCache.clear();
  inFlightSearchPromises.clear();
  multiTokenCache.clear();
  xrayCache.clear();
  inFlightXrayPromises.clear();
  marketPulseCache.clear();
  inFlightPulsePromises.clear();
}

function buildOnchainUrl(config: CoinGeckoConfig, path: string): string {
  return config.tier === 'public'
    ? `https://api.geckoterminal.com/api/v2${path}`
    : `${config.baseUrl}/onchain${path}`;
}

export function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeEpochMs(value: unknown, fallbackMs: number): number {
  const num = parseFiniteNumber(value);
  if (num === null || num <= 0) return fallbackMs;
  return num < 1e12 ? Math.round(num * 1000) : Math.round(num);
}

function stripSolanaPrefix(rawId: unknown): string {
  if (typeof rawId !== 'string') return '';
  return rawId.trim().replace(/^solana_/, '');
}

function formatCompactUsd(amount: number): string {
  if (amount >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `$${(amount / 1_000).toFixed(1)}K`;
  if (amount >= 10) return `$${amount.toFixed(0)}`;
  return `$${amount.toFixed(2)}`;
}

async function fetchJsonWithTimeout(
  url: string,
  headers: Record<string, string>
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    return await fetch(url, {
      headers: {
        Accept: 'application/json',
        ...headers,
      },
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function parseAuthorityStatus(value: unknown): AuthorityStatus {
  if (value === true) return 'active';
  if (value === false) return 'revoked';
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'yes' || lower === 'true' || lower === 'enabled' || lower === 'active') {
      return 'active';
    }
    if (lower === 'no' || lower === 'false' || lower === 'disabled' || lower === 'revoked') {
      return 'revoked';
    }
  }
  return 'unknown';
}

function parseHoneypotStatus(value: unknown): HoneypotStatus {
  if (value === true) return 'yes';
  if (value === false) return 'no';
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'yes' || lower === 'true') return 'yes';
    if (lower === 'no' || lower === 'false') return 'no';
  }
  return 'unknown';
}

interface RawSimplePriceEntry {
  usd?: unknown;
  ngn?: unknown;
  eur?: unknown;
  gbp?: unknown;
  usd_24h_change?: unknown;
  last_updated_at?: unknown;
}

async function fetchCorePricesFromUpstream(config: CoinGeckoConfig): Promise<CorePricesResponse> {
  const ids = SWEEP_TARGET_LIST.map((t) => t.coingeckoId).join(',');
  const url =
    `${config.baseUrl}/simple/price` +
    `?ids=${ids}` +
    `&vs_currencies=usd,ngn,eur,gbp` +
    `&include_24hr_change=true` +
    `&include_last_updated_at=true`;

  const response = await fetchJsonWithTimeout(url, config.headers);
  if (!response.ok) {
    throw new Error(
      `CoinGecko /simple/price returned HTTP ${response.status} ${response.statusText}`.trim()
    );
  }

  const payload = (await response.json()) as Record<string, RawSimplePriceEntry> | null;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('CoinGecko /simple/price returned an invalid JSON payload.');
  }

  const now = Date.now();
  const prices = {} as Record<SweepTargetSymbol, CoreTokenPrice>;

  for (const target of SWEEP_TARGET_LIST) {
    const entry = payload[target.coingeckoId];
    if (!entry || typeof entry !== 'object') {
      throw new Error(
        `CoinGecko /simple/price omitted required token "${target.symbol}" (${target.coingeckoId}).`
      );
    }

    const usd = parseFiniteNumber(entry.usd);
    const ngn = parseFiniteNumber(entry.ngn);
    const eur = parseFiniteNumber(entry.eur);
    const gbp = parseFiniteNumber(entry.gbp);

    if (usd === null || ngn === null || eur === null || gbp === null || usd <= 0) {
      throw new Error(
        `CoinGecko /simple/price returned incomplete fiat quotes for "${target.symbol}".`
      );
    }

    prices[target.symbol] = {
      symbol: target.symbol,
      coingeckoId: target.coingeckoId,
      usd,
      ngn,
      eur,
      gbp,
      usd24hChange: parseFiniteNumber(entry.usd_24h_change) ?? 0,
      lastUpdatedAt: normalizeEpochMs(entry.last_updated_at, now),
    };
  }

  const reference = prices.USDC.usd > 0 ? prices.USDC : prices.SOL;
  const fiatRates: Record<FiatCurrency, number> = {
    usd: 1,
    ngn: reference.ngn / reference.usd,
    eur: reference.eur / reference.usd,
    gbp: reference.gbp / reference.usd,
  };

  const result: CorePricesResponse = {
    prices,
    fiatRates,
    fetchedAt: now,
    cacheTtlMs: PRICES_CACHE_TTL_MS,
    stale: false,
    tier: config.tier,
    attribution: { ...COINGECKO_ATTRIBUTION },
  };

  pricesCache = result;
  return result;
}

/**
 * Fetch batched live SOL / USDC / USDT prices and USD->NGN/EUR/GBP fiat rates with 15s single-flight cache.
 */
export async function getCorePrices(options?: {
  forceRefresh?: boolean;
}): Promise<CorePricesResponse> {
  const config = getCoinGeckoConfig();
  const forceRefresh = options?.forceRefresh === true;

  if (
    !forceRefresh &&
    pricesCache &&
    pricesCache.tier === config.tier &&
    Date.now() - pricesCache.fetchedAt < PRICES_CACHE_TTL_MS
  ) {
    return pricesCache;
  }

  if (inFlightPricesPromise) {
    return inFlightPricesPromise;
  }

  const promise = (async () => {
    try {
      return await fetchCorePricesFromUpstream(config);
    } catch (error) {
      if (pricesCache) {
        return {
          ...pricesCache,
          stale: true,
          tier: config.tier,
        };
      }
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Unable to fetch live CoinGecko prices: ${detail}`);
    } finally {
      inFlightPricesPromise = null;
    }
  })();

  inFlightPricesPromise = promise;
  return promise;
}

interface RawSearchPoolItem {
  id?: unknown;
  attributes?: {
    name?: unknown;
    base_token_price_usd?: unknown;
    reserve_in_usd?: unknown;
    volume_usd?: { h24?: unknown };
  };
  relationships?: {
    base_token?: { data?: { id?: unknown } };
    network?: { data?: { id?: unknown } };
  };
}

interface RawSearchIncludedToken {
  id?: unknown;
  type?: unknown;
  attributes?: {
    address?: unknown;
    name?: unknown;
    symbol?: unknown;
    image_url?: unknown;
    price_usd?: unknown;
  };
}

interface RawPoolSearchResponse {
  data?: RawSearchPoolItem[];
  included?: RawSearchIncludedToken[];
}

function mergeSearchMatch(existing: TokenSearchMatch, candidate: TokenSearchMatch): TokenSearchMatch {
  const existingLiq = existing.liquidityUsd ?? -1;
  const candidateLiq = candidate.liquidityUsd ?? -1;
  const primary = candidateLiq > existingLiq ? candidate : existing;
  const secondary = primary === candidate ? existing : candidate;

  return {
    mint: primary.mint,
    symbol: primary.symbol || secondary.symbol,
    name: primary.name || secondary.name,
    priceUsd: primary.priceUsd ?? secondary.priceUsd,
    liquidityUsd: primary.liquidityUsd ?? secondary.liquidityUsd,
    volume24hUsd: primary.volume24hUsd ?? secondary.volume24hUsd,
    topPoolName: primary.topPoolName ?? secondary.topPoolName,
    imageUrl: primary.imageUrl ?? secondary.imageUrl,
  };
}

async function fetchSolanaSearchFromUpstream(
  query: string,
  config: CoinGeckoConfig
): Promise<TokenSearchMatch[]> {
  const url = buildOnchainUrl(
    config,
    `/search/pools?query=${encodeURIComponent(query)}&network=solana`
  );
  const response = await fetchJsonWithTimeout(url, config.headers);

  if (response.status === 404) return [];
  if (!response.ok) {
    throw new Error(
      `CoinGecko Solana search failed with HTTP ${response.status} ${response.statusText}`.trim()
    );
  }

  const payload = (await response.json()) as RawPoolSearchResponse | null;
  if (!payload || typeof payload !== 'object') return [];

  const includedById = new Map<string, RawSearchIncludedToken>();
  const includedByMint = new Map<string, RawSearchIncludedToken>();

  if (Array.isArray(payload.included)) {
    for (const item of payload.included) {
      if (!item || item.type !== 'token') continue;
      if (typeof item.id === 'string' && item.id.trim()) {
        includedById.set(item.id.trim(), item);
      }
      const incMint =
        (typeof item.attributes?.address === 'string' && item.attributes.address.trim()) ||
        stripSolanaPrefix(item.id);
      if (SOLANA_BASE58_REGEX.test(incMint)) {
        includedByMint.set(incMint, item);
      }
    }
  }

  const byMint = new Map<string, TokenSearchMatch>();

  if (Array.isArray(payload.data)) {
    for (const pool of payload.data) {
      if (!pool || typeof pool !== 'object') continue;
      const networkId = pool.relationships?.network?.data?.id;
      if (typeof networkId === 'string' && networkId.trim() && networkId.trim() !== 'solana') {
        continue;
      }

      const rawBaseId = pool.relationships?.base_token?.data?.id;
      const mint = stripSolanaPrefix(rawBaseId);
      if (!SOLANA_BASE58_REGEX.test(mint)) continue;

      const incToken =
        (typeof rawBaseId === 'string' ? includedById.get(rawBaseId.trim()) : undefined) ??
        includedByMint.get(mint);

      const topPoolName =
        typeof pool.attributes?.name === 'string' && pool.attributes.name.trim()
          ? pool.attributes.name.trim()
          : null;
      const incSymbol =
        typeof incToken?.attributes?.symbol === 'string' ? incToken.attributes.symbol.trim() : '';
      const incName =
        typeof incToken?.attributes?.name === 'string' ? incToken.attributes.name.trim() : '';
      const poolSymbol = topPoolName ? topPoolName.split('/')[0]?.trim() ?? '' : '';

      const known = findKnownTokenByMint(mint);
      const symbol = incSymbol || known?.symbol || poolSymbol || mint.slice(0, 6);
      const name = incName || known?.name || symbol;
      const priceUsd =
        parseFiniteNumber(pool.attributes?.base_token_price_usd) ??
        parseFiniteNumber(incToken?.attributes?.price_usd);
      const liquidityUsd = parseFiniteNumber(pool.attributes?.reserve_in_usd);
      const volume24hUsd = parseFiniteNumber(pool.attributes?.volume_usd?.h24);
      const imageUrl =
        typeof incToken?.attributes?.image_url === 'string' && incToken.attributes.image_url.trim()
          ? incToken.attributes.image_url.trim()
          : null;

      const match: TokenSearchMatch = {
        mint,
        symbol,
        name,
        priceUsd,
        liquidityUsd,
        volume24hUsd,
        topPoolName,
        imageUrl,
      };

      const existing = byMint.get(mint);
      byMint.set(mint, existing ? mergeSearchMatch(existing, match) : match);
    }
  }

  return Array.from(byMint.values())
    .sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1))
    .slice(0, 6);
}

/** Search top 6 Solana tokens/pools matching a query string or mint. */
export async function searchSolanaTokens(query: string): Promise<TokenSearchMatch[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new InvalidTokenInputError('Search query is required.');
  }

  const config = getCoinGeckoConfig();
  const cacheKey = `${config.tier}:${trimmed.toLowerCase()}`;
  const cached = searchCache.get(cacheKey);

  if (cached && Date.now() - cached.fetchedAt < SEARCH_CACHE_TTL_MS) {
    return cached.results;
  }

  const existing = inFlightSearchPromises.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const results = await fetchSolanaSearchFromUpstream(trimmed, config);
      searchCache.set(cacheKey, {
        results,
        tier: config.tier,
        fetchedAt: Date.now(),
      });
      return results;
    } finally {
      inFlightSearchPromises.delete(cacheKey);
    }
  })();

  inFlightSearchPromises.set(cacheKey, promise);
  return promise;
}

interface RawMultiTokenItem {
  id?: unknown;
  attributes?: {
    address?: unknown;
    name?: unknown;
    symbol?: unknown;
    decimals?: unknown;
    image_url?: unknown;
    price_usd?: unknown;
    total_reserve_in_usd?: unknown;
    volume_usd?: { h24?: unknown };
  };
}

interface RawMultiTokenResponse {
  data?: RawMultiTokenItem[];
}

export interface MultiTokenBatchResult {
  data: Map<string, MultiTokenMarketData>;
  failedMints: Set<string>;
}

/**
 * Batch-fetch Solana token prices, liquidity, and metadata in chunks of 30 with bounded concurrency
 * and failure tracking so upstream rate-limits never silently mark holdings as dead/burnable.
 */
export async function getSolanaTokensBatchWithStatus(
  mints: string[]
): Promise<MultiTokenBatchResult> {
  const config = getCoinGeckoConfig();
  const uniqueMints = Array.from(
    new Set(mints.map((m) => m.trim()).filter((m) => SOLANA_BASE58_REGEX.test(m)))
  );
  const data = new Map<string, MultiTokenMarketData>();
  const failedMints = new Set<string>();
  if (uniqueMints.length === 0) return { data, failedMints };

  const now = Date.now();
  const uncached: string[] = [];

  for (const mint of uniqueMints) {
    const cacheKey = `${config.tier}:${mint}`;
    const cached = multiTokenCache.get(cacheKey);
    if (cached && now - cached.fetchedAt < MULTI_TOKEN_CACHE_TTL_MS) {
      data.set(mint, cached);
    } else {
      uncached.push(mint);
    }
  }

  if (uncached.length === 0) return { data, failedMints };

  const chunks: string[][] = [];
  for (let i = 0; i < uncached.length; i += MULTI_TOKEN_CHUNK_SIZE) {
    chunks.push(uncached.slice(i, i + MULTI_TOKEN_CHUNK_SIZE));
  }

  let nextChunkIndex = 0;

  async function processChunk(chunk: string[]): Promise<void> {
    const url = buildOnchainUrl(
      config,
      `/networks/solana/tokens/multi/${encodeURIComponent(chunk.join(','))}`
    );

    let response: Response | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        response = await fetchJsonWithTimeout(url, config.headers);
        if (response.status === 429 || response.status >= 500) {
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 350));
            continue;
          }
        }
        break;
      } catch {
        response = null;
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }
    }

    if (!response) {
      for (const mint of chunk) failedMints.add(mint);
      return;
    }

    if (response.status === 404) {
      // CoinGecko returned 404 (none of the mints in this chunk are indexed)
      return;
    }

    if (!response.ok) {
      for (const mint of chunk) failedMints.add(mint);
      return;
    }

    let payload: RawMultiTokenResponse | null;
    try {
      payload = (await response.json()) as RawMultiTokenResponse | null;
    } catch {
      for (const mint of chunk) failedMints.add(mint);
      return;
    }
    if (!Array.isArray(payload?.data)) return;

    const fetchedAt = Date.now();
    for (const item of payload.data) {
      const attrs = item?.attributes;
      if (!attrs || typeof attrs !== 'object') continue;
      const mint =
        (typeof attrs.address === 'string' && attrs.address.trim()) || stripSolanaPrefix(item.id);
      if (!SOLANA_BASE58_REGEX.test(mint)) continue;

      const known = findKnownTokenByMint(mint);
      const symbol =
        (typeof attrs.symbol === 'string' && attrs.symbol.trim()) ||
        known?.symbol ||
        mint.slice(0, 6);
      const name =
        (typeof attrs.name === 'string' && attrs.name.trim()) || known?.name || symbol;
      const imageUrl =
        typeof attrs.image_url === 'string' &&
        attrs.image_url.trim() &&
        attrs.image_url.trim() !== 'missing.png'
          ? attrs.image_url.trim()
          : null;

      const entry: MultiTokenMarketData = {
        mint,
        symbol,
        name,
        decimals: parseFiniteNumber(attrs.decimals),
        imageUrl,
        priceUsd: parseFiniteNumber(attrs.price_usd),
        liquidityUsd: parseFiniteNumber(attrs.total_reserve_in_usd),
        volume24hUsd: parseFiniteNumber(attrs.volume_usd?.h24),
        fetchedAt,
      };

      multiTokenCache.set(`${config.tier}:${mint}`, entry);
      data.set(mint, entry);
    }
  }

  const workerCount = Math.min(MULTI_TOKEN_CONCURRENCY, chunks.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const current = nextChunkIndex;
        nextChunkIndex += 1;
        if (current >= chunks.length) break;
        await processChunk(chunks[current]);
      }
    })
  );

  return { data, failedMints };
}

/**
 * Batch-fetch Solana token prices, liquidity, and metadata in chunks of 30 via
 * CoinGecko `/onchain/networks/solana/tokens/multi/{mints}`.
 */
export async function getSolanaTokensBatch(
  mints: string[]
): Promise<Map<string, MultiTokenMarketData>> {
  const { data } = await getSolanaTokensBatchWithStatus(mints);
  return data;
}

// --- 6-Endpoint Ownership X-Ray Engine ---

interface RawTokenDetailResponse {
  data?: {
    attributes?: {
      address?: unknown;
      name?: unknown;
      symbol?: unknown;
      decimals?: unknown;
      image_url?: unknown;
      coingecko_coin_id?: unknown;
      price_usd?: unknown;
      fdv_usd?: unknown;
      market_cap_usd?: unknown;
      total_reserve_in_usd?: unknown;
      volume_usd?: { h24?: unknown };
    };
    relationships?: {
      top_pools?: { data?: Array<{ id?: unknown; type?: unknown }> };
    };
  };
  included?: Array<{
    id?: unknown;
    type?: unknown;
    attributes?: {
      address?: unknown;
      name?: unknown;
      pool_created_at?: unknown;
      reserve_in_usd?: unknown;
      volume_usd?: { h24?: unknown };
      price_change_percentage?: { h24?: unknown };
    };
  }>;
}

interface RawTokenInfoResponse {
  data?: {
    attributes?: {
      image_url?: unknown;
      gt_score?: unknown;
      mint_authority?: unknown;
      freeze_authority?: unknown;
      is_honeypot?: unknown;
      developer_holding_percentage?: unknown;
      holders?: {
        count?: unknown;
        last_updated?: unknown;
        distribution_percentage?: {
          top_10?: unknown;
          '11_20'?: unknown;
          '21_40'?: unknown;
          rest?: unknown;
        };
      };
      holders_count?: unknown;
    };
  };
}

interface RawTopHoldersResponse {
  data?: {
    attributes?: {
      holders?: Array<{
        rank?: unknown;
        address?: unknown;
        label?: unknown;
        amount?: unknown;
        percentage?: unknown;
        value?: unknown;
      }>;
    };
  };
}

interface RawHoldersChartResponse {
  data?: {
    attributes?: {
      token_holders_list?: Array<[unknown, unknown]>;
    };
  };
}

interface RawTradesResponse {
  data?: Array<{
    attributes?: {
      tx_hash?: unknown;
      block_timestamp?: unknown;
      kind?: unknown;
      volume_in_usd?: unknown;
      tx_from_address?: unknown;
      pool_dex?: unknown;
      is_anomalous?: unknown;
    };
  }>;
}

interface RawOhlcvResponse {
  data?: {
    attributes?: {
      ohlcv_list?: Array<[unknown, unknown, unknown, unknown, unknown, unknown]>;
    };
  };
}

export interface VerdictComputationInput {
  symbol: string;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  gtScore: number | null;
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  isHoneypot: HoneypotStatus;
  developerHoldingPct: number | null;
  distribution: HolderDistributionBands;
  holderCount: number | null;
  holderDelta30dCount: number | null;
  holderDelta30dPct: number | null;
  drawdownFrom30dPeakPct: number | null;
}

export function classifyHolderTrend(
  holderDelta30dPct: number | null
): HolderTrendDirection {
  if (holderDelta30dPct === null || !Number.isFinite(holderDelta30dPct)) {
    return 'unavailable';
  }
  if (holderDelta30dPct >= 1.5) return 'topped_up';
  if (holderDelta30dPct <= -1.5) return 'topped_down';
  return 'flat';
}

function escalateSeverity(
  current: VerdictSeverity,
  next: VerdictSeverity
): VerdictSeverity {
  if (current === 'high_risk' || next === 'high_risk') return 'high_risk';
  if (current === 'caution' || next === 'caution') return 'caution';
  return 'safe';
}

export function computeOwnershipVerdict(input: VerdictComputationInput): OwnershipVerdict {
  const reasons: string[] = [];
  let severity: VerdictSeverity = 'safe';

  // 1. Honeypot check
  if (input.isHoneypot === 'yes') {
    severity = escalateSeverity(severity, 'high_risk');
    reasons.push('CoinGecko flagged this token as a potential honeypot.');
  }

  // 2. Real DEX liquidity check
  if (input.liquidityUsd === null) {
    severity = escalateSeverity(severity, 'caution');
    reasons.push('Solana DEX liquidity could not be verified on CoinGecko.');
  } else if (input.liquidityUsd < 10_000) {
    severity = escalateSeverity(severity, 'high_risk');
    reasons.push(
      `Very low DEX liquidity (${formatCompactUsd(input.liquidityUsd)}) — high slippage or exit risk.`
    );
  } else if (input.liquidityUsd < 250_000) {
    severity = escalateSeverity(severity, 'caution');
    reasons.push(
      `Moderate DEX liquidity (${formatCompactUsd(input.liquidityUsd)}) — watch slippage on larger orders.`
    );
  } else {
    reasons.push(
      `Strong real DEX liquidity (${formatCompactUsd(input.liquidityUsd)}${
        input.volume24hUsd !== null ? ` with ${formatCompactUsd(input.volume24hUsd)} 24h volume` : ''
      }).`
    );
  }

  // 3. Top-10 concentration check
  const top10 = input.distribution.top10Pct;
  const rest = input.distribution.restPct;
  if (top10 !== null) {
    if (top10 >= 70) {
      severity = escalateSeverity(severity, 'high_risk');
      reasons.push(
        `Top 10 wallets hold ${top10.toFixed(1)}% of total supply — heavily concentrated ownership.`
      );
    } else if (top10 >= 50) {
      severity = escalateSeverity(severity, 'caution');
      reasons.push(
        `Top 10 wallets hold ${top10.toFixed(1)}% of supply${
          rest !== null ? ` (everyday holders outside top 40 own ${rest.toFixed(1)}%)` : ''
        } — elevated whale concentration.`
      );
    } else {
      reasons.push(
        `Top 10 wallets hold ${top10.toFixed(1)}% of supply${
          rest !== null ? ` while wallets outside top 40 hold ${rest.toFixed(1)}%` : ''
        }.`
      );
    }
  } else {
    reasons.push('Holder band breakdown is currently unavailable for this mint.');
  }

  // 4. Authorities & Developer holdings
  if (input.mintAuthority === 'active' && input.freezeAuthority === 'active') {
    if (input.gtScore === null || input.gtScore < 50) {
      severity = escalateSeverity(severity, 'high_risk');
    } else {
      severity = escalateSeverity(severity, 'caution');
    }
    reasons.push('Both Mint Authority and Freeze Authority are still active.');
  } else if (input.mintAuthority === 'active') {
    severity = escalateSeverity(severity, 'caution');
    reasons.push('Mint Authority is still active — new tokens can still be minted.');
  } else if (input.freezeAuthority === 'active') {
    severity = escalateSeverity(severity, 'caution');
    reasons.push('Freeze Authority is still active — wallet transfers could be frozen.');
  } else if (input.mintAuthority === 'revoked' && input.freezeAuthority === 'revoked') {
    reasons.push('Mint Authority and Freeze Authority are both revoked.');
  }

  if (input.developerHoldingPct !== null && input.developerHoldingPct >= 20) {
    severity = escalateSeverity(severity, 'high_risk');
    reasons.push(`Developer wallets control ${input.developerHoldingPct.toFixed(1)}% of supply.`);
  } else if (input.developerHoldingPct !== null && input.developerHoldingPct >= 5) {
    severity = escalateSeverity(severity, 'caution');
    reasons.push(`Developer wallets hold ${input.developerHoldingPct.toFixed(1)}% of supply.`);
  }

  if (input.gtScore !== null) {
    if (input.gtScore < 45) {
      severity = escalateSeverity(severity, 'high_risk');
      reasons.push(`Low CoinGecko GT Score (${Math.round(input.gtScore)}/100).`);
    } else if (input.gtScore < 65) {
      severity = escalateSeverity(severity, 'caution');
      reasons.push(`Moderate CoinGecko GT Score (${Math.round(input.gtScore)}/100).`);
    } else {
      reasons.push(`Healthy CoinGecko GT Score (${Math.round(input.gtScore)}/100).`);
    }
  }

  // 5. Holder Topped Up vs Topped Down summary
  const holderTrendDirection = classifyHolderTrend(input.holderDelta30dPct);
  let holderTrendSummary: string;
  const priceDrawdownClause =
    input.drawdownFrom30dPeakPct !== null
      ? input.drawdownFrom30dPeakPct <= -1
        ? ` Price is ${Math.abs(input.drawdownFrom30dPeakPct).toFixed(1)}% below its 30-day peak.`
        : ' Price is trading near its 30-day high.'
      : '';

  if (
    holderTrendDirection === 'topped_up' &&
    input.holderDelta30dPct !== null &&
    input.holderDelta30dCount !== null
  ) {
    holderTrendSummary = `Holders topped up by +${input.holderDelta30dPct.toFixed(1)}% (+${Math.abs(
      input.holderDelta30dCount
    ).toLocaleString('en-US')} wallets) over the last 30 days.${priceDrawdownClause}`;
  } else if (
    holderTrendDirection === 'topped_down' &&
    input.holderDelta30dPct !== null &&
    input.holderDelta30dCount !== null
  ) {
    holderTrendSummary = `Holders topped down by ${input.holderDelta30dPct.toFixed(1)}% (-${Math.abs(
      input.holderDelta30dCount
    ).toLocaleString('en-US')} wallets) over the last 30 days.${priceDrawdownClause}`;
  } else if (
    holderTrendDirection === 'flat' &&
    input.holderDelta30dPct !== null &&
    input.holderDelta30dCount !== null
  ) {
    const sign = input.holderDelta30dPct >= 0 ? '+' : '';
    holderTrendSummary = `Holder count stayed mostly steady (${sign}${input.holderDelta30dPct.toFixed(
      1
    )}% over 30 days).${priceDrawdownClause}`;
  } else {
    holderTrendSummary = `30-day holder history is unavailable on CoinGecko for ${input.symbol}.${priceDrawdownClause}`;
  }

  // Headline & Summary
  let headline: string;
  if (severity === 'high_risk') {
    headline = `High Risk — ${input.symbol} shows serious liquidity or ownership red flags`;
  } else if (severity === 'caution') {
    headline = `Caution — Check ${input.symbol} concentration, authority, or pool depth before buying`;
  } else {
    headline = `Looks Liquid & Distributed — ${input.symbol} has real DEX depth and verified ownership`;
  }

  const parts: string[] = [];
  if (input.liquidityUsd !== null) {
    parts.push(`${formatCompactUsd(input.liquidityUsd)} in Solana DEX liquidity`);
  }
  if (top10 !== null) {
    parts.push(`top 10 wallets hold ${top10.toFixed(1)}%`);
  }
  if (input.holderCount !== null) {
    parts.push(`${input.holderCount.toLocaleString('en-US')} total holders`);
  }
  if (input.gtScore !== null) {
    parts.push(`GT Score ${Math.round(input.gtScore)}/100`);
  }

  const summary =
    parts.length > 0
      ? `${input.symbol} currently shows ${parts.join(', ')}. ${holderTrendSummary}`
      : `${input.symbol} has limited onchain metadata on CoinGecko. ${holderTrendSummary}`;

  return {
    level: severity,
    headline,
    summary,
    reasons,
    holderTrendDirection,
    holderTrendSummary,
  };
}

function parseDistribution(
  rawDist:
    | {
        top_10?: unknown;
        '11_20'?: unknown;
        '21_40'?: unknown;
        rest?: unknown;
      }
    | undefined,
  topHolders: HolderSlice[]
): HolderDistributionBands {
  const top10FromInfo = parseFiniteNumber(rawDist?.top_10);
  const band11To20Pct = parseFiniteNumber(rawDist?.['11_20']);
  const band21To40Pct = parseFiniteNumber(rawDist?.['21_40']);
  const restPct = parseFiniteNumber(rawDist?.rest);

  // Fallback: if CoinGecko omitted distribution_percentage.top_10, sum exact top 10 holders if present
  const top10Pct =
    top10FromInfo !== null
      ? top10FromInfo
      : topHolders.length > 0
        ? Math.min(
            100,
            topHolders.slice(0, 10).reduce((acc, h) => acc + h.percentage, 0)
          )
        : null;

  return {
    top10Pct,
    band11To20Pct,
    band21To40Pct,
    restPct,
  };
}

async function resolveMintForXRay(mintOrQuery: string): Promise<string> {
  const trimmed = mintOrQuery.trim();
  if (!trimmed) {
    throw new InvalidTokenInputError('Token mint address or symbol is required.');
  }

  if (SOLANA_BASE58_REGEX.test(trimmed)) {
    return trimmed;
  }

  const known = KNOWN_MINTS_BY_SYMBOL[trimmed.toUpperCase()];
  if (known) {
    return known.mint;
  }

  const matches = await searchSolanaTokens(trimmed);
  if (matches.length === 0) {
    throw new TokenNotFoundError(`No Solana token found matching "${trimmed}".`);
  }
  return matches[0].mint;
}

async function fetchOptionalJson<T>(
  url: string,
  headers: Record<string, string>
): Promise<T | null> {
  const response = await fetchJsonWithTimeout(url, headers);
  if (!response.ok) return null;
  return (await response.json()) as T;
}

async function fetchTokenXRayFromUpstream(
  mint: string,
  config: CoinGeckoConfig
): Promise<TokenXRayReport> {
  const tokenUrl = buildOnchainUrl(
    config,
    `/networks/solana/tokens/${mint}?include=top_pools`
  );
  const infoUrl = buildOnchainUrl(config, `/networks/solana/tokens/${mint}/info`);
  const topHoldersUrl = buildOnchainUrl(
    config,
    `/networks/solana/tokens/${mint}/top_holders`
  );
  const holdersChartUrl = buildOnchainUrl(
    config,
    `/networks/solana/tokens/${mint}/holders_chart?days=30`
  );
  const tradesUrl = buildOnchainUrl(config, `/networks/solana/tokens/${mint}/trades`);

  // Kick off all 5 mint-based endpoints in parallel immediately
  const tokenPromise = fetchJsonWithTimeout(tokenUrl, config.headers);
  const infoPromise = fetchOptionalJson<RawTokenInfoResponse>(infoUrl, config.headers);
  const topHoldersPromise = fetchOptionalJson<RawTopHoldersResponse>(
    topHoldersUrl,
    config.headers
  );
  const holdersChartPromise = fetchOptionalJson<RawHoldersChartResponse>(
    holdersChartUrl,
    config.headers
  );
  const tradesPromise = fetchOptionalJson<RawTradesResponse>(tradesUrl, config.headers);

  // Wait for primary token + top_pools response first so we can chain OHLCV immediately
  const tokenRes = await tokenPromise;
  if (tokenRes.status === 404) {
    throw new TokenNotFoundError(`Solana token "${mint}" was not found on CoinGecko Onchain.`);
  }
  if (!tokenRes.ok) {
    throw new Error(
      `CoinGecko token lookup failed with HTTP ${tokenRes.status} ${tokenRes.statusText}`.trim()
    );
  }

  const tokenPayload = (await tokenRes.json()) as RawTokenDetailResponse | null;
  const attrs = tokenPayload?.data?.attributes;
  if (!attrs || typeof attrs !== 'object') {
    throw new Error('CoinGecko token lookup returned an unexpected response shape.');
  }

  const includedPools = Array.isArray(tokenPayload?.included)
    ? tokenPayload.included.filter((item) => item && item.type === 'pool')
    : [];
  const topPoolRefId = tokenPayload?.data?.relationships?.top_pools?.data?.[0]?.id;
  const topPool =
    (typeof topPoolRefId === 'string'
      ? includedPools.find((p) => p.id === topPoolRefId)
      : undefined) ?? includedPools[0];

  const topPoolAddress =
    (typeof topPool?.attributes?.address === 'string' && topPool.attributes.address.trim()) ||
    stripSolanaPrefix(topPool?.id ?? topPoolRefId) ||
    null;

  // Endpoint 6: 30-day daily OHLCV for top pool (chained while 2..5 finish)
  const ohlcvPromise = topPoolAddress
    ? fetchOptionalJson<RawOhlcvResponse>(
        buildOnchainUrl(config, `/networks/solana/pools/${topPoolAddress}/ohlcv/day?limit=30`),
        config.headers
      )
    : Promise.resolve(null);

  const [infoSettled, topHoldersSettled, holdersChartSettled, tradesSettled, ohlcvSettled] =
    await Promise.allSettled([
      infoPromise,
      topHoldersPromise,
      holdersChartPromise,
      tradesPromise,
      ohlcvPromise,
    ]);

  const infoPayload = infoSettled.status === 'fulfilled' ? infoSettled.value : null;
  const topHoldersPayload =
    topHoldersSettled.status === 'fulfilled' ? topHoldersSettled.value : null;
  const holdersChartPayload =
    holdersChartSettled.status === 'fulfilled' ? holdersChartSettled.value : null;
  const tradesPayload = tradesSettled.status === 'fulfilled' ? tradesSettled.value : null;
  const ohlcvPayload = ohlcvSettled.status === 'fulfilled' ? ohlcvSettled.value : null;

  const unavailableSections: string[] = [];

  // Parse core attributes
  const known = findKnownTokenByMint(mint);
  const symbol =
    (typeof attrs.symbol === 'string' && attrs.symbol.trim()) ||
    known?.symbol ||
    mint.slice(0, 6);
  const name = (typeof attrs.name === 'string' && attrs.name.trim()) || known?.name || symbol;
  const decimals = parseFiniteNumber(attrs.decimals);
  const coingeckoCoinId =
    typeof attrs.coingecko_coin_id === 'string' && attrs.coingecko_coin_id.trim()
      ? attrs.coingecko_coin_id.trim()
      : null;

  const rawTokenImg =
    typeof attrs.image_url === 'string' &&
    attrs.image_url.trim() &&
    attrs.image_url.trim() !== 'missing.png'
      ? attrs.image_url.trim()
      : null;
  const rawInfoImg =
    typeof infoPayload?.data?.attributes?.image_url === 'string' &&
    infoPayload.data.attributes.image_url.trim() &&
    infoPayload.data.attributes.image_url.trim() !== 'missing.png'
      ? infoPayload.data.attributes.image_url.trim()
      : null;
  const imageUrl = rawInfoImg ?? rawTokenImg;

  const priceUsd = parseFiniteNumber(attrs.price_usd);
  const priceChange24hPct = parseFiniteNumber(
    topPool?.attributes?.price_change_percentage?.h24
  );
  const fdvUsd = parseFiniteNumber(attrs.fdv_usd);
  const marketCapUsd = parseFiniteNumber(attrs.market_cap_usd);
  const liquidityUsd =
    parseFiniteNumber(attrs.total_reserve_in_usd) ??
    parseFiniteNumber(topPool?.attributes?.reserve_in_usd);
  const volume24hUsd =
    parseFiniteNumber(attrs.volume_usd?.h24) ??
    parseFiniteNumber(topPool?.attributes?.volume_usd?.h24);
  const topPoolName =
    typeof topPool?.attributes?.name === 'string' && topPool.attributes.name.trim()
      ? topPool.attributes.name.trim()
      : null;
  const poolCreatedAt =
    typeof topPool?.attributes?.pool_created_at === 'string' &&
    topPool.attributes.pool_created_at.trim()
      ? topPool.attributes.pool_created_at.trim()
      : null;

  // Endpoint 2: Info
  const infoAttrs = infoPayload?.data?.attributes;
  if (!infoAttrs) {
    unavailableSections.push('token_info');
  }

  const gtScore = parseFiniteNumber(infoAttrs?.gt_score);
  const mintAuthority = parseAuthorityStatus(infoAttrs?.mint_authority);
  const freezeAuthority = parseAuthorityStatus(infoAttrs?.freeze_authority);
  const isHoneypot = parseHoneypotStatus(infoAttrs?.is_honeypot);
  const developerHoldingPct = parseFiniteNumber(infoAttrs?.developer_holding_percentage);
  const holderCount =
    parseFiniteNumber(infoAttrs?.holders?.count) ??
    parseFiniteNumber(infoAttrs?.holders_count);
  const holdersLastUpdated =
    typeof infoAttrs?.holders?.last_updated === 'string' &&
    infoAttrs.holders.last_updated.trim()
      ? infoAttrs.holders.last_updated.trim()
      : null;

  // Endpoint 3: Top Holders
  const rawHoldersList = Array.isArray(topHoldersPayload?.data?.attributes?.holders)
    ? topHoldersPayload.data.attributes.holders
    : [];
  const topHolders: HolderSlice[] = rawHoldersList
    .slice(0, 10)
    .map((h, index) => {
      const address = typeof h.address === 'string' ? h.address.trim() : '';
      const percentage = parseFiniteNumber(h.percentage);
      if (!address || percentage === null) return null;
      return {
        rank: parseFiniteNumber(h.rank) ?? index + 1,
        address,
        label: typeof h.label === 'string' && h.label.trim() ? h.label.trim() : null,
        amount: parseFiniteNumber(h.amount),
        percentage,
        valueUsd: parseFiniteNumber(h.value),
      };
    })
    .filter((item): item is HolderSlice => item !== null);

  if (topHolders.length === 0) {
    unavailableSections.push('top_holders');
  }

  const distribution = parseDistribution(
    infoAttrs?.holders?.distribution_percentage,
    topHolders
  );

  // Endpoint 4: Holders Chart (30d)
  const rawHolderPoints = Array.isArray(
    holdersChartPayload?.data?.attributes?.token_holders_list
  )
    ? holdersChartPayload.data.attributes.token_holders_list
    : [];

  const holderHistory: HolderTrendPoint[] = rawHolderPoints
    .map((entry) => {
      if (!Array.isArray(entry) || entry.length < 2) return null;
      const rawDate = entry[0];
      const count = parseFiniteNumber(entry[1]);
      if (typeof rawDate !== 'string' || count === null) return null;
      const ts = Date.parse(rawDate);
      if (!Number.isFinite(ts)) return null;
      return {
        date: rawDate.slice(0, 10),
        timestampMs: ts,
        holders: Math.round(count),
      };
    })
    .filter((pt): pt is HolderTrendPoint => pt !== null)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  let holderDelta30dCount: number | null = null;
  let holderDelta30dPct: number | null = null;
  let holderPeak30d: number | null = null;
  let holderTrough30d: number | null = null;

  if (holderHistory.length >= 2) {
    const first = holderHistory[0].holders;
    const latest = holderHistory[holderHistory.length - 1].holders;
    holderDelta30dCount = latest - first;
    holderDelta30dPct = first > 0 ? ((latest - first) / first) * 100 : null;
    holderPeak30d = Math.max(...holderHistory.map((p) => p.holders));
    holderTrough30d = Math.min(...holderHistory.map((p) => p.holders));
  } else {
    unavailableSections.push('holders_chart');
  }

  // Endpoint 6: 30d Daily OHLCV
  const rawOhlcvList = Array.isArray(ohlcvPayload?.data?.attributes?.ohlcv_list)
    ? ohlcvPayload.data.attributes.ohlcv_list
    : [];

  const ohlcv30d: OhlcvPoint[] = rawOhlcvList
    .map((entry) => {
      if (!Array.isArray(entry) || entry.length < 6) return null;
      const tsSec = parseFiniteNumber(entry[0]);
      const open = parseFiniteNumber(entry[1]);
      const high = parseFiniteNumber(entry[2]);
      const low = parseFiniteNumber(entry[3]);
      const close = parseFiniteNumber(entry[4]);
      const volumeUsd = parseFiniteNumber(entry[5]) ?? 0;
      if (tsSec === null || open === null || high === null || low === null || close === null) {
        return null;
      }
      const timestampMs = tsSec < 1e12 ? tsSec * 1000 : tsSec;
      return {
        timestampMs,
        date: new Date(timestampMs).toISOString().slice(0, 10),
        open,
        high,
        low,
        close,
        volumeUsd,
      };
    })
    .filter((pt): pt is OhlcvPoint => pt !== null)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  let pricePeak30dUsd: number | null = null;
  let priceLow30dUsd: number | null = null;
  let drawdownFrom30dPeakPct: number | null = null;

  if (ohlcv30d.length > 0) {
    pricePeak30dUsd = Math.max(...ohlcv30d.map((p) => p.high));
    priceLow30dUsd = Math.min(...ohlcv30d.map((p) => p.low));
    const current = priceUsd ?? ohlcv30d[ohlcv30d.length - 1].close;
    if (pricePeak30dUsd > 0 && current !== null) {
      drawdownFrom30dPeakPct = ((current - pricePeak30dUsd) / pricePeak30dUsd) * 100;
    }
  } else {
    unavailableSections.push('price_history_30d');
  }

  // Endpoint 5: Live DEX Trades
  const rawTrades = Array.isArray(tradesPayload?.data) ? tradesPayload.data : [];
  const parsedTrades: RecentDexTrade[] = rawTrades
    .map((item) => {
      const t = item?.attributes;
      if (!t || typeof t !== 'object') return null;
      const kind = t.kind === 'buy' ? 'buy' : t.kind === 'sell' ? 'sell' : null;
      const volumeUsdVal = parseFiniteNumber(t.volume_in_usd);
      const txHash = typeof t.tx_hash === 'string' ? t.tx_hash.trim() : '';
      const walletAddress =
        typeof t.tx_from_address === 'string' ? t.tx_from_address.trim() : '';
      const blockTimestamp =
        typeof t.block_timestamp === 'string' ? t.block_timestamp.trim() : '';
      if (!kind || volumeUsdVal === null || !txHash) return null;
      return {
        txHash,
        blockTimestamp,
        kind,
        volumeUsd: volumeUsdVal,
        walletAddress,
        poolDex:
          typeof t.pool_dex === 'string' && t.pool_dex.trim() ? t.pool_dex.trim() : null,
        isAnomalous: t.is_anomalous === true,
      };
    })
    .filter((t): t is RecentDexTrade => t !== null);

  let buysCount = 0;
  let sellsCount = 0;
  let buyVolumeUsd = 0;
  let sellVolumeUsd = 0;
  let largestTradeUsd: number | null = null;

  for (const trade of parsedTrades) {
    if (trade.kind === 'buy') {
      buysCount += 1;
      buyVolumeUsd += trade.volumeUsd;
    } else {
      sellsCount += 1;
      sellVolumeUsd += trade.volumeUsd;
    }
    if (largestTradeUsd === null || trade.volumeUsd > largestTradeUsd) {
      largestTradeUsd = trade.volumeUsd;
    }
  }

  const totalTradeVol = buyVolumeUsd + sellVolumeUsd;
  const dexActivity: DexActivitySummary = {
    sampleSize: parsedTrades.length,
    buysCount,
    sellsCount,
    buyVolumeUsd,
    sellVolumeUsd,
    buyVolumeSharePct: totalTradeVol > 0 ? (buyVolumeUsd / totalTradeVol) * 100 : null,
    largestTradeUsd,
    recentTrades: parsedTrades.slice(0, 12),
  };

  if (parsedTrades.length === 0) {
    unavailableSections.push('recent_trades');
  }

  const verdict = computeOwnershipVerdict({
    symbol,
    liquidityUsd,
    volume24hUsd,
    gtScore,
    mintAuthority,
    freezeAuthority,
    isHoneypot,
    developerHoldingPct,
    distribution,
    holderCount,
    holderDelta30dCount,
    holderDelta30dPct,
    drawdownFrom30dPeakPct,
  });

  const report: TokenXRayReport = {
    mint,
    symbol,
    name,
    decimals,
    imageUrl,
    coingeckoCoinId,
    priceUsd,
    priceChange24hPct,
    fdvUsd,
    marketCapUsd,
    liquidityUsd,
    volume24hUsd,
    topPoolAddress,
    topPoolName,
    poolCreatedAt,
    gtScore,
    mintAuthority,
    freezeAuthority,
    isHoneypot,
    developerHoldingPct,
    holderCount,
    holdersLastUpdated,
    distribution,
    topHolders,
    holderHistory,
    holderDelta30dCount,
    holderDelta30dPct,
    holderPeak30d,
    holderTrough30d,
    ohlcv30d,
    pricePeak30dUsd,
    priceLow30dUsd,
    drawdownFrom30dPeakPct,
    dexActivity,
    verdict,
    unavailableSections,
    tier: config.tier,
    fetchedAt: Date.now(),
    cacheTtlMs: XRAY_CACHE_TTL_MS,
    attribution: { ...COINGECKO_ATTRIBUTION },
  };

  xrayCache.set(`${config.tier}:${mint}`, report);
  return report;
}

/**
 * Full 6-endpoint CoinGecko Analyst Ownership X-Ray for any Solana mint or token query,
 * with 30s single-flight TTL coalescing cache.
 */
export async function getTokenOwnershipXRay(
  mintOrQuery: string,
  options?: { forceRefresh?: boolean }
): Promise<TokenXRayReport> {
  const mint = await resolveMintForXRay(mintOrQuery);
  const config = getCoinGeckoConfig();
  const cacheKey = `${config.tier}:${mint}`;

  if (!options?.forceRefresh) {
    const cached = xrayCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < XRAY_CACHE_TTL_MS) {
      return cached;
    }
  }

  const existing = inFlightXrayPromises.get(cacheKey);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    try {
      return await fetchTokenXRayFromUpstream(mint, config);
    } finally {
      inFlightXrayPromises.delete(cacheKey);
    }
  })();

  inFlightXrayPromises.set(cacheKey, promise);
  return promise;
}

export function classifyPoolExitRisk(liquidityUsd: number | null): {
  tier: ExitRiskTier;
  label: string;
} {
  if (liquidityUsd !== null && liquidityUsd >= 100_000) {
    return { tier: 'clean', label: 'Clean exit' };
  }
  if (liquidityUsd !== null && liquidityUsd >= 15_000) {
    return { tier: 'thin', label: 'Thin pool' };
  }
  return { tier: 'trap', label: 'High risk' };
}

interface RawPulsePoolItem {
  attributes?: {
    name?: unknown;
    base_token_price_usd?: unknown;
    reserve_in_usd?: unknown;
    fdv_usd?: unknown;
    pool_created_at?: unknown;
    price_change_percentage?: { h24?: unknown };
    volume_usd?: { h24?: unknown };
  };
  relationships?: {
    base_token?: { data?: { id?: unknown } };
  };
}

interface RawPulsePoolResponse {
  data?: RawPulsePoolItem[];
  included?: RawSearchIncludedToken[];
}

function sanitizePulseImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.endsWith('/missing.png')) return null;
  return trimmed;
}

async function fetchSolanaMarketPulseFromUpstream(
  feed: MarketPulseFeed,
  config: CoinGeckoConfig
): Promise<MarketPulseResponse> {
  const endpoint =
    feed === 'new'
      ? '/networks/solana/new_pools?include=base_token'
      : '/networks/solana/trending_pools?include=base_token';
  const url = buildOnchainUrl(config, endpoint);
  const response = await fetchJsonWithTimeout(url, config.headers);

  if (!response.ok) {
    throw new Error(
      `CoinGecko Solana ${feed} pools failed with HTTP ${response.status} ${response.statusText}`.trim()
    );
  }

  const payload = (await response.json()) as RawPulsePoolResponse | null;
  if (!payload || typeof payload !== 'object') {
    throw new Error('CoinGecko Solana pulse returned invalid JSON payload.');
  }

  const includedById = new Map<string, RawSearchIncludedToken>();
  const includedByMint = new Map<string, RawSearchIncludedToken>();

  if (Array.isArray(payload.included)) {
    for (const item of payload.included) {
      if (!item || item.type !== 'token') continue;
      if (typeof item.id === 'string' && item.id.trim()) {
        includedById.set(item.id.trim(), item);
      }
      const incMint =
        (typeof item.attributes?.address === 'string' && item.attributes.address.trim()) ||
        stripSolanaPrefix(item.id);
      if (SOLANA_BASE58_REGEX.test(incMint)) {
        includedByMint.set(incMint, item);
      }
    }
  }

  const byMint = new Map<string, SolanaPulseToken>();

  if (Array.isArray(payload.data)) {
    for (const pool of payload.data) {
      if (!pool || typeof pool !== 'object') continue;
      const rawBaseId = pool.relationships?.base_token?.data?.id;
      const mint = stripSolanaPrefix(rawBaseId);
      if (!SOLANA_BASE58_REGEX.test(mint)) continue;
      if (CORE_STABLE_OR_NATIVE_MINTS.has(mint)) continue;

      const incToken =
        (typeof rawBaseId === 'string' ? includedById.get(rawBaseId.trim()) : undefined) ??
        includedByMint.get(mint);

      const poolName =
        typeof pool.attributes?.name === 'string' && pool.attributes.name.trim()
          ? pool.attributes.name.trim()
          : null;
      const incSymbol =
        typeof incToken?.attributes?.symbol === 'string' ? incToken.attributes.symbol.trim() : '';
      const incName =
        typeof incToken?.attributes?.name === 'string' ? incToken.attributes.name.trim() : '';
      const poolSymbol = poolName ? poolName.split('/')[0]?.trim() ?? '' : '';

      const known = findKnownTokenByMint(mint);
      const symbol = incSymbol || known?.symbol || poolSymbol || mint.slice(0, 6);
      const name = incName || known?.name || symbol;

      const priceUsd =
        parseFiniteNumber(pool.attributes?.base_token_price_usd) ??
        parseFiniteNumber(incToken?.attributes?.price_usd);
      const priceChange24hPct = parseFiniteNumber(
        pool.attributes?.price_change_percentage?.h24
      );
      const liquidityUsd = parseFiniteNumber(pool.attributes?.reserve_in_usd);
      const volume24hUsd = parseFiniteNumber(pool.attributes?.volume_usd?.h24);
      const fdvUsd = parseFiniteNumber(pool.attributes?.fdv_usd);
      const poolCreatedAt =
        typeof pool.attributes?.pool_created_at === 'string' &&
        pool.attributes.pool_created_at.trim()
          ? pool.attributes.pool_created_at.trim()
          : null;
      const imageUrl = sanitizePulseImageUrl(incToken?.attributes?.image_url);
      const risk = classifyPoolExitRisk(liquidityUsd);

      const candidate: SolanaPulseToken = {
        mint,
        symbol,
        name,
        imageUrl,
        priceUsd,
        priceChange24hPct,
        liquidityUsd,
        volume24hUsd,
        fdvUsd,
        poolName,
        poolCreatedAt,
        exitRiskTier: risk.tier,
        exitRiskLabel: risk.label,
      };

      const prev = byMint.get(mint);
      if (!prev || (candidate.liquidityUsd ?? -1) > (prev.liquidityUsd ?? -1)) {
        byMint.set(mint, candidate);
      }
    }
  }

  const result: MarketPulseResponse = {
    feed,
    tokens: Array.from(byMint.values()).slice(0, 8),
    fetchedAt: Date.now(),
    stale: false,
    tier: config.tier,
    attribution: { ...COINGECKO_ATTRIBUTION },
  };

  marketPulseCache.set(`${config.tier}:${feed}`, result);
  return result;
}

/**
 * Fetch live trending or newly created Solana pools from CoinGecko Onchain API
 * with 60s single-flight cache and stale fallback.
 */
export async function getSolanaMarketPulse(
  feed: MarketPulseFeed = 'trending',
  options?: { forceRefresh?: boolean }
): Promise<MarketPulseResponse> {
  const config = getCoinGeckoConfig();
  const cacheKey = `${config.tier}:${feed}`;
  const cached = marketPulseCache.get(cacheKey);

  if (!options?.forceRefresh && cached && Date.now() - cached.fetchedAt < MARKET_PULSE_CACHE_TTL_MS) {
    return cached;
  }

  const existing = inFlightPulsePromises.get(cacheKey);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    try {
      return await fetchSolanaMarketPulseFromUpstream(feed, config);
    } catch (err) {
      if (cached) {
        return {
          ...cached,
          stale: true,
        };
      }
      throw err;
    } finally {
      inFlightPulsePromises.delete(cacheKey);
    }
  })();

  inFlightPulsePromises.set(cacheKey, promise);
  return promise;
}

export { SWEEP_TARGETS };
