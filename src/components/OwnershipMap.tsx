'use client';

import { ExternalLink, Users } from 'lucide-react';
import { formatFiat, shortAddress } from '@/lib/format';
import type { FiatCurrency, HolderDistributionBands, HolderSlice } from '@/types/oriven';

interface OwnershipMapProps {
  symbol: string;
  holderCount: number | null;
  distribution: HolderDistributionBands;
  topHolders: HolderSlice[];
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
}

export function OwnershipMap({
  symbol,
  holderCount,
  distribution,
  topHolders,
  currency,
  fiatRates,
  privacyMode,
}: OwnershipMapProps) {
  const hasBands =
    distribution.top10Pct !== null ||
    distribution.band11To20Pct !== null ||
    distribution.band21To40Pct !== null ||
    distribution.restPct !== null;

  const top10 = Math.max(0, distribution.top10Pct ?? 0);
  const b1120 = Math.max(0, distribution.band11To20Pct ?? 0);
  const b2140 = Math.max(0, distribution.band21To40Pct ?? 0);
  const rest = Math.max(0, distribution.restPct ?? 0);
  const bandSum = top10 + b1120 + b2140 + rest;
  // Scale against 100% of supply (or bandSum if rounding pushes >100%) so partial bands never stretch to 100%
  const barScale = Math.max(100, bandSum);

  const top10Color =
    top10 >= 70
      ? 'bg-rose-500'
      : top10 >= 50
        ? 'bg-amber-400'
        : 'bg-violet-400';

  const bandItems = [
    {
      label: 'Top 10 Wallets',
      value: distribution.top10Pct,
      dotClass: top10Color,
      hint: 'Largest whales & DEX vaults',
    },
    {
      label: 'Rank 11–20',
      value: distribution.band11To20Pct,
      dotClass: 'bg-cyan-400',
      hint: 'Mid-tier large holders',
    },
    {
      label: 'Rank 21–40',
      value: distribution.band21To40Pct,
      dotClass: 'bg-sky-400',
      hint: 'Secondary whales',
    },
    {
      label: 'Everyone Else',
      value: distribution.restPct,
      dotClass: 'bg-[#14F195]',
      hint: 'Community & retail wallets',
    },
  ];

  return (
    <section className="glass-panel rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
            <Users className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Who Holds {symbol}?</h3>
            <p className="text-xs text-slate-400">
              {holderCount !== null
                ? `${holderCount.toLocaleString('en-US')} onchain holder wallets`
                : 'Supply split across wallet tiers'}
            </p>
          </div>
        </div>
        {distribution.top10Pct !== null && (
          <span
            className={`font-mono-num rounded-full border px-2.5 py-0.5 text-xs font-medium ${
              distribution.top10Pct >= 70
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                : distribution.top10Pct >= 50
                  ? 'border-amber-400/40 bg-amber-400/15 text-amber-200'
                  : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
            }`}
          >
            Top 10 own {distribution.top10Pct.toFixed(1)}%
          </span>
        )}
      </div>

      {/* Stacked Ownership Band Bar */}
      {hasBands && bandSum > 0 ? (
        <div className="mt-4">
          <div
            className="flex h-3.5 w-full overflow-hidden rounded-full bg-white/[0.06] ring-1 ring-white/10"
            role="img"
            aria-label={`Supply ownership breakdown for ${symbol}`}
          >
            {top10 > 0 && (
              <div
                style={{ width: `${(top10 / barScale) * 100}%` }}
                className={`${top10Color} transition-all duration-300`}
                title={`Top 10 Wallets: ${top10.toFixed(1)}%`}
              />
            )}
            {b1120 > 0 && (
              <div
                style={{ width: `${(b1120 / barScale) * 100}%` }}
                className="bg-cyan-400 transition-all duration-300"
                title={`Rank 11–20: ${b1120.toFixed(1)}%`}
              />
            )}
            {b2140 > 0 && (
              <div
                style={{ width: `${(b2140 / barScale) * 100}%` }}
                className="bg-sky-400 transition-all duration-300"
                title={`Rank 21–40: ${b2140.toFixed(1)}%`}
              />
            )}
            {rest > 0 && (
              <div
                style={{ width: `${(rest / barScale) * 100}%` }}
                className="bg-[#14F195] transition-all duration-300"
                title={`Everyone Else: ${rest.toFixed(1)}%`}
              />
            )}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {bandItems.map((band) => (
              <div
                key={band.label}
                className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-2.5 py-2"
              >
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${band.dotClass}`} />
                  <span className="truncate">{band.label}</span>
                </div>
                <div className="font-mono-num mt-1 text-sm font-semibold text-white">
                  {band.value !== null ? `${band.value.toFixed(1)}%` : 'N/A'}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs text-slate-400">
          CoinGecko does not have holder distribution bands indexed for this mint yet.
        </div>
      )}

      {/* Ranked Top 10 Holders */}
      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
          <span>Top Holders (Ranked)</span>
          <span>Share &amp; Value</span>
        </div>

        {topHolders.length > 0 ? (
          <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-black/25">
            {topHolders.slice(0, 10).map((holder) => {
              const barWidth = Math.min(100, Math.max(2, holder.percentage * 2.5));
              return (
                <div
                  key={`${holder.rank}-${holder.address}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-white/[0.03]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="font-mono-num flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[10px] font-semibold text-slate-300">
                      #{holder.rank}
                    </span>
                    <div className="min-w-0">
                      <a
                        href={`https://solscan.io/account/${holder.address}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs text-slate-200 transition hover:text-[#14F195]"
                      >
                        <span className="truncate">
                          {holder.label ? `${holder.label} · ` : ''}
                          {shortAddress(holder.address, 5, 4)}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                      </a>
                      <div className="mt-1 h-1 w-24 overflow-hidden rounded-full bg-white/[0.06] sm:w-32">
                        <div
                          style={{ width: `${barWidth}%` }}
                          className="h-full rounded-full bg-gradient-to-r from-violet-400 to-[#14F195]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="font-mono-num text-xs font-semibold text-white">
                      {holder.percentage.toFixed(2)}%
                    </div>
                    <div className="font-mono-num text-[11px] text-slate-400">
                      {holder.valueUsd !== null
                        ? formatFiat(holder.valueUsd, currency, fiatRates, {
                            compact: true,
                            privacyMode,
                          })
                        : '—'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs text-slate-400">
            Top individual holder list is unavailable on CoinGecko for this mint.
          </div>
        )}
      </div>
    </section>
  );
}
