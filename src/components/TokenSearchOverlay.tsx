'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowUpRight, Clock, Loader2, Search, X } from 'lucide-react';
import { CoinGeckoBadge } from '@/components/CoinGeckoBadge';
import { formatFiat, shortAddress } from '@/lib/format';
import { FEATURED_XRAY_TOKENS } from '@/lib/solana-constants';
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
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
}

export function TokenSearchOverlay({
  mode,
  open = true,
  onClose,
  selectedMint,
  onSelectMint,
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
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#F4ECE0] sm:text-xl">
            {mode === 'inline' ? 'Explore Solana token ownership' : 'Search Solana token'}
          </h2>
          <p className="mt-1 text-xs text-[#C8B8A6] sm:text-sm">
            Check live Jupiter exit impact, whale pool overhang, onchain creator footprints, and 30-day holder trends before you buy or hold.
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
            placeholder="Search symbol (WIF, BONK, JUP) or paste mint address..."
            aria-label="Search Solana token or paste mint address"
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
          Inspect
        </button>
      </form>

      {/* Direct Mint Action Banner */}
      {isMintInput && (
        <button
          type="button"
          onClick={() => chooseMint(trimmed)}
          className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#D49B63]/40 bg-[#2C1F17] px-4 py-3 text-left transition hover:bg-[#36271D]"
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#F4ECE0]">Inspect pasted mint address</div>
            <div className="font-mono-code mt-0.5 truncate text-xs text-[#C8B8A6]">{trimmed}</div>
          </div>
          <ArrowUpRight className="h-4 w-4 shrink-0 text-[#D49B63]" />
        </button>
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

      {/* Supported Examples */}
      <div>
        <div className="mb-2 text-xs font-medium text-[#C8B8A6]">Supported examples</div>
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
