'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { CoinGeckoBadge } from '@/components/CoinGeckoBadge';
import { HolderTrendChart } from '@/components/HolderTrendChart';
import { OwnershipMap } from '@/components/OwnershipMap';
import { formatFiat, formatRelativeTime, shortAddress } from '@/lib/format';
import { FEATURED_XRAY_TOKENS } from '@/lib/solana-constants';
import type { FiatCurrency, TokenSearchMatch, TokenXRayReport } from '@/types/oriven';

interface TokenXRayViewProps {
  selectedMint: string;
  onSelectMint: (mint: string) => void;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
}

export function TokenXRayView({
  selectedMint,
  onSelectMint,
  currency,
  fiatRates,
  privacyMode,
}: TokenXRayViewProps) {
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<TokenSearchMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [report, setReport] = useState<TokenXRayReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);
  const [copiedBlink, setCopiedBlink] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Close search dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch X-Ray report when selectedMint changes
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadReport() {
      setLoading(true);
      setError(null);
      try {
        const refreshParam = refreshTick > 0 ? '&refresh=1' : '';
        const res = await fetch(
          `/api/xray?mint=${encodeURIComponent(selectedMint)}${refreshParam}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Failed to inspect token (HTTP ${res.status})`);
        }
        if (!cancelled) {
          setReport(data as TokenXRayReport);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : 'Unable to fetch token X-Ray.');
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadReport();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedMint, refreshTick]);

  // Debounced token search
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    // If user pasted a full Base58 Solana mint, no need to spam pool search
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(`/api/token-search?q=${encodeURIComponent(trimmed)}`);
        const data = await res.json();
        if (!cancelled && res.ok && Array.isArray(data.results)) {
          setSearchResults(data.results as TokenSearchMatch[]);
          setDropdownOpen(true);
        }
      } catch {
        // Silent fallback on transient search failure
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setDropdownOpen(false);
    if (searchResults.length > 0 && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      onSelectMint(searchResults[0].mint);
      setQuery('');
      return;
    }
    onSelectMint(trimmed);
  }

  function handleCopyMint() {
    if (!report) return;
    navigator.clipboard?.writeText(report.mint).catch(() => {});
    setCopiedMint(true);
    setTimeout(() => setCopiedMint(false), 1800);
  }

  function handleCopyBlinkUrl() {
    if (!report) return;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    const actionUrl = `${origin}/api/actions/trade?side=buy&mint=${encodeURIComponent(
      report.mint
    )}&token=${encodeURIComponent(report.symbol)}&amount=1`;
    navigator.clipboard?.writeText(actionUrl).catch(() => {});
    setCopiedBlink(true);
    setTimeout(() => setCopiedBlink(false), 2200);
  }

  const verdictStyle =
    report?.verdict.level === 'safe'
      ? {
          border: 'border-emerald-400/35 bg-emerald-500/[0.08]',
          badge: 'bg-emerald-400/20 text-emerald-200 border-emerald-400/40',
          label: 'Looks Safe & Liquid',
          Icon: ShieldCheck,
        }
      : report?.verdict.level === 'high_risk'
        ? {
            border: 'border-rose-500/40 bg-rose-500/[0.09]',
            badge: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
            label: 'High Risk',
            Icon: ShieldAlert,
          }
        : {
            border: 'border-amber-400/35 bg-amber-400/[0.08]',
            badge: 'bg-amber-400/20 text-amber-200 border-amber-400/40',
            label: 'Caution',
            Icon: AlertTriangle,
          };

  const VerdictIcon = verdictStyle.Icon;

  return (
    <div className="space-y-4">
      {/* Search & Featured Token Strip */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white sm:text-lg">
              Solana Token Ownership X-Ray
            </h2>
            <p className="text-xs text-slate-400">
              See who holds X% of supply, whether DEX liquidity is real, and if holders are topping up or topping down.
            </p>
          </div>
          <CoinGeckoBadge compact />
        </div>

        <div ref={searchContainerRef} className="relative mt-3">
          <form onSubmit={handleSearchSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => {
                  if (searchResults.length > 0) setDropdownOpen(true);
                }}
                placeholder="Paste any Solana mint address or search WIF, BONK, JUP, POPCAT..."
                aria-label="Search Solana token or paste mint address"
                className="w-full rounded-xl border border-white/12 bg-black/40 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none transition focus:border-[#14F195]/50 focus:ring-2 focus:ring-[#14F195]/20"
              />
            </div>
            <button
              type="submit"
              className="shrink-0 rounded-xl bg-gradient-to-r from-[#14F195] to-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:brightness-110 active:scale-[0.99]"
            >
              X-Ray
            </button>
          </form>

          {/* Search dropdown */}
          {dropdownOpen && (searchResults.length > 0 || isSearching) && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-white/15 bg-[#0A0F1D]/95 shadow-2xl backdrop-blur-xl">
              {isSearching && (
                <div className="px-3.5 py-2.5 text-xs text-slate-400">
                  Searching Solana DEX pools on CoinGecko...
                </div>
              )}
              {searchResults.map((match) => (
                <button
                  key={match.mint}
                  type="button"
                  onClick={() => {
                    onSelectMint(match.mint);
                    setQuery('');
                    setDropdownOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-3 border-b border-white/[0.06] px-3.5 py-2.5 text-left transition last:border-b-0 hover:bg-white/[0.06]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white">{match.symbol}</span>
                      <span className="truncate text-xs text-slate-400">{match.name}</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {shortAddress(match.mint, 6, 6)}
                      {match.topPoolName ? ` · ${match.topPoolName}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono-num text-xs font-medium text-white">
                      {match.priceUsd !== null
                        ? formatFiat(match.priceUsd, currency, fiatRates)
                        : '—'}
                    </div>
                    <div className="font-mono-num text-[11px] text-emerald-300/80">
                      Liq:{' '}
                      {match.liquidityUsd !== null
                        ? formatFiat(match.liquidityUsd, currency, fiatRates, { compact: true })
                        : 'N/A'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 1-tap Featured Token Pills */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-slate-400">Instant X-Ray:</span>
          {FEATURED_XRAY_TOKENS.map((tok) => {
            const active = selectedMint === tok.mint;
            return (
              <button
                key={tok.mint}
                type="button"
                onClick={() => {
                  setQuery('');
                  setDropdownOpen(false);
                  onSelectMint(tok.mint);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                  active
                    ? 'border-[#14F195]/50 bg-[#14F195]/15 text-[#14F195]'
                    : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: tok.accentColor }}
                />
                {tok.symbol}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && !report && (
        <div className="glass-panel space-y-4 rounded-2xl p-6">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 animate-pulse rounded-full bg-white/10" />
            <div className="space-y-2">
              <div className="h-4 w-40 animate-pulse rounded bg-white/10" />
              <div className="h-3 w-64 animate-pulse rounded bg-white/[0.06]" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-16 animate-pulse rounded-xl bg-white/[0.05]" />
            ))}
          </div>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-200">
          <div className="font-semibold">Couldn&apos;t load Ownership X-Ray</div>
          <p className="mt-1 text-xs text-rose-200/80">{error}</p>
        </div>
      )}

      {/* Loaded X-Ray Report */}
      {report && (
        <div className={`space-y-4 transition-opacity ${loading ? 'opacity-70' : 'opacity-100'}`}>
          {/* Token Identity & Core Metrics */}
          <div className="glass-panel rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                {report.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={report.imageUrl}
                    alt={report.symbol}
                    className="h-11 w-11 rounded-2xl border border-white/15 bg-black/40 object-cover"
                  />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/15 bg-gradient-to-br from-[#14F195]/25 to-violet-500/25 text-sm font-bold text-white">
                    {report.symbol.replace(/^\$/, '').slice(0, 3)}
                  </div>
                )}

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-bold text-white sm:text-xl">
                      {report.symbol}
                    </h3>
                    <span className="text-sm text-slate-400">{report.name}</span>
                    {report.priceChange24hPct !== null && (
                      <span
                        className={`font-mono-num rounded-full px-2 py-0.5 text-xs font-medium ${
                          report.priceChange24hPct >= 0
                            ? 'bg-emerald-400/15 text-[#14F195]'
                            : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {report.priceChange24hPct >= 0 ? '+' : ''}
                        {report.priceChange24hPct.toFixed(1)}% 24h
                      </span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <button
                      type="button"
                      onClick={handleCopyMint}
                      className="inline-flex items-center gap-1 font-mono transition hover:text-white"
                      title="Copy mint address"
                    >
                      {shortAddress(report.mint, 6, 6)}
                      {copiedMint ? (
                        <Check className="h-3 w-3 text-[#14F195]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                    <span>·</span>
                    <a
                      href={`https://solscan.io/token/${report.mint}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 transition hover:text-[#14F195]"
                    >
                      Solscan <ExternalLink className="h-3 w-3" />
                    </a>
                    {report.topPoolName && (
                      <>
                        <span>·</span>
                        <span className="text-slate-300">Top Pool: {report.topPoolName}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="text-right">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">
                    Live Price
                  </div>
                  <div className="font-mono-num text-xl font-bold text-white">
                    {formatFiat(report.priceUsd, currency, fiatRates)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRefreshTick((t) => t + 1)}
                  aria-label="Refresh X-Ray"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 transition hover:border-white/25 hover:text-white"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* 4 Key Market Depth Cards */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
                <div className="text-[11px] text-slate-400">Real DEX Liquidity</div>
                <div className="font-mono-num mt-1 text-base font-semibold text-white">
                  {formatFiat(report.liquidityUsd, currency, fiatRates, { compact: true })}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
                <div className="text-[11px] text-slate-400">24h DEX Volume</div>
                <div className="font-mono-num mt-1 text-base font-semibold text-white">
                  {formatFiat(report.volume24hUsd, currency, fiatRates, { compact: true })}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
                <div className="text-[11px] text-slate-400">Fully Diluted Value</div>
                <div className="font-mono-num mt-1 text-base font-semibold text-white">
                  {formatFiat(report.fdvUsd, currency, fiatRates, { compact: true })}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
                <div className="text-[11px] text-slate-400">Total Holders</div>
                <div className="font-mono-num mt-1 text-base font-semibold text-white">
                  {report.holderCount !== null
                    ? report.holderCount.toLocaleString('en-US')
                    : 'Unavailable'}
                </div>
              </div>
            </div>

            {/* Plain-English Verdict Card */}
            <div className={`mt-4 rounded-2xl border p-4 ${verdictStyle.border}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <VerdictIcon className="h-5 w-5 shrink-0 text-white" />
                  <h4 className="text-sm font-semibold text-white">
                    {report.verdict.headline}
                  </h4>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${verdictStyle.badge}`}
                >
                  {verdictStyle.label}
                </span>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-slate-200 sm:text-sm">
                {report.verdict.summary}
              </p>

              {/* Authority & Security Signal Pills */}
              <div className="mt-3 flex flex-wrap gap-2">
                <SecurityPill
                  label="GT Score"
                  value={report.gtScore !== null ? `${Math.round(report.gtScore)}/100` : 'N/A'}
                  tone={
                    report.gtScore === null
                      ? 'neutral'
                      : report.gtScore >= 65
                        ? 'good'
                        : report.gtScore >= 45
                          ? 'warn'
                          : 'bad'
                  }
                />
                <SecurityPill
                  label="Mint Authority"
                  value={
                    report.mintAuthority === 'revoked'
                      ? 'Revoked'
                      : report.mintAuthority === 'active'
                        ? 'Active'
                        : 'Unknown'
                  }
                  tone={
                    report.mintAuthority === 'revoked'
                      ? 'good'
                      : report.mintAuthority === 'active'
                        ? 'bad'
                        : 'neutral'
                  }
                />
                <SecurityPill
                  label="Freeze Authority"
                  value={
                    report.freezeAuthority === 'revoked'
                      ? 'Revoked'
                      : report.freezeAuthority === 'active'
                        ? 'Active'
                        : 'Unknown'
                  }
                  tone={
                    report.freezeAuthority === 'revoked'
                      ? 'good'
                      : report.freezeAuthority === 'active'
                        ? 'bad'
                        : 'neutral'
                  }
                />
                <SecurityPill
                  label="Honeypot"
                  value={
                    report.isHoneypot === 'no'
                      ? 'Clean'
                      : report.isHoneypot === 'yes'
                        ? 'Flagged'
                        : 'Unknown'
                  }
                  tone={
                    report.isHoneypot === 'no'
                      ? 'good'
                      : report.isHoneypot === 'yes'
                        ? 'bad'
                        : 'neutral'
                  }
                />
                <SecurityPill
                  label="Dev Holdings"
                  value={
                    report.developerHoldingPct !== null
                      ? `${report.developerHoldingPct.toFixed(1)}%`
                      : 'N/A'
                  }
                  tone={
                    report.developerHoldingPct === null
                      ? 'neutral'
                      : report.developerHoldingPct < 5
                        ? 'good'
                        : report.developerHoldingPct < 20
                          ? 'warn'
                          : 'bad'
                  }
                />
              </div>
            </div>

            {report.unavailableSections.length > 0 && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span>
                  Partial CoinGecko coverage for this mint —{' '}
                  <strong className="text-white">
                    {report.unavailableSections
                      .map((s) => s.replace(/_/g, ' '))
                      .join(', ')}
                  </strong>{' '}
                  not yet indexed. Oriven never fabricates missing data.
                </span>
              </div>
            )}
          </div>

          {/* Ownership Distribution + 30d Holder Top-Up / Top-Down Chart */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <OwnershipMap
              symbol={report.symbol}
              holderCount={report.holderCount}
              distribution={report.distribution}
              topHolders={report.topHolders}
              currency={currency}
              fiatRates={fiatRates}
              privacyMode={privacyMode}
            />

            <HolderTrendChart
              symbol={report.symbol}
              holderHistory={report.holderHistory}
              ohlcv30d={report.ohlcv30d}
              holderDelta30dCount={report.holderDelta30dCount}
              holderDelta30dPct={report.holderDelta30dPct}
              holderTrendDirection={report.verdict.holderTrendDirection}
              holderTrendSummary={report.verdict.holderTrendSummary}
              pricePeak30dUsd={report.pricePeak30dUsd}
              drawdownFrom30dPeakPct={report.drawdownFrom30dPeakPct}
              currency={currency}
              fiatRates={fiatRates}
            />
          </div>

          {/* Live DEX Buy vs. Sell Pressure + Share as Solana Blink */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <section className="glass-panel rounded-2xl p-4 sm:p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300">
                    <Activity className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Live DEX Buy vs. Sell Pressure
                    </h3>
                    <p className="text-xs text-slate-400">
                      {report.dexActivity.sampleSize > 0
                        ? `Last ${report.dexActivity.sampleSize} onchain swaps via CoinGecko`
                        : 'Recent DEX trades unavailable'}
                    </p>
                  </div>
                </div>
                {report.dexActivity.largestTradeUsd !== null && (
                  <span className="font-mono-num rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-xs text-slate-300">
                    Largest swap:{' '}
                    {formatFiat(report.dexActivity.largestTradeUsd, currency, fiatRates, {
                      compact: true,
                      privacyMode,
                    })}
                  </span>
                )}
              </div>

              {report.dexActivity.sampleSize > 0 &&
              report.dexActivity.buyVolumeSharePct !== null ? (
                <>
                  <div className="mt-3">
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-[#14F195]">
                        Buys {report.dexActivity.buyVolumeSharePct.toFixed(0)}% (
                        {report.dexActivity.buysCount} trades ·{' '}
                        {formatFiat(report.dexActivity.buyVolumeUsd, currency, fiatRates, {
                          compact: true,
                          privacyMode,
                        })}
                        )
                      </span>
                      <span className="font-medium text-rose-300">
                        Sells {(100 - report.dexActivity.buyVolumeSharePct).toFixed(0)}% (
                        {report.dexActivity.sellsCount})
                      </span>
                    </div>
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-rose-500/50">
                      <div
                        style={{ width: `${report.dexActivity.buyVolumeSharePct}%` }}
                        className="h-full bg-[#14F195] transition-all duration-300"
                      />
                    </div>
                  </div>

                  <div className="mt-3 max-h-44 divide-y divide-white/[0.06] overflow-y-auto rounded-xl border border-white/[0.08] bg-black/25">
                    {report.dexActivity.recentTrades.slice(0, 8).map((trade) => (
                      <div
                        key={trade.txHash}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              trade.kind === 'buy'
                                ? 'bg-emerald-400/15 text-[#14F195]'
                                : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {trade.kind}
                          </span>
                          <a
                            href={`https://solscan.io/tx/${trade.txHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="truncate font-mono text-slate-300 transition hover:text-white"
                          >
                            {shortAddress(trade.walletAddress || trade.txHash, 4, 4)}
                          </a>
                          {trade.poolDex && (
                            <span className="hidden rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] capitalize text-slate-400 sm:inline">
                              {trade.poolDex}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <span className="font-mono-num font-medium text-white">
                            {formatFiat(trade.volumeUsd, currency, fiatRates, {
                              compact: true,
                              privacyMode,
                            })}
                          </span>
                          <span className="w-12 text-right text-[11px] text-slate-500">
                            {formatRelativeTime(trade.blockTimestamp)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs text-slate-400">
                  No recent DEX swaps were returned by CoinGecko for this mint.
                </div>
              )}
            </section>

            {/* Shareable Solana Blink Card */}
            <section className="glass-panel flex flex-col justify-between rounded-2xl p-4 sm:p-5">
              <div>
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#14F195]/15 text-[#14F195]">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">Share as Solana Blink</h3>
                    <p className="text-xs text-slate-400">Solana Actions v2.1.3</p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-300">
                  Share a live Blink link for <strong className="text-white">{report.symbol}</strong>{' '}
                  embedded with CoinGecko&apos;s real DEX liquidity, Top-10 concentration, and GT Score — so friends see ownership truth before swapping.
                </p>
              </div>

              <div className="mt-4 space-y-2">
                <button
                  type="button"
                  onClick={handleCopyBlinkUrl}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#14F195]/40 bg-[#14F195]/15 px-3.5 py-2.5 text-xs font-semibold text-[#14F195] transition hover:bg-[#14F195]/25"
                >
                  {copiedBlink ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Copied Blink Action URL
                    </>
                  ) : (
                    <>
                      <Link2 className="h-4 w-4" />
                      Copy Oriven Blink Link
                    </>
                  )}
                </button>
                <a
                  href={`/api/actions/trade?side=buy&mint=${encodeURIComponent(
                    report.mint
                  )}&token=${encodeURIComponent(report.symbol)}&amount=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-white/25 hover:text-white"
                >
                  Inspect Blink JSON <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function SecurityPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'good' | 'warn' | 'bad' | 'neutral';
}) {
  const toneCls =
    tone === 'good'
      ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
      : tone === 'warn'
        ? 'border-amber-400/30 bg-amber-400/10 text-amber-200'
        : tone === 'bad'
          ? 'border-rose-500/35 bg-rose-500/15 text-rose-200'
          : 'border-white/10 bg-white/[0.05] text-slate-300';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] ${toneCls}`}>
      <span className="opacity-75">{label}:</span>
      <span className="font-mono-num font-semibold">{value}</span>
    </span>
  );
}
