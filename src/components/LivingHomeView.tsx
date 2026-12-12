'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Clock,
  HelpCircle,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { CoinGeckoBadge } from '@/components/CoinGeckoBadge';
import { readRecentTokenSearches, saveRecentTokenSearch, type RecentTokenSearch } from '@/components/TokenSearchOverlay';
import { formatFiat, shortAddress } from '@/lib/format';
import { FEATURED_XRAY_TOKENS, SAMPLE_DEMO_WALLET } from '@/lib/solana-constants';
import type {
  ExitRealityQuote,
  FiatCurrency,
  MarketPulseFeed,
  MarketPulseResponse,
  SolanaPulseToken,
  TokenSearchMatch,
  WalletScanResponse,
} from '@/types/oriven';

const BASE58_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface LivingHomeViewProps {
  onSelectMint: (mint: string) => void;
  onInspectWallet?: (address: string) => void;
  onOpenWalletTab?: () => void;
  onOpenGuide?: () => void;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
}

function exitRiskBadgeProps(tier: SolanaPulseToken['exitRiskTier']) {
  if (tier === 'clean') {
    return {
      cls: 'border-[#8EC999]/35 bg-[#8EC999]/12 text-[#8EC999]',
      dotCls: 'bg-[#8EC999]',
    };
  }
  if (tier === 'thin') {
    return {
      cls: 'border-[#E5B869]/35 bg-[#E5B869]/12 text-[#E5B869]',
      dotCls: 'bg-[#E5B869]',
    };
  }
  return {
    cls: 'border-[#E88D7F]/40 bg-[#E88D7F]/12 text-[#E88D7F]',
    dotCls: 'bg-[#E88D7F]',
  };
}

export function LivingHomeView({
  onSelectMint,
  onInspectWallet,
  onOpenWalletTab,
  onOpenGuide,
  currency,
  fiatRates,
}: LivingHomeViewProps) {
  // Unified Search State
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TokenSearchMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [recentSearches, setRecentSearches] = useState<RecentTokenSearch[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // Centerpiece Reality Preview Toggle
  const [previewMode, setPreviewMode] = useState<'coin' | 'wallet'>('coin');

  // Live Market Pulse Feed State
  const [pulseFeed, setPulseFeed] = useState<MarketPulseFeed>('trending');
  const [pulseData, setPulseData] = useState<MarketPulseResponse | null>(null);
  const [pulseLoading, setPulseLoading] = useState<boolean>(true);
  const [pulseError, setPulseError] = useState<string | null>(null);
  const [pulseTick, setPulseTick] = useState(0);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());

  // Live Spotlight Exit Quote State (replaces static heuristic payout)
  const [spotlightQuote, setSpotlightQuote] = useState<ExitRealityQuote | null>(null);
  const [spotlightQuoteLoading, setSpotlightQuoteLoading] = useState<boolean>(false);
  const [spotlightQuoteError, setSpotlightQuoteError] = useState<string | null>(null);
  const [spotlightQuoteTick, setSpotlightQuoteTick] = useState<number>(0);

  // Live Sample Wallet Preview State (replaces static placeholder copy)
  const [walletPreview, setWalletPreview] = useState<WalletScanResponse | null>(null);
  const [walletPreviewLoading, setWalletPreviewLoading] = useState<boolean>(false);
  const [walletPreviewError, setWalletPreviewError] = useState<string | null>(null);
  const [walletPreviewTick, setWalletPreviewTick] = useState<number>(0);
  const walletPreviewLoadedRef = useRef<boolean>(false);
  const lastWalletPreviewTickRef = useRef<number | null>(null);

  useEffect(() => {
    setRecentSearches(readRecentTokenSearches());
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadPulse() {
      setPulseLoading(true);
      setPulseError(null);
      try {
        const refreshParam = pulseTick > 0 ? '&refresh=1' : '';
        const res = await fetch(`/api/market-pulse?feed=${pulseFeed}${refreshParam}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Failed to load pulse (HTTP ${res.status})`);
        }
        if (!cancelled) {
          setPulseData(data as MarketPulseResponse);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setPulseError(err instanceof Error ? err.message : 'Unable to fetch live Solana pools.');
      } finally {
        if (!cancelled) setPulseLoading(false);
      }
    }

    loadPulse();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [pulseFeed, pulseTick]);

  const trimmed = query.trim();
  const isBase58Input = BASE58_MINT_RE.test(trimmed);
  const looksLikeBadAddress = trimmed.length >= 20 && !trimmed.includes(' ') && !isBase58Input;

  useEffect(() => {
    setValidationError(null);
    setSearchError(null);

    if (trimmed.length < 2 || isBase58Input) {
      setResults([]);
      setIsSearching(false);
      return;
    }

    if (looksLikeBadAddress) {
      setResults([]);
      setIsSearching(false);
      setValidationError(
        'That looks like an incomplete or invalid Solana address (Base58 expects 32–44 characters without 0, O, I, or l).'
      );
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await fetch(`/api/token-search?q=${encodeURIComponent(trimmed)}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setSearchError(data?.error || 'Token search failed. Try again.');
          setResults([]);
        } else {
          setResults(Array.isArray(data.results) ? (data.results as TokenSearchMatch[]) : []);
        }
      } catch {
        if (!cancelled) {
          setSearchError('Network error while searching CoinGecko pools.');
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, isBase58Input, looksLikeBadAddress]);

  const hasDuplicateSymbols = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of results) {
      const sym = item.symbol.trim().toUpperCase();
      counts.set(sym, (counts.get(sym) ?? 0) + 1);
    }
    return Array.from(counts.values()).some((c) => c > 1);
  }, [results]);

  function chooseMint(mint: string, meta?: { symbol: string; name: string }) {
    if (meta) {
      setRecentSearches(saveRecentTokenSearch({ mint, symbol: meta.symbol, name: meta.name }));
    }
    setQuery('');
    setResults([]);
    setValidationError(null);
    onSelectMint(mint);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!trimmed) {
      setValidationError('Enter a Solana coin ticker or paste any mint / wallet address.');
      return;
    }
    if (looksLikeBadAddress) {
      setValidationError(
        'Invalid Solana address format. Solana addresses use 32–44 Base58 characters (no 0, O, I, or l).'
      );
      return;
    }
    if (isBase58Input) {
      chooseMint(trimmed);
      return;
    }
    if (results.length === 1) {
      chooseMint(results[0].mint, { symbol: results[0].symbol, name: results[0].name });
      return;
    }
    if (results.length > 1) {
      setValidationError(
        `Found ${results.length} tokens matching "${trimmed}". Pick the exact mint below.`
      );
      return;
    }
    chooseMint(trimmed);
  }

  const spotlightCoin = pulseData?.tokens?.[0] ?? null;
  const spotlightMint = spotlightCoin?.mint ?? FEATURED_XRAY_TOKENS[0].mint;
  const spotlightSymbol = spotlightCoin?.symbol ?? FEATURED_XRAY_TOKENS[0].symbol;
  const spotlightName = spotlightCoin?.name ?? FEATURED_XRAY_TOKENS[0].name;
  const spotlightLiq = spotlightCoin?.liquidityUsd ?? null;
  const spotlightRisk = spotlightCoin
    ? { tier: spotlightCoin.exitRiskTier, label: spotlightCoin.exitRiskLabel }
    : { tier: 'clean' as const, label: 'Clean exit' };
  const spotlightReady = !pulseLoading || pulseData !== null || pulseError !== null;

  useEffect(() => {
    if (!spotlightReady) return;
    let cancelled = false;
    const controller = new AbortController();

    async function loadSpotlightQuote() {
      setSpotlightQuoteLoading(true);
      setSpotlightQuoteError(null);
      setSpotlightQuote((prev) => (prev && prev.mint === spotlightMint ? prev : null));
      try {
        const res = await fetch(
          `/api/exit-reality?mint=${encodeURIComponent(spotlightMint)}&amountUsd=500`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Exit quote failed (HTTP ${res.status})`);
        }
        if (!cancelled) {
          setSpotlightQuote(data as ExitRealityQuote);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setSpotlightQuoteError(
          err instanceof Error ? err.message : 'Unable to fetch live exit quote.'
        );
      } finally {
        if (!cancelled) setSpotlightQuoteLoading(false);
      }
    }

    loadSpotlightQuote();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [spotlightMint, spotlightReady, spotlightQuoteTick]);

  useEffect(() => {
    if (previewMode !== 'wallet') return;
    if (
      walletPreviewLoadedRef.current &&
      lastWalletPreviewTickRef.current === walletPreviewTick
    ) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    async function loadWalletPreview() {
      setWalletPreviewLoading(true);
      setWalletPreviewError(null);
      try {
        const refreshParam = walletPreviewTick > 0 ? '&refresh=1' : '';
        const res = await fetch(
          `/api/wallet/scan?address=${encodeURIComponent(SAMPLE_DEMO_WALLET)}&network=mainnet-beta${refreshParam}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Wallet scan failed (HTTP ${res.status})`);
        }
        if (!cancelled) {
          walletPreviewLoadedRef.current = true;
          lastWalletPreviewTickRef.current = walletPreviewTick;
          setWalletPreview(data as WalletScanResponse);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setWalletPreviewError(
          err instanceof Error ? err.message : 'Unable to fetch live wallet audit.'
        );
      } finally {
        if (!cancelled) setWalletPreviewLoading(false);
      }
    }

    loadWalletPreview();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [previewMode, walletPreviewTick]);

  const activeSpotlightQuote =
    spotlightQuote && spotlightQuote.mint === spotlightMint ? spotlightQuote : null;
  const spotlightOutUsd =
    activeSpotlightQuote?.status === 'executable' ? activeSpotlightQuote.executableOutUsd : null;
  const spotlightKeptPct =
    activeSpotlightQuote?.status === 'no_route'
      ? 0
      : spotlightOutUsd !== null
        ? Math.min(100, Math.max(0, (spotlightOutUsd / 500) * 100))
        : null;
  const spotlightBadge = (() => {
    if (!spotlightReady || (spotlightQuoteLoading && !activeSpotlightQuote)) {
      return {
        label: 'Quoting…',
        cls: 'border-[#D49B63]/35 bg-[#D49B63]/12 text-[#D49B63]',
        valueTextCls: 'text-[#D49B63]',
        valueBorderCls: 'border-[#D49B63]/35',
        barCls: 'bg-[#D49B63]',
      };
    }
    const impact =
      typeof activeSpotlightQuote?.priceImpactPct === 'number'
        ? activeSpotlightQuote.priceImpactPct
        : null;
    if (activeSpotlightQuote?.status === 'no_route' || (impact !== null && impact >= 12)) {
      return {
        label: 'Exit trap',
        cls: 'border-[#E88D7F]/40 bg-[#E88D7F]/12 text-[#E88D7F]',
        valueTextCls: 'text-[#E88D7F]',
        valueBorderCls: 'border-[#E88D7F]/40',
        barCls: 'bg-[#E88D7F]',
      };
    }
    if (
      (impact !== null && impact >= 2) ||
      spotlightRisk.tier === 'thin' ||
      spotlightRisk.tier === 'trap'
    ) {
      return {
        label:
          activeSpotlightQuote?.status === 'executable' ? 'Thin exit' : spotlightRisk.label,
        cls: 'border-[#E5B869]/35 bg-[#E5B869]/12 text-[#E5B869]',
        valueTextCls: 'text-[#E5B869]',
        valueBorderCls: 'border-[#E5B869]/35',
        barCls: 'bg-[#E5B869]',
      };
    }
    if (!activeSpotlightQuote || activeSpotlightQuote.status !== 'executable') {
      return {
        label: 'Unverified',
        cls: 'border-[#D49B63]/35 bg-[#D49B63]/12 text-[#D49B63]',
        valueTextCls: 'text-[#D49B63]',
        valueBorderCls: 'border-[#D49B63]/35',
        barCls: 'bg-[#D49B63]',
      };
    }
    return {
      label: 'Clean exit',
      cls: exitRiskBadgeProps('clean').cls,
      valueTextCls: 'text-[#8EC999]',
      valueBorderCls: 'border-[#8EC999]/35',
      barCls: 'bg-gradient-to-r from-[#D49B63] to-[#8EC999]',
    };
  })();

  return (
    <div className="space-y-8">
      {/* SECTION A: EDITORIAL SPLIT HERO + INTERACTIVE REALITY CENTERPIECE */}
      <section className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[1.15fr_1fr] lg:gap-8">
        {/* Left: Hero Copy, Unified Search & Quick Entry */}
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#3D2D23] bg-[#221813] px-3 py-1 text-[11px] font-medium text-[#D6C5B3]">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#8EC999] opacity-65" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#8EC999]" />
              </span>
              <span>Solana Mainnet · Read-only &amp; safe</span>
            </span>

            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D49B63]/40 bg-[#2C1F17] px-3 py-1 text-[11px] font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#38271D]"
              >
                <HelpCircle className="h-3.5 w-3.5 text-[#D49B63]" />
                <span>How it works</span>
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            <h1 className="text-3xl font-bold tracking-tight text-[#FAF5EC] sm:text-5xl sm:leading-[1.06]">
              Spot prices lie.
              <span className="block bg-gradient-to-r from-[#FAF5EC] via-[#E8C299] to-[#D49B63] bg-clip-text text-transparent">
                See your real cash-out.
              </span>
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-[#C8B8A6] sm:text-base">
              Check if a Solana coin actually lets you exit before you buy — or audit any wallet for paper vs. cashable value and stuck SOL rent.
            </p>
          </div>

          {/* Unified Search Box */}
          <div className="space-y-3">
            <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#D49B63]" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Coin ticker (WIF, BONK) or paste any Solana address…"
                  aria-label="Search Solana token or paste mint or wallet address"
                  className="h-12 w-full rounded-xl border border-[#463327] bg-[#19110D] pl-10 pr-9 text-sm text-[#F4ECE0] placeholder-[#84705E] shadow-inner transition focus:border-[#D49B63] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setResults([]);
                      setValidationError(null);
                      inputRef.current?.focus();
                    }}
                    aria-label="Clear search query"
                    className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#9A8775] hover:bg-[#2B1F18] hover:text-[#F4ECE0]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="inline-flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#F4ECE0] px-5 text-sm font-semibold text-[#1C130E] shadow-lg transition hover:bg-[#E7DAC6] active:scale-[0.99]"
              >
                <span>Check reality</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {/* Dual-Action Banner for ANY Pasted Solana Base58 Address */}
            {isBase58Input && (
              <div className="space-y-2 rounded-2xl border border-[#D49B63]/45 bg-[#261B14] p-3.5 shadow-xl">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#F4ECE0]">Solana address detected</span>
                  <span className="font-mono-code truncate text-[11px] text-[#C8B8A6]">
                    {trimmed}
                  </span>
                </div>
                <div
                  className={`grid gap-2.5 ${
                    onInspectWallet ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => chooseMint(trimmed)}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#F4ECE0] px-3.5 py-2.5 text-left text-[#1C130E] transition hover:bg-[#E7DAC6]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold">Check as Coin</div>
                      <div className="text-[11px] text-[#4E3A2C]">
                        Can I sell it? Who owns it?
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0" />
                  </button>

                  {onInspectWallet && (
                    <button
                      type="button"
                      onClick={() => {
                        const addr = trimmed;
                        setQuery('');
                        setResults([]);
                        setValidationError(null);
                        onInspectWallet(addr);
                      }}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#D49B63]/45 bg-[#19110D] px-3.5 py-2.5 text-left text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#221813]"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#F4ECE0]">Audit as Wallet</div>
                        <div className="text-[11px] text-[#C8B8A6]">
                          Paper vs. cashable &amp; stuck SOL
                        </div>
                      </div>
                      <Wallet className="h-4 w-4 shrink-0 text-[#D49B63]" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Validation / Upstream Error */}
            {(validationError || searchError) && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#E88D7F]/30 bg-[#3B1E1A] px-3.5 py-2.5 text-xs text-[#F5B7AD]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{validationError || searchError}</span>
              </div>
            )}

            {/* Live Search Dropdown */}
            {(isSearching ||
              results.length > 0 ||
              (trimmed.length >= 2 && !isBase58Input && !looksLikeBadAddress && !searchError)) && (
              <div className="space-y-2 rounded-2xl border border-[#3D2D23] bg-[#1E1510] p-3 shadow-2xl">
                <div className="flex items-center justify-between text-xs text-[#C8B8A6]">
                  <span className="font-medium">
                    {isSearching
                      ? 'Searching Solana pools…'
                      : `${results.length} match${results.length === 1 ? '' : 'es'} found`}
                  </span>
                  {hasDuplicateSymbols && (
                    <span className="rounded-md bg-[#3B2A16] px-2 py-0.5 text-[11px] font-medium text-[#E5B869]">
                      Duplicate ticker — check mint &amp; liquidity
                    </span>
                  )}
                </div>

                {isSearching ? (
                  <div className="flex items-center gap-2 rounded-xl bg-[#160F0B] px-3.5 py-3 text-xs text-[#C8B8A6]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#D49B63]" />
                    <span>Querying CoinGecko Solana pools…</span>
                  </div>
                ) : results.length > 0 ? (
                  <div className="max-h-64 divide-y divide-[#34261E] overflow-y-auto rounded-xl border border-[#372920] bg-[#160F0B]">
                    {results.map((match) => (
                      <button
                        key={match.mint}
                        type="button"
                        onClick={() =>
                          chooseMint(match.mint, { symbol: match.symbol, name: match.name })
                        }
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-[#2B1F18]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[11px] font-bold text-[#F4ECE0]">
                            {match.symbol.replace(/^\$/, '').slice(0, 3)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold text-[#F4ECE0]">
                                {match.symbol}
                              </span>
                              <span className="truncate text-xs text-[#C8B8A6]">{match.name}</span>
                            </div>
                            <div className="font-mono-code truncate text-[11px] text-[#9A8775]">
                              {shortAddress(match.mint, 6, 6)}
                            </div>
                          </div>
                        </div>
                        <div className="font-num shrink-0 text-right">
                          <div className="text-xs font-semibold text-[#F4ECE0]">
                            {match.priceUsd !== null
                              ? formatFiat(match.priceUsd, currency, fiatRates)
                              : '—'}
                          </div>
                          <div className="text-[11px] text-[#C8B8A6]">
                            Liq:{' '}
                            {match.liquidityUsd !== null
                              ? formatFiat(match.liquidityUsd, currency, fiatRates, {
                                  compact: true,
                                })
                              : 'Unknown'}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#160F0B] px-3.5 py-3 text-xs text-[#C8B8A6]">
                    No indexed Solana pools matched &ldquo;{trimmed}&rdquo;.
                  </div>
                )}
              </div>
            )}

            {/* Quick-Try Pills + Wallet Audit Shortcut */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
              <span className="text-[#9A8775]">Try:</span>
              {FEATURED_XRAY_TOKENS.slice(0, 4).map((tok) => (
                <button
                  key={tok.mint}
                  type="button"
                  onClick={() => chooseMint(tok.mint, { symbol: tok.symbol, name: tok.name })}
                  className="rounded-full border border-[#3D2D23] bg-[#221813] px-3 py-1 font-semibold text-[#E7DAC6] transition hover:border-[#D49B63] hover:text-[#FAF5EC]"
                >
                  {tok.symbol}
                </button>
              ))}
              {onInspectWallet && (
                <button
                  type="button"
                  onClick={() => onInspectWallet(SAMPLE_DEMO_WALLET)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D49B63]/40 bg-[#2C1F17] px-3 py-1 font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#38271D]"
                >
                  <Wallet className="h-3 w-3 text-[#D49B63]" />
                  <span>Sample Wallet →</span>
                </button>
              )}
            </div>

            {recentSearches.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9A8775]">
                <Clock className="h-3 w-3" />
                <span>Recent:</span>
                {recentSearches.slice(0, 4).map((item) => (
                  <button
                    key={item.mint}
                    type="button"
                    onClick={() => chooseMint(item.mint, { symbol: item.symbol, name: item.name })}
                    className="rounded-md bg-[#221813] px-2 py-0.5 font-medium text-[#D6C5B3] transition hover:bg-[#2F221A] hover:text-[#FAF5EC]"
                  >
                    {item.symbol}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Elevated Luxury Centerpiece Preview Card */}
        <aside className="surface-luxury relative overflow-hidden rounded-3xl p-5 sm:p-6">
          <div
            aria-hidden="true"
            className="mb-4 h-1 w-full rounded-full bg-gradient-to-r from-[#D49B63] via-[#F4ECE0] to-[#9EB05B]"
          />

          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#D49B63]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Oriven Reality Card</span>
            </span>

            <div
              className="inline-flex rounded-full border border-[#453327] bg-[#160F0B] p-0.5 text-[11px]"
              role="group"
              aria-label="Preview card mode"
            >
              <button
                type="button"
                onClick={() => setPreviewMode('coin')}
                className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition ${
                  previewMode === 'coin'
                    ? 'bg-[#F4ECE0] text-[#1C130E]'
                    : 'text-[#A89582] hover:text-[#F4ECE0]'
                }`}
              >
                Coin Check
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('wallet')}
                className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition ${
                  previewMode === 'wallet'
                    ? 'bg-[#F4ECE0] text-[#1C130E]'
                    : 'text-[#A89582] hover:text-[#F4ECE0]'
                }`}
              >
                Wallet Check
              </button>
            </div>
          </div>

          {previewMode === 'coin' ? (
            <div className="mt-4 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-[#C8B8A6]">Live Solana spotlight · Jupiter quote</div>
                  <h2 className="mt-0.5 truncate text-xl font-bold tracking-tight text-[#FAF5EC]">
                    {spotlightSymbol} ·{' '}
                    <span className="font-normal text-[#D6C5B3]">{spotlightName}</span>
                  </h2>
                </div>
                <span
                  className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${spotlightBadge.cls}`}
                >
                  {spotlightBadge.label}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#3A2B22] bg-[#160F0B]/90 p-3">
                  <div className="text-[11px] text-[#9A8775]">If you sell (spot)</div>
                  <div className="font-num mt-1 text-xl font-bold text-[#D6C5B3]">
                    {formatFiat(500, currency, fiatRates, { decimals: 0 })}
                  </div>
                </div>
                <div
                  className={`rounded-xl border bg-[#160F0B]/90 p-3 ${spotlightBadge.valueBorderCls}`}
                >
                  <div className="text-[11px] text-[#C8B8A6]">
                    Live cash-out ({activeSpotlightQuote?.outputSymbol ?? 'USDC'})
                  </div>
                  {(!spotlightReady || (spotlightQuoteLoading && !activeSpotlightQuote)) ? (
                    <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[#D49B63]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Quoting DEX…</span>
                    </div>
                  ) : spotlightOutUsd !== null ? (
                    <div
                      className={`font-num mt-1 text-xl font-bold ${spotlightBadge.valueTextCls}`}
                    >
                      {formatFiat(spotlightOutUsd, currency, fiatRates)}
                    </div>
                  ) : activeSpotlightQuote?.status === 'no_route' ? (
                    <div className="mt-1 text-base font-bold text-[#E88D7F]">No DEX route</div>
                  ) : (
                    <div className="mt-1 flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[#C8B8A6]">Unavailable</span>
                      <button
                        type="button"
                        onClick={() => setSpotlightQuoteTick((t) => t + 1)}
                        className="text-[11px] font-semibold text-[#D49B63] underline underline-offset-2 hover:text-[#FAF5EC]"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#C8B8A6]">Live exit retention</span>
                  <span className="font-num truncate font-semibold text-[#FAF5EC]">
                    {!spotlightReady || (spotlightQuoteLoading && !activeSpotlightQuote)
                      ? 'Fetching live Jupiter route…'
                      : activeSpotlightQuote?.status === 'no_route'
                        ? '0% · No executable exit'
                        : spotlightKeptPct !== null
                          ? `${spotlightKeptPct.toFixed(1)}% kept${
                              activeSpotlightQuote?.priceImpactPct !== null &&
                              activeSpotlightQuote?.priceImpactPct !== undefined
                                ? ` · ${
                                    activeSpotlightQuote.priceImpactPct < 0.01
                                      ? '<0.01%'
                                      : `${activeSpotlightQuote.priceImpactPct.toFixed(2)}%`
                                  } slippage`
                                : spotlightLiq !== null
                                  ? ` · ${formatFiat(spotlightLiq, currency, fiatRates, {
                                      compact: true,
                                    })} pool`
                                  : ''
                            }`
                          : spotlightQuoteError
                            ? 'Live quote unavailable right now'
                            : spotlightLiq !== null
                              ? `${formatFiat(spotlightLiq, currency, fiatRates, {
                                  compact: true,
                                })} pool depth`
                              : 'Open coin for live quote'}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#140D0A]">
                  {!spotlightReady || (spotlightQuoteLoading && !activeSpotlightQuote) ? (
                    <div className="h-full w-1/3 animate-pulse rounded-full bg-[#D49B63]/45" />
                  ) : (
                    <div
                      className={`h-full rounded-full transition-all ${spotlightBadge.barCls}`}
                      style={{
                        width: `${
                          spotlightKeptPct !== null ? Math.max(4, spotlightKeptPct) : 0
                        }%`,
                      }}
                    />
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => chooseMint(spotlightMint, { symbol: spotlightSymbol, name: spotlightName })}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F4ECE0] px-4 py-2.5 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6]"
              >
                <span>Run live exit &amp; holder check on {spotlightSymbol}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (() => {
            const previewRates = walletPreview?.fiatRates ?? fiatRates;
            const realizablePortfolio =
              walletPreview?.summary.realizablePortfolioUsd ??
              walletPreview?.summary.totalPortfolioUsd ??
              0;
            const cashableUsd =
              realizablePortfolio + (walletPreview?.summary.totalReclaimableUsd ?? 0);
            const trappedUsd = walletPreview?.summary.trappedPaperUsd ?? 0;
            const haircutUsd = walletPreview?.summary.liquidityHaircutUsd ?? 0;
            const unexitableUsd = trappedUsd + haircutUsd;
            const paperUsd = cashableUsd + unexitableUsd;
            const cashablePct =
              paperUsd > 0 ? Math.min(100, Math.max(0, (cashableUsd / paperUsd) * 100)) : 100;

            return (
              <div className="mt-4 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-[#C8B8A6]">
                      Live Mainnet Wallet · {shortAddress(SAMPLE_DEMO_WALLET, 4, 4)}
                    </div>
                    <h2 className="mt-0.5 text-xl font-bold tracking-tight text-[#FAF5EC]">
                      Paper vs. Real Cash-Out
                    </h2>
                  </div>
                  <span className="shrink-0 rounded-full border border-[#E5B869]/40 bg-[#E5B869]/12 px-2.5 py-0.5 text-[11px] font-bold text-[#E5B869]">
                    {walletPreviewLoading && !walletPreview
                      ? 'SCANNING…'
                      : walletPreview
                        ? `+${walletPreview.summary.reclaimableEmptyRentSol.toFixed(3)} SOL RENT`
                        : 'MAINNET AUDIT'}
                  </span>
                </div>

                {walletPreviewLoading && !walletPreview ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="h-[72px] animate-pulse rounded-xl border border-[#3A2B22] bg-[#160F0B]/90 p-3" />
                      <div className="h-[72px] animate-pulse rounded-xl border border-[#D49B63]/35 bg-[#160F0B]/90 p-3" />
                    </div>
                    <div className="flex items-center gap-2 rounded-xl border border-[#34261E] bg-[#160F0B]/85 px-3.5 py-2.5 text-xs text-[#C8B8A6]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D49B63]" />
                      <span>Auditing live Mainnet SPL accounts &amp; CoinGecko liquidity…</span>
                    </div>
                  </div>
                ) : walletPreviewError && !walletPreview ? (
                  <div className="space-y-3 rounded-xl border border-[#E88D7F]/30 bg-[#3B1E1A]/80 p-3.5 text-xs text-[#F5B7AD]">
                    <div>Live Mainnet RPC busy: {walletPreviewError}</div>
                    <button
                      type="button"
                      onClick={() => setWalletPreviewTick((t) => t + 1)}
                      className="rounded-lg bg-[#F4ECE0] px-3 py-1.5 text-[11px] font-semibold text-[#1C130E]"
                    >
                      Retry live scan
                    </button>
                  </div>
                ) : walletPreview ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-[#3A2B22] bg-[#160F0B]/90 p-3">
                        <div className="text-[11px] text-[#9A8775]">Paper balance</div>
                        <div className="font-num mt-1 text-xl font-bold text-[#D6C5B3]">
                          {formatFiat(paperUsd, currency, previewRates, { compact: true })}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#8EC999]/35 bg-[#160F0B]/90 p-3">
                        <div className="text-[11px] text-[#C8B8A6]">Real cashable</div>
                        <div className="font-num mt-1 text-xl font-bold text-[#8EC999]">
                          {formatFiat(cashableUsd, currency, previewRates, { compact: true })}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#C8B8A6]">
                          <strong className="font-num text-[#FAF5EC]">
                            {cashablePct.toFixed(0)}%
                          </strong>{' '}
                          cashable · {walletPreview.summary.totalAccounts} accounts
                        </span>
                        <span className="font-num font-semibold text-[#D49B63]">
                          {walletPreview.summary.emptyRentCount} empty ·{' '}
                          {walletPreview.summary.deadOrRiskyCount} dead
                        </span>
                      </div>
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#E88D7F]/30">
                        <div
                          className="h-full bg-[#8EC999] transition-all"
                          style={{ width: `${cashablePct}%` }}
                        />
                      </div>
                      {haircutUsd > 0.01 && (
                        <div className="font-num text-[11px] text-[#E5B869]">
                          Includes -{formatFiat(haircutUsd, currency, previewRates, { compact: true })}{' '}
                          est. AMM pool-depth slippage haircut
                        </div>
                      )}
                    </div>
                  </>
                ) : null}

                <button
                  type="button"
                  onClick={() =>
                    onInspectWallet
                      ? onInspectWallet(SAMPLE_DEMO_WALLET)
                      : onOpenWalletTab?.()
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F4ECE0] px-4 py-2.5 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6]"
                >
                  <span>Open full Wallet Reality Audit</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })()}
        </aside>
      </section>

      {/* SECTION B: LIVE SOLANA PULSE FEED (COINGECKO REAL-TIME DATA) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold tracking-tight text-[#FAF5EC] sm:text-lg">
                Live Solana Pulse
              </h2>
              <CoinGeckoBadge compact />
            </div>
            <p className="text-xs text-[#C8B8A6]">
              Real-time Solana pools graded by exit depth — tap any coin to test real sell slippage &amp; creator footprints.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex rounded-full border border-[#372920] bg-[#19110D] p-0.5 text-xs"
              role="group"
              aria-label="Solana pulse feed filter"
            >
              {(
                [
                  { id: 'trending', label: 'Trending' },
                  { id: 'new', label: 'New Pools' },
                ] as const
              ).map((tab) => {
                const active = pulseFeed === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPulseFeed(tab.id)}
                    className={`rounded-full px-3.5 py-1 font-semibold transition ${
                      active
                        ? 'bg-[#F4ECE0] text-[#1C130E]'
                        : 'text-[#A89582] hover:text-[#F4ECE0]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setPulseTick((t) => t + 1)}
              aria-label="Refresh live Solana pulse"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#3D2D23] bg-[#221813] text-[#C8B8A6] transition hover:border-[#D49B63] hover:text-[#F4ECE0]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${pulseLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {pulseLoading && !pulseData ? (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="surface-card h-36 animate-pulse rounded-2xl p-4"
              >
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-full bg-[#2E2119]" />
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-16 rounded bg-[#2E2119]" />
                    <div className="h-2.5 w-24 rounded bg-[#2E2119]" />
                  </div>
                </div>
                <div className="mt-6 h-5 w-24 rounded bg-[#2E2119]" />
              </div>
            ))}
          </div>
        ) : pulseError && !pulseData ? (
          <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-xs text-[#C8B8A6]">
            <span>Live Solana pulse unavailable right now ({pulseError}).</span>
            <button
              type="button"
              onClick={() => setPulseTick((t) => t + 1)}
              className="rounded-lg bg-[#F4ECE0] px-3 py-1.5 font-semibold text-[#1C130E]"
            >
              Retry
            </button>
          </div>
        ) : (
          <div
            className={`grid grid-cols-1 gap-3.5 transition-opacity sm:grid-cols-2 lg:grid-cols-4 ${
              pulseLoading ? 'opacity-70' : 'opacity-100'
            }`}
          >
            {(pulseData?.tokens ?? []).map((tok) => {
              const risk = exitRiskBadgeProps(tok.exitRiskTier);
              const imgFailed = failedImages.has(tok.mint);
              const showImg = Boolean(tok.imageUrl && !imgFailed);
              const liqFillPct =
                tok.liquidityUsd === null
                  ? 8
                  : Math.min(100, Math.max(10, Math.log10(Math.max(100, tok.liquidityUsd)) * 16));

              return (
                <button
                  key={tok.mint}
                  type="button"
                  onClick={() => chooseMint(tok.mint, { symbol: tok.symbol, name: tok.name })}
                  className="surface-card group flex flex-col justify-between rounded-2xl p-4 text-left transition hover:-translate-y-0.5 hover:border-[#D49B63]/65 hover:bg-[#271C16]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {showImg ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={tok.imageUrl!}
                            alt={tok.symbol}
                            onError={() =>
                              setFailedImages((prev) => new Set(prev).add(tok.mint))
                            }
                            className="h-9 w-9 shrink-0 rounded-full border border-[#3D2D23] bg-[#19110D] object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#3D2D23] bg-[#2B1F18] text-xs font-bold text-[#F4ECE0]">
                            {tok.symbol.replace(/^\$/, '').slice(0, 3)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[#FAF5EC] group-hover:text-[#F4ECE0]">
                            {tok.symbol}
                          </div>
                          <div className="truncate text-[11px] text-[#9A8775]">{tok.name}</div>
                        </div>
                      </div>

                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${risk.cls}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${risk.dotCls}`} />
                        {tok.exitRiskLabel}
                      </span>
                    </div>

                    <div className="mt-3.5 flex items-baseline justify-between gap-2">
                      <span className="font-num text-base font-bold text-[#FAF5EC]">
                        {tok.priceUsd !== null
                          ? formatFiat(tok.priceUsd, currency, fiatRates)
                          : '—'}
                      </span>
                      {tok.priceChange24hPct !== null && (
                        <span
                          className={`font-num text-xs font-semibold ${
                            tok.priceChange24hPct >= 0 ? 'text-[#8EC999]' : 'text-[#E88D7F]'
                          }`}
                        >
                          {tok.priceChange24hPct >= 0 ? '+' : ''}
                          {tok.priceChange24hPct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 space-y-1.5 border-t border-[#34261E] pt-2.5">
                    <div className="flex items-center justify-between text-[11px] text-[#C8B8A6]">
                      <span>
                        Liq{' '}
                        <strong className="font-num font-semibold text-[#F4ECE0]">
                          {tok.liquidityUsd !== null
                            ? formatFiat(tok.liquidityUsd, currency, fiatRates, { compact: true })
                            : 'N/A'}
                        </strong>
                      </span>
                      <span>
                        24h Vol{' '}
                        <strong className="font-num font-semibold text-[#F4ECE0]">
                          {tok.volume24hUsd !== null
                            ? formatFiat(tok.volume24hUsd, currency, fiatRates, { compact: true })
                            : 'N/A'}
                        </strong>
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[#160F0B]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${liqFillPct}%`,
                          backgroundColor:
                            tok.exitRiskTier === 'clean'
                              ? '#8EC999'
                              : tok.exitRiskTier === 'thin'
                                ? '#E5B869'
                                : '#E88D7F',
                        }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
