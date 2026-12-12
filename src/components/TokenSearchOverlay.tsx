'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Clock,
  HelpCircle,
  Loader2,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { CoinGeckoBadge } from '@/components/CoinGeckoBadge';
import { formatFiat, shortAddress } from '@/lib/format';
import { FEATURED_XRAY_TOKENS, SAMPLE_DEMO_WALLET } from '@/lib/solana-constants';
import type { FiatCurrency, TokenSearchMatch } from '@/types/oriven';

export interface RecentTokenSearch {
  mint: string;
  symbol: string;
  name: string;
}

const RECENT_STORAGE_KEY = 'oriven_recent_searches_v1';
const BASE58_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function readRecentTokenSearches(): RecentTokenSearch[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentTokenSearch =>
          Boolean(item && typeof item.mint === 'string' && typeof item.symbol === 'string')
      )
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function saveRecentTokenSearch(entry: RecentTokenSearch): RecentTokenSearch[] {
  if (typeof window === 'undefined') return [];
  const prev = readRecentTokenSearches();
  const next = [entry, ...prev.filter((item) => item.mint !== entry.mint)].slice(0, 6);
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

interface TokenSearchOverlayProps {
  mode: 'inline' | 'modal';
  open?: boolean;
  onClose?: () => void;
  selectedMint: string | null;
  onSelectMint: (mint: string) => void;
  onInspectWallet?: (address: string) => void;
  onOpenWalletTab?: () => void;
  onOpenGuide?: () => void;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
}

export function TokenSearchOverlay({
  mode,
  open = true,
  onClose,
  selectedMint,
  onSelectMint,
  onInspectWallet,
  onOpenWalletTab,
  onOpenGuide,
  currency,
  fiatRates,
}: TokenSearchOverlayProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TokenSearchMatch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [recentSearches, setRecentSearches] = useState<RecentTokenSearch[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setRecentSearches(readRecentTokenSearches());
  }, [open, selectedMint]);

  useEffect(() => {
    if (mode === 'modal' && open) {
      setValidationError(null);
      setSearchError(null);
      const timer = setTimeout(() => inputRef.current?.focus(), 40);
      return () => clearTimeout(timer);
    }
  }, [mode, open]);

  useEffect(() => {
    if (mode !== 'modal' || !open || !onClose) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose?.();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, open, onClose]);

  const trimmed = query.trim();
  const isMintInput = BASE58_MINT_RE.test(trimmed);
  const looksLikeBadAddress = trimmed.length >= 20 && !trimmed.includes(' ') && !isMintInput;

  useEffect(() => {
    setValidationError(null);
    setSearchError(null);

    if (trimmed.length < 2 || isMintInput) {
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
  }, [trimmed, isMintInput, looksLikeBadAddress]);

  const hasDuplicateSymbols = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of results) {
      const sym = item.symbol.trim().toUpperCase();
      counts.set(sym, (counts.get(sym) ?? 0) + 1);
    }
    return Array.from(counts.values()).some((c) => c > 1);
  }, [results]);

  if (mode === 'modal' && !open) return null;

  function chooseMint(mint: string, meta?: { symbol: string; name: string }) {
    if (meta) {
      setRecentSearches(saveRecentTokenSearch({ mint, symbol: meta.symbol, name: meta.name }));
    }
    setQuery('');
    setResults([]);
    setValidationError(null);
    onSelectMint(mint);
    onClose?.();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!trimmed) {
      setValidationError('Enter a Solana ticker or paste a mint address.');
      return;
    }
    if (looksLikeBadAddress) {
      setValidationError(
        'Invalid Solana address format. Solana mints use 32–44 Base58 characters (no 0, O, I, or l).'
      );
      return;
    }
    if (isMintInput) {
      chooseMint(trimmed);
      return;
    }
    if (results.length === 1) {
      chooseMint(results[0].mint, { symbol: results[0].symbol, name: results[0].name });
      return;
    }
    if (results.length > 1) {
      setValidationError(
        `Found ${results.length} tokens matching "${trimmed}". Select the exact mint below.`
      );
      return;
    }
    chooseMint(trimmed);
  }

  const content = (
    <div className="space-y-5">
      {mode === 'inline' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#362820] bg-[#19110D] px-3 py-1 text-[11px] font-medium text-[#C8B8A6]">
            <span className="h-2 w-2 rounded-full bg-[#8EC999]" />
            <span>Read-only &amp; safe · No wallet needed</span>
          </div>
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D49B63]/40 bg-[#2C1F17] px-3 py-1 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#38271D]"
            >
              <HelpCircle className="h-3.5 w-3.5 text-[#D49B63]" />
              <span>How it works (3 steps)</span>
            </button>
          )}
        </div>
      )}

      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#F4ECE0] sm:text-xl">
            {mode === 'inline'
              ? 'Check before you buy. Recover stuck SOL.'
              : 'Search any coin or wallet'}
          </h2>
          <p className="mt-1 text-xs text-[#C8B8A6] sm:text-sm">
            Type a coin name or paste any Solana address to check if you can really sell it, see who owns it, or claim back locked SOL.
          </p>
        </div>
        {mode === 'modal' && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#3D2D23] bg-[#2B1F18] text-[#C8B8A6] transition hover:text-[#F4ECE0]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Focused Search Form */}
      <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A8775]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a coin name (WIF, BONK, JUP) or paste any Solana address..."
            aria-label="Search Solana token or paste mint or wallet address"
            className="h-11 w-full rounded-xl border border-[#3D2D23] bg-[#18100C] pl-10 pr-9 text-sm text-[#F4ECE0] placeholder-[#7E6B5A] transition focus:border-[#D49B63] focus:outline-none"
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
              className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[#9A8775] hover:bg-[#2B1F18] hover:text-[#F4ECE0]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="h-11 shrink-0 rounded-xl bg-[#F4ECE0] px-5 text-sm font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6] active:scale-[0.99]"
        >
          Check
        </button>
      </form>

      {/* Beginner 1-2-3 Orientation Strip */}
      {mode === 'inline' && !trimmed && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F4ECE0]">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[11px] font-bold text-[#D49B63]">
                1
              </span>
              <span>Paste a coin or wallet</span>
            </div>
            <p className="mt-1 text-[11px] text-[#A89582]">
              No sign-in or wallet connect needed.
            </p>
          </div>
          <div className="rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F4ECE0]">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[11px] font-bold text-[#D49B63]">
                2
              </span>
              <span>Read the plain verdict</span>
            </div>
            <p className="mt-1 text-[11px] text-[#A89582]">
              See if it&apos;s really sellable &amp; who owns it.
            </p>
          </div>
          <div className="rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F4ECE0]">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[11px] font-bold text-[#D49B63]">
                3
              </span>
              <span>Act with confidence</span>
            </div>
            <p className="mt-1 text-[11px] text-[#A89582]">
              Avoid traps or claim back locked SOL.
            </p>
          </div>
        </div>
      )}

      {/* Dual-Action Banner for ANY Pasted Solana Base58 Address */}
      {isMintInput && (
        <div className="space-y-2 rounded-xl border border-[#D49B63]/40 bg-[#2C1F17] p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#F4ECE0]">Solana address detected</span>
            <span className="font-mono-code truncate text-[11px] text-[#C8B8A6]">{trimmed}</span>
          </div>
          <div
            className={`grid gap-2.5 ${
              onInspectWallet ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            <button
              type="button"
              onClick={() => chooseMint(trimmed)}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#F4ECE0]/20 bg-[#F4ECE0] px-3.5 py-2.5 text-left text-[#1C130E] transition hover:bg-[#E7DAC6]"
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
                  onClose?.();
                }}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#D49B63]/45 bg-[#1B120D] px-3.5 py-2.5 text-left text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#241913]"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#F4ECE0]">Audit as Wallet</div>
                  <div className="text-[11px] text-[#C8B8A6]">
                    Stuck SOL &amp; dead coins
                  </div>
                </div>
                <Wallet className="h-4 w-4 shrink-0 text-[#D49B63]" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Validation or API Error */}
      {(validationError || searchError) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#E88D7F]/30 bg-[#3B1E1A] px-3.5 py-2.5 text-xs text-[#F5B7AD]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{validationError || searchError}</span>
        </div>
      )}

      {/* Search Results + Duplicate Disambiguation */}
      {(isSearching ||
        results.length > 0 ||
        (trimmed.length >= 2 && !isMintInput && !looksLikeBadAddress && !searchError)) && (
        <div className="space-y-2">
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
            <div className="flex items-center gap-2 rounded-xl border border-[#372920] bg-[#19110D] px-4 py-4 text-xs text-[#C8B8A6]">
              <Loader2 className="h-4 w-4 animate-spin text-[#D49B63]" />
              <span>Querying CoinGecko Solana pools…</span>
            </div>
          ) : results.length > 0 ? (
            <div className="max-h-72 divide-y divide-[#34261E] overflow-y-auto rounded-xl border border-[#372920] bg-[#19110D]">
              {results.map((match) => (
                <button
                  key={match.mint}
                  type="button"
                  onClick={() =>
                    chooseMint(match.mint, { symbol: match.symbol, name: match.name })
                  }
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#2B1F18]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {match.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={match.imageUrl}
                        alt={match.symbol}
                        className="h-8 w-8 shrink-0 rounded-full border border-[#3D2D23] object-cover"
                      />
                    ) : (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[11px] font-bold text-[#F4ECE0]">
                        {match.symbol.replace(/^\$/, '').slice(0, 3)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-[#F4ECE0]">
                          {match.symbol}
                        </span>
                        <span className="truncate text-xs text-[#C8B8A6]">{match.name}</span>
                      </div>
                      <div className="font-mono-code mt-0.5 truncate text-[11px] text-[#9A8775]">
                        {shortAddress(match.mint, 6, 6)}
                        {match.topPoolName ? ` · ${match.topPoolName}` : ''}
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
                        ? formatFiat(match.liquidityUsd, currency, fiatRates, { compact: true })
                        : 'Unknown'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-[#372920] bg-[#19110D] px-4 py-4 text-xs text-[#C8B8A6]">
              No indexed Solana pools matched &ldquo;{trimmed}&rdquo;. Try another symbol or paste the full Solana mint address.
            </div>
          )}
        </div>
      )}

      {/* Recent Searches */}
      {recentSearches.length > 0 && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C8B8A6]">
              <Clock className="h-3.5 w-3.5" />
              Recent searches
            </span>
            <button
              type="button"
              onClick={() => {
                window.localStorage.removeItem(RECENT_STORAGE_KEY);
                setRecentSearches([]);
              }}
              className="text-[11px] font-medium text-[#9A8775] hover:text-[#F4ECE0]"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {recentSearches.map((item) => (
              <button
                key={item.mint}
                type="button"
                onClick={() => chooseMint(item.mint, { symbol: item.symbol, name: item.name })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#372920] bg-[#19110D] px-3 py-1.5 text-xs text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#2B1F18]"
              >
                <span className="font-semibold">{item.symbol}</span>
                <span className="font-mono-code text-[11px] text-[#9A8775]">
                  {shortAddress(item.mint, 4, 4)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Quick-Try Live Token Checks */}
      <div>
        <div className="mb-2 text-xs font-medium text-[#C8B8A6]">
          Step 1 — Try checking a popular coin
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
          {FEATURED_XRAY_TOKENS.map((tok) => {
            const active = selectedMint === tok.mint;
            return (
              <button
                key={tok.mint}
                type="button"
                onClick={() => chooseMint(tok.mint, { symbol: tok.symbol, name: tok.name })}
                className={`flex flex-col rounded-xl border px-3 py-2.5 text-left transition ${
                  active
                    ? 'border-[#F4ECE0]/60 bg-[#32241B]'
                    : 'border-[#372920] bg-[#19110D] hover:border-[#594639] hover:bg-[#2B1F18]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#F4ECE0]">{tok.symbol}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#9A8775]" />
                </div>
                <span className="mt-0.5 truncate text-[11px] text-[#C8B8A6]">{tok.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Dedicated Wallet Audit Shortcut Card on Home */}
      {mode === 'inline' && (onOpenWalletTab || onInspectWallet) && (
        <div className="rounded-2xl border border-[#3D2D23] bg-[#19110D] p-4 sm:p-5">
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B1F18] text-[#D49B63]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#F4ECE0]">
                  Or — Check a wallet for stuck SOL
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[#C8B8A6]">
                  See how much of a wallet is actually cashable vs. trapped in dead bags, and reclaim locked SOL rent.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              {onOpenWalletTab && (
                <button
                  type="button"
                  onClick={() => onOpenWalletTab()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#F4ECE0] px-3.5 py-2 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6]"
                >
                  <Wallet className="h-3.5 w-3.5" />
                  <span>Open My Wallet</span>
                </button>
              )}
              {onInspectWallet && (
                <button
                  type="button"
                  onClick={() => onInspectWallet(SAMPLE_DEMO_WALLET)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#3D2D23] bg-[#221813] px-3.5 py-2 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#2B1F18]"
                >
                  <span>Try Example Wallet</span>
                  <ArrowRight className="h-3.5 w-3.5 text-[#D49B63]" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {mode === 'inline' && (
        <div className="pt-1">
          <CoinGeckoBadge />
        </div>
      )}
    </div>
  );

  if (mode === 'inline') {
    return (
      <section className="surface-card rounded-2xl p-5 sm:p-7">{content}</section>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0C0806]/75 p-0 backdrop-blur-[3px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Search Solana token"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="max-h-[88vh] w-full overflow-y-auto rounded-t-2xl border border-[#3D2D23] bg-[#221813] p-5 shadow-2xl sm:max-w-xl sm:rounded-2xl sm:p-6">
        {content}
      </div>
    </div>
  );
}
