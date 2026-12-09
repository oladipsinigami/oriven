'use client';

import { useMemo, useState } from 'react';
import { formatFiat } from '@/lib/format';
import type { FiatCurrency, OhlcvPoint } from '@/types/oriven';

export type PriceChartRange = '7d' | '30d';

interface PriceAreaChartProps {
  symbol: string;
  ohlcv30d: OhlcvPoint[];
  range: PriceChartRange;
  onRangeChange: (range: PriceChartRange) => void;
  currentPriceUsd: number | null;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  topPoolName?: string | null;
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

export function PriceAreaChart({
  symbol,
  ohlcv30d,
  range,
  onRangeChange,
  currentPriceUsd,
  currency,
  fiatRates,
  topPoolName,
}: PriceAreaChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const series = useMemo(() => {
    const sorted = [...ohlcv30d].sort((a, b) => a.timestampMs - b.timestampMs);
    if (range === '7d' && sorted.length > 7) {
      return sorted.slice(-7);
    }
    return sorted;
  }, [ohlcv30d, range]);

  const width = 460;
  const height = 196;
  const padL = 64;
  const padR = 48;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const geometry = useMemo(() => {
    if (series.length < 2) {
      return null;
    }

    const closes = series.map((p) => p.close);
    const rawMin = Math.min(...closes);
    const rawMax = Math.max(...closes);
    const rawSpan = rawMax - rawMin;
    const pad = rawSpan > 0 ? rawSpan * 0.14 : Math.max(rawMax * 0.05, 1e-8);
    const minVal = Math.max(0, rawMin - pad * 0.6);
    const maxVal = rawMax + pad;
    const span = Math.max(1e-12, maxVal - minVal);

    const points = series.map((pt, i) => {
      const x = padL + (i / (series.length - 1)) * plotW;
      const y = padT + plotH - ((pt.close - minVal) / span) * plotH;
      return { x, y, pt };
    });

    const linePath = points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

    const tickRatios = [0, 0.33, 0.66, 1];
    const yTicks = tickRatios.map((r) => {
      const value = maxVal - r * span;
      const y = padT + r * plotH;
      return { y, value };
    });

    const midIdx = Math.floor((points.length - 1) / 2);

    return { points, linePath, areaPath, yTicks, midIdx };
  }, [series, plotH, plotW]);

  const safeHoverIdx =
    hoverIdx !== null && geometry && hoverIdx >= 0 && hoverIdx < geometry.points.length
      ? hoverIdx
      : null;

  const activePoint =
    geometry && safeHoverIdx !== null
      ? geometry.points[safeHoverIdx]
      : geometry
        ? geometry.points[geometry.points.length - 1]
        : null;

  const displayCalloutUsd =
    safeHoverIdx !== null && activePoint
      ? activePoint.pt.close
      : currentPriceUsd ?? activePoint?.pt.close ?? null;

  return (
    <div>
      {/* Controls & live scrub readout */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex items-center rounded-full border border-[#362820] bg-[#19110D] p-0.5"
          role="group"
          aria-label="Chart range"
        >
          {(['7d', '30d'] as const).map((r) => {
            const active = range === r;
            return (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setHoverIdx(null);
                  onRangeChange(r);
                }}
                className={`rounded-full px-3.5 py-1 text-xs font-semibold uppercase tracking-wide transition ${
                  active
                    ? 'bg-[#F4ECE0] text-[#1C130E] shadow-sm'
                    : 'text-[#A89582] hover:text-[#F4ECE0]'
                }`}
              >
                {r}
              </button>
            );
          })}
        </div>

        <div className="font-num text-right text-xs text-[#A89582]">
          {activePoint ? (
            <span className="inline-flex items-center gap-2">
              <span>{formatShortDate(activePoint.pt.date)}</span>
              {displayCalloutUsd !== null && (
                <span className="font-semibold text-[#F4ECE0]">
                  {formatFiat(displayCalloutUsd, currency, fiatRates)}
                </span>
              )}
            </span>
          ) : (
            topPoolName && <span className="text-[11px]">{topPoolName}</span>
          )}
        </div>
      </div>

      {/* SVG Plot */}
      {geometry ? (
        <div className="relative w-full">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-44 w-full select-none sm:h-52"
            role="img"
            aria-label={`${range.toUpperCase()} price chart for ${symbol}`}
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="orivenPriceFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F4ECE0" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#F4ECE0" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal gridlines + Y-axis labels */}
            {geometry.yTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={tick.y}
                  y2={tick.y}
                  stroke="#362820"
                  strokeWidth="1"
                  strokeDasharray={idx === geometry.yTicks.length - 1 ? undefined : '2 3'}
                />
                <text
                  x={padL - 8}
                  y={tick.y + 3.5}
                  textAnchor="end"
                  fill="#9A8775"
                  fontSize="12"
                  className="font-num"
                >
                  {formatFiat(tick.value, currency, fiatRates)}
                </text>
              </g>
            ))}

            {/* Area fill & cream line */}
            <path d={geometry.areaPath} fill="url(#orivenPriceFill)" />
            <path
              d={geometry.linePath}
              fill="none"
              stroke="#F0E4D2"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Baseline hover hairline */}
            {activePoint && safeHoverIdx !== null && (
              <line
                x1={activePoint.x}
                x2={activePoint.x}
                y1={padT}
                y2={padT + plotH}
                stroke="#D49B63"
                strokeOpacity="0.55"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            {/* Active point dot & cream pill callout */}
            {activePoint && displayCalloutUsd !== null && (
              <g>
                <circle
                  cx={activePoint.x}
                  cy={activePoint.y}
                  r="4"
                  fill="#221813"
                  stroke="#F4ECE0"
                  strokeWidth="2.5"
                />
                {(() => {
                  const badgeW = 66;
                  const badgeH = 22;
                  const bx = Math.min(width - badgeW - 2, Math.max(padL, activePoint.x - 16));
                  const by = Math.max(2, Math.min(padT + plotH - badgeH - 2, activePoint.y - 26));
                  const formatted = formatFiat(displayCalloutUsd, currency, fiatRates);
                  return (
                    <g>
                      <rect
                        x={bx}
                        y={by}
                        width={Math.max(badgeW, formatted.length * 6.8 + 14)}
                        height={badgeH}
                        rx="6"
                        fill="#F4ECE0"
                      />
                      <text
                        x={bx + Math.max(badgeW, formatted.length * 6.8 + 14) / 2}
                        y={by + 14.5}
                        textAnchor="middle"
                        fill="#1C130E"
                        fontSize="11.5"
                        fontWeight="700"
                        className="font-num"
                      >
                        {formatted}
                      </text>
                    </g>
                  );
                })()}
              </g>
            )}

            {/* X-axis dates: start, mid, end */}
            <text x={padL} y={height - 6} fill="#9A8775" fontSize="11.5">
              {formatShortDate(series[0].date)}
            </text>
            {series.length > 3 && (
              <text
                x={geometry.points[geometry.midIdx].x}
                y={height - 6}
                fill="#9A8775"
                fontSize="11.5"
                textAnchor="middle"
              >
                {formatShortDate(series[geometry.midIdx].date)}
              </text>
            )}
            <text x={width - padR} y={height - 6} fill="#9A8775" fontSize="11.5" textAnchor="end">
              {formatShortDate(series[series.length - 1].date)}
            </text>

            {/* Interactive scrub bands */}
            {geometry.points.map((pt, idx) => {
              const bandW = plotW / Math.max(1, geometry.points.length - 1);
              const x = pt.x - bandW / 2;
              return (
                <rect
                  key={`${pt.pt.date}-${idx}`}
                  x={Math.max(padL, x)}
                  y={padT}
                  width={bandW}
                  height={plotH}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onTouchStart={() => setHoverIdx(idx)}
                  onClick={() => setHoverIdx(idx)}
                />
              );
            })}
          </svg>
        </div>
      ) : (
        <div className="flex h-44 flex-col items-center justify-center rounded-xl border border-[#362820] bg-[#19110D] px-4 text-center text-xs text-[#C8B8A6]">
          <p className="font-medium text-[#F4ECE0]">Daily price history unavailable</p>
          <p className="mt-1 max-w-xs text-[11px] text-[#9A8775]">
            CoinGecko has not indexed enough daily OHLCV candles for this mint yet.
          </p>
        </div>
      )}
    </div>
  );
}
