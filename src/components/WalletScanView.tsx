'use client';

import { useEffect, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Info,
  Loader2,
  RefreshCw,
  Search,
  Share2,
  Square,
  Wallet,
} from 'lucide-react';
import { CoinGeckoBadge } from '@/components/CoinGeckoBadge';
import { ConsolidatePanel, type ReviewMode } from '@/components/ConsolidatePanel';
import { SolanaMark } from '@/components/OrivenLogo';
import { RealityCardModal } from '@/components/RealityCardModal';
import { ConnectWalletButton } from '@/components/WalletProvider';
import { formatFiat, formatTokenAmount, shortAddress } from '@/lib/format';
import { SAMPLE_DEMO_WALLET, SWEEP_TARGET_LIST } from '@/lib/solana-constants';
import type {
  FiatCurrency,
  HoldingBucket,
  SolanaNetwork,
  SweepTargetSymbol,
  WalletScanResponse,
  WalletTokenHolding,
} from '@/types/oriven';

interface WalletScanViewProps {
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
  externalAddress?: string | null;
  onInspectToken: (mint: string) => void;
  onBackToExplore: () => void;
  onOpenSettings: () => void;
}

const BUCKET_ORDER: HoldingBucket[] = [
  'empty_rent',
  'liquid_dust',
  'dead_or_risky',
  'core_holding',
];

const BUCKET_COPY: Record<
  HoldingBucket,
  { title: string; badge: string; badgeCls: string }
> = {
  empty_rent: {
    title: 'Empty accounts',
    badge: 'Eligible to close · Rent can be released',
    badgeCls: 'text-[#8EC999]',
  },
  liquid_dust: {
    title: 'Liquid dust',
    badge: 'Sweepable into SOL, USDC, or USDT',
    badgeCls: 'text-[#D49B63]',
  },
  dead_or_risky: {
    title: 'Dead / illiquid tokens',
    badge: 'Requires manual review · Closing burns balance',
    badgeCls: 'text-[#E5B869]',
  },
  core_holding: {
    title: 'Protected & core holdings',
    badge: 'Ineligible for cleanup · Protected by Oriven rules',
    badgeCls: 'text-[#9A8775]',
  },
};

export function WalletScanView({
  currency,
  fiatRates,
  privacyMode,
  externalAddress = null,
  onInspectToken,
  onBackToExplore: _onBackToExplore,
  onOpenSettings: _onOpenSettings,
}: WalletScanViewProps) {
  const { publicKey, connected } = useWallet();

  const [addressInput, setAddressInput] = useState('');
  const [activeAddress, setActiveAddress] = useState<string>('');
  const [scanNetwork, setScanNetwork] = useState<SolanaNetwork>('mainnet-beta');
  const [targetSymbol, setTargetSymbol] = useState<SweepTargetSymbol>('SOL');

  const [scan, setScan] = useState<WalletScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleWarning, setStaleWarning] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // User-driven selection — NEVER default to pre-selecting destructive burn actions
  const [selectedReclaim, setSelectedReclaim] = useState<Set<string>>(new Set());
  const [selectedSweep, setSelectedSweep] = useState<Set<string>>(new Set());
  const [expandedBuckets, setExpandedBuckets] = useState<Record<HoldingBucket, boolean>>({
    empty_rent: false,
    liquid_dust: false,
    dead_or_risky: false,
    core_holding: false,
  });
  const [bucketShowLimit, setBucketShowLimit] = useState<Record<HoldingBucket, number>>({
    empty_rent: 6,
    liquid_dust: 6,
    dead_or_risky: 6,
    core_holding: 6,
  });

  const [reviewModal, setReviewModal] = useState<ReviewMode | null>(null);
  const [realityCardOpen, setRealityCardOpen] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [showRentInfo, setShowRentInfo] = useState(false);

  useEffect(() => {
    if (externalAddress && externalAddress.trim()) {
      const clean = externalAddress.trim();
      setAddressInput(clean);
      setScanNetwork('mainnet-beta');
      setActiveAddress(clean);
      return;
    }
    if (connected && publicKey && !activeAddress) {
      const addr = publicKey.toBase58();
      setAddressInput(addr);
      setActiveAddress(addr);
    }
  }, [externalAddress, connected, publicKey, activeAddress]);

  useEffect(() => {
    if (!activeAddress) return;
    const addrToScan = activeAddress;
    let cancelled = false;
    const controller = new AbortController();

    async function runScan() {
      setLoading(true);
      setError(null);
      setStaleWarning(null);
      try {
        const refreshParam = refreshTick > 0 ? '&refresh=1' : '';
        const res = await fetch(
          `/api/wallet/scan?address=${encodeURIComponent(
            addrToScan
          )}&network=${scanNetwork}${refreshParam}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Wallet audit failed (HTTP ${res.status})`);
        }
        if (!cancelled) {
          const parsed = data as WalletScanResponse;
          setScan(parsed);
          setSelectedReclaim(new Set());
          setSelectedSweep(new Set());
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        const msg = err instanceof Error ? err.message : 'Unable to audit Solana wallet.';
        setScan((prev) => {
          if (prev && prev.address === addrToScan && prev.network === scanNetwork) {
            setStaleWarning(msg);
            return prev;
          }
          setError(msg);
          return null;
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    runScan();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeAddress, scanNetwork, refreshTick]);

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = addressInput.trim();
    if (!trimmed) return;
    setActiveAddress(trimmed);
  }

  function handleLoadSampleAudit() {
    setAddressInput(SAMPLE_DEMO_WALLET);
    setScanNetwork('mainnet-beta');
    setActiveAddress(SAMPLE_DEMO_WALLET);
  }

  function handleScanOwnWallet() {
    if (!publicKey) return;
    const addr = publicKey.toBase58();
    setAddressInput(addr);
    setActiveAddress(addr);
  }

  function handleCopyAddress(addr: string) {
    navigator.clipboard?.writeText(addr).catch(() => {});
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1600);
  }

  function toggleReclaim(tokenAccount: string) {
    setSelectedReclaim((prev) => {
      const next = new Set(prev);
      if (next.has(tokenAccount)) next.delete(tokenAccount);
      else next.add(tokenAccount);
      return next;
    });
  }

  function toggleSweep(tokenAccount: string) {
    setSelectedSweep((prev) => {
      const next = new Set(prev);
      if (next.has(tokenAccount)) next.delete(tokenAccount);
      else next.add(tokenAccount);
      return next;
    });
  }

  function selectAllBucket(bucket: HoldingBucket, select: boolean) {
    if (!scan) return;
    const items = scan.holdings.filter((h) => h.bucket === bucket);
    if (bucket === 'empty_rent' || bucket === 'dead_or_risky') {
      setSelectedReclaim((prev) => {
        const next = new Set(prev);
        for (const item of items) {
          if (!item.canCloseForRent) continue;
          if (select) next.add(item.tokenAccount);
          else next.delete(item.tokenAccount);
        }
        return next;
      });
    } else if (bucket === 'liquid_dust') {
      setSelectedSweep((prev) => {
        const next = new Set(prev);
        for (const item of items) {
          if (!item.canSweep) continue;
          if (select) next.add(item.tokenAccount);
          else next.delete(item.tokenAccount);
        }
        return next;
      });
    }
  }

  function handlePrimaryRecoveryAction() {
    if (!scan) return;
    if (selectedReclaim.size > 0) {
      setReviewModal('reclaim');
      return;
    }
    if (selectedSweep.size > 0) {
      setReviewModal('sweep');
      return;
    }
    const safeEmpty = scan.holdings.filter(
      (h) => h.bucket === 'empty_rent' && h.canCloseForRent
    );
    if (safeEmpty.length > 0) {
      setSelectedReclaim(new Set(safeEmpty.map((h) => h.tokenAccount)));
      setReviewModal('reclaim');
      return;
    }
    const liquidDust = scan.holdings.filter(
      (h) => h.bucket === 'liquid_dust' && h.canSweep
    );
    if (liquidDust.length > 0) {
      setSelectedSweep(new Set(liquidDust.map((h) => h.tokenAccount)));
      setReviewModal('sweep');
    }
  }

  const activeFiatRates = scan?.fiatRates ?? fiatRates;
  const isOwnConnectedWallet =
    Boolean(connected && publicKey && scan && publicKey.toBase58() === scan.address);
  const isSampleAudit = scan?.address === SAMPLE_DEMO_WALLET;

  const selectedReclaimHoldings =
    scan?.holdings.filter((h) => h.canCloseForRent && selectedReclaim.has(h.tokenAccount)) ?? [];
  const selectedSweepHoldings =
    scan?.holdings.filter((h) => h.canSweep && selectedSweep.has(h.tokenAccount)) ?? [];

  const heroRentSol =
    selectedReclaimHoldings.length > 0
      ? selectedReclaimHoldings.reduce((sum, h) => sum + h.rentSol, 0)
      : scan?.summary.reclaimableEmptyRentSol ?? 0;

  const hasEligibleCleanup =
    (scan?.summary.emptyRentCount ?? 0) > 0 || (scan?.summary.liquidDustCount ?? 0) > 0;

  const primaryCtaLabel =
    selectedReclaimHoldings.length > 0
      ? `Review recovery (${selectedReclaimHoldings.length})`
      : selectedSweepHoldings.length > 0
        ? `Review sweep (${selectedSweepHoldings.length})`
        : (scan?.summary.emptyRentCount ?? 0) > 0
          ? 'Review recovery'
          : (scan?.summary.liquidDustCount ?? 0) > 0
            ? 'Review dust sweep'
            : 'No eligible accounts';

  return (
    <div className="space-y-5">
      {/* Explicit Page Title, Network & Ownership Context + Compact Audit Bar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-bold tracking-tight text-[#F4ECE0] sm:text-xl">
              Wallet Audit
            </h1>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#372920] bg-[#19110D] px-2.5 py-1 text-xs font-medium text-[#C8B8A6]">
              <SolanaMark className="h-3.5 w-3.5 text-[#D49B63]" />
              <span>{scanNetwork === 'mainnet-beta' ? 'Mainnet' : 'Devnet'}</span>
              <span aria-hidden="true" className="text-[#594639]">
                ·
              </span>
              <span>{isOwnConnectedWallet ? 'Connected wallet' : 'Read-only'}</span>
            </div>
          </div>

          <div
            className="inline-flex rounded-full border border-[#372920] bg-[#19110D] p-0.5 text-[11px]"
            role="group"
            aria-label="Wallet audit network"
          >
            {(['mainnet-beta', 'devnet'] as const).map((net) => {
              const active = scanNetwork === net;
              return (
                <button
                  key={net}
                  type="button"
                  onClick={() => setScanNetwork(net)}
                  className={`rounded-full px-3 py-1 font-semibold transition ${
                    active
                      ? 'bg-[#F4ECE0] text-[#1C130E]'
                      : 'text-[#A89582] hover:text-[#F4ECE0]'
                  }`}
                >
                  {net === 'mainnet-beta' ? 'Mainnet' : 'Devnet'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Address Audit Search Bar */}
        <form onSubmit={handleFormSubmit} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A8775]" />
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Paste any Solana wallet address to inspect locked rent and dust…"
              aria-label="Solana wallet address to audit"
              className="font-mono-code h-10 w-full rounded-xl border border-[#3D2D23] bg-[#18100C] pl-10 pr-4 text-xs text-[#F4ECE0] placeholder-[#7E6B5A] transition focus:border-[#D49B63] focus:outline-none sm:text-sm"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#F4ECE0] px-4 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6] disabled:opacity-50 sm:flex-initial"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Audit wallet'}
            </button>

            <button
              type="button"
              onClick={handleLoadSampleAudit}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#3D2D23] bg-[#221813] px-3 text-xs font-medium text-[#E7DAC6] transition hover:bg-[#2B1F18]"
            >
              <Info className="h-3.5 w-3.5 text-[#D49B63]" />
              <span>Sample audit</span>
            </button>

            {connected && publicKey && !isOwnConnectedWallet && (
              <button
                type="button"
                onClick={handleScanOwnWallet}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#8EC999]/35 bg-[#8EC999]/10 px-3 text-xs font-semibold text-[#8EC999] transition hover:bg-[#8EC999]/20"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>My wallet</span>
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Empty Unscanned Entry State — 3-Step Beginner Guide */}
      {!activeAddress && !loading && (
        <section className="surface-card rounded-2xl p-6 sm:p-8">
          <div className="text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2B1F18] text-[#F4ECE0]">
              <Wallet className="h-5 w-5" />
            </div>
            <h2 className="mt-3 text-base font-semibold text-[#F4ECE0] sm:text-lg">
              Check any wallet for stuck SOL &amp; dead coins
            </h2>
            <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-[#C8B8A6] sm:text-sm">
              Every Solana coin you ever held locks ~0.002 SOL in account rent. Paste any address above or connect a wallet to see what&apos;s cashable vs. trapped.
            </p>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#362820] bg-[#19110D] p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F4ECE0]">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[11px] font-bold text-[#D49B63]">
                  1
                </span>
                <span>Safe read-only scan</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#A89582]">
                Pasting an address never touches funds or asks for any signature.
              </p>
            </div>
            <div className="rounded-xl border border-[#362820] bg-[#19110D] p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F4ECE0]">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[11px] font-bold text-[#D49B63]">
                  2
                </span>
                <span>Spot stuck SOL &amp; dead bags</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#A89582]">
                Separates real cashable tokens from illiquid bags and empty rent accounts.
              </p>
            </div>
            <div className="rounded-xl border border-[#362820] bg-[#19110D] p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F4ECE0]">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[11px] font-bold text-[#D49B63]">
                  3
                </span>
                <span>Claim SOL back safely</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#A89582]">
                Connect Phantom or Solflare only if you choose to reclaim rent or sweep dust.
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <ConnectWalletButton />
            <button
              type="button"
              onClick={handleLoadSampleAudit}
              className="rounded-xl bg-[#F4ECE0] px-4 py-2.5 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6]"
            >
              Try Example Wallet
            </button>
          </div>
        </section>
      )}

      {/* Initial Loading State */}
      {loading && !scan && (
        <div className="surface-card flex items-center justify-center gap-3 rounded-2xl p-8 text-xs text-[#C8B8A6] sm:text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-[#D49B63]" />
          <span>Auditing SPL &amp; Token-2022 accounts and checking CoinGecko DEX liquidity…</span>
        </div>
      )}

      {/* Error State */}
      {error && !scan && (
        <div className="surface-card rounded-2xl p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E88D7F]/15 text-[#E88D7F]">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#F4ECE0]">Wallet audit failed</h3>
              <p className="mt-1 text-xs text-[#C8B8A6]">{error}</p>
              <button
                type="button"
                onClick={() => setRefreshTick((t) => t + 1)}
                className="mt-3 rounded-xl bg-[#F4ECE0] px-3.5 py-2 text-xs font-semibold text-[#1C130E]"
              >
                Retry
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loaded Wallet Audit */}
      {scan && (
        <div className={`space-y-5 transition-opacity ${loading ? 'opacity-75' : 'opacity-100'}`}>
          {staleWarning && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5B869]/35 bg-[#362815] px-4 py-2.5 text-xs text-[#F1CF8E]">
              <span>Rescan failed ({staleWarning}) — showing previous audit snapshot.</span>
              <button
                type="button"
                onClick={() => setRefreshTick((t) => t + 1)}
                className="font-semibold underline underline-offset-2"
              >
                Retry
              </button>
            </div>
          )}

          {/* Compact Wallet Identity Card */}
          <div className="surface-card flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B1F18] text-[#F4ECE0]">
                <Wallet className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-[#F4ECE0]">Solana wallet</span>
                  {isSampleAudit && (
                    <span className="whitespace-nowrap rounded-full bg-[#2B1F18] px-2 py-0.5 text-[10px] font-medium text-[#D6C5B3]">
                      Sample audit
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-[#C8B8A6]">
                  <span className="font-mono-code truncate">{shortAddress(scan.address, 4, 4)}</span>
                  <button
                    type="button"
                    onClick={() => handleCopyAddress(scan.address)}
                    aria-label="Copy wallet address"
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-[#2B1F18]"
                  >
                    {copiedAddr ? (
                      <Check className="h-3 w-3 text-[#8EC999]" />
                    ) : (
                      <Copy className="h-3 w-3 text-[#9A8775]" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5 sm:gap-3.5">
              <div className="font-num text-right">
                <div className="text-[11px] text-[#9A8775]">Native SOL</div>
                <div className="whitespace-nowrap text-xs font-semibold text-[#F4ECE0]">
                  {privacyMode
                    ? '•••'
                    : `${scan.solBalance.toLocaleString('en-US', {
                        maximumFractionDigits:
                          scan.solBalance >= 100
                            ? 2
                            : scan.solBalance >= 0.01 || scan.solBalance === 0
                              ? 4
                              : 5,
                      })} SOL`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRealityCardOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D49B63]/45 bg-[#2C1F17] px-2.5 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#38271D]"
              >
                <Share2 className="h-3.5 w-3.5 text-[#D49B63]" />
                <span className="hidden sm:inline">Reality Card</span>
              </button>
              <button
                type="button"
                onClick={() => setRefreshTick((t) => t + 1)}
                aria-label="Rescan wallet"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#3D2D23] bg-[#19110D] text-[#C8B8A6] transition hover:bg-[#2B1F18] hover:text-[#F4ECE0]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Focal Roasted Chocolate Rent Card + Paper vs Real Cash-Out Centerpiece */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.1fr_1.2fr]">
            {/* Left/Top: Estimated Reclaimable Rent Card with Touch of Cream CTA */}
            <section className="surface-chocolate flex flex-col justify-between rounded-2xl p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#E7DAC6]">
                    <span>
                      {selectedReclaimHoldings.length > 0
                        ? 'Selected reclaimable rent'
                        : 'Estimated reclaimable rent'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowRentInfo((v) => !v)}
                      aria-label="Explain reclaimable SOL rent"
                      className="text-[#C8B8A6] hover:text-[#FAF5EC]"
                    >
                      <Info className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="font-num mt-2 text-3xl font-bold tracking-tight text-[#FAF5EC] sm:text-4xl">
                    {privacyMode ? '•••' : `${heroRentSol.toFixed(4)} SOL`}
                  </div>

                  <p className="font-num mt-1 text-xs text-[#D6C5B3]">
                    {selectedReclaimHoldings.length > 0
                      ? `${selectedReclaimHoldings.length} selected account${selectedReclaimHoldings.length === 1 ? '' : 's'} · ${formatFiat(
                          heroRentSol * scan.solPriceUsd,
                          currency,
                          activeFiatRates,
                          { privacyMode }
                        )}`
                      : `${scan.summary.emptyRentCount} eligible empty account${
                          scan.summary.emptyRentCount === 1 ? '' : 's'
                        } · ${formatFiat(
                          scan.summary.reclaimableEmptyRentSol * scan.solPriceUsd,
                          currency,
                          activeFiatRates,
                          { privacyMode }
                        )}`}
                  </p>
                </div>

                <div
                  aria-hidden="true"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FAF5EC]/10 text-[#F4ECE0]"
                >
                  <SolanaMark className="h-5 w-5" />
                </div>
              </div>

              {showRentInfo && (
                <p className="mt-3 rounded-xl bg-[#19110D]/80 px-3 py-2 text-[11px] leading-relaxed text-[#E7DAC6]">
                  Empty SPL accounts hold ~0.00204 SOL in refundable rent. Closing them releases SOL back to your wallet without affecting other tokens. Dead/illiquid tokens are excluded here unless you explicitly opt in below.
                </p>
              )}

              <div className="mt-5">
                <button
                  type="button"
                  disabled={
                    !hasEligibleCleanup &&
                    selectedReclaimHoldings.length === 0 &&
                    selectedSweepHoldings.length === 0
                  }
                  onClick={handlePrimaryRecoveryAction}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F4ECE0] px-4 py-3 text-sm font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span>{primaryCtaLabel}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </section>

            {/* Right: Dramatic Paper Value vs. Real Cash-Out Reality Card */}
            {(() => {
              const realizablePortfolio =
                scan.summary.realizablePortfolioUsd ?? scan.summary.totalPortfolioUsd;
              const cashableUsd = realizablePortfolio + scan.summary.totalReclaimableUsd;
              const trappedUsd = scan.summary.trappedPaperUsd ?? 0;
              const haircutUsd = scan.summary.liquidityHaircutUsd ?? 0;
              const unexitableUsd = trappedUsd + haircutUsd;
              const paperUsd = cashableUsd + unexitableUsd;
              const cashablePct =
                paperUsd > 0 ? Math.min(100, Math.max(0, (cashableUsd / paperUsd) * 100)) : 100;
              const realizableDustUsd =
                scan.summary.realizableSweepableDustUsd ?? scan.summary.sweepableDustUsd;

              return (
                <section className="surface-luxury flex flex-col justify-between rounded-2xl p-5 sm:p-6">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#E7DAC6]">
                        Real cash-out vs. paper value
                      </span>
                      <div className="inline-flex rounded-lg border border-[#3D2D23] bg-[#160F0B] p-0.5">
                        {SWEEP_TARGET_LIST.map((target) => {
                          const active = targetSymbol === target.symbol;
                          return (
                            <button
                              key={target.symbol}
                              type="button"
                              onClick={() => setTargetSymbol(target.symbol)}
                              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                                active
                                  ? 'bg-[#F4ECE0] text-[#1C130E]'
                                  : 'text-[#A89582] hover:text-[#F4ECE0]'
                              }`}
                            >
                              {target.symbol}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-[#3A2B22] bg-[#160F0B]/90 p-3">
                        <div className="text-[11px] text-[#9A8775]">Paper balance</div>
                        <div className="font-num mt-0.5 text-xl font-bold text-[#D6C5B3]">
                          {formatFiat(paperUsd, currency, activeFiatRates, {
                            compact: true,
                            privacyMode,
                          })}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#8EC999]/35 bg-[#160F0B]/90 p-3">
                        <div className="text-[11px] text-[#C8B8A6]">Real cashable</div>
                        <div className="font-num mt-0.5 text-xl font-bold text-[#8EC999]">
                          {formatFiat(cashableUsd, currency, activeFiatRates, {
                            compact: true,
                            privacyMode,
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#C8B8A6]">
                          <strong className="font-num text-[#FAF5EC]">{cashablePct.toFixed(0)}%</strong>{' '}
                          actually cashable
                        </span>
                        <span className="font-num text-[#E88D7F]">
                          {haircutUsd > 0.01 && trappedUsd > 0.01
                            ? `${formatFiat(unexitableUsd, currency, activeFiatRates, {
                                compact: true,
                                privacyMode,
                              })} trapped + slippage`
                            : haircutUsd > 0.01
                              ? `-${formatFiat(haircutUsd, currency, activeFiatRates, {
                                  compact: true,
                                  privacyMode,
                                })} pool slippage est.`
                              : `${formatFiat(trappedUsd, currency, activeFiatRates, {
                                  compact: true,
                                  privacyMode,
                                })} trapped`}
                        </span>
                      </div>
                      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#E88D7F]/30">
                        <div
                          className="h-full bg-[#8EC999] transition-all"
                          style={{ width: `${cashablePct}%` }}
                        />
                      </div>
                    </div>

                    {haircutUsd > 0.01 && (
                      <div className="mt-2.5 flex items-start gap-1.5 rounded-xl border border-[#E5B869]/30 bg-[#2C2014] px-3 py-2 text-[11px] leading-relaxed text-[#F1CF8E]">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E5B869]" />
                        <span>
                          Includes{' '}
                          <strong className="font-num font-semibold text-[#FAF5EC]">
                            -
                            {formatFiat(haircutUsd, currency, activeFiatRates, {
                              compact: true,
                              privacyMode,
                            })}
                          </strong>{' '}
                          est. AMM pool-depth slippage haircut on bags large vs. pool reserves.
                        </span>
                      </div>
                    )}

                    <p className="mt-2.5 text-xs text-[#C8B8A6]">
                      <strong className="font-num font-semibold text-[#F4ECE0]">
                        {formatFiat(realizableDustUsd, currency, activeFiatRates, {
                          privacyMode,
                        })}
                      </strong>{' '}
                      in {scan.summary.liquidDustCount} sweepable token
                      {scan.summary.liquidDustCount === 1 ? '' : 's'} →{' '}
                      <strong className="font-semibold text-[#F4ECE0]">{targetSymbol}</strong>
                    </p>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-3.5 text-xs">
                    <div>
                      <div className="text-[11px] text-[#9A8775]">Total accounts</div>
                      <div className="font-num font-semibold text-[#F4ECE0]">
                        {scan.summary.totalAccounts}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#9A8775]">Liquid dust</div>
                      <div className="font-num font-semibold text-[#8EC999]">
                        {scan.summary.liquidDustCount} bags
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#9A8775]">Trapped / illiquid</div>
                      <div className="font-num font-semibold text-[#E5B869]">
                        {scan.summary.deadOrRiskyCount} bags
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {selectedSweepHoldings.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setReviewModal('sweep')}
                        className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#F4ECE0]/45 bg-[#2B1F18] px-4 py-2.5 text-xs font-semibold text-[#F4ECE0] transition hover:bg-[#382920]"
                      >
                        <span>
                          Review sweep ({selectedSweepHoldings.length} → {targetSymbol})
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setRealityCardOpen(true)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#D49B63]/45 bg-[#19110D] px-3.5 py-2.5 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#221813]"
                    >
                      <Share2 className="h-3.5 w-3.5 text-[#D49B63]" />
                      <span>Share Reality Card</span>
                    </button>
                  </div>
                </section>
              );
            })()}
          </div>

          {/* Pre-signature Review Sheet & Confirmed Tx Log */}
          <ConsolidatePanel
            scan={scan}
            selectedReclaimAccounts={selectedReclaim}
            selectedSweepAccounts={selectedSweep}
            targetSymbol={targetSymbol}
            onTargetSymbolChange={setTargetSymbol}
            currency={currency}
            fiatRates={activeFiatRates}
            privacyMode={privacyMode}
            reviewModalOpen={reviewModal}
            onOpenReviewModal={setReviewModal}
            onCloseReviewModal={() => setReviewModal(null)}
            onSuccessRefresh={() => setRefreshTick((t) => t + 1)}
            onSwitchScanNetwork={setScanNetwork}
          />

          {/* Accounts Breakdown Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F4ECE0]">Accounts</h2>
              <span className="font-num text-xs text-[#C8B8A6]">
                {scan.summary.totalAccounts} total
              </span>
            </div>

            {scan.holdings.length === 0 ? (
              <div className="surface-card rounded-2xl p-6 text-center text-xs text-[#C8B8A6]">
                Zero SPL Token accounts found on {scan.network}. No locked rent to release.
              </div>
            ) : (
              <div className="space-y-3">
                {BUCKET_ORDER.map((bucket) => {
                  const items = scan.holdings.filter((h) => h.bucket === bucket);
                  if (items.length === 0) return null;
                  const meta = BUCKET_COPY[bucket];
                  const expanded = expandedBuckets[bucket];
                  const selectable =
                    bucket === 'empty_rent' ||
                    bucket === 'liquid_dust' ||
                    bucket === 'dead_or_risky';

                  const selectedInBucket =
                    bucket === 'liquid_dust'
                      ? items.filter((h) => selectedSweep.has(h.tokenAccount)).length
                      : items.filter((h) => selectedReclaim.has(h.tokenAccount)).length;

                  return (
                    <div key={bucket} className="surface-card overflow-hidden rounded-2xl">
                      {/* Group Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBuckets((prev) => ({ ...prev, [bucket]: !prev[bucket] }))
                          }
                          aria-expanded={expanded}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-[#F4ECE0]">
                                {meta.title}
                              </span>
                              <span className="font-num rounded-full bg-[#2B1F18] px-2 py-0.5 text-[11px] font-semibold text-[#F4ECE0]">
                                {items.length}
                              </span>
                              {selectedInBucket > 0 && (
                                <span className="font-num rounded-full bg-[#8EC999]/15 px-2 py-0.5 text-[10px] font-semibold text-[#8EC999]">
                                  {selectedInBucket} selected
                                </span>
                              )}
                            </div>
                            <p className={`mt-0.5 text-xs ${meta.badgeCls}`}>{meta.badge}</p>
                          </div>
                          {expanded ? (
                            <ChevronUp className="h-4 w-4 shrink-0 text-[#9A8775]" />
                          ) : (
                            <ChevronDown className="h-4 w-4 shrink-0 text-[#9A8775]" />
                          )}
                        </button>

                        {selectable && (bucket !== 'dead_or_risky' || expanded) && (
                          <div className="flex items-center gap-1.5 text-xs">
                            <button
                              type="button"
                              onClick={() => selectAllBucket(bucket, true)}
                              className="rounded-lg border border-[#3D2D23] bg-[#19110D] px-2.5 py-1 text-[11px] font-medium text-[#F4ECE0] hover:bg-[#2B1F18]"
                            >
                              Select all
                            </button>
                            {selectedInBucket > 0 && (
                              <button
                                type="button"
                                onClick={() => selectAllBucket(bucket, false)}
                                className="rounded-lg border border-[#3D2D23] bg-[#221813] px-2.5 py-1 text-[11px] text-[#C8B8A6] hover:bg-[#2B1F18]"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Account Rows */}
                      {expanded && (
                        <div className="divide-y divide-[#34261E] border-t border-[#34261E] bg-[#19110D]/75">
                          {items.slice(0, bucketShowLimit[bucket]).map((holding) => (
                            <AccountRow
                              key={holding.tokenAccount}
                              holding={holding}
                              currency={currency}
                              fiatRates={activeFiatRates}
                              privacyMode={privacyMode}
                              checked={
                                bucket === 'liquid_dust'
                                  ? selectedSweep.has(holding.tokenAccount)
                                  : selectedReclaim.has(holding.tokenAccount)
                              }
                              onToggle={
                                bucket === 'liquid_dust' && holding.canSweep
                                  ? () => toggleSweep(holding.tokenAccount)
                                  : (bucket === 'empty_rent' || bucket === 'dead_or_risky') &&
                                      holding.canCloseForRent
                                    ? () => toggleReclaim(holding.tokenAccount)
                                    : undefined
                              }
                              onInspect={() => onInspectToken(holding.mint)}
                            />
                          ))}
                          {items.length > bucketShowLimit[bucket] && (
                            <div className="bg-[#1E1510] px-4 py-2.5 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setBucketShowLimit((prev) => ({
                                    ...prev,
                                    [bucket]: Math.min(items.length, prev[bucket] + 20),
                                  }))
                                }
                                className="text-xs font-semibold text-[#F4ECE0] hover:text-[#D49B63]"
                              >
                                Show more ({items.length - bucketShowLimit[bucket]} remaining)
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <p className="flex items-start gap-2 pt-1 text-xs text-[#9A8775]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C8B8A6]" />
              <span>
                Closing eligible empty accounts can release their SOL rent. Burn &amp; sweep transactions require your explicit review and signature.
              </span>
            </p>
          </section>

          <div className="pt-1">
            <CoinGeckoBadge snapshotAt={scan.fetchedAt} />
          </div>
        </div>
      )}

      {/* Shareable Oriven Reality Card (Wallet Receipt) */}
      <RealityCardModal
        open={realityCardOpen}
        onClose={() => setRealityCardOpen(false)}
        payload={
          scan
            ? {
                kind: 'wallet',
                scan,
                targetSymbol,
              }
            : null
        }
        currency={currency}
        fiatRates={activeFiatRates}
        privacyMode={privacyMode}
      />
    </div>
  );
}

function AccountRow({
  holding,
  currency,
  fiatRates,
  privacyMode,
  checked,
  onToggle,
  onInspect,
}: {
  holding: WalletTokenHolding;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
  checked: boolean;
  onToggle?: () => void;
  onInspect: () => void;
}) {
  const [imgError, setImgError] = useState(false);
  const validImageUrl =
    holding.imageUrl && !holding.imageUrl.endsWith('/missing.png') && !imgError
      ? holding.imageUrl
      : null;

  const hasLiquidityHaircut =
    !holding.isFrozen &&
    (holding.liquidityHaircutUsd ?? 0) > 0.01 &&
    holding.realizableValueUsd !== undefined &&
    holding.realizableValueUsd !== null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs transition hover:bg-[#2B1F18]/75">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            aria-label={`Select ${holding.symbol}`}
            aria-pressed={checked}
            className="shrink-0 text-[#F4ECE0] transition hover:scale-105"
          >
            {checked ? (
              <CheckSquare className="h-4 w-4" />
            ) : (
              <Square className="h-4 w-4 text-[#756253]" />
            )}
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}

        {validImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={validImageUrl}
            alt={holding.symbol}
            onError={() => setImgError(true)}
            className="h-7 w-7 shrink-0 rounded-full border border-[#3D2D23] object-cover"
          />
        ) : (
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[10px] font-bold text-[#F4ECE0]">
            {holding.symbol.replace(/^\$/, '').slice(0, 3)}
          </div>
        )}

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[#F4ECE0]">{holding.symbol}</span>
            <span className="truncate text-[11px] text-[#C8B8A6]">{holding.name}</span>
            {holding.program === 'token-2022' && (
              <span className="whitespace-nowrap rounded bg-[#34251C] px-1.5 py-0.5 text-[9px] font-semibold text-[#E7DAC6]">
                T22
              </span>
            )}
            {holding.isFrozen && (
              <span className="whitespace-nowrap rounded bg-[#E88D7F]/15 px-1.5 py-0.5 text-[9px] font-semibold text-[#E88D7F]">
                Frozen
              </span>
            )}
            {hasLiquidityHaircut && (
              <span className="whitespace-nowrap rounded bg-[#E5B869]/15 px-1.5 py-0.5 text-[9px] font-semibold text-[#E5B869]">
                Thin exit
              </span>
            )}
          </div>
          <div className="truncate text-[11px] text-[#9A8775]">{holding.bucketReason}</div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <div className="font-num text-right">
          <div className="font-semibold text-[#F4ECE0]">
            {holding.bucket === 'empty_rent'
              ? privacyMode
                ? '•••'
                : `+${holding.rentSol.toFixed(5)} SOL`
              : holding.isFrozen
                ? formatFiat(0, currency, fiatRates, { privacyMode })
                : hasLiquidityHaircut
                  ? formatFiat(holding.realizableValueUsd!, currency, fiatRates, { privacyMode })
                  : holding.valueUsd !== null
                    ? formatFiat(holding.valueUsd, currency, fiatRates, { privacyMode })
                    : 'Illiquid'}
          </div>
          <div className="text-[11px] text-[#9A8775]">
            {holding.isFrozen && holding.valueUsd !== null && holding.valueUsd > 0 ? (
              <span className="text-[#E88D7F]">
                frozen (spot {formatFiat(holding.valueUsd, currency, fiatRates, { compact: true, privacyMode })})
              </span>
            ) : hasLiquidityHaircut && holding.valueUsd !== null ? (
              <span className="text-[#E5B869]">
                est. exit (spot {formatFiat(holding.valueUsd, currency, fiatRates, { compact: true, privacyMode })})
              </span>
            ) : (
              <>
                {formatTokenAmount(holding.uiAmount, privacyMode)} {holding.symbol}
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onInspect}
          title={`Inspect ${holding.symbol} ownership`}
          className="rounded-lg border border-[#3D2D23] bg-[#221813] px-2.5 py-1.5 text-[11px] font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#2B1F18]"
        >
          Inspect
        </button>
      </div>
    </div>
  );
}
