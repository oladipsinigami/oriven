import { SWEEP_TARGETS, USDC_MINT, WRAPPED_SOL_MINT } from '@/lib/solana-constants';
import { MAX_U64 } from '@/lib/solana-consolidate';
import type { ExitRealityQuote, HolderSlice } from '@/types/oriven';

const DEFAULT_JUPITER_SWAP_BASE_URL = 'https://lite-api.jup.ag/swap/v1';
const QUOTE_CACHE_TTL_MS = 15_000;
const QUOTE_TIMEOUT_MS = 8_000;

const exitQuoteCache = new Map<string, ExitRealityQuote>();
const inFlightExitQuotes = new Map<string, Promise<ExitRealityQuote>>();

export function resetExitRealityCache(): void {
  exitQuoteCache.clear();
  inFlightExitQuotes.clear();
}

function getJupiterBaseUrl(): string {
  const custom = process.env.JUPITER_API_BASE_URL?.trim();
  return custom ? custom.replace(/\/+$/, '') : DEFAULT_JUPITER_SWAP_BASE_URL;
}

export interface PoolOverhangSummary {
  top10CombinedUsd: number | null;
  ratioToLiquidity: number | null;
}

/**
 * Compute factual Top-10 combined USD balance vs. indexed DEX pool liquidity.
 * Note: Top-10 accounts may include DEX liquidity pools or exchange vaults.
 */
export function computePoolOverhang(
  topHolders: HolderSlice[],
  liquidityUsd: number | null
): PoolOverhangSummary {
  const valued = topHolders
    .slice(0, 10)
    .map((h) => h.valueUsd)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);

  if (valued.length === 0) {
    return { top10CombinedUsd: null, ratioToLiquidity: null };
  }

  const top10CombinedUsd = valued.reduce((sum, v) => sum + v, 0);
  if (liquidityUsd === null || !Number.isFinite(liquidityUsd) || liquidityUsd <= 0) {
    return { top10CombinedUsd, ratioToLiquidity: null };
  }

  return {
    top10CombinedUsd,
    ratioToLiquidity: top10CombinedUsd / liquidityUsd,
  };
}

function buildAtomicSellAmount(inputTokenAmountUi: number, decimals: number): bigint | null {
  if (!Number.isFinite(inputTokenAmountUi) || inputTokenAmountUi <= 0) return null;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) return null;

  const scale = Math.min(decimals, 6);
  const scaled = Math.round(inputTokenAmountUi * 10 ** scale);
  if (!Number.isFinite(scaled) || scaled <= 0) return null;

  const atomic = BigInt(scaled) * BigInt(10) ** BigInt(decimals - scale);
  if (atomic <= BigInt(0) || atomic > MAX_U64) return null;
  return atomic;
}

interface RawJupiterRouteStep {
  swapInfo?: {
    label?: unknown;
  };
}

interface RawJupiterQuoteResponse {
  error?: unknown;
  outAmount?: unknown;
  priceImpactPct?: unknown;
  routePlan?: unknown;
}

async function fetchLiveExitQuote(params: {
  mint: string;
  symbol: string;
  priceUsd: number;
  decimals: number;
  amountUsd: number;
  solPriceUsd?: number | null;
}): Promise<ExitRealityQuote> {
  const normalizedUsd = Math.min(100_000, Math.max(10, Math.round(params.amountUsd)));
  const now = Date.now();

  if (
    !Number.isFinite(params.priceUsd) ||
    params.priceUsd <= 0 ||
    !Number.isInteger(params.decimals)
  ) {
    return {
      mint: params.mint,
      symbol: params.symbol,
      inputUsd: normalizedUsd,
      inputTokenAmountUi: 0,
      outputSymbol: params.mint === USDC_MINT ? 'SOL' : 'USDC',
      executableOutUsd: null,
      effectiveGapPct: null,
      priceImpactPct: null,
      routeLabels: [],
      status: 'unavailable',
      note: 'Spot price or token decimals unavailable — cannot simulate exit quote.',
      fetchedAt: now,
    };
  }

  const inputTokenAmountUi = normalizedUsd / params.priceUsd;
  const atomicAmount = buildAtomicSellAmount(inputTokenAmountUi, params.decimals);
  const isUsdc = params.mint === USDC_MINT;
  const outputSymbol: 'USDC' | 'SOL' = isUsdc ? 'SOL' : 'USDC';
  const outputMint = isUsdc ? WRAPPED_SOL_MINT : USDC_MINT;
  const outputDecimals = isUsdc ? SWEEP_TARGETS.SOL.decimals : SWEEP_TARGETS.USDC.decimals;

  if (atomicAmount === null) {
    return {
      mint: params.mint,
      symbol: params.symbol,
      inputUsd: normalizedUsd,
      inputTokenAmountUi,
      outputSymbol,
      executableOutUsd: null,
      effectiveGapPct: null,
      priceImpactPct: null,
      routeLabels: [],
      status: 'unavailable',
      note: 'Calculated sell quantity exceeds supported Solana integer bounds.',
      fetchedAt: now,
    };
  }

  if (isUsdc && (!params.solPriceUsd || !Number.isFinite(params.solPriceUsd) || params.solPriceUsd <= 0)) {
    return {
      mint: params.mint,
      symbol: params.symbol,
      inputUsd: normalizedUsd,
      inputTokenAmountUi,
      outputSymbol,
      executableOutUsd: null,
      effectiveGapPct: null,
      priceImpactPct: null,
      routeLabels: [],
      status: 'unavailable',
      note: 'Live SOL price required to quote USDC → SOL exit.',
      fetchedAt: now,
    };
  }

  const url = new URL(`${getJupiterBaseUrl()}/quote`);
  url.searchParams.set('inputMint', params.mint);
  url.searchParams.set('outputMint', outputMint);
  url.searchParams.set('amount', atomicAmount.toString());
  url.searchParams.set('slippageBps', '100');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), QUOTE_TIMEOUT_MS);

  try {
    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (res.status === 400 || res.status === 404) {
      return {
        mint: params.mint,
        symbol: params.symbol,
        inputUsd: normalizedUsd,
        inputTokenAmountUi,
        outputSymbol,
        executableOutUsd: null,
        effectiveGapPct: null,
        priceImpactPct: null,
        routeLabels: [],
        status: 'no_route',
        note: 'No executable Jupiter DEX route for this trade size — liquidity may be too thin or trapped.',
        fetchedAt: Date.now(),
      };
    }

    if (!res.ok) {
      return {
        mint: params.mint,
        symbol: params.symbol,
        inputUsd: normalizedUsd,
        inputTokenAmountUi,
        outputSymbol,
        executableOutUsd: null,
        effectiveGapPct: null,
        priceImpactPct: null,
        routeLabels: [],
        status: 'unavailable',
        note: `Jupiter quote service returned HTTP ${res.status}.`,
        fetchedAt: Date.now(),
      };
    }

    const data = (await res.json()) as RawJupiterQuoteResponse;
    if (data.error || typeof data.outAmount !== 'string' || !/^\d+$/.test(data.outAmount)) {
      return {
        mint: params.mint,
        symbol: params.symbol,
        inputUsd: normalizedUsd,
        inputTokenAmountUi,
        outputSymbol,
        executableOutUsd: null,
        effectiveGapPct: null,
        priceImpactPct: null,
        routeLabels: [],
        status: 'no_route',
        note:
          typeof data.error === 'string' && data.error.trim()
            ? data.error.trim()
            : 'No executable DEX route returned.',
        fetchedAt: Date.now(),
      };
    }

    const outUi = Number(data.outAmount) / 10 ** outputDecimals;
    const executableOutUsd = isUsdc ? outUi * (params.solPriceUsd as number) : outUi;
    const effectiveGapPct = ((executableOutUsd - normalizedUsd) / normalizedUsd) * 100;

    let priceImpactPct: number | null = null;
    if (
      (typeof data.priceImpactPct === 'string' || typeof data.priceImpactPct === 'number') &&
      Number.isFinite(Number(data.priceImpactPct))
    ) {
      // Jupiter Swap v1 returns priceImpactPct as a decimal string (e.g. "0.0014" = 0.14%)
      priceImpactPct = Number(data.priceImpactPct) * 100;
    }

    const routeLabels: string[] = [];
    if (Array.isArray(data.routePlan)) {
      for (const step of data.routePlan as RawJupiterRouteStep[]) {
        const label = step?.swapInfo?.label;
        if (typeof label === 'string' && label.trim() && !routeLabels.includes(label.trim())) {
          routeLabels.push(label.trim());
          if (routeLabels.length >= 3) break;
        }
      }
    }

    return {
      mint: params.mint,
      symbol: params.symbol,
      inputUsd: normalizedUsd,
      inputTokenAmountUi,
      outputSymbol,
      executableOutUsd,
      effectiveGapPct,
      priceImpactPct,
      routeLabels,
      status: 'executable',
      note:
        routeLabels.length > 0
          ? `Live Jupiter v1 sell quote routed via ${routeLabels.join(' + ')}.`
          : 'Live Jupiter v1 sell quote.',
      fetchedAt: Date.now(),
    };
  } catch {
    return {
      mint: params.mint,
      symbol: params.symbol,
      inputUsd: normalizedUsd,
      inputTokenAmountUi,
      outputSymbol,
      executableOutUsd: null,
      effectiveGapPct: null,
      priceImpactPct: null,
      routeLabels: [],
      status: 'unavailable',
      note: 'Unable to reach Jupiter quote API right now.',
      fetchedAt: Date.now(),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Quote real executable DEX exit value (via Jupiter Swap API v1) for selling $amountUsd of a token,
 * cached for 15s with single-flight request deduplication.
 */
export async function getExitRealityQuote(params: {
  mint: string;
  symbol: string;
  priceUsd: number;
  decimals: number;
  amountUsd: number;
  solPriceUsd?: number | null;
}): Promise<ExitRealityQuote> {
  const normalizedUsd = Math.min(100_000, Math.max(10, Math.round(params.amountUsd)));
  const cacheKey = `${params.mint}:${normalizedUsd}`;

  const cached = exitQuoteCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < QUOTE_CACHE_TTL_MS) {
    return cached;
  }

  const existing = inFlightExitQuotes.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const result = await fetchLiveExitQuote({ ...params, amountUsd: normalizedUsd });
      if (result.status !== 'unavailable') {
        exitQuoteCache.set(cacheKey, result);
      }
      return result;
    } finally {
      inFlightExitQuotes.delete(cacheKey);
    }
  })();

  inFlightExitQuotes.set(cacheKey, promise);
  return promise;
}
