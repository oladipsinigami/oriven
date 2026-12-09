'use client';

import { useMemo, useState } from 'react';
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
  holderPeak30d: number | null;
  holderTrough30d: number | null;
  holderTrendDirection: HolderTrendDirection;
  holderTrendSummary: string;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
}

interface AlignedDayPoint {
  date: string;
  holders: number | null;
  priceUsd: number | null;
}

function formatShortDate(isoDate: string): string {
  const ts = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(ts));
}

export function HolderTrendChart({
  symbol,
  holderHistory,
  ohlcv30d,
  holderDelta30dCount,
  holderDelta30dPct,
  holderPeak30d,
  holderTrough30d,
  holderTrendDirection,
  holderTrendSummary,
  currency,
  fiatRates,
}: HolderTrendChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [showPriceOverlay, setShowPriceOverlay] = useState<boolean>(true);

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

  const width = 460;
  const height = 196;
  const padL = 50;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const { holderPath, holderArea, pricePath, holderDots, priceDots, holderTicks } = useMemo(() => {
    if (aligned.length < 2) {
      return {
        holderPath: '',
        holderArea: '',
        pricePath: '',
        holderDots: [] as Array<{ i: number; x: number; y: number }>,
        priceDots: [] as Array<{ i: number; x: number; y: number }>,
        holderTicks: [] as Array<{ y: number; value: number }>,
      };
    }

    const xFor = (idx: number) => padL + (idx / (aligned.length - 1)) * plotW;

    const holderVals = aligned
      .map((d) => d.holders)
      .filter((v): v is number => v !== null);
    const rawMinH = holderVals.length ? Math.min(...holderVals) : 0;
    const rawMaxH = holderVals.length ? Math.max(...holderVals) : 1;
    const rawSpanH = rawMaxH - rawMinH;
    const padH = rawSpanH > 0 ? rawSpanH * 0.12 : Math.max(rawMaxH * 0.02, 1);
    const minH = Math.max(0, Math.floor(rawMinH - padH * 0.5));
    const maxH = Math.ceil(rawMaxH + padH * 0.5);
    const spanH = Math.max(1, maxH - minH);

    const priceVals = aligned
      .map((d) => d.priceUsd)
      .filter((v): v is number => v !== null);
    const minP = priceVals.length ? Math.min(...priceVals) : 0;
    const maxP = priceVals.length ? Math.max(...priceVals) : 1;
    const spanP = Math.max(1e-12, maxP - minP);

    const hDots: Array<{ i: number; x: number; y: number }> = [];
    const pDots: Array<{ i: number; x: number; y: number }> = [];

    aligned.forEach((pt, i) => {
      const x = xFor(i);
      if (pt.holders !== null) {
        const norm = (pt.holders - minH) / spanH;
        const y = padT + plotH - norm * plotH;
        hDots.push({ i, x, y });
      }
      if (pt.priceUsd !== null) {
        const norm = maxP === minP ? 0.5 : (pt.priceUsd - minP) / spanP;
        const y = padT + plotH - norm * plotH;
        pDots.push({ i, x, y });
      }
    });

    const hLine =
      hDots.length >= 2
        ? hDots
            .map((d, idx) => `${idx === 0 ? 'M' : 'L'} ${d.x.toFixed(1)} ${d.y.toFixed(1)}`)
            .join(' ')
        : '';
    const hArea =
      hDots.length >= 2
        ? `${hLine} L ${hDots[hDots.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${hDots[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';

    const pLine =
      pDots.length >= 2
        ? pDots
            .map((d, idx) => `${idx === 0 ? 'M' : 'L'} ${d.x.toFixed(1)} ${d.y.toFixed(1)}`)
            .join(' ')
        : '';

    const ticks = holderVals.length
      ? [0, 0.5, 1].map((r) => ({
          y: padT + r * plotH,
          value: Math.round(maxH - r * spanH),
        }))
      : [];

    return {
      holderPath: hLine,
      holderArea: hArea,
      pricePath: pLine,
      holderDots: hDots,
      priceDots: pDots,
      holderTicks: ticks,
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
          label: 'Net account growth',
          cls: 'bg-[#8EC999]/15 text-[#8EC999]',
        }
      : holderTrendDirection === 'topped_down'
        ? {
            label: 'Net account decline',
            cls: 'bg-[#E88D7F]/15 text-[#E88D7F]',
          }
        : holderTrendDirection === 'flat'
          ? {
              label: 'Holding steady',
              cls: 'bg-[#34251C] text-[#D6C5B3]',
            }
          : {
              label: 'History unavailable',
              cls: 'bg-[#2B1F18] text-[#9A8775]',
            };

  return (
    <section className="surface-card flex flex-col justify-between rounded-2xl p-5">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-[#F4ECE0]">
              Recorded Holder Count (30D)
            </h3>
            <p className="mt-0.5 text-xs text-[#C8B8A6]">{holderTrendSummary}</p>
          </div>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${trendBadge.cls}`}>
            {trendBadge.label}
          </span>
        </div>

        {/* Stat strip distinguishing account count from DEX buy/sell */}
        <div className="mt-4 grid grid-cols-3 gap-3 border-y border-[#34261E] py-3">
          <div>
            <div className="text-[11px] text-[#9A8775]">30D net change</div>
            <div
              className={`font-num mt-0.5 text-sm font-semibold ${
                holderDelta30dPct === null
                  ? 'text-[#9A8775]'
                  : holderDelta30dPct > 0
                    ? 'text-[#8EC999]'
                    : holderDelta30dPct < 0
                      ? 'text-[#E88D7F]'
                      : 'text-[#F4ECE0]'
              }`}
            >
              {holderDelta30dPct !== null
                ? `${holderDelta30dPct > 0 ? '+' : ''}${holderDelta30dPct.toFixed(1)}%`
                : 'Unavailable'}
            </div>
            {holderDelta30dCount !== null && (
              <div className="font-num text-[11px] text-[#C8B8A6]">
                {holderDelta30dCount > 0 ? '+' : ''}
                {holderDelta30dCount.toLocaleString('en-US')} accts
              </div>
            )}
          </div>

          <div>
            <div className="text-[11px] text-[#9A8775]">30D peak</div>
            <div className="font-num mt-0.5 text-sm font-semibold text-[#F4ECE0]">
              {holderPeak30d !== null ? holderPeak30d.toLocaleString('en-US') : 'Unavailable'}
            </div>
            <div className="text-[11px] text-[#C8B8A6]">Recorded wallets</div>
          </div>

          <div>
            <div className="text-[11px] text-[#9A8775]">30D low</div>
            <div className="font-num mt-0.5 text-sm font-semibold text-[#F4ECE0]">
              {holderTrough30d !== null ? holderTrough30d.toLocaleString('en-US') : 'Unavailable'}
            </div>
            <div className="text-[11px] text-[#C8B8A6]">Recorded wallets</div>
          </div>
        </div>

        {/* Chart legend & price overlay toggle */}
        {aligned.length >= 2 && (holderPath || pricePath) ? (
          <div className="mt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#C8B8A6]">
              <div className="flex flex-wrap items-center gap-3">
                {holderPath && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#F4ECE0]">
                    <span className="h-2 w-2 rounded-full bg-[#F4ECE0]" />
                    Holder accounts
                  </span>
                )}
                {pricePath && (
                  <button
                    type="button"
                    onClick={() => setShowPriceOverlay((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 transition ${
                      showPriceOverlay
                        ? 'bg-[#34251C] font-medium text-[#D49B63]'
                        : 'text-[#9A8775] hover:text-[#F4ECE0]'
                    }`}
                  >
                    <span className="h-0.5 w-3 rounded-full bg-[#D49B63]" />
                    Price ({currency.toUpperCase()})
                  </button>
                )}
              </div>

              {inspected && (
                <div className="font-num text-[11px] text-[#F4ECE0]">
                  <span className="text-[#9A8775]">{formatShortDate(inspected.date)}</span>
                  {inspected.holders !== null && (
                    <span className="ml-2 font-semibold text-[#F4ECE0]">
                      {inspected.holders.toLocaleString('en-US')} accts
                    </span>
                  )}
                  {showPriceOverlay && inspected.priceUsd !== null && (
                    <span className="ml-2 text-[#D49B63]">
                      {formatFiat(inspected.priceUsd, currency, fiatRates)}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="relative w-full">
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="h-44 w-full select-none sm:h-48"
                role="img"
                aria-label={`30-day recorded holder account trend for ${symbol}`}
                onMouseLeave={() => setActiveIndex(null)}
              >
                <defs>
                  <linearGradient id="orivenHolderFillWarm" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F4ECE0" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#F4ECE0" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {holderTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={padL}
                      x2={width - padR}
                      y1={tick.y}
                      y2={tick.y}
                      stroke="#362820"
                      strokeDasharray={idx === holderTicks.length - 1 ? undefined : '2 3'}
                    />
                    <text
                      x={padL - 8}
                      y={tick.y + 3.5}
                      textAnchor="end"
                      fill="#9A8775"
                      fontSize="11.5"
                      className="font-num"
                    >
                      {tick.value >= 1000
                        ? `${(tick.value / 1000).toFixed(tick.value >= 100000 ? 0 : 1)}k`
                        : tick.value}
                    </text>
                  </g>
                ))}

                {holderArea && <path d={holderArea} fill="url(#orivenHolderFillWarm)" />}
                {holderPath && (
                  <path
                    d={holderPath}
                    fill="none"
                    stroke="#F4ECE0"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {showPriceOverlay && pricePath && (
                  <path
                    d={pricePath}
                    fill="none"
                    stroke="#D49B63"
                    strokeWidth="1.7"
                    strokeDasharray="4 3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {activeIndex !== null && aligned[activeIndex] && (
                  <g>
                    <line
                      x1={padL + (activeIndex / (aligned.length - 1)) * plotW}
                      x2={padL + (activeIndex / (aligned.length - 1)) * plotW}
                      y1={padT}
                      y2={padT + plotH}
                      stroke="#F4ECE0"
                      strokeOpacity="0.28"
                      strokeWidth="1"
                    />
                    {holderDots
                      .filter((d) => d.i === activeIndex)
                      .map((d) => (
                        <circle
                          key="hd"
                          cx={d.x}
                          cy={d.y}
                          r="4"
                          fill="#221813"
                          stroke="#F4ECE0"
                          strokeWidth="2.5"
                        />
                      ))}
                    {showPriceOverlay &&
                      priceDots
                        .filter((d) => d.i === activeIndex)
                        .map((d) => (
                          <circle
                            key="pd"
                            cx={d.x}
                            cy={d.y}
                            r="3.5"
                            fill="#221813"
                            stroke="#D49B63"
                            strokeWidth="2"
                          />
                        ))}
                  </g>
                )}

                <text x={padL} y={height - 6} fill="#9A8775" fontSize="11.5">
                  {formatShortDate(aligned[0].date)}
                </text>
                <text x={width - padR} y={height - 6} fill="#9A8775" fontSize="11.5" textAnchor="end">
                  {formatShortDate(aligned[aligned.length - 1].date)}
                </text>

                {aligned.map((pt, idx) => {
                  const bandW = plotW / Math.max(1, aligned.length - 1);
                  const x = padL + (idx / (aligned.length - 1)) * plotW - bandW / 2;
                  return (
                    <rect
                      key={`${pt.date}-${idx}`}
                      x={Math.max(padL, x)}
                      y={padT}
                      width={bandW}
                      height={plotH}
                      fill="transparent"
                      className="cursor-crosshair"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onTouchStart={() => setActiveIndex(idx)}
                      onClick={() => setActiveIndex(idx)}
                    />
                  );
                })}
              </svg>
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-4 text-xs text-[#C8B8A6]">
            30-day recorded holder history is unavailable on CoinGecko for this mint.
          </div>
        )}
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-[#9A8775]">
        Note: Holder count reflects total accounts holding a non-zero balance, distinct from live DEX buy/sell trading volume.
      </p>
    </section>
  );
}
