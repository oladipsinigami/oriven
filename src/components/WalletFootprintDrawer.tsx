'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Wallet,
  X,
} from 'lucide-react';
import { formatFiat, formatTokenAmount, shortAddress } from '@/lib/format';
import type { FiatCurrency, WalletScanResponse, WalletTokenHolding } from '@/types/oriven';

interface WalletFootprintDrawerProps {
  address: string | null;
  roleLabel: string;
  onClose: () => void;
  onInspectToken: (mint: string) => void;
  onOpenFullAudit: (address: string) => void;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
}

export function WalletFootprintDrawer({
  address,
  roleLabel,
  onClose,
  onInspectToken,
  onOpenFullAudit,
  currency,
  fiatRates,
  privacyMode,
}: WalletFootprintDrawerProps) {
  const [scan, setScan] = useState<WalletScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!address) {
      setScan(null);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    async function loadFootprint() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/wallet/scan?address=${encodeURIComponent(address!)}&network=mainnet-beta`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Footprint scan failed (HTTP ${res.status})`);
        }
        if (!cancelled) {
          setScan(data as WalletScanResponse);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : 'Unable to load onchain wallet footprint.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadFootprint();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [address]);

  useEffect(() => {
    if (!address) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [address, onClose]);

  if (!address) return null;

  function handleCopy() {
    navigator.clipboard?.writeText(address!).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  const deadTokens: WalletTokenHolding[] =
    scan?.holdings.filter((h) => h.bucket === 'dead_or_risky').slice(0, 6) ?? [];
  const liquidTokens: WalletTokenHolding[] =
    scan?.holdings
      .filter((h) => h.bucket === 'core_holding' || h.bucket === 'liquid_dust')
      .slice(0, 6) ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0C0806]/75 p-0 backdrop-blur-[3px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Wallet footprint for ${shortAddress(address, 4, 4)}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border border-[#3D2D23] bg-[#221813] p-5 shadow-2xl sm:max-w-lg sm:rounded-2xl sm:p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#34261E] pb-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-[#34251C] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#D49B63]">
                {roleLabel}
              </span>
              <span className="text-xs text-[#9A8775]">Onchain Holdings Snapshot</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="font-mono-code truncate text-sm font-semibold text-[#F4ECE0]">
                {shortAddress(address, 6, 6)}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Copy wallet address"
                className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#2B1F18] text-[#C8B8A6] hover:text-[#F4ECE0]"
              >
                {copied ? <Check className="h-3 w-3 text-[#8EC999]" /> : <Copy className="h-3 w-3" />}
              </button>
              <a
                href={`https://solscan.io/account/${address}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open on Solscan"
                className="inline-flex h-6 w-6 items-center justify-center rounded bg-[#2B1F18] text-[#C8B8A6] hover:text-[#F4ECE0]"
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet footprint"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[#C8B8A6] hover:text-[#F4ECE0]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Loading / Error / Loaded */}
        {loading ? (
          <div className="flex items-center justify-center gap-2.5 py-12 text-xs text-[#C8B8A6]">
            <Loader2 className="h-4 w-4 animate-spin text-[#D49B63]" />
            <span>Scanning Mainnet SPL accounts &amp; CoinGecko liquidity…</span>
          </div>
        ) : error ? (
          <div className="mt-4 rounded-xl border border-[#E88D7F]/30 bg-[#3B1E1A] p-4 text-xs text-[#F5B7AD]">
            <div className="font-semibold">Unable to inspect wallet footprint</div>
            <p className="mt-1 opacity-90">{error}</p>
          </div>
        ) : scan ? (
          <div className="mt-4 space-y-4">
            {/* 4-Metric Factual Summary */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-[#362820] bg-[#19110D] p-3">
                <div className="text-[11px] text-[#9A8775]">SPL accounts</div>
                <div className="font-num mt-0.5 text-base font-bold text-[#F4ECE0]">
                  {scan.summary.totalAccounts}
                </div>
              </div>
              <div className="rounded-xl border border-[#362820] bg-[#19110D] p-3">
                <div className="text-[11px] text-[#9A8775]">Dead / illiquid</div>
                <div
                  className={`font-num mt-0.5 text-base font-bold ${
                    scan.summary.deadOrRiskyCount > 0 ? 'text-[#E5B869]' : 'text-[#8EC999]'
                  }`}
                >
                  {scan.summary.deadOrRiskyCount}
                </div>
              </div>
              <div className="rounded-xl border border-[#362820] bg-[#19110D] p-3">
                <div className="text-[11px] text-[#9A8775]">Liquid coins</div>
                <div className="font-num mt-0.5 text-base font-bold text-[#F4ECE0]">
                  {scan.summary.coreHoldingCount + scan.summary.liquidDustCount}
                </div>
              </div>
              <div className="rounded-xl border border-[#362820] bg-[#19110D] p-3">
                <div className="text-[11px] text-[#9A8775]">Native SOL</div>
                <div className="font-num mt-0.5 text-base font-bold text-[#F4ECE0]">
                  {privacyMode
                    ? '•••'
                    : scan.solBalance >= 1000
                      ? `${(scan.solBalance / 1000).toFixed(1)}K`
                      : scan.solBalance >= 100
                        ? scan.solBalance.toFixed(2)
                        : scan.solBalance >= 0.01 || scan.solBalance === 0
                          ? scan.solBalance.toFixed(4)
                          : scan.solBalance.toFixed(5)}
                </div>
              </div>
            </div>

            {/* Dead / Illiquid Bags Held by This Wallet */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-[#F4ECE0]">
                  Other dead / illiquid tokens held ({scan.summary.deadOrRiskyCount})
                </span>
                <span className="text-[11px] text-[#9A8775]">&lt;$5K DEX pool</span>
              </div>

              {deadTokens.length > 0 ? (
                <div className="divide-y divide-[#34261E] overflow-hidden rounded-xl border border-[#362820] bg-[#19110D]">
                  {deadTokens.map((tok) => (
                    <button
                      key={tok.tokenAccount}
                      type="button"
                      onClick={() => {
                        onInspectToken(tok.mint);
                        onClose();
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition hover:bg-[#2B1F18]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-[#F4ECE0]">{tok.symbol}</span>
                          <span className="truncate text-[11px] text-[#9A8775]">{tok.name}</span>
                        </div>
                        <div className="font-num text-[11px] text-[#C8B8A6]">
                          {formatTokenAmount(tok.uiAmount, privacyMode)} {tok.symbol}
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#D49B63]">
                        X-Ray <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </button>
                  ))}
                </div>
              ) : scan.summary.totalAccounts === 0 ? (
                <div className="rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-3 text-xs leading-relaxed text-[#C8B8A6]">
                  0 SPL token accounts currently held by this address. This is common for program/PDA authorities, renounced authorities, or emptied wallets — an empty balance does not guarantee clean history or rule out separate burner wallets.
                </div>
              ) : (
                <div className="rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-3 text-xs text-[#C8B8A6]">
                  No illiquid/dead SPL bags currently held in this wallet.
                </div>
              )}
            </div>

            {/* Liquid Holdings Held by This Wallet */}
            {liquidTokens.length > 0 && (
              <div>
                <div className="mb-1.5 text-xs font-semibold text-[#F4ECE0]">
                  Top liquid holdings
                </div>
                <div className="divide-y divide-[#34261E] overflow-hidden rounded-xl border border-[#362820] bg-[#19110D]">
                  {liquidTokens.map((tok) => (
                    <button
                      key={tok.tokenAccount}
                      type="button"
                      onClick={() => {
                        onInspectToken(tok.mint);
                        onClose();
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition hover:bg-[#2B1F18]"
                    >
                      <span className="font-semibold text-[#F4ECE0]">{tok.symbol}</span>
                      <span className="font-num inline-flex items-center gap-2 text-[#C8B8A6]">
                        <span>
                          {formatFiat(tok.valueUsd, currency, fiatRates, {
                            compact: true,
                            privacyMode,
                          })}
                        </span>
                        <ArrowUpRight className="h-3 w-3 text-[#9A8775]" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Factual Interpretation Disclaimer */}
            <div className="flex items-start gap-2 rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#9A8775]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D49B63]" />
              <span>
                Current Mainnet holdings snapshot only — not a full historical rug or burner-wallet trace. Program vaults, PDAs, DEX liquidity pools, or exchange hot wallets may hold zero or many tokens unrelated to token creators.
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                onOpenFullAudit(scan.address);
                onClose();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F4ECE0] px-4 py-2.5 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6]"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>Open full audit in My wallet</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
