'use client';

import { useMemo, useState } from 'react';
import { TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { formatFiat } from '@/lib/format';
import type {
  FiatCurrency,
  HolderTrendDirection,
  HolderTrendPoint,
  OhlcvPoint,
} from '@/types/oriven';

interface HolderTrendChartProps {
  symbol: string;
  holderHistory: HolderTrendPoint[];
  ohlcv30d: OhlcvPoint[];
  holderDelta30dCount: number | null;
  holderDelta30dPct: number | null;
  holderTrendDirection: HolderTrendDirection;
  holderTrendSummary: string;
  pricePeak30dUsd: number | null;
  drawdownFrom30dPeakPct: number | null;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
}

interface AlignedDayPoint {
  date: string;
  holders: number | null;
  priceUsd: number | null;
}

export function HolderTrendChart({
  symbol,
  holderHistory,
  ohlcv30d,
  holderDelta30dCount,
  holderDelta30dPct,
  holderTrendDirection,
  holderTrendSummary,
  pricePeak30dUsd,
  drawdownFrom30dPeakPct,
  currency,
  fiatRates,
}: HolderTrendChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const aligned = useMemo<AlignedDayPoint[]>(() => {
    const byDate = new Map<string, AlignedDayPoint>();

    for (const h of holderHistory) {
      byDate.set(h.date, { date: h.date, holders: h.holders, priceUsd: null });
    }
    for (const p of ohlcv30d) {
      const existing = byDate.get(p.date);
      if (existing) {
        existing.priceUsd = p.close;
      } else {
        byDate.set(p.date, { date: p.date, holders: null, priceUsd: p.close });
      }
    }

    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [holderHistory, ohlcv30d]);

  const width = 620;
  const height = 210;
  const padL = 16;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { holderPath, holderArea, pricePath, holderDots, priceDots, peakPriceIdx } =
    useMemo(() => {
      if (aligned.length < 2) {
        return {
          holderPath: '',
          holderArea: '',
          pricePath: '',
          holderDots: [] as Array<{ i: number; x: number; y: number }>,
          priceDots: [] as Array<{ i: number; x: number; y: number }>,
          peakPriceIdx: -1,
        };
      }

      const xFor = (idx: number) => padL + (idx / (aligned.length - 1)) * plotW;

      const holderVals = aligned
        .map((d) => d.holders)
        .filter((v): v is number => v !== null);
      const minH = holderVals.length ? Math.min(...holderVals) : 0;
      const maxH = holderVals.length ? Math.max(...holderVals) : 1;
      const spanH = Math.max(1, maxH - minH);

      const priceVals = aligned
        .map((d) => d.priceUsd)
        .filter((v): v is number => v !== null);
      const minP = priceVals.length ? Math.min(...priceVals) : 0;
      const maxP = priceVals.length ? Math.max(...priceVals) : 1;
      const spanP = Math.max(1e-12, maxP - minP);

      const hDots: Array<{ i: number; x: number; y: number }> = [];
      const pDots: Array<{ i: number; x: number; y: number }> = [];
      let bestPrice = -Infinity;
      let bestPriceIdx = -1;

      aligned.forEach((pt, i) => {
        const x = xFor(i);
        if (pt.holders !== null) {
          const norm = maxH === minH ? 0.5 : (pt.holders - minH) / spanH;
          const y = padT + plotH - norm * plotH;
          hDots.push({ i, x, y });
        }
        if (pt.priceUsd !== null) {
          const norm = maxP === minP ? 0.5 : (pt.priceUsd - minP) / spanP;
          const y = padT + plotH - norm * plotH;
          pDots.push({ i, x, y });
          if (pt.priceUsd > bestPrice) {
            bestPrice = pt.priceUsd;
            bestPriceIdx = i;
          }
        }
      });

      const hLine =
        hDots.length >= 2
          ? hDots.map((d, idx) => `${idx === 0 ? 'M' : 'L'} ${d.x.toFixed(1)} ${d.y.toFixed(1)}`).join(' ')
          : '';
      const hArea =
        hDots.length >= 2
          ? `${hLine} L ${hDots[hDots.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${hDots[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
          : '';

      const pLine =
        pDots.length >= 2
          ? pDots.map((d, idx) => `${idx === 0 ? 'M' : 'L'} ${d.x.toFixed(1)} ${d.y.toFixed(1)}`).join(' ')
          : '';

      return {
        holderPath: hLine,
        holderArea: hArea,
        pricePath: pLine,
        holderDots: hDots,
        priceDots: pDots,
        peakPriceIdx: bestPriceIdx,
      };
    }, [aligned, plotH, plotW]);

  const inspected =
    activeIndex !== null && aligned[activeIndex]
      ? aligned[activeIndex]
      : aligned.length > 0
        ? aligned[aligned.length - 1]
        : null;

  const trendBadge =
    holderTrendDirection === 'topped_up'
      ? {
          label: 'Topping Up',
          icon: TrendingUp,
          cls: 'border-emerald-400/35 bg-emerald-400/15 text-emerald-200',
        }
      : holderTrendDirection === 'topped_down'
        ? {
            label: 'Topping Down',
            icon: TrendingDown,
            cls: 'border-rose-400/35 bg-rose-500/15 text-rose-200',
          }
        : holderTrendDirection === 'flat'
          ? {
              label: 'Holding Steady',
              icon: Minus,
              cls: 'border-slate-400/30 bg-white/[0.06] text-slate-200',
            }
          : {
              label: 'History Unavailable',
              icon: Minus,
              cls: 'border-white/15 bg-white/[0.04] text-slate-400',
            };

  const TrendIcon = trendBadge.icon;
  const peakPriceDot = priceDots.find((d) => d.i === peakPriceIdx);

  return (
    <section className="glass-panel rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Holders Topping Up vs. Topping Down (30D)
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">{holderTrendSummary}</p>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${trendBadge.cls}`}
        >
          <TrendIcon className="h-3.5 w-3.5" />
          {trendBadge.label}
        </span>
      </div>

      {/* Stat mini strip */}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2">
          <div className="text-[11px] text-slate-400">30d Holder Change</div>
          <div
            className={`font-mono-num mt-0.5 text-sm font-semibold ${
              holderDelta30dPct === null
                ? 'text-slate-400'
                : holderDelta30dPct > 0
                  ? 'text-[#14F195]'
                  : holderDelta30dPct < 0
                    ? 'text-rose-400'
                    : 'text-slate-200'
            }`}
          >
            {holderDelta30dPct !== null
              ? `${holderDelta30dPct > 0 ? '+' : ''}${holderDelta30dPct.toFixed(1)}%`
              : 'Unavailable'}
          </div>
          {holderDelta30dCount !== null && (
            <div className="font-mono-num text-[10px] text-slate-400">
              {holderDelta30dCount > 0 ? '+' : ''}
              {holderDelta30dCount.toLocaleString('en-US')} wallets
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2">
          <div className="text-[11px] text-slate-400">30d Price Peak</div>
          <div className="font-mono-num mt-0.5 text-sm font-semibold text-white">
            {pricePeak30dUsd !== null
              ? formatFiat(pricePeak30dUsd, currency, fiatRates)
              : 'Unavailable'}
          </div>
          <div className="text-[10px] text-slate-400">Daily high on top pool</div>
        </div>

        <div className="col-span-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2 sm:col-span-1">
          <div className="text-[11px] text-slate-400">From 30d Peak</div>
          <div
            className={`font-mono-num mt-0.5 text-sm font-semibold ${
              drawdownFrom30dPeakPct === null
                ? 'text-slate-400'
                : drawdownFrom30dPeakPct <= -20
                  ? 'text-rose-400'
                  : drawdownFrom30dPeakPct <= -5
                    ? 'text-amber-300'
                    : 'text-[#14F195]'
            }`}
          >
            {drawdownFrom30dPeakPct !== null
              ? `${drawdownFrom30dPeakPct > 0 ? '+' : ''}${drawdownFrom30dPeakPct.toFixed(1)}%`
              : 'Unavailable'}
          </div>
          <div className="text-[10px] text-slate-400">Current vs. 30d high</div>
        </div>
      </div>

      {/* Interactive Dual-Series SVG Chart */}
      {aligned.length >= 2 && (holderPath || pricePath) ? (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-3">
              {holderPath && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#14F195]" />
                  Total Holders
                </span>
              )}
              {pricePath && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3 rounded-full bg-violet-400" />
                  Price ({currency.toUpperCase()})
                </span>
              )}
            </div>

            {inspected && (
              <div className="font-mono-num text-[11px] text-slate-200">
                <span className="text-slate-400">{inspected.date}</span>
                {inspected.holders !== null && (
                  <span className="ml-2 text-[#14F195]">
                    {inspected.holders.toLocaleString('en-US')} holders
                  </span>
                )}
                {inspected.priceUsd !== null && (
                  <span className="ml-2 text-violet-300">
                    {formatFiat(inspected.priceUsd, currency, fiatRates)}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="relative w-full overflow-hidden rounded-xl border border-white/[0.08] bg-black/30 p-2">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-48 w-full select-none sm:h-52"
              role="img"
              aria-label={`30-day holder count and price chart for ${symbol}`}
              onMouseLeave={() => setActiveIndex(null)}
            >
              <defs>
                <linearGradient id="orivenHolderFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#14F195" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#14F195" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Subtle horizontal gridlines */}
              {[0.25, 0.5, 0.75].map((ratio) => {
                const y = padT + plotH * ratio;
                return (
                  <line
                    key={ratio}
                    x1={padL}
                    x2={width - padR}
                    y1={y}
                    y2={y}
                    stroke="rgba(255,255,255,0.06)"
                    strokeDasharray="3 4"
                  />
                );
              })}

              {holderArea && <path d={holderArea} fill="url(#orivenHolderFill)" />}
              {holderPath && (
                <path
                  d={holderPath}
                  fill="none"
                  stroke="#14F195"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {pricePath && (
                <path
                  d={pricePath}
                  fill="none"
                  stroke="#A78BFA"
                  strokeWidth="2"
                  strokeDasharray="5 3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* 30d Price Peak Highlight */}
              {peakPriceDot && (
                <g>
                  <circle
                    cx={peakPriceDot.x}
                    cy={peakPriceDot.y}
                    r="4"
                    fill="#A78BFA"
                    stroke="#05070D"
                    strokeWidth="2"
                  />
                  <text
                    x={Math.min(width - 56, Math.max(24, peakPriceDot.x))}
                    y={Math.max(13, peakPriceDot.y - 7)}
                    fill="#C4B5FD"
                    fontSize="10"
                    textAnchor="middle"
                  >
                    30d Peak
                  </text>
                </g>
              )}

              {/* Active Hover Scrub Line & Dots */}
              {activeIndex !== null && aligned[activeIndex] && (
                <g>
                  <line
                    x1={padL + (activeIndex / (aligned.length - 1)) * plotW}
                    x2={padL + (activeIndex / (aligned.length - 1)) * plotW}
                    y1={padT}
                    y2={padT + plotH}
                    stroke="rgba(255,255,255,0.28)"
                    strokeWidth="1"
                  />
                  {holderDots
                    .filter((d) => d.i === activeIndex)
                    .map((d) => (
                      <circle
                        key="hd"
                        cx={d.x}
                        cy={d.y}
                        r="4.5"
                        fill="#14F195"
                        stroke="#05070D"
                        strokeWidth="2"
                      />
                    ))}
                  {priceDots
                    .filter((d) => d.i === activeIndex)
                    .map((d) => (
                      <circle
                        key="pd"
                        cx={d.x}
                        cy={d.y}
                        r="4.5"
                        fill="#A78BFA"
                        stroke="#05070D"
                        strokeWidth="2"
                      />
                    ))}
                </g>
              )}

              {/* X-axis start & end dates */}
              <text x={padL} y={height - 6} fill="#94A3B8" fontSize="10">
                {aligned[0]?.date}
              </text>
              <text
                x={width - padR}
                y={height - 6}
                fill="#94A3B8"
                fontSize="10"
                textAnchor="end"
              >
                {aligned[aligned.length - 1]?.date}
              </text>

              {/* Invisible interactive hit bands */}
              {aligned.map((pt, idx) => {
                const bandW = plotW / Math.max(1, aligned.length - 1);
                const x = padL + (idx / (aligned.length - 1)) * plotW - bandW / 2;
                return (
                  <rect
                    key={pt.date}
                    x={Math.max(padL, x)}
                    y={padT}
                    width={bandW}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => setActiveIndex(idx)}
                  />
                );
              })}
            </svg>
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-4 text-xs text-slate-400">
          30-day holder and price history is unavailable on CoinGecko for this mint (common on brand-new token launches).
        </div>
      )}
    </section>
  );
}
