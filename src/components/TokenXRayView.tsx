'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronLeft,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  Search,
  Share2,
  Users,
  X,
} from 'lucide-react';
import { CoinGeckoBadge } from '@/components/CoinGeckoBadge';
import { ExitRealityCard } from '@/components/ExitRealityCard';
import { HolderTrendChart } from '@/components/HolderTrendChart';
import { LivingHomeView } from '@/components/LivingHomeView';
import { SolanaMark } from '@/components/OrivenLogo';
import { OwnershipMap } from '@/components/OwnershipMap';
import { PriceAreaChart, type PriceChartRange } from '@/components/PriceAreaChart';
import { RealityCardModal } from '@/components/RealityCardModal';
import { saveRecentTokenSearch } from '@/components/TokenSearchOverlay';
import { WalletFootprintDrawer } from '@/components/WalletFootprintDrawer';
import { formatFiat, formatRelativeTime, shortAddress } from '@/lib/format';
import type {
  ExitRealityQuote,
  FiatCurrency,
  TokenCreatorContext,
  TokenXRayReport,
} from '@/types/oriven';

export type ExploreSubTab = 'overview' | 'holders' | 'activity';

interface TokenXRayViewProps {
  selectedMint: string | null;
  onSelectMint: (mint: string) => void;
  onClearSelection: () => void;
  activeSubTab: ExploreSubTab;
  onSubTabChange: (tab: ExploreSubTab) => void;
  priceRange: PriceChartRange;
  onPriceRangeChange: (range: PriceChartRange) => void;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
  onOpenSearchModal: () => void;
  onOpenSettings: () => void;
  onOpenGuide?: () => void;
  onOpenWalletAddress?: (address: string) => void;
  onOpenWalletTab?: () => void;
}

export function TokenXRayView({
  selectedMint,
  onSelectMint,
  onClearSelection,
  activeSubTab,
  onSubTabChange,
  priceRange,
  onPriceRangeChange,
  currency,
  fiatRates,
  privacyMode,
  onOpenSearchModal,
  onOpenSettings: _onOpenSettings,
  onOpenGuide,
  onOpenWalletAddress,
  onOpenWalletTab,
}: TokenXRayViewProps) {
  const [report, setReport] = useState<TokenXRayReport | null>(null);
  const [creatorContext, setCreatorContext] = useState<TokenCreatorContext | null>(null);
  const [footprintTarget, setFootprintTarget] = useState<{
    address: string;
    roleLabel: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleWarning, setStaleWarning] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [copiedMint, setCopiedMint] = useState(false);
  const [tokenImgError, setTokenImgError] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [realityCardOpen, setRealityCardOpen] = useState(false);
  const [exitRealitySnapshot, setExitRealitySnapshot] = useState<{
    quote: ExitRealityQuote | null;
    tradeUsd: number;
    loading: boolean;
  }>({ quote: null, tradeUsd: 500, loading: false });
  const [copiedBlink, setCopiedBlink] = useState(false);
  const [copiedWebLink, setCopiedWebLink] = useState(false);

  useEffect(() => {
    setExitRealitySnapshot({ quote: null, tradeUsd: 500, loading: false });
    setRealityCardOpen(false);
    if (!selectedMint) {
      setReport(null);
      setCreatorContext(null);
      setError(null);
      setStaleWarning(null);
      setLoading(false);
      return;
    }

    const mintToFetch = selectedMint;
    let cancelled = false;
    const controller = new AbortController();

    async function loadCreator() {
      try {
        const res = await fetch(
          `/api/token-creator?mint=${encodeURIComponent(mintToFetch)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as TokenCreatorContext;
        if (!cancelled) {
          setCreatorContext(data);
        }
      } catch {
        // Non-blocking enrichment
      }
    }

    setLoading(true);
    setError(null);
    setStaleWarning(null);
    setTokenImgError(false);

    async function loadReport() {

      try {
        const refreshParam = refreshTick > 0 ? '&refresh=1' : '';
        const res = await fetch(
          `/api/xray?mint=${encodeURIComponent(mintToFetch)}${refreshParam}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Failed to load token (HTTP ${res.status})`);
        }
        if (!cancelled) {
          const loaded = data as TokenXRayReport;
          setReport(loaded);
          saveRecentTokenSearch({
            mint: loaded.mint,
            symbol: loaded.symbol,
            name: loaded.name,
          });
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        const msg = err instanceof Error ? err.message : 'Unable to fetch token intelligence.';
        setReport((prev) => {
          if (prev && prev.mint === mintToFetch) {
            setStaleWarning(msg);
            return prev;
          }
          setError(msg);
          return null;
        });
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadReport();
    loadCreator();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedMint, refreshTick]);

  if (!selectedMint) {
    return (
      <LivingHomeView
        onSelectMint={(mint) => {
          onSubTabChange('overview');
          onSelectMint(mint);
        }}
        onInspectWallet={onOpenWalletAddress}
        onOpenWalletTab={onOpenWalletTab}
        onOpenGuide={onOpenGuide}
        currency={currency}
        fiatRates={fiatRates}
      />
    );
  }

  function handleCopyMint() {
    if (!report) return;
    navigator.clipboard?.writeText(report.mint).catch(() => {});
    setCopiedMint(true);
    setTimeout(() => setCopiedMint(false), 1800);
  }

  function getBlinkUrl(): string {
    if (!report) return '';
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    return `${origin}/api/actions/trade?side=buy&mint=${encodeURIComponent(
      report.mint
    )}&token=${encodeURIComponent(report.symbol)}&amount=1`;
  }

  function handleCopyBlinkUrl() {
    const url = getBlinkUrl();
    if (!url) return;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedBlink(true);
    setTimeout(() => setCopiedBlink(false), 2000);
  }

  function handleCopyPageLink() {
    if (!report || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', 'explore');
    url.searchParams.set('mint', report.mint);
    url.searchParams.set('view', activeSubTab);
    url.searchParams.set('range', priceRange);
    navigator.clipboard?.writeText(url.toString()).catch(() => {});
    setCopiedWebLink(true);
    setTimeout(() => setCopiedWebLink(false), 2000);
  }

  const top10Pct = report?.distribution.top10Pct ?? null;
  const band1120 = report?.distribution.band11To20Pct ?? 0;
  const band2140 = report?.distribution.band21To40Pct ?? 0;
  const bandRest = report?.distribution.restPct ?? 0;
  const barSum =
    Math.max(0, top10Pct ?? 0) +
    Math.max(0, band1120) +
    Math.max(0, band2140) +
    Math.max(0, bandRest);
  const barScale = Math.max(100, barSum);

  return (
    <div className="space-y-5">
      {/* Unified Breadcrumb & Action Bar (Mobile + Desktop) */}
      <div className="flex items-center justify-between gap-2 border-b border-[#34261E] pb-3">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-xs text-[#9A8775]">
          <button
            type="button"
            onClick={onClearSelection}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#3D2D23] bg-[#221813] px-3 py-1.5 font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#2F221A]"
          >
            <ChevronLeft className="h-3.5 w-3.5 text-[#D49B63]" />
            <span>Home</span>
          </button>
          <span aria-hidden="true">/</span>
          <span className="truncate font-semibold text-[#F4ECE0]">
            {report?.symbol ?? shortAddress(selectedMint, 4, 4)}
          </span>
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenSearchModal}
            aria-label="Search token or wallet"
            className="hidden h-9 items-center gap-2 rounded-full border border-[#3D2D23] bg-[#221813] px-3.5 text-xs font-medium text-[#C8B8A6] transition hover:border-[#594639] hover:text-[#F4ECE0] sm:inline-flex"
          >
            <Search className="h-3.5 w-3.5" />
            <span>Search</span>
          </button>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            aria-label="Refresh token snapshot"
            title="Refresh CoinGecko snapshot"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#3D2D23] bg-[#221813] text-[#C8B8A6] transition hover:border-[#594639] hover:text-[#F4ECE0]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            disabled={!report}
            aria-label="Share Solana Blink"
            title="Share Solana Blink"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#3D2D23] bg-[#221813] text-[#C8B8A6] transition hover:border-[#594639] hover:text-[#F4ECE0] disabled:opacity-40"
          >
            <Share2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && !report && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="h-12 w-12 animate-pulse rounded-full bg-[#2B1F18]" />
              <div className="space-y-2">
                <div className="h-5 w-40 animate-pulse rounded bg-[#2B1F18]" />
                <div className="h-3.5 w-56 animate-pulse rounded bg-[#221813]" />
              </div>
            </div>
            <div className="h-8 w-28 animate-pulse rounded bg-[#2B1F18]" />
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.52fr_1fr]">
            <div className="surface-card h-72 animate-pulse rounded-2xl" />
            <div className="surface-chocolate h-72 animate-pulse rounded-2xl" />
          </div>
        </div>
      )}

      {/* Initial Load Error */}
      {error && !report && (
        <div className="surface-card rounded-2xl p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E88D7F]/15 text-[#E88D7F]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#F4ECE0]">
                Couldn&apos;t load token report
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#C8B8A6] sm:text-sm">{error}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setRefreshTick((t) => t + 1)}
                  className="rounded-xl bg-[#F4ECE0] px-4 py-2 text-xs font-semibold text-[#1C130E] hover:bg-[#E7DAC6]"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="rounded-xl border border-[#3D2D23] bg-[#19110D] px-4 py-2 text-xs font-semibold text-[#F4ECE0] hover:bg-[#2B1F18]"
                >
                  Back to search
                </button>
                {onOpenWalletAddress && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(selectedMint) && (
                  <button
                    type="button"
                    onClick={() => onOpenWalletAddress(selectedMint)}
                    className="rounded-xl border border-[#D49B63]/45 bg-[#2B1F18] px-4 py-2 text-xs font-semibold text-[#F4ECE0] hover:bg-[#382920]"
                  >
                    Audit as wallet instead
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Loaded Token Intelligence Report */}
      {report && (
        <div className={`space-y-5 transition-opacity ${loading ? 'opacity-75' : 'opacity-100'}`}>
          {staleWarning && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5B869]/35 bg-[#362815] px-4 py-2.5 text-xs text-[#F1CF8E]">
              <span>
                Refresh failed ({staleWarning}) — showing cached snapshot from{' '}
                {new Date(report.fetchedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                .
              </span>
              <button
                type="button"
                onClick={() => setRefreshTick((t) => t + 1)}
                className="font-semibold underline underline-offset-2 hover:text-[#FAF5EC]"
              >
                Retry
              </button>
            </div>
          )}

          {/* Token Identity & Live Price Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              {report.imageUrl &&
              !report.imageUrl.endsWith('/missing.png') &&
              !tokenImgError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={report.imageUrl}
                  alt={report.symbol}
                  onError={() => setTokenImgError(true)}
                  className="h-12 w-12 shrink-0 rounded-full border border-[#3D2D23] bg-[#221813] object-cover"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#3D2D23] bg-[#2B1F18] text-sm font-bold text-[#F4ECE0]">
                  {report.symbol.replace(/^\$/, '').slice(0, 3)}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h1 className="text-xl font-bold tracking-tight text-[#F4ECE0] sm:text-2xl">
                    {report.symbol}
                  </h1>
                  <span className="truncate text-sm text-[#C8B8A6]">{report.name}</span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#C8B8A6]">
                  <span className="inline-flex items-center gap-1 font-medium text-[#D6C5B3]">
                    <SolanaMark className="h-3.5 w-3.5 text-[#D49B63]" />
                    Solana
                  </span>
                  <span aria-hidden="true" className="text-[#594639]">
                    |
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyMint}
                    title="Copy mint address"
                    className="font-mono-code inline-flex items-center gap-1.5 transition hover:text-[#F4ECE0]"
                  >
                    <span>{shortAddress(report.mint, 6, 6)}</span>
                    {copiedMint ? (
                      <Check className="h-3 w-3 text-[#8EC999]" />
                    ) : (
                      <Copy className="h-3 w-3 text-[#9A8775]" />
                    )}
                  </button>
                  <a
                    href={`https://solscan.io/token/${report.mint}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="View mint on Solscan"
                    className="inline-flex items-center gap-1 text-[#9A8775] transition hover:text-[#F4ECE0]"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </div>

            {/* Price & 24h delta */}
            <div className="flex items-center gap-3 sm:justify-end">
              <span className="font-num text-2xl font-bold tracking-tight text-[#F4ECE0] sm:text-3xl">
                {formatFiat(report.priceUsd, currency, fiatRates)}
              </span>
              {report.priceChange24hPct !== null && (
                <span
                  className={`font-num rounded-md px-2 py-0.5 text-xs font-semibold ${
                    report.priceChange24hPct >= 0
                      ? 'bg-[#8EC999]/15 text-[#8EC999]'
                      : 'bg-[#E88D7F]/15 text-[#E88D7F]'
                  }`}
                >
                  {report.priceChange24hPct >= 0 ? '+' : ''}
                  {report.priceChange24hPct.toFixed(1)}% 24h
                </span>
              )}
            </div>
          </div>

          {/* Plain-English Top Verdict Banner + Quick Navigation */}
          {(() => {
            const verdict = report.verdict;
            const toneCls =
              verdict.level === 'safe'
                ? 'border-[#8EC999]/35 bg-[#1B261B]'
                : verdict.level === 'high_risk'
                  ? 'border-[#E88D7F]/40 bg-[#2E1815]'
                  : 'border-[#E5B869]/35 bg-[#2A2013]';
            const badgeCls =
              verdict.level === 'safe'
                ? 'bg-[#8EC999]/15 text-[#8EC999]'
                : verdict.level === 'high_risk'
                  ? 'bg-[#E88D7F]/15 text-[#E88D7F]'
                  : 'bg-[#E5B869]/15 text-[#E5B869]';
            const badgeLabel =
              verdict.level === 'safe'
                ? 'Looks healthy'
                : verdict.level === 'high_risk'
                  ? 'High risk'
                  : 'Use caution';

            return (
              <div className={`rounded-2xl border p-4 ${toneCls}`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeCls}`}
                      >
                        {badgeLabel}
                      </span>
                      <span className="text-sm font-semibold text-[#F4ECE0]">
                        {verdict.headline}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-[#D6C5B3]">{verdict.summary}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                    <button
                      type="button"
                      onClick={() => setRealityCardOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#F4ECE0] px-2.5 py-1.5 text-[11px] font-bold text-[#1C130E] transition hover:bg-[#E7DAC6]"
                    >
                      <Share2 className="h-3 w-3" />
                      <span>Share Reality Card</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSubTabChange('overview');
                        setTimeout(() => {
                          document
                            .getElementById('exit-reality-section')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }, 60);
                      }}
                      className="rounded-lg border border-[#3D2D23] bg-[#19110D]/80 px-2.5 py-1.5 text-[11px] font-semibold text-[#F4ECE0] transition hover:border-[#D49B63]"
                    >
                      Can I sell it? ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => onSubTabChange('holders')}
                      className="rounded-lg border border-[#3D2D23] bg-[#19110D]/80 px-2.5 py-1.5 text-[11px] font-semibold text-[#F4ECE0] transition hover:border-[#D49B63]"
                    >
                      Who owns it? →
                    </button>
                    <button
                      type="button"
                      onClick={() => onSubTabChange('activity')}
                      className="rounded-lg border border-[#3D2D23] bg-[#19110D]/80 px-2.5 py-1.5 text-[11px] font-semibold text-[#F4ECE0] transition hover:border-[#D49B63]"
                    >
                      Live trades →
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Sub-navigation Tabs */}
          <div
            className="flex items-center gap-6 border-b border-[#34261E]"
            role="tablist"
            aria-label="Token research views"
          >
            {(
              [
                { id: 'overview', label: 'Summary' },
                { id: 'holders', label: 'Who Owns It' },
                { id: 'activity', label: 'Trades' },
              ] as const
            ).map((tab) => {
              const active = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSubTabChange(tab.id)}
                  className={`relative pb-2.5 text-sm font-medium transition ${
                    active ? 'font-semibold text-[#F4ECE0]' : 'text-[#9A8775] hover:text-[#F4ECE0]'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#F4ECE0]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* VIEW 1: OVERVIEW */}
          {activeSubTab === 'overview' && (
            <div className="space-y-5">
              {/* Top Asymmetric Grid: Chart+Market | Elevated Chocolate Ownership Card */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.52fr_1fr]">
                {/* Left: Chart + Market Depth Strip */}
                <section className="surface-card flex flex-col justify-between rounded-2xl p-5">
                  <PriceAreaChart
                    symbol={report.symbol}
                    ohlcv30d={report.ohlcv30d}
                    range={priceRange}
                    onRangeChange={onPriceRangeChange}
                    currentPriceUsd={report.priceUsd}
                    currency={currency}
                    fiatRates={fiatRates}
                    topPoolName={report.topPoolName}
                  />

                  {/* Market Metrics Strip */}
                  <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[#34261E] pt-4 sm:grid-cols-3">
                    <div>
                      <div className="font-num text-lg font-bold text-[#F4ECE0]">
                        {formatFiat(report.liquidityUsd, currency, fiatRates, { compact: true })}
                      </div>
                      <div className="text-xs text-[#C8B8A6]">Pool Liquidity</div>
                      <div className="text-[10px] text-[#8E7C6B]">Cash available to sell into</div>
                    </div>
                    <div>
                      <div className="font-num text-lg font-bold text-[#F4ECE0]">
                        {formatFiat(report.volume24hUsd, currency, fiatRates, { compact: true })}
                      </div>
                      <div className="text-xs text-[#C8B8A6]">24h Trading Volume</div>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <div className="font-num text-lg font-bold text-[#F4ECE0]">
                        {formatFiat(report.fdvUsd, currency, fiatRates, { compact: true })}
                      </div>
                      <div className="text-xs text-[#C8B8A6]">Total Value (FDV)</div>
                    </div>
                  </div>
                </section>

                {/* Right: Roasted Chocolate Ownership Focal Card with Touch of Cream */}
                <section className="surface-chocolate flex flex-col justify-between rounded-2xl p-5 sm:p-6">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#E7DAC6]">Ownership</span>
                      <span className="text-[11px] text-[#A99785]">% of total supply</span>
                    </div>

                    <div className="font-num mt-3 text-4xl font-bold tracking-tight text-[#FAF5EC]">
                      {top10Pct !== null ? `${top10Pct.toFixed(1)}%` : 'Unavailable'}
                    </div>
                    <p className="mt-1 text-xs text-[#E7DAC6]">
                      Held by <strong className="font-semibold text-[#FAF5EC]">top 10 accounts</strong>
                      <span className="block text-[11px] text-[#A99785]">
                        Includes DEX pools &amp; vaults; accounts ≠ beneficial owners.
                      </span>
                    </p>

                    {barSum > 0 ? (
                      <div className="mt-5 space-y-2.5">
                        <div
                          className="flex h-3.5 w-full overflow-hidden rounded-full bg-[#19110D]"
                          role="img"
                          aria-label={`Supply ownership split for ${report.symbol}`}
                        >
                          {top10Pct !== null && top10Pct > 0 && (
                            <div
                              style={{ width: `${(top10Pct / barScale) * 100}%` }}
                              className="h-full bg-[#F4ECE0]"
                              title={`Top 10: ${top10Pct.toFixed(1)}%`}
                            />
                          )}
                          {band1120 > 0 && (
                            <div
                              style={{ width: `${(band1120 / barScale) * 100}%` }}
                              className="h-full bg-[#D49B63]"
                              title={`Ranks 11–20: ${band1120.toFixed(1)}%`}
                            />
                          )}
                          {band2140 > 0 && (
                            <div
                              style={{ width: `${(band2140 / barScale) * 100}%` }}
                              className="h-full bg-[#8F6B52]"
                              title={`Ranks 21–40: ${band2140.toFixed(1)}%`}
                            />
                          )}
                          {bandRest > 0 && (
                            <div
                              style={{ width: `${(bandRest / barScale) * 100}%` }}
                              className="h-full bg-[#4A382C]"
                              title={`Others: ${bandRest.toFixed(1)}%`}
                            />
                          )}
                        </div>

                        <div className="font-num grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-[#D6C5B3]">
                          <span className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-[#F4ECE0]" />
                            Top 10: {top10Pct !== null ? `${top10Pct.toFixed(1)}%` : 'N/A'}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-[#D49B63]" />
                            11–20:{' '}
                            {report.distribution.band11To20Pct !== null
                              ? `${report.distribution.band11To20Pct.toFixed(1)}%`
                              : 'N/A'}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-[#8F6B52]" />
                            21–40:{' '}
                            {report.distribution.band21To40Pct !== null
                              ? `${report.distribution.band21To40Pct.toFixed(1)}%`
                              : 'N/A'}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-[#4A382C]" />
                            Others:{' '}
                            {report.distribution.restPct !== null
                              ? `${report.distribution.restPct.toFixed(1)}%`
                              : 'N/A'}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-5 rounded-xl bg-[#1B120E] px-3.5 py-3 text-xs text-[#C8B8A6]">
                        Holder distribution bands unavailable for this mint.
                      </div>
                    )}
                  </div>

                  {/* Interactive Holders Drill-down Footer */}
                  <button
                    type="button"
                    onClick={() => onSubTabChange('holders')}
                    className="mt-6 flex w-full items-center justify-between border-t border-white/15 pt-4 text-left text-sm transition hover:text-[#FAF5EC]"
                  >
                    <span className="inline-flex items-center gap-2 text-[#E7DAC6]">
                      <Users className="h-4 w-4 text-[#D49B63]" />
                      <span className="font-num font-semibold text-[#FAF5EC]">
                        {report.holderCount !== null
                          ? report.holderCount.toLocaleString('en-US')
                          : 'View'}
                      </span>
                      <span className="text-xs text-[#C8B8A6]">recorded holders</span>
                    </span>
                    <ArrowRight className="h-4 w-4 text-[#E7DAC6]" />
                  </button>
                </section>
              </div>

              {/* Exit Reality Check — Live Jupiter Swap v1 Sell Quote + Pool Overhang */}
              <div id="exit-reality-section">
                <ExitRealityCard
                  mint={report.mint}
                  symbol={report.symbol}
                  liquidityUsd={report.liquidityUsd}
                  topHolders={report.topHolders}
                  currency={currency}
                  fiatRates={fiatRates}
                  privacyMode={privacyMode}
                  onQuoteChange={(quote, tradeUsd, isQuoteLoading) =>
                    setExitRealitySnapshot({
                      quote,
                      tradeUsd,
                      loading: Boolean(isQuoteLoading),
                    })
                  }
                  onShareRealityCard={() => setRealityCardOpen(true)}
                />
              </div>

              {/* Bottom 2-Column Contextual Summary Row */}
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {/* Left: Real DEX Trading Activity Preview */}
                <button
                  type="button"
                  onClick={() => onSubTabChange('activity')}
                  className="surface-card flex w-full flex-col justify-between gap-4 rounded-2xl p-5 text-left transition hover:border-[#594639]"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#2B1F18] text-[#E7DAC6]">
                        <ArrowLeftRight className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="text-sm font-semibold text-[#F4ECE0]">Trading activity</div>
                        <div className="text-xs text-[#C8B8A6]">
                          {report.dexActivity.sampleSize > 0
                            ? `Recent ${report.dexActivity.sampleSize} DEX swaps (value & count)`
                            : 'Recent DEX swaps unavailable'}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[#C8B8A6]" />
                  </div>

                  {report.dexActivity.sampleSize > 0 &&
                  report.dexActivity.buyVolumeSharePct !== null ? (
                    <div className="w-full space-y-3">
                      <div className="grid grid-cols-3 gap-3 border-y border-[#34261E] py-3 text-xs">
                        <div>
                          <div className="text-[11px] text-[#9A8775]">Buy volume</div>
                          <div className="font-num mt-0.5 text-sm font-semibold text-[#8EC999]">
                            {formatFiat(report.dexActivity.buyVolumeUsd, currency, fiatRates, {
                              compact: true,
                              privacyMode,
                            })}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#9A8775]">Sell volume</div>
                          <div className="font-num mt-0.5 text-sm font-semibold text-[#E88D7F]">
                            {formatFiat(report.dexActivity.sellVolumeUsd, currency, fiatRates, {
                              compact: true,
                              privacyMode,
                            })}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-[#9A8775]">Largest swap</div>
                          <div className="font-num mt-0.5 text-sm font-semibold text-[#F4ECE0]">
                            {report.dexActivity.largestTradeUsd !== null
                              ? formatFiat(report.dexActivity.largestTradeUsd, currency, fiatRates, {
                                  compact: true,
                                  privacyMode,
                                })
                              : 'Unavailable'}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#E88D7F]/25">
                          <div
                            style={{ width: `${report.dexActivity.buyVolumeSharePct}%` }}
                            className="h-full bg-[#8EC999]"
                          />
                        </div>
                        <div className="font-num flex items-center justify-between text-[11px] text-[#C8B8A6]">
                          <span>
                            Buys {report.dexActivity.buyVolumeSharePct.toFixed(0)}% (
                            {report.dexActivity.buysCount} trades)
                          </span>
                          <span>
                            Sells {(100 - report.dexActivity.buyVolumeSharePct).toFixed(0)}% (
                            {report.dexActivity.sellsCount} trades)
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#362820] bg-[#19110D] px-3 py-2.5 text-xs text-[#C8B8A6]">
                      No recent DEX swaps were returned by CoinGecko for this pool.
                    </div>
                  )}
                </button>

                {/* Right: 30D Holder Account Trend & Factual Security Signals */}
                <section className="surface-card flex flex-col justify-between rounded-2xl p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#F4ECE0]">
                        Holder trend &amp; contract signals
                      </div>
                      <div className="text-xs text-[#C8B8A6]">
                        30D holder count vs. onchain token authorities (no safety guarantee)
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSubTabChange('holders')}
                      aria-label="Inspect 30D holder history"
                      className="shrink-0 text-xs font-semibold text-[#F4ECE0] transition hover:text-[#D49B63]"
                    >
                      History →
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 border-b border-[#34261E] pb-3 sm:grid-cols-3">
                    <div>
                      <div className="text-[11px] text-[#9A8775]">30D holder change</div>
                      <div
                        className={`font-num mt-0.5 text-sm font-semibold ${
                          report.holderDelta30dPct === null
                            ? 'text-[#9A8775]'
                            : report.holderDelta30dPct > 0
                              ? 'text-[#8EC999]'
                              : report.holderDelta30dPct < 0
                                ? 'text-[#E88D7F]'
                                : 'text-[#F4ECE0]'
                        }`}
                      >
                        {report.holderDelta30dPct !== null
                          ? `${report.holderDelta30dPct > 0 ? '+' : ''}${report.holderDelta30dPct.toFixed(1)}%`
                          : 'Unavailable'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#9A8775]">GT Score</div>
                      <div className="font-num mt-0.5 text-sm font-semibold text-[#F4ECE0]">
                        {report.gtScore !== null ? `${Math.round(report.gtScore)}/100` : 'Unknown'}
                      </div>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <div className="text-[11px] text-[#9A8775]">Dev accounts</div>
                      <div className="font-num mt-0.5 text-sm font-semibold text-[#F4ECE0]">
                        {report.developerHoldingPct !== null
                          ? `${report.developerHoldingPct.toFixed(1)}%`
                          : 'Unknown'}
                      </div>
                    </div>
                  </div>

                  {/* Factual Authority Signals — never infer safety from missing info */}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <SignalTag
                      label="Mint"
                      value={
                        report.mintAuthority === 'revoked'
                          ? 'Revoked'
                          : report.mintAuthority === 'active'
                            ? 'Active'
                            : 'Unknown'
                      }
                      tone={
                        report.mintAuthority === 'revoked'
                          ? 'neutral_good'
                          : report.mintAuthority === 'active'
                            ? 'warn'
                            : 'unknown'
                      }
                    />
                    <SignalTag
                      label="Freeze"
                      value={
                        report.freezeAuthority === 'revoked'
                          ? 'Revoked'
                          : report.freezeAuthority === 'active'
                            ? 'Active'
                            : 'Unknown'
                      }
                      tone={
                        report.freezeAuthority === 'revoked'
                          ? 'neutral_good'
                          : report.freezeAuthority === 'active'
                            ? 'warn'
                            : 'unknown'
                      }
                    />
                    <SignalTag
                      label="Honeypot"
                      value={
                        report.isHoneypot === 'no'
                          ? 'Not flagged'
                          : report.isHoneypot === 'yes'
                            ? 'Flagged'
                            : 'Unknown'
                      }
                      tone={
                        report.isHoneypot === 'no'
                          ? 'neutral_good'
                          : report.isHoneypot === 'yes'
                            ? 'bad'
                            : 'unknown'
                      }
                    />
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* VIEW 2: WHO OWNS IT */}
          {activeSubTab === 'holders' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#362820] bg-[#19110D] px-4 py-2.5 text-xs text-[#C8B8A6]">
                See if a few wallets control most of the supply, and tap{' '}
                <strong className="font-semibold text-[#F4ECE0]">Footprint</strong> on any wallet to inspect what else they hold.
              </div>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.12fr_1fr]">
                <OwnershipMap
                  symbol={report.symbol}
                  holderCount={report.holderCount}
                  holdersLastUpdated={report.holdersLastUpdated}
                  distribution={report.distribution}
                  topHolders={report.topHolders}
                  creatorContext={creatorContext}
                  onInspectFootprint={(address, roleLabel) =>
                    setFootprintTarget({ address, roleLabel })
                  }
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
                  holderPeak30d={report.holderPeak30d}
                  holderTrough30d={report.holderTrough30d}
                  holderTrendDirection={report.verdict.holderTrendDirection}
                  holderTrendSummary={report.verdict.holderTrendSummary}
                  currency={currency}
                  fiatRates={fiatRates}
                />
              </div>
            </div>
          )}

          {/* VIEW 3: TRADES & SIGNALS */}
          {activeSubTab === 'activity' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#362820] bg-[#19110D] px-4 py-2.5 text-xs text-[#C8B8A6]">
                Recent buys vs. sells across Solana exchanges — helps you spot whether real traders are buying or dumping.
              </div>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.45fr_1fr]">
              {/* Left: DEX Swaps & Volume Breakdown */}
              <section className="surface-card rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold tracking-tight text-[#F4ECE0]">
                      DEX Trading Activity
                    </h3>
                    <p className="mt-0.5 text-xs text-[#C8B8A6]">
                      {report.dexActivity.sampleSize > 0
                        ? `Last ${report.dexActivity.sampleSize} onchain swaps indexed by CoinGecko (volume vs. count)`
                        : 'Recent DEX swaps unavailable for this mint'}
                    </p>
                  </div>
                  {report.dexActivity.largestTradeUsd !== null && (
                    <div className="font-num text-right text-xs">
                      <div className="text-[#9A8775]">Largest swap</div>
                      <div className="font-semibold text-[#F4ECE0]">
                        {formatFiat(report.dexActivity.largestTradeUsd, currency, fiatRates, {
                          compact: true,
                          privacyMode,
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {report.dexActivity.sampleSize > 0 &&
                report.dexActivity.buyVolumeSharePct !== null ? (
                  <>
                    <div className="mt-4 rounded-xl border border-[#362820] bg-[#19110D] p-3.5">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-num font-semibold text-[#8EC999]">
                          Buys {report.dexActivity.buyVolumeSharePct.toFixed(0)}% ·{' '}
                          {formatFiat(report.dexActivity.buyVolumeUsd, currency, fiatRates, {
                            compact: true,
                            privacyMode,
                          })}{' '}
                          ({report.dexActivity.buysCount} trades)
                        </span>
                        <span className="font-num font-semibold text-[#E88D7F]">
                          Sells {(100 - report.dexActivity.buyVolumeSharePct).toFixed(0)}% ·{' '}
                          {formatFiat(report.dexActivity.sellVolumeUsd, currency, fiatRates, {
                            compact: true,
                            privacyMode,
                          })}{' '}
                          ({report.dexActivity.sellsCount} trades)
                        </span>
                      </div>
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#E88D7F]/25">
                        <div
                          style={{ width: `${report.dexActivity.buyVolumeSharePct}%` }}
                          className="h-full bg-[#8EC999]"
                        />
                      </div>
                    </div>

                    <div className="mt-4 divide-y divide-[#34261E] overflow-hidden rounded-xl border border-[#372920] bg-[#19110D]">
                      {report.dexActivity.recentTrades.slice(0, 12).map((trade) => (
                        <div
                          key={trade.txHash}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-[#2B1F18]"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                trade.kind === 'buy'
                                  ? 'bg-[#8EC999]/15 text-[#8EC999]'
                                  : 'bg-[#E88D7F]/15 text-[#E88D7F]'
                              }`}
                            >
                              {trade.kind}
                            </span>
                            <a
                              href={`https://solscan.io/tx/${trade.txHash}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono-code inline-flex items-center gap-1 truncate text-[#F4ECE0] hover:text-[#D49B63]"
                            >
                              {shortAddress(trade.walletAddress || trade.txHash, 4, 4)}
                              <ExternalLink className="h-3 w-3 shrink-0 text-[#9A8775]" />
                            </a>
                            {trade.poolDex && (
                              <span className="hidden rounded bg-[#2B1F18] px-1.5 py-0.5 text-[10px] capitalize text-[#C8B8A6] sm:inline">
                                {trade.poolDex}
                              </span>
                            )}
                            {trade.isAnomalous && (
                              <span className="rounded bg-[#E5B869]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#E5B869]">
                                Large
                              </span>
                            )}
                          </div>

                          <div className="font-num flex shrink-0 items-center gap-3">
                            <span className="font-semibold text-[#F4ECE0]">
                              {formatFiat(trade.volumeUsd, currency, fiatRates, {
                                compact: true,
                                privacyMode,
                              })}
                            </span>
                            <span className="w-12 text-right text-[11px] text-[#9A8775]">
                              {formatRelativeTime(trade.blockTimestamp)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="mt-4 rounded-xl border border-[#362820] bg-[#19110D] px-4 py-4 text-xs text-[#C8B8A6]">
                    No recent DEX swaps were returned by CoinGecko for this mint.
                  </div>
                )}
              </section>

              {/* Right: Security Indicators + Solana Blink */}
              <div className="space-y-5">
                <section className="surface-card rounded-2xl p-5">
                  <h3 className="text-base font-semibold tracking-tight text-[#F4ECE0]">
                    Security &amp; Pool Context
                  </h3>
                  <p className="mt-0.5 text-xs text-[#C8B8A6]">
                    Reported contract authorities and liquidity checks. Missing or unknown values do not imply safety.
                  </p>

                  <dl className="mt-4 divide-y divide-[#34261E] text-xs">
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[#C8B8A6]">Mint Authority</dt>
                      <dd className="font-semibold text-[#F4ECE0]">
                        {report.mintAuthority === 'revoked'
                          ? 'Revoked'
                          : report.mintAuthority === 'active'
                            ? 'Active (can mint)'
                            : 'Unknown'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[#C8B8A6]">Freeze Authority</dt>
                      <dd className="font-semibold text-[#F4ECE0]">
                        {report.freezeAuthority === 'revoked'
                          ? 'Revoked'
                          : report.freezeAuthority === 'active'
                            ? 'Active (can freeze)'
                            : 'Unknown'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[#C8B8A6]">Honeypot Flag</dt>
                      <dd className="font-semibold text-[#F4ECE0]">
                        {report.isHoneypot === 'no'
                          ? 'Not flagged'
                          : report.isHoneypot === 'yes'
                            ? 'Flagged'
                            : 'Unknown'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[#C8B8A6]">GT Score</dt>
                      <dd className="font-num font-semibold text-[#F4ECE0]">
                        {report.gtScore !== null ? `${Math.round(report.gtScore)} / 100` : 'Unknown'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[#C8B8A6]">Developer Holdings</dt>
                      <dd className="font-num font-semibold text-[#F4ECE0]">
                        {report.developerHoldingPct !== null
                          ? `${report.developerHoldingPct.toFixed(1)}%`
                          : 'Unknown'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[#C8B8A6]">Top Pool</dt>
                      <dd className="max-w-[190px] truncate font-medium text-[#F4ECE0]">
                        {report.topPoolName ?? 'Unknown'}
                      </dd>
                    </div>
                  </dl>
                </section>

                <section className="surface-card rounded-2xl p-5">
                  <h3 className="text-base font-semibold tracking-tight text-[#F4ECE0]">
                    Share as Solana Blink
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#C8B8A6]">
                    Share a Solana Actions v2.1.3 Blink link for{' '}
                    <strong className="font-semibold text-[#F4ECE0]">{report.symbol}</strong> carrying live DEX liquidity and top-10 concentration context.
                  </p>
                  <div className="mt-4 space-y-2">
                    <button
                      type="button"
                      onClick={handleCopyBlinkUrl}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F4ECE0] px-4 py-2.5 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6]"
                    >
                      {copiedBlink ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
                      {copiedBlink ? 'Copied Blink Action URL' : 'Copy Oriven Blink Link'}
                    </button>
                    <a
                      href={`/api/actions/trade?side=buy&mint=${encodeURIComponent(
                        report.mint
                      )}&token=${encodeURIComponent(report.symbol)}&amount=1`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#3D2D23] bg-[#19110D] px-4 py-2.5 text-xs font-semibold text-[#F4ECE0] transition hover:bg-[#2B1F18]"
                    >
                      Inspect Blink JSON
                      <ExternalLink className="h-3.5 w-3.5 text-[#9A8775]" />
                    </a>
                  </div>
                </section>
              </div>
            </div>
            </div>
          )}

          {/* Partial Data Disclosure */}
          {report.unavailableSections.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-[#3D2D23] bg-[#2B1F18] px-4 py-2.5 text-xs text-[#C8B8A6]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E5B869]" />
              <span>
                Partial CoinGecko coverage for this mint:{' '}
                <strong className="font-semibold text-[#F4ECE0]">
                  {report.unavailableSections.map((s) => s.replace(/_/g, ' ')).join(', ')}
                </strong>{' '}
                not yet indexed. Unknown fields are shown honestly rather than treated as zero.
              </span>
            </div>
          )}

          <div className="pt-1">
            <CoinGeckoBadge snapshotAt={report.fetchedAt} />
          </div>
        </div>
      )}

      {/* Onchain Creator & Top-Holder Wallet Footprint Drawer */}
      <WalletFootprintDrawer
        address={footprintTarget?.address ?? null}
        roleLabel={footprintTarget?.roleLabel ?? 'Account'}
        onClose={() => setFootprintTarget(null)}
        onInspectToken={(mint) => {
          onSubTabChange('overview');
          onSelectMint(mint);
        }}
        onOpenFullAudit={(addr) => {
          setFootprintTarget(null);
          onOpenWalletAddress?.(addr);
        }}
        currency={currency}
        fiatRates={fiatRates}
        privacyMode={privacyMode}
      />

      {/* Bounded Share Sheet / Modal */}
      {shareOpen && report && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0C0806]/75 p-0 backdrop-blur-[3px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Share token intelligence"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShareOpen(false);
          }}
        >
          <div className="w-full rounded-t-2xl border border-[#3D2D23] bg-[#221813] p-5 shadow-2xl sm:max-w-md sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#F4ECE0]">
                Share {report.symbol} intelligence
              </h3>
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                aria-label="Close share dialog"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2B1F18] text-[#C8B8A6] hover:text-[#F4ECE0]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[#C8B8A6]">
              Share a live Solana Action (Blink v2.1.3) or a direct link to this {report.symbol} snapshot.
            </p>
            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                onClick={handleCopyBlinkUrl}
                className="flex w-full items-center justify-between rounded-xl bg-[#F4ECE0] px-4 py-3 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6]"
              >
                <span className="inline-flex items-center gap-2">
                  {copiedBlink ? <Check className="h-4 w-4 text-[#2F6A3B]" /> : <Link2 className="h-4 w-4" />}
                  {copiedBlink ? 'Copied Blink Action URL' : 'Copy Solana Blink Action URL'}
                </span>
                <span className="text-[11px] font-medium text-[#5C493A]">Actions v2.1.3</span>
              </button>

              <button
                type="button"
                onClick={handleCopyPageLink}
                className="flex w-full items-center justify-between rounded-xl border border-[#3D2D23] bg-[#19110D] px-4 py-3 text-xs font-semibold text-[#F4ECE0] transition hover:bg-[#2B1F18]"
              >
                <span className="inline-flex items-center gap-2">
                  {copiedWebLink ? <Check className="h-4 w-4 text-[#8EC999]" /> : <Copy className="h-4 w-4 text-[#9A8775]" />}
                  {copiedWebLink ? 'Copied Oriven Page URL' : 'Copy Oriven Research Link'}
                </span>
                <span className="text-[11px] font-normal text-[#C8B8A6]">Direct</span>
              </button>

              <a
                href={getBlinkUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#3D2D23] bg-[#2B1F18] px-4 py-2.5 text-xs font-medium text-[#E7DAC6] hover:text-[#F4ECE0]"
              >
                Inspect Blink JSON <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
      {/* Shareable Oriven Reality Card (Coin Check) */}
      <RealityCardModal
        open={realityCardOpen}
        onClose={() => setRealityCardOpen(false)}
        payload={
          report
            ? {
                kind: 'coin',
                report,
                quote: exitRealitySnapshot.quote,
                tradeUsd: exitRealitySnapshot.tradeUsd,
                quoteLoading: exitRealitySnapshot.loading,
              }
            : null
        }
        onQuoteResolved={(quote, tradeUsd) =>
          setExitRealitySnapshot({ quote, tradeUsd, loading: false })
        }
        currency={currency}
        fiatRates={fiatRates}
        privacyMode={privacyMode}
      />
    </div>
  );
}

function SignalTag({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'neutral_good' | 'warn' | 'bad' | 'unknown';
}) {
  const badgeCls =
    tone === 'neutral_good'
      ? 'bg-[#8EC999]/15 text-[#8EC999]'
      : tone === 'warn'
        ? 'bg-[#E5B869]/15 text-[#E5B869]'
        : tone === 'bad'
          ? 'bg-[#E88D7F]/15 text-[#E88D7F]'
          : 'bg-[#2B1F18] text-[#C8B8A6]';

  return (
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#372920] bg-[#19110D] px-2.5 py-1 text-[11px]">
      <span className="text-[#C8B8A6]">{label}:</span>
      <span className={`rounded px-1.5 py-0.5 font-semibold ${badgeCls}`}>{value}</span>
    </div>
  );
}
