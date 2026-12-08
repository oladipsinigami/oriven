'use client';

import { useEffect, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import {
  CheckSquare,
  Coins,
  Flame,
  Loader2,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  Wallet,
} from 'lucide-react';
import { CoinGeckoBadge } from '@/components/CoinGeckoBadge';
import { ConsolidatePanel } from '@/components/ConsolidatePanel';
import { formatFiat, formatTokenAmount, shortAddress } from '@/lib/format';
import { SAMPLE_DEMO_WALLET } from '@/lib/solana-constants';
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
  onInspectToken: (mint: string) => void;
}

const BUCKET_META: Record<
  HoldingBucket,
  {
    title: string;
    subtitle: string;
    accentCls: string;
    badgeCls: string;
    Icon: typeof Trash2;
  }
> = {
  empty_rent: {
    title: 'Empty Accounts (Locked SOL Rent)',
    subtitle: 'Zero balance accounts locking ~0.00204 SOL each — 100% safe to close.',
    accentCls: 'text-emerald-300',
    badgeCls: 'border-emerald-400/30 bg-emerald-400/15 text-emerald-200',
    Icon: Trash2,
  },
  dead_or_risky: {
    title: 'Dead / Illiquid Tokens',
    subtitle: 'No real DEX liquidity (<$5K) or worth <$0.05 — burn & close for SOL rent.',
    accentCls: 'text-rose-300',
    badgeCls: 'border-rose-500/30 bg-rose-500/15 text-rose-200',
    Icon: Flame,
  },
  liquid_dust: {
    title: 'Liquid Long-Tail Dust ($0.05 – $25)',
    subtitle: 'Real DEX liquidity verified by CoinGecko — sweep into SOL, USDC, or USDT.',
    accentCls: 'text-cyan-300',
    badgeCls: 'border-cyan-400/30 bg-cyan-400/15 text-cyan-200',
    Icon: Coins,
  },
  core_holding: {
    title: 'Core Holdings ($25+ & Stables)',
    subtitle: 'Your main positions — tap X-Ray to inspect who controls supply.',
    accentCls: 'text-violet-300',
    badgeCls: 'border-violet-400/30 bg-violet-400/15 text-violet-200',
    Icon: ShieldCheck,
  },
};

export function WalletScanView({
  currency,
  fiatRates,
  privacyMode,
  onInspectToken,
}: WalletScanViewProps) {
  const { publicKey, connected } = useWallet();

  const [addressInput, setAddressInput] = useState('');
  const [activeAddress, setActiveAddress] = useState<string>('');
  const [scanNetwork, setScanNetwork] = useState<SolanaNetwork>('mainnet-beta');
  const [targetSymbol, setTargetSymbol] = useState<SweepTargetSymbol>('SOL');

  const [scan, setScan] = useState<WalletScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [selectedReclaim, setSelectedReclaim] = useState<Set<string>>(new Set());
  const [selectedSweep, setSelectedSweep] = useState<Set<string>>(new Set());

  // Automatically populate connected wallet if no wallet scanned yet
  useEffect(() => {
    if (connected && publicKey && !activeAddress) {
      const addr = publicKey.toBase58();
      setAddressInput(addr);
      setActiveAddress(addr);
    }
  }, [connected, publicKey, activeAddress]);

  // Execute wallet scan whenever activeAddress, scanNetwork, or refreshTick changes
  useEffect(() => {
    if (!activeAddress) return;
    let cancelled = false;
    const controller = new AbortController();

    async function runScan() {
      setLoading(true);
      setError(null);
      try {
        const refreshParam = refreshTick > 0 ? '&refresh=1' : '';
        const res = await fetch(
          `/api/wallet/scan?address=${encodeURIComponent(
            activeAddress
          )}&network=${scanNetwork}${refreshParam}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `Wallet scan failed (HTTP ${res.status})`);
        }
        if (!cancelled) {
          const parsed = data as WalletScanResponse;
          setScan(parsed);
          // Pre-select empty rent accounts & liquid dust for effortless 1-tap preview
          const initialReclaim = new Set<string>(
            parsed.holdings
              .filter((h) => h.bucket === 'empty_rent' && h.canCloseForRent)
              .map((h) => h.tokenAccount)
          );
          const initialSweep = new Set<string>(
            parsed.holdings
              .filter((h) => h.bucket === 'liquid_dust' && h.canSweep)
              .map((h) => h.tokenAccount)
          );
          setSelectedReclaim(initialReclaim);
          setSelectedSweep(initialSweep);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setError(err instanceof Error ? err.message : 'Unable to scan Solana wallet.');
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

  function handleScanConnectedWallet() {
    if (!publicKey) return;
    const addr = publicKey.toBase58();
    setAddressInput(addr);
    setActiveAddress(addr);
  }

  function handleLoadDemoWallet() {
    setAddressInput(SAMPLE_DEMO_WALLET);
    setScanNetwork('mainnet-beta');
    setActiveAddress(SAMPLE_DEMO_WALLET);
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

  const activeFiatRates = scan?.fiatRates ?? fiatRates;

  return (
    <div className="space-y-4">
      {/* Wallet Scanner Input Card */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white sm:text-lg">
              Solana Wallet X-Ray &amp; Dust Consolidator
            </h2>
            <p className="text-xs text-slate-400">
              Scan your connected wallet or paste any Solana address to uncover locked SOL rent, dead tokens, and sweepable dust.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Read-only Scan Network Toggle */}
            <div className="inline-flex rounded-xl border border-white/10 bg-black/40 p-0.5 text-[11px]">
              {(['mainnet-beta', 'devnet'] as const).map((net) => (
                <button
                  key={net}
                  type="button"
                  onClick={() => setScanNetwork(net)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    scanNetwork === net
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {net === 'mainnet-beta' ? 'Mainnet' : 'Devnet'}
                </button>
              ))}
            </div>
            <CoinGeckoBadge compact />
          </div>
        </div>

        <form onSubmit={handleFormSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Paste any Solana wallet address (read-only audit)..."
              aria-label="Solana wallet address to scan"
              className="w-full rounded-xl border border-white/12 bg-black/40 py-2.5 pl-10 pr-4 font-mono text-xs text-white placeholder-slate-500 outline-none transition focus:border-[#14F195]/50 focus:ring-2 focus:ring-[#14F195]/20 sm:text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={loading}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#14F195] to-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-60 sm:flex-initial"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Scan Wallet'}
            </button>
            {connected && publicKey && (
              <button
                type="button"
                onClick={handleScanConnectedWallet}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#14F195]/35 bg-[#14F195]/10 px-3 py-2.5 text-xs font-semibold text-[#14F195] transition hover:bg-[#14F195]/20"
              >
                <Wallet className="h-3.5 w-3.5" />
                My Wallet
              </button>
            )}
          </div>
        </form>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span>No wallet handy?</span>
            <button
              type="button"
              onClick={handleLoadDemoWallet}
              className="font-medium text-cyan-300 underline decoration-cyan-300/40 underline-offset-2 transition hover:text-white"
            >
              Try live Mainnet whale wallet audit
            </button>
          </div>
          {scan && (
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              className="inline-flex items-center gap-1 text-slate-300 transition hover:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Rescan
            </button>
          )}
        </div>
      </div>

      {/* Empty Initial Prompt */}
      {!activeAddress && !loading && (
        <div className="glass-panel rounded-2xl p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#14F195]/30 bg-[#14F195]/10 text-[#14F195]">
            <Wallet className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-white">
            Find Hidden SOL Rent &amp; Clean Up Long-Tail Dust
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
            Every Solana token you ever traded leaves a <span className="font-mono text-slate-200">~0.00204 SOL</span> rent account behind. Connect Phantom/Solflare or paste any Solana address to audit every holding with live CoinGecko liquidity checks.
          </p>
          <button
            type="button"
            onClick={handleLoadDemoWallet}
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-400/15 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-400/25"
          >
            Audit Sample Mainnet Wallet
          </button>
        </div>
      )}

      {/* Loading Spinner */}
      {loading && !scan && (
        <div className="glass-panel flex items-center justify-center gap-3 rounded-2xl p-8 text-sm text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin text-[#14F195]" />
          <span>Scanning SPL Token + Token-2022 accounts &amp; CoinGecko liquidity...</span>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-200">
          <div className="font-semibold">Wallet scan error</div>
          <p className="mt-1 text-xs text-rose-200/80">{error}</p>
        </div>
      )}

      {/* Loaded Wallet Results */}
      {scan && (
        <div className={`space-y-4 transition-opacity ${loading ? 'opacity-70' : 'opacity-100'}`}>
          {/* Top Summary Strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="glass-panel rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-400">Native SOL Balance</div>
              <div className="font-mono-num mt-1 text-base font-bold text-white">
                {privacyMode
                  ? '•••'
                  : `${scan.solBalance.toLocaleString('en-US', {
                      maximumFractionDigits: scan.solBalance >= 1000 ? 2 : 4,
                    })} SOL`}
              </div>
              <div className="font-mono-num text-[11px] text-slate-400">
                {formatFiat(scan.solValueUsd, currency, activeFiatRates, { privacyMode })}
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-400">Reclaimable SOL Rent</div>
              <div className="font-mono-num mt-1 text-base font-bold text-[#14F195]">
                {privacyMode ? '•••' : `${scan.summary.totalReclaimableSol.toFixed(5)} SOL`}
              </div>
              <div className="font-mono-num text-[11px] text-slate-400">
                {formatFiat(scan.summary.totalReclaimableUsd, currency, activeFiatRates, {
                  privacyMode,
                })}{' '}
                ({scan.summary.emptyRentCount + scan.summary.deadOrRiskyCount} accounts)
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-400">Sweepable Liquid Dust</div>
              <div className="font-mono-num mt-1 text-base font-bold text-cyan-300">
                {formatFiat(scan.summary.sweepableDustUsd, currency, activeFiatRates, {
                  privacyMode,
                })}
              </div>
              <div className="text-[11px] text-slate-400">
                {scan.summary.liquidDustCount} liquid token{scan.summary.liquidDustCount === 1 ? '' : 's'}
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-400">Total Token Accounts</div>
              <div className="font-mono-num mt-1 text-base font-bold text-white">
                {scan.summary.totalAccounts.toLocaleString('en-US')}
              </div>
              <div className="truncate font-mono text-[11px] text-slate-400">
                {shortAddress(scan.address, 5, 5)} · {scan.network === 'mainnet-beta' ? 'Mainnet' : 'Devnet'}
              </div>
            </div>
          </div>

          {/* 1-Tap Consolidator Panel */}
          <ConsolidatePanel
            scan={scan}
            selectedReclaimAccounts={selectedReclaim}
            selectedSweepAccounts={selectedSweep}
            targetSymbol={targetSymbol}
            onTargetSymbolChange={setTargetSymbol}
            currency={currency}
            fiatRates={activeFiatRates}
            privacyMode={privacyMode}
            onSuccessRefresh={() => setRefreshTick((t) => t + 1)}
            onSwitchScanNetwork={(net) => setScanNetwork(net)}
          />

          {/* 4 Bucketed Holding Sections */}
          {scan.holdings.length === 0 ? (
            <div className="glass-panel rounded-2xl p-6 text-center text-sm text-slate-300">
              This wallet has zero SPL Token accounts on {scan.network}. Nothing locked, nothing to clean!
            </div>
          ) : (
            <div className="space-y-4">
              {(['empty_rent', 'dead_or_risky', 'liquid_dust', 'core_holding'] as const).map(
                (bucket) => {
                  const items = scan.holdings.filter((h) => h.bucket === bucket);
                  if (items.length === 0) return null;
                  const meta = BUCKET_META[bucket];
                  const BucketIcon = meta.Icon;
                  const selectable =
                    bucket === 'empty_rent' ||
                    bucket === 'dead_or_risky' ||
                    bucket === 'liquid_dust';

                  return (
                    <section key={bucket} className="glass-panel rounded-2xl p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <BucketIcon className={`h-4 w-4 shrink-0 ${meta.accentCls}`} />
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-semibold text-white">{meta.title}</h3>
                              <span
                                className={`font-mono-num rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeCls}`}
                              >
                                {items.length}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400">{meta.subtitle}</p>
                          </div>
                        </div>

                        {selectable && (
                          <div className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => selectAllBucket(bucket, true)}
                              className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-slate-300 transition hover:bg-white/10 hover:text-white"
                            >
                              Select all
                            </button>
                            <button
                              type="button"
                              onClick={() => selectAllBucket(bucket, false)}
                              className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
                            >
                              Clear
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-black/25">
                        {items.slice(0, 40).map((holding) => (
                          <HoldingRow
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
                      </div>
                      {items.length > 40 && (
                        <p className="mt-2 text-right text-[11px] text-slate-500">
                          Showing top 40 of {items.length} accounts in this bucket.
                        </p>
                      )}
                    </section>
                  );
                }
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function HoldingRow({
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
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs hover:bg-white/[0.03]">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            aria-label={`Select ${holding.symbol}`}
            className="shrink-0 text-[#14F195] transition hover:scale-105"
          >
            {checked ? (
              <CheckSquare className="h-4 w-4" />
            ) : (
              <Square className="h-4 w-4 text-slate-500" />
            )}
          </button>
        ) : (
          <div className="h-4 w-4 shrink-0" />
        )}

        {holding.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={holding.imageUrl}
            alt={holding.symbol}
            className="h-7 w-7 shrink-0 rounded-lg border border-white/10 object-cover"
          />
        ) : (
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] text-[10px] font-bold text-slate-300">
            {holding.symbol.replace(/^\$/, '').slice(0, 3)}
          </div>
        )}

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-white">{holding.symbol}</span>
            <span className="truncate text-[11px] text-slate-400">{holding.name}</span>
            {holding.program === 'token-2022' && (
              <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-violet-200">
                T22
              </span>
            )}
          </div>
          <div className="truncate text-[11px] text-slate-500">
            {holding.bucketReason}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <div className="text-right">
          <div className="font-mono-num font-semibold text-white">
            {holding.bucket === 'empty_rent'
              ? privacyMode
                ? '•••'
                : `+${holding.rentSol.toFixed(5)} SOL`
              : holding.valueUsd !== null
                ? formatFiat(holding.valueUsd, currency, fiatRates, { privacyMode })
                : 'Illiquid'}
          </div>
          <div className="font-mono-num text-[11px] text-slate-400">
            {formatTokenAmount(holding.uiAmount, privacyMode)} {holding.symbol}
          </div>
        </div>

        <button
          type="button"
          onClick={onInspect}
          title={`Run Ownership X-Ray on ${holding.symbol}`}
          className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-[#14F195]/40 hover:bg-[#14F195]/10 hover:text-[#14F195]"
        >
          <Radar className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">X-Ray</span>
        </button>
      </div>
    </div>
  );
}
