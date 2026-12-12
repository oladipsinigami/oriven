'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw, Share2 } from 'lucide-react';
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
  onQuoteChange?: (quote: ExitRealityQuote | null, tradeUsd: number, loading?: boolean) => void;
  onShareRealityCard?: () => void;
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
  onQuoteChange,
  onShareRealityCard,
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
      setQuote((prev) => (prev && prev.mint === mint && prev.inputUsd === tradeUsd ? prev : null));
      onQuoteChange?.(null, tradeUsd, true);
      try {
        const res = await fetch(
          `/api/exit-reality?mint=${encodeURIComponent(mint)}&amountUsd=${tradeUsd}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Exit quote failed (HTTP ${res.status})`);
        }
        const loaded = data as ExitRealityQuote;
        if (!cancelled) {
          setQuote(loaded);
          onQuoteChange?.(loaded, tradeUsd, false);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : 'Unable to fetch live exit quote.');
        onQuoteChange?.(null, tradeUsd, false);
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

  const activeQuote =
    quote && quote.mint === mint && quote.inputUsd === tradeUsd ? quote : null;

  const overhang = computePoolOverhang(topHolders, liquidityUsd);

  const impactPct = activeQuote?.priceImpactPct ?? null;
  const gapPct = activeQuote?.effectiveGapPct ?? null;

  const impactToneCls =
    impactPct === null
      ? 'text-[#C8B8A6]'
      : impactPct >= 10
        ? 'text-[#E88D7F]'
        : impactPct >= 2
          ? 'text-[#E5B869]'
          : 'text-[#8EC999]';

  const keptPct =
    activeQuote?.status === 'no_route'
      ? 0
      : activeQuote?.status === 'executable' && activeQuote.executableOutUsd !== null && tradeUsd > 0
        ? Math.min(100, Math.max(0, (activeQuote.executableOutUsd / tradeUsd) * 100))
        : null;
  const gaugeStrokeHex =
    keptPct === null
      ? '#C8B8A6'
      : keptPct >= 97
        ? '#8EC999'
        : keptPct >= 88
          ? '#E5B869'
          : '#E88D7F';
  const arcLen = Math.PI * 44; // r = 44 half-circle circumference (~138.23)
  const dashOffset =
    keptPct === null ? arcLen : arcLen - (arcLen * Math.min(100, Math.max(0, keptPct))) / 100;

  return (
    <section className="surface-luxury rounded-2xl p-5 sm:p-6">
      {/* Header + Trade Size Presets */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[#F4ECE0]">Can you actually sell this?</h3>
            <span className="rounded-md bg-[#2B1F18] px-2 py-0.5 text-[10px] font-medium text-[#C8B8A6]">
              Exit Reality · Live Jupiter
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

          {onShareRealityCard && (
            <button
              type="button"
              onClick={onShareRealityCard}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#D49B63]/45 bg-[#2C1F17] px-3 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#38271D]"
            >
              <Share2 className="h-3 w-3 text-[#D49B63]" />
              <span className="hidden sm:inline">Share Card</span>
            </button>
          )}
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
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-white/10 pt-4 sm:grid-cols-3">
          {/* Metric 1: Executable Payout + Visual Exit Retention Gauge */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-[#9A8775]">
                Real cash-out ({activeQuote?.outputSymbol ?? 'USDC'})
              </div>
              {loading && !activeQuote ? (
                <div className="mt-1 flex items-center gap-1.5 text-xs text-[#C8B8A6]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D49B63]" />
                  <span>Quoting DEX route…</span>
                </div>
              ) : activeQuote?.status === 'executable' && activeQuote.executableOutUsd !== null ? (
                <>
                  <div className="font-num mt-0.5 text-xl font-bold text-[#FAF5EC]">
                    {formatFiat(activeQuote.executableOutUsd, currency, fiatRates, { privacyMode })}
                  </div>
                  <div className="font-num text-[11px] text-[#C8B8A6]">
                    {gapPct !== null
                      ? `${gapPct >= 0 ? '+' : ''}${gapPct.toFixed(2)}% vs. spot value`
                      : 'Spot parity'}
                  </div>
                </>
              ) : activeQuote?.status === 'no_route' ? (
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

            {keptPct !== null && (
              <div className="shrink-0 text-center" aria-label={`Exit value kept: ${keptPct.toFixed(1)}%`}>
                <svg viewBox="0 0 108 62" className="h-12 w-20">
                  <path
                    d="M 10 54 A 44 44 0 0 1 98 54"
                    fill="none"
                    stroke="#140D0A"
                    strokeWidth="9"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 10 54 A 44 44 0 0 1 98 54"
                    fill="none"
                    stroke={gaugeStrokeHex}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={arcLen}
                    strokeDashoffset={dashOffset}
                  />
                  <text
                    x="54"
                    y="51"
                    textAnchor="middle"
                    fill="#FAF5EC"
                    fontSize="14"
                    fontWeight="700"
                  >
                    {keptPct >= 99.5 ? '100%' : `${keptPct.toFixed(0)}%`}
                  </text>
                </svg>
                <div className="text-[10px] font-medium text-[#9A8775]">Kept</div>
              </div>
            )}
          </div>

          {/* Metric 2: Price Impact */}
          <div>
            <div className="text-[11px] text-[#9A8775]">Sell slippage</div>
            {loading && !activeQuote ? (
              <div className="mt-1 h-5 w-20 animate-pulse rounded bg-[#2B1F18]" />
            ) : impactPct !== null ? (
              <>
                <div className={`font-num mt-0.5 text-lg font-bold ${impactToneCls}`}>
                  {impactPct < 0.01 ? '<0.01%' : `${impactPct.toFixed(2)}%`}
                </div>
                <div className="truncate text-[11px] text-[#C8B8A6]">
                  {activeQuote?.routeLabels && activeQuote.routeLabels.length > 0
                    ? `Via ${activeQuote.routeLabels.join(', ')}`
                    : 'Jupiter Swap v1'}
                </div>
              </>
            ) : (
              <>
                <div className="mt-0.5 text-lg font-bold text-[#9A8775]">
                  {activeQuote?.status === 'no_route' ? 'Blocked' : 'Unavailable'}
                </div>
                <div className="text-[11px] text-[#9A8775]">
                  {activeQuote?.status === 'no_route' ? 'Cannot exit onchain' : 'Route info missing'}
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
