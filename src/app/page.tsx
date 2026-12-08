'use client';

import { useEffect, useState } from 'react';
import { Eye, EyeOff, Radar, Wallet } from 'lucide-react';
import { CoinGeckoBadge } from '@/components/CoinGeckoBadge';
import { TokenXRayView } from '@/components/TokenXRayView';
import { ConnectWalletButton, getClientSolanaNetwork } from '@/components/WalletProvider';
import { WalletScanView } from '@/components/WalletScanView';
import { formatFiat } from '@/lib/format';
import { FEATURED_XRAY_TOKENS, FIAT_CURRENCY_META } from '@/lib/solana-constants';
import type { CoinGeckoTier, CorePricesResponse, FiatCurrency } from '@/types/oriven';

type ActiveTab = 'xray' | 'wallet';

const DEFAULT_FIAT_RATES: Record<FiatCurrency, number> = {
  usd: 1,
  ngn: 1,
  eur: 1,
  gbp: 1,
};

export default function OrivenHomePage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('xray');
  const [selectedMint, setSelectedMint] = useState<string>(FEATURED_XRAY_TOKENS[0].mint);
  const [currency, setCurrency] = useState<FiatCurrency>('usd');
  const [privacyMode, setPrivacyMode] = useState<boolean>(false);

  const [corePrices, setCorePrices] = useState<CorePricesResponse | null>(null);
  const executionNetwork = getClientSolanaNetwork();

  useEffect(() => {
    let cancelled = false;
    async function loadPrices() {
      try {
        const res = await fetch('/api/prices');
        if (!res.ok) return;
        const data = (await res.json()) as CorePricesResponse;
        if (!cancelled) {
          setCorePrices(data);
        }
      } catch {
        // Non-blocking: UI still functions cleanly with USD default
      }
    }
    loadPrices();
    const interval = setInterval(loadPrices, 30_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  const fiatRates = corePrices?.fiatRates ?? DEFAULT_FIAT_RATES;
  const tier: CoinGeckoTier | null = corePrices?.tier ?? null;
  const solUsd = corePrices?.prices?.SOL?.usd ?? null;

  function handleInspectFromWallet(mint: string) {
    setSelectedMint(mint);
    setActiveTab('xray');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#05070D]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#14F195]/35 bg-gradient-to-br from-[#14F195]/20 via-cyan-400/15 to-violet-500/20 shadow-lg shadow-[#14F195]/10">
              <Radar className="h-5 w-5 text-[#14F195]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-white">Oriven</span>
                {tier && (
                  <span
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      tier === 'pro'
                        ? 'border-emerald-400/40 bg-emerald-400/15 text-[#14F195]'
                        : tier === 'demo'
                          ? 'border-cyan-400/40 bg-cyan-400/15 text-cyan-200'
                          : 'border-white/15 bg-white/[0.05] text-slate-300'
                    }`}
                  >
                    CG {tier}
                  </span>
                )}
              </div>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                Solana Ownership X-Ray &amp; Wallet Consolidator
              </p>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Compact Live SOL Price */}
            {solUsd !== null && (
              <div className="glass-pill hidden items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs md:flex">
                <span className="h-1.5 w-1.5 rounded-full bg-[#14F195]" />
                <span className="text-slate-400">SOL</span>
                <span className="font-mono-num font-semibold text-white">
                  {formatFiat(solUsd, currency, fiatRates)}
                </span>
              </div>
            )}

            {/* Currency Switcher */}
            <div
              className="inline-flex items-center rounded-xl border border-white/10 bg-white/[0.04] p-0.5 text-[11px]"
              role="group"
              aria-label="Display currency"
            >
              {(['usd', 'ngn', 'eur', 'gbp'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCurrency(code)}
                  className={`rounded-lg px-2 py-1 font-medium transition ${
                    currency === code
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {FIAT_CURRENCY_META[code].label}
                </button>
              ))}
            </div>

            {/* Privacy Mode Toggle */}
            <button
              type="button"
              onClick={() => setPrivacyMode((p) => !p)}
              aria-pressed={privacyMode}
              title={privacyMode ? 'Disable Privacy Mode' : 'Enable Privacy Mode (mask values)'}
              className={`flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition ${
                privacyMode
                  ? 'border-[#14F195]/45 bg-[#14F195]/15 text-[#14F195]'
                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/25 hover:text-white'
              }`}
            >
              {privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{privacyMode ? 'Hidden' : 'Privacy'}</span>
            </button>

            <ConnectWalletButton />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:px-6 sm:py-6">
        {/* Primary Two-Mode Switcher */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex w-full rounded-2xl border border-white/12 bg-white/[0.03] p-1 sm:w-auto"
            role="tablist"
            aria-label="Oriven workspace modes"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'xray'}
              onClick={() => setActiveTab('xray')}
              className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition sm:flex-initial sm:text-sm ${
                activeTab === 'xray'
                  ? 'bg-gradient-to-r from-[#14F195] to-cyan-400 text-slate-950 shadow-lg shadow-[#14F195]/15'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Radar className="h-4 w-4" />
              Token X-Ray
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'wallet'}
              onClick={() => setActiveTab('wallet')}
              className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition sm:flex-initial sm:text-sm ${
                activeTab === 'wallet'
                  ? 'bg-gradient-to-r from-[#14F195] to-cyan-400 text-slate-950 shadow-lg shadow-[#14F195]/15'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Wallet className="h-4 w-4" />
              My Wallet &amp; Sweep
            </button>
          </div>

          <div className="hidden items-center gap-2 text-xs text-slate-400 md:flex">
            <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1">
              Tx mode:{' '}
              <strong className="text-slate-200">
                {executionNetwork === 'mainnet-beta' ? 'Solana Mainnet' : 'Solana Devnet Preview'}
              </strong>
            </span>
          </div>
        </div>

        {activeTab === 'xray' ? (
          <TokenXRayView
            selectedMint={selectedMint}
            onSelectMint={setSelectedMint}
            currency={currency}
            fiatRates={fiatRates}
            privacyMode={privacyMode}
          />
        ) : (
          <WalletScanView
            currency={currency}
            fiatRates={fiatRates}
            privacyMode={privacyMode}
            onInspectToken={handleInspectFromWallet}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-white/[0.06] bg-black/30">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-slate-400 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-slate-200">Oriven</span>
            <span>·</span>
            <span>Real-time Solana Ownership X-Ray &amp; Dust Consolidator</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/actions.json"
              target="_blank"
              rel="noopener noreferrer"
              className="transition hover:text-white"
            >
              Solana Blinks actions.json
            </a>
            <CoinGeckoBadge />
          </div>
        </div>
      </footer>
    </div>
  );
}
