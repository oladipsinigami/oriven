'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { computePoolOverhang } from '@/lib/exit-reality';
import { formatFiat } from '@/lib/format';
import type { ExitRealityQuote, FiatCurrency, HolderSlice } from '@/types/oriven';

interface ExitRealityCardProps {
  mint: string;
  symbol: string;
  liquidityUsd: number | null;
  topHolders: HolderSlice[];
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
}

const PRESET_USD_SIZES = [100, 500, 2500] as const;

export function ExitRealityCard({
  mint,
  symbol,
  liquidityUsd,
  topHolders,
  currency,
  fiatRates,
  privacyMode,
}: ExitRealityCardProps) {
  const [tradeUsd, setTradeUsd] = useState<number>(500);
  const [quote, setQuote] = useState<ExitRealityQuote | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadQuote() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/exit-reality?mint=${encodeURIComponent(mint)}&amountUsd=${tradeUsd}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Exit quote failed (HTTP ${res.status})`);
        }
        if (!cancelled) {
          setQuote(data as ExitRealityQuote);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : 'Unable to fetch live exit quote.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadQuote();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [mint, tradeUsd, refreshTick]);

  const overhang = computePoolOverhang(topHolders, liquidityUsd);

  const impactPct = quote?.priceImpactPct ?? null;
  const gapPct = quote?.effectiveGapPct ?? null;

  const impactToneCls =
    impactPct === null
      ? 'text-[#C8B8A6]'
      : impactPct >= 10
        ? 'text-[#E88D7F]'
        : impactPct >= 2
          ? 'text-[#E5B869]'
          : 'text-[#8EC999]';

  return (
    <section className="surface-card rounded-2xl p-5">
      {/* Header + Trade Size Presets */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[#F4ECE0]">Exit reality check</h3>
            <span className="rounded-md bg-[#2B1F18] px-2 py-0.5 text-[10px] font-medium text-[#C8B8A6]">
              Live Jupiter Swap v1
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#C8B8A6]">
            If you sell {formatFiat(tradeUsd, currency, fiatRates, { decimals: 0 })} of {symbol} right now, here is the real executable payout vs. paper spot value.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="inline-flex rounded-full border border-[#372920] bg-[#19110D] p-0.5"
            role="group"
            aria-label="Simulated sell size"
          >
            {PRESET_USD_SIZES.map((size) => {
              const active = tradeUsd === size;
              return (
                <button
                  key={size}
                  type="button"
                  onClick={() => setTradeUsd(size)}
                  className={`font-num rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#F4ECE0] text-[#1C130E]'
                      : 'text-[#A89582] hover:text-[#F4ECE0]'
                  }`}
                >
                  {formatFiat(size, currency, fiatRates, { compact: size >= 1000, decimals: 0 })}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            aria-label="Refresh exit quote"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#3D2D23] bg-[#19110D] text-[#C8B8A6] transition hover:text-[#F4ECE0]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Readout Grid */}
      {error ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E88D7F]/30 bg-[#3B1E1A] px-3.5 py-2.5 text-xs text-[#F5B7AD]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#34261E] pt-4 sm:grid-cols-3">
          {/* Metric 1: Executable Payout */}
          <div>
            <div className="text-[11px] text-[#9A8775]">
              Executable exit ({quote?.outputSymbol ?? 'USDC'})
            </div>
            {loading && !quote ? (
              <div className="mt-1 flex items-center gap-1.5 text-xs text-[#C8B8A6]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D49B63]" />
                <span>Quoting DEX route…</span>
              </div>
            ) : quote?.status === 'executable' && quote.executableOutUsd !== null ? (
              <>
                <div className="font-num mt-0.5 text-lg font-bold text-[#F4ECE0]">
                  {formatFiat(quote.executableOutUsd, currency, fiatRates, { privacyMode })}
                </div>
                <div className="font-num text-[11px] text-[#C8B8A6]">
                  {gapPct !== null
                    ? `${gapPct >= 0 ? '+' : ''}${gapPct.toFixed(2)}% vs. spot value`
                    : 'Spot parity'}
                </div>
              </>
            ) : quote?.status === 'no_route' ? (
              <>
                <div className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#E88D7F]">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>No executable DEX route</span>
                </div>
                <div className="text-[11px] text-[#C8B8A6]">Liquidity too thin or trapped</div>
              </>
            ) : (
              <div className="mt-0.5 text-sm font-semibold text-[#9A8775]">Unavailable</div>
            )}
          </div>

          {/* Metric 2: Price Impact */}
          <div>
            <div className="text-[11px] text-[#9A8775]">Quoted price impact</div>
            {loading && !quote ? (
              <div className="mt-1 h-5 w-20 animate-pulse rounded bg-[#2B1F18]" />
            ) : impactPct !== null ? (
              <>
                <div className={`font-num mt-0.5 text-lg font-bold ${impactToneCls}`}>
                  {impactPct < 0.01 ? '<0.01%' : `${impactPct.toFixed(2)}%`}
                </div>
                <div className="truncate text-[11px] text-[#C8B8A6]">
                  {quote?.routeLabels && quote.routeLabels.length > 0
                    ? `Via ${quote.routeLabels.join(', ')}`
                    : 'Jupiter Swap v1'}
                </div>
              </>
            ) : (
              <>
                <div className="mt-0.5 text-lg font-bold text-[#9A8775]">
                  {quote?.status === 'no_route' ? 'Blocked' : 'Unavailable'}
                </div>
                <div className="text-[11px] text-[#9A8775]">
                  {quote?.status === 'no_route' ? 'Cannot exit onchain' : 'Route info missing'}
                </div>
              </>
            )}
          </div>

          {/* Metric 3: Top-10 Overhang vs Pool Liquidity */}
          <div>
            <div className="text-[11px] text-[#9A8775]">Top-10 accounts vs. pool</div>
            <div className="font-num mt-0.5 text-lg font-bold text-[#F4ECE0]">
              {overhang.ratioToLiquidity !== null
                ? `${overhang.ratioToLiquidity >= 10 ? overhang.ratioToLiquidity.toFixed(0) : overhang.ratioToLiquidity.toFixed(1)}× pool`
                : 'Unavailable'}
            </div>
            <div className="font-num text-[11px] text-[#C8B8A6]">
              {overhang.top10CombinedUsd !== null
                ? `${formatFiat(overhang.top10CombinedUsd, currency, fiatRates, {
                    compact: true,
                    privacyMode,
                  })} in top 10 (incl. vaults/LPs)`
                : 'Holder USD values unavailable'}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
