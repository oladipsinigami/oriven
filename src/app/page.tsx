'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Compass,
  Eye,
  EyeOff,
  HelpCircle,
  Search,
  Settings,
  Wallet,
  X,
} from 'lucide-react';
import { BeginnerGuideModal } from '@/components/BeginnerGuideModal';
import { CoinGeckoBadge } from '@/components/CoinGeckoBadge';
import { OrivenLogo } from '@/components/OrivenLogo';
import type { PriceChartRange } from '@/components/PriceAreaChart';
import { TokenSearchOverlay } from '@/components/TokenSearchOverlay';
import { TokenXRayView, type ExploreSubTab } from '@/components/TokenXRayView';
import { ConnectWalletButton, getClientSolanaNetwork } from '@/components/WalletProvider';
import { WalletScanView } from '@/components/WalletScanView';
import { formatFiat } from '@/lib/format';
import {
  FEATURED_XRAY_TOKENS,
  FIAT_CURRENCY_META,
  SAMPLE_DEMO_WALLET,
} from '@/lib/solana-constants';
import type { CoinGeckoTier, CorePricesResponse, FiatCurrency } from '@/types/oriven';

type ActiveDestination = 'explore' | 'wallet';

const DEFAULT_FIAT_RATES: Record<FiatCurrency, number> = {
  usd: 1,
  ngn: 1,
  eur: 1,
  gbp: 1,
};

export default function OrivenHomePage() {
  const [activeTab, setActiveTab] = useState<ActiveDestination>('explore');
  const [selectedMint, setSelectedMint] = useState<string | null>(null);
  const [walletInspectAddress, setWalletInspectAddress] = useState<string | null>(null);
  const [exploreSubTab, setExploreSubTab] = useState<ExploreSubTab>('overview');
  const [priceRange, setPriceRange] = useState<PriceChartRange>('30d');
  const [currency, setCurrency] = useState<FiatCurrency>('usd');
  const [privacyMode, setPrivacyMode] = useState<boolean>(false);

  const [corePrices, setCorePrices] = useState<CorePricesResponse | null>(null);
  const [currencyMenuOpen, setCurrencyMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const currencyMenuRef = useRef<HTMLDivElement>(null);
  const urlInitializedRef = useRef(false);
  const executionNetwork = getClientSolanaNetwork();

  useEffect(() => {
    if (typeof window === 'undefined' || urlInitializedRef.current) return;
    urlInitializedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const mintParam = params.get('mint');
    const viewParam = params.get('view');
    const rangeParam = params.get('range');
    const curParam = params.get('currency');

    if (tabParam === 'wallet') setActiveTab('wallet');
    if (mintParam === '') {
      setSelectedMint(null);
    } else if (mintParam) {
      setSelectedMint(mintParam);
    }
    if (viewParam === 'overview' || viewParam === 'holders' || viewParam === 'activity') {
      setExploreSubTab(viewParam);
    }
    if (rangeParam === '7d' || rangeParam === '30d') {
      setPriceRange(rangeParam);
    }
    if (curParam === 'usd' || curParam === 'ngn' || curParam === 'eur' || curParam === 'gbp') {
      setCurrency(curParam);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !urlInitializedRef.current) return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', activeTab);
    if (activeTab === 'explore' && selectedMint) {
      url.searchParams.set('mint', selectedMint);
      url.searchParams.set('view', exploreSubTab);
      url.searchParams.set('range', priceRange);
    } else {
      url.searchParams.delete('mint');
      url.searchParams.delete('view');
      url.searchParams.delete('range');
    }
    url.searchParams.set('currency', currency);
    window.history.replaceState(null, '', url.toString());
  }, [activeTab, selectedMint, exploreSubTab, priceRange, currency]);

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
        // Non-blocking fallback
      }
    }
    loadPrices();
    const interval = setInterval(loadPrices, 30_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (currencyMenuRef.current && !currencyMenuRef.current.contains(e.target as Node)) {
        setCurrencyMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        setSearchModalOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const fiatRates = corePrices?.fiatRates ?? DEFAULT_FIAT_RATES;
  const tier: CoinGeckoTier | null = corePrices?.tier ?? null;
  const solUsd = corePrices?.prices?.SOL?.usd ?? null;

  function handleInspectFromWallet(mint: string) {
    setSelectedMint(mint);
    setExploreSubTab('overview');
    setActiveTab('explore');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleInspectWalletAddress(addr: string) {
    setWalletInspectAddress(addr);
    setActiveTab('wallet');
    setSearchModalOpen(false);
    setSettingsOpen(false);
    setGuideOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleGoHome() {
    setSearchModalOpen(false);
    setSettingsOpen(false);
    setGuideOpen(false);
    setActiveTab('explore');
    setSelectedMint(null);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleOpenWalletTab() {
    setSearchModalOpen(false);
    setSettingsOpen(false);
    setGuideOpen(false);
    setActiveTab('wallet');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#160F0B] text-[#F4ECE0]">
      {/* Always-Visible Deep Chocolate Header */}
      <header className="sticky top-0 z-40 border-b border-[#34261E] bg-[#1E1510]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          {/* Left: Brand & Two Core Destinations */}
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={handleGoHome}
              aria-label="Oriven home"
              className="rounded-lg transition hover:opacity-85"
            >
              <OrivenLogo size="md" variant="dark" />
            </button>

            <nav className="hidden items-center gap-1.5 md:flex" aria-label="Primary navigation">
              <button
                type="button"
                onClick={() => {
                  if (activeTab === 'explore' && selectedMint !== null) {
                    setSelectedMint(null);
                  } else {
                    setActiveTab('explore');
                  }
                }}
                aria-current={activeTab === 'explore' ? 'page' : undefined}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                  activeTab === 'explore'
                    ? 'bg-[#F4ECE0] font-semibold text-[#1C130E]'
                    : 'text-[#C8B8A6] hover:bg-white/10 hover:text-[#F4ECE0]'
                }`}
              >
                <Compass className="h-3.5 w-3.5" />
                <span>Check Coin</span>
              </button>

              <button
                type="button"
                onClick={handleOpenWalletTab}
                aria-current={activeTab === 'wallet' ? 'page' : undefined}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                  activeTab === 'wallet'
                    ? 'bg-[#F4ECE0] font-semibold text-[#1C130E]'
                    : 'text-[#C8B8A6] hover:bg-white/10 hover:text-[#F4ECE0]'
                }`}
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>My Wallet</span>
              </button>
            </nav>
          </div>

          {/* Right: Guide, Quick Search, Currency Dropdown, Desktop Preferences */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              aria-label="How Oriven works guide"
              title="How Oriven works"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#3D2D23] bg-[#2B1F18] px-3 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#D49B63]"
            >
              <HelpCircle className="h-3.5 w-3.5 text-[#D49B63]" />
              <span className="hidden sm:inline">Guide</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              aria-label="Search token or wallet"
              className="hidden h-9 items-center gap-2 rounded-full border border-[#3D2D23] bg-[#18100C] px-3.5 text-xs text-[#C8B8A6] transition hover:border-[#594639] hover:text-[#F4ECE0] sm:inline-flex"
            >
              <Search className="h-3.5 w-3.5 text-[#D49B63]" />
              <span>Search coin or wallet…</span>
              <kbd className="rounded border border-[#3D2D23] bg-[#221813] px-1.5 py-0.5 text-[10px] font-semibold text-[#9A8775]">
                /
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              aria-label="Search token or wallet"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#3D2D23] bg-[#2B1F18] text-[#F4ECE0] transition hover:border-[#594639] sm:hidden"
            >
              <Search className="h-4 w-4 text-[#D49B63]" />
            </button>

            <div ref={currencyMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setCurrencyMenuOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={currencyMenuOpen}
                aria-label="Display currency"
                className="inline-flex h-9 items-center gap-1 rounded-full border border-[#3D2D23] bg-[#2B1F18] px-3 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#594639]"
              >
                <span>{FIAT_CURRENCY_META[currency].label}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[#C8B8A6]" />
              </button>

              {currencyMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Select display currency"
                  className="absolute right-0 top-full z-40 mt-1.5 w-36 overflow-hidden rounded-xl border border-[#3D2D23] bg-[#221813] p-1 text-[#F4ECE0] shadow-2xl"
                >
                  {(['usd', 'ngn', 'eur', 'gbp'] as const).map((code) => {
                    const active = currency === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setCurrency(code);
                          setCurrencyMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition ${
                          active
                            ? 'bg-[#2F221A] font-semibold text-[#F4ECE0]'
                            : 'text-[#C8B8A6] hover:bg-[#19110D]'
                        }`}
                      >
                        <span>
                          {FIAT_CURRENCY_META[code].label} ({FIAT_CURRENCY_META[code].symbol})
                        </span>
                        {active && <Check className="h-3.5 w-3.5 text-[#F4ECE0]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open preferences and wallet connection"
              title="Preferences & wallet"
              className="hidden h-9 w-9 items-center justify-center rounded-full border border-[#3D2D23] bg-[#2B1F18] text-[#F4ECE0] transition hover:border-[#594639] md:flex"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-5 sm:px-6 sm:pt-6 md:pb-8">
        {activeTab === 'explore' ? (
          <TokenXRayView
            selectedMint={selectedMint}
            onSelectMint={(mint) => {
              setSelectedMint(mint);
              setExploreSubTab('overview');
            }}
            onClearSelection={() => setSelectedMint(null)}
            activeSubTab={exploreSubTab}
            onSubTabChange={setExploreSubTab}
            priceRange={priceRange}
            onPriceRangeChange={setPriceRange}
            currency={currency}
            fiatRates={fiatRates}
            privacyMode={privacyMode}
            onOpenSearchModal={() => setSearchModalOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenGuide={() => setGuideOpen(true)}
            onOpenWalletAddress={handleInspectWalletAddress}
            onOpenWalletTab={handleOpenWalletTab}
          />
        ) : (
          <WalletScanView
            currency={currency}
            fiatRates={fiatRates}
            privacyMode={privacyMode}
            externalAddress={walletInspectAddress}
            onInspectToken={handleInspectFromWallet}
            onBackToExplore={handleGoHome}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </main>

      {/* Seamless Deep Chocolate Footer */}
      <footer className="border-t border-[#34261E] bg-[#140D0A] pb-20 md:pb-0">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-[#9A8775] sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-semibold text-[#F4ECE0]">Oriven</span>
            <span aria-hidden="true">·</span>
            <span>Solana Token Intelligence &amp; Wallet Recovery</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/actions.json"
              target="_blank"
              rel="noopener noreferrer"
              className="transition hover:text-[#F4ECE0]"
            >
              Solana Blinks actions.json
            </a>
            <CoinGeckoBadge compact />
          </div>
        </div>
      </footer>

      {/* Sticky Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#34261E] bg-[#1A120D]/95 backdrop-blur-md md:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid h-16 grid-cols-4">
          <button
            type="button"
            onClick={() => {
              setSearchModalOpen(false);
              setSettingsOpen(false);
              setGuideOpen(false);
              if (activeTab === 'explore' && selectedMint !== null) {
                setSelectedMint(null);
              } else {
                setActiveTab('explore');
              }
            }}
            aria-current={
              activeTab === 'explore' && !searchModalOpen && !settingsOpen ? 'page' : undefined
            }
            className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              activeTab === 'explore' && !searchModalOpen && !settingsOpen
                ? 'font-semibold text-[#F4ECE0]'
                : 'text-[#9A8775] hover:text-[#D6C5B3]'
            }`}
          >
            {activeTab === 'explore' && !searchModalOpen && !settingsOpen && (
              <span className="absolute top-0 h-[2.5px] w-8 rounded-full bg-[#D49B63]" />
            )}
            <Compass className="h-4 w-4" />
            <span>Check Coin</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setGuideOpen(false);
              setSearchModalOpen(true);
            }}
            className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              searchModalOpen ? 'font-semibold text-[#F4ECE0]' : 'text-[#9A8775] hover:text-[#D6C5B3]'
            }`}
          >
            {searchModalOpen && (
              <span className="absolute top-0 h-[2.5px] w-8 rounded-full bg-[#D49B63]" />
            )}
            <Search className="h-4 w-4" />
            <span>Search</span>
          </button>

          <button
            type="button"
            onClick={handleOpenWalletTab}
            aria-current={
              activeTab === 'wallet' && !searchModalOpen && !settingsOpen ? 'page' : undefined
            }
            className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              activeTab === 'wallet' && !searchModalOpen && !settingsOpen
                ? 'font-semibold text-[#F4ECE0]'
                : 'text-[#9A8775] hover:text-[#D6C5B3]'
            }`}
          >
            {activeTab === 'wallet' && !searchModalOpen && !settingsOpen && (
              <span className="absolute top-0 h-[2.5px] w-8 rounded-full bg-[#D49B63]" />
            )}
            <Wallet className="h-4 w-4" />
            <span>My Wallet</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSearchModalOpen(false);
              setGuideOpen(false);
              setSettingsOpen(true);
            }}
            className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
              settingsOpen ? 'font-semibold text-[#F4ECE0]' : 'text-[#9A8775] hover:text-[#D6C5B3]'
            }`}
          >
            {settingsOpen && (
              <span className="absolute top-0 h-[2.5px] w-8 rounded-full bg-[#D49B63]" />
            )}
            <Settings className="h-4 w-4" />
            <span>Settings</span>
          </button>
        </div>
      </nav>

      {/* Global Search Modal Overlay */}
      <TokenSearchOverlay
        mode="modal"
        open={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        selectedMint={selectedMint}
        onSelectMint={(mint) => {
          setActiveTab('explore');
          setSelectedMint(mint);
          setExploreSubTab('overview');
        }}
        onInspectWallet={handleInspectWalletAddress}
        onOpenWalletTab={handleOpenWalletTab}
        currency={currency}
        fiatRates={fiatRates}
      />

      {/* Interactive 3-Step Beginner Walkthrough Modal */}
      <BeginnerGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onTryToken={(mint, subTab) => {
          setGuideOpen(false);
          setActiveTab('explore');
          setSelectedMint(mint);
          setExploreSubTab(subTab ?? 'overview');
          if (typeof window !== 'undefined') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
        onTryWallet={() => {
          setGuideOpen(false);
          handleInspectWalletAddress(SAMPLE_DEMO_WALLET);
        }}
      />

      {/* Preferences, Network & Wallet Bottom Sheet / Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0C0806]/75 p-0 backdrop-blur-[3px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Preferences and wallet"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
        >
          <div className="w-full rounded-t-2xl border border-[#3D2D23] bg-[#221813] p-5 shadow-2xl sm:max-w-md sm:rounded-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-[#34261E] pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-[#F4ECE0]">
                  Preferences &amp; Wallet
                </h2>
                <p className="text-xs text-[#C8B8A6]">
                  Display settings, live network mode, and Solana wallet connection.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close preferences"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2B1F18] text-[#C8B8A6] hover:text-[#F4ECE0]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Wallet Adapter Connect */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#362820] bg-[#19110D] px-4 py-3">
                <div>
                  <div className="text-xs font-semibold text-[#F4ECE0]">Solana Wallet</div>
                  <div className="text-[11px] text-[#C8B8A6]">
                    Optional — public token research never requires connecting.
                  </div>
                </div>
                <ConnectWalletButton />
              </div>

              {/* Currency Selector */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#362820] bg-[#19110D] px-4 py-3">
                <span className="text-xs font-semibold text-[#F4ECE0]">Display currency</span>
                <div className="inline-flex rounded-lg bg-[#2B1F18] p-0.5">
                  {(['usd', 'ngn', 'eur', 'gbp'] as const).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCurrency(code)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        currency === code
                          ? 'bg-[#F4ECE0] text-[#1C130E]'
                          : 'text-[#C8B8A6] hover:text-[#F4ECE0]'
                      }`}
                    >
                      {FIAT_CURRENCY_META[code].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Privacy Mode Toggle */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#362820] bg-[#19110D] px-4 py-3">
                <div>
                  <div className="text-xs font-semibold text-[#F4ECE0]">Privacy mode</div>
                  <div className="text-[11px] text-[#C8B8A6]">
                    Mask wallet balances and fiat values on screen.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPrivacyMode((p) => !p)}
                  aria-pressed={privacyMode}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    privacyMode
                      ? 'border-[#F4ECE0] bg-[#F4ECE0] text-[#1C130E]'
                      : 'border-[#3D2D23] bg-[#2B1F18] text-[#F4ECE0] hover:bg-[#382920]'
                  }`}
                >
                  {privacyMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{privacyMode ? 'Hidden' : 'Visible'}</span>
                </button>
              </div>

              {/* Network & Live Feed Reference */}
              <div className="space-y-1.5 rounded-xl border border-[#362820] bg-[#19110D] px-4 py-3 text-xs text-[#C8B8A6]">
                <div className="flex items-center justify-between">
                  <span>Transaction network</span>
                  <strong className="font-semibold text-[#F4ECE0]">
                    {executionNetwork === 'mainnet-beta'
                      ? 'Solana Mainnet'
                      : 'Solana Devnet Preview'}
                  </strong>
                </div>
                {solUsd !== null && (
                  <div className="flex items-center justify-between">
                    <span>SOL reference price</span>
                    <strong className="font-num font-semibold text-[#F4ECE0]">
                      {formatFiat(solUsd, currency, fiatRates, { privacyMode })}
                    </strong>
                  </div>
                )}
                {tier && (
                  <div className="flex items-center justify-between">
                    <span>CoinGecko API tier</span>
                    <strong className="uppercase text-[#F4ECE0]">{tier}</strong>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
