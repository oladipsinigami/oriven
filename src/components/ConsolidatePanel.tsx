'use client';

import { useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { Transaction, VersionedTransaction } from '@solana/web3.js';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Flame,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { formatFiat } from '@/lib/format';
import { SWEEP_TARGET_LIST } from '@/lib/solana-constants';
import { getClientSolanaNetwork } from '@/components/WalletProvider';
import type {
  BuiltReclaimBatch,
  BuiltSweepResult,
  FiatCurrency,
  SweepTargetSymbol,
  WalletScanResponse,
  WalletTokenHolding,
} from '@/types/oriven';

interface ConsolidatePanelProps {
  scan: WalletScanResponse;
  selectedReclaimAccounts: Set<string>;
  selectedSweepAccounts: Set<string>;
  targetSymbol: SweepTargetSymbol;
  onTargetSymbolChange: (target: SweepTargetSymbol) => void;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
  onSuccessRefresh: () => void;
  onSwitchScanNetwork?: (network: 'devnet' | 'mainnet-beta') => void;
}

interface TxLogEntry {
  id: string;
  label: string;
  signature: string;
  network: 'devnet' | 'mainnet-beta';
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function deserializeAnyTransaction(base64: string): Transaction | VersionedTransaction {
  const bytes = base64ToBytes(base64);
  try {
    return Transaction.from(bytes);
  } catch {
    return VersionedTransaction.deserialize(bytes);
  }
}

export function ConsolidatePanel({
  scan,
  selectedReclaimAccounts,
  selectedSweepAccounts,
  targetSymbol,
  onTargetSymbolChange,
  currency,
  fiatRates,
  privacyMode,
  onSuccessRefresh,
  onSwitchScanNetwork,
}: ConsolidatePanelProps) {
  const { publicKey, sendTransaction, connected } = useWallet();
  const { connection } = useConnection();
  const executionNetwork = getClientSolanaNetwork();

  const [busyAction, setBusyAction] = useState<'reclaim' | 'sweep' | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [txLogs, setTxLogs] = useState<TxLogEntry[]>([]);

  const isScanningOwnWallet =
    connected && publicKey !== null && publicKey.toBase58() === scan.address;
  const isNetworkMismatch = scan.network !== executionNetwork;

  const reclaimItems: WalletTokenHolding[] = scan.holdings.filter(
    (h) => h.canCloseForRent && selectedReclaimAccounts.has(h.tokenAccount)
  );
  const sweepItems: WalletTokenHolding[] = scan.holdings.filter(
    (h) => h.canSweep && selectedSweepAccounts.has(h.tokenAccount)
  );

  const selectedReclaimSol = reclaimItems.reduce((sum, h) => sum + h.rentSol, 0);
  const selectedReclaimUsd = selectedReclaimSol * scan.solPriceUsd;
  const selectedSweepUsd = sweepItems.reduce((sum, h) => sum + (h.valueUsd ?? 0), 0);
  const burnItemsCount = reclaimItems.filter((h) => h.rawAmount !== '0').length;

  async function handleReclaimRent() {
    if (!publicKey || !connected) {
      setErrorText('Connect your Phantom or Solflare wallet to sign rent-reclaim transactions.');
      return;
    }
    if (!isScanningOwnWallet) {
      setErrorText('Switch Wallet Scan to your connected wallet address before signing.');
      return;
    }
    if (isNetworkMismatch) {
      setErrorText(
        `Scanned accounts are on ${scan.network}, but execution mode is ${executionNetwork}. Switch the Wallet Scan network to ${executionNetwork} first.`
      );
      return;
    }
    if (reclaimItems.length === 0) {
      setErrorText('Select at least one empty or dead token account to reclaim SOL rent.');
      return;
    }

    setBusyAction('reclaim');
    setErrorText(null);
    setStatusText(`Building batched Burn & Close transactions (${reclaimItems.length} accounts)...`);

    try {
      const res = await fetch('/api/wallet/reclaim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: publicKey.toBase58(),
          network: executionNetwork,
          items: reclaimItems.map((item) => ({
            tokenAccount: item.tokenAccount,
            mint: item.mint,
            rawAmount: item.rawAmount,
            program: item.program,
            symbol: item.symbol,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Failed to build reclaim transaction (HTTP ${res.status})`);
      }

      const batches = (data.batches ?? []) as BuiltReclaimBatch[];
      for (let i = 0; i < batches.length; i++) {
        const batch = batches[i];
        setStatusText(
          `Approve batch ${i + 1} of ${batches.length} in wallet (${batch.accountCount} accounts)...`
        );
        const tx = deserializeAnyTransaction(batch.transactionBase64);
        const sig = await sendTransaction(tx, connection);
        setStatusText(`Confirming batch ${i + 1} on Solana ${executionNetwork}...`);
        if (batch.blockhash && typeof batch.lastValidBlockHeight === 'number') {
          await connection.confirmTransaction(
            {
              signature: sig,
              blockhash: batch.blockhash,
              lastValidBlockHeight: batch.lastValidBlockHeight,
            },
            'confirmed'
          );
        } else {
          await connection.confirmTransaction(sig, 'confirmed');
        }
        setTxLogs((prev) => [
          {
            id: `${Date.now()}-${i}`,
            label: `Reclaimed ~${batch.estimatedReclaimSol.toFixed(4)} SOL (${batch.accountCount} accounts)`,
            signature: sig,
            network: executionNetwork,
          },
          ...prev,
        ]);
      }

      setStatusText(
        `Done! Reclaimed ~${selectedReclaimSol.toFixed(4)} SOL across ${batches.length} transaction(s).`
      );
      onSuccessRefresh();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Rent reclaim failed or was cancelled.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSweepDust() {
    if (!publicKey || !connected) {
      setErrorText('Connect your Phantom or Solflare wallet to sweep dust tokens.');
      return;
    }
    if (!isScanningOwnWallet) {
      setErrorText('Switch Wallet Scan to your connected wallet address before sweeping.');
      return;
    }
    if (sweepItems.length === 0) {
      setErrorText('Select at least one liquid dust token to sweep.');
      return;
    }

    setBusyAction('sweep');
    setErrorText(null);
    setStatusText(`Preparing ${sweepItems.length} sweep swap(s) into ${targetSymbol}...`);

    try {
      let completed = 0;
      for (const item of sweepItems) {
        setStatusText(`Quoting ${item.symbol} → ${targetSymbol} (${completed + 1}/${sweepItems.length})...`);
        const res = await fetch('/api/wallet/sweep', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner: publicKey.toBase58(),
            inputMint: item.mint,
            inputSymbol: item.symbol,
            rawAmount: item.rawAmount,
            targetSymbol,
            network: executionNetwork,
          }),
        });
        const data = (await res.json()) as BuiltSweepResult & { error?: string };
        if (!res.ok) {
          throw new Error(data?.error || `Failed to quote ${item.symbol} → ${targetSymbol}`);
        }

        setStatusText(`Approve ${item.symbol} → ${targetSymbol} in wallet...`);
        const tx = deserializeAnyTransaction(data.transactionBase64);
        const sig = await sendTransaction(tx, connection);
        await connection.confirmTransaction(sig, 'confirmed');
        completed += 1;

        setTxLogs((prev) => [
          {
            id: `${Date.now()}-${item.tokenAccount}`,
            label: data.message,
            signature: sig,
            network: executionNetwork,
          },
          ...prev,
        ]);
      }

      setStatusText(`Swept ${completed} token(s) into ${targetSymbol}!`);
      onSuccessRefresh();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Sweep transaction failed or was cancelled.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <section className="glass-emerald rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#14F195]" />
            <h3 className="text-sm font-semibold text-white sm:text-base">
              1-Tap Consolidator — Sweep Into {targetSymbol}
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-slate-300">
            Reclaim locked SOL rent from empty &amp; dead accounts, or sweep liquid dust directly into{' '}
            <strong className="text-white">SOL, USDC, or USDT</strong>.
          </p>
        </div>

        {/* Target Currency Switcher: SOL / USDC / USDT */}
        <div
          className="inline-flex items-center rounded-xl border border-white/15 bg-black/40 p-1"
          role="radiogroup"
          aria-label="Sweep target currency"
        >
          {SWEEP_TARGET_LIST.map((target) => {
            const active = targetSymbol === target.symbol;
            return (
              <button
                key={target.symbol}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onTargetSymbolChange(target.symbol)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#14F195] text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {target.symbol}
              </button>
            );
          })}
        </div>
      </div>

      {/* Preview Metrics + Action Buttons */}
      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* Action 1: Burn & Close for SOL Rent */}
        <div className="flex flex-col justify-between rounded-xl border border-white/12 bg-black/35 p-3.5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">
                Burn &amp; Close Rent Reclaim
              </span>
              <span className="font-mono-num rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] text-slate-200">
                {reclaimItems.length} selected
              </span>
            </div>
            <div className="font-mono-num mt-1.5 text-lg font-bold text-[#14F195]">
              {privacyMode ? '•••' : `+${selectedReclaimSol.toFixed(5)} SOL`}
            </div>
            <div className="font-mono-num text-xs text-slate-400">
              {formatFiat(selectedReclaimUsd, currency, fiatRates, { privacyMode })}
              {burnItemsCount > 0
                ? ` · burns ${burnItemsCount} dead token${burnItemsCount > 1 ? 's' : ''}`
                : ' · pure empty-account closure'}
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction !== null || reclaimItems.length === 0 || (isScanningOwnWallet && isNetworkMismatch)}
            onClick={handleReclaimRent}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#14F195] px-4 py-2.5 text-xs font-semibold text-slate-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busyAction === 'reclaim' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Flame className="h-4 w-4" />
            )}
            {reclaimItems.length > 0
              ? `Reclaim ${privacyMode ? 'SOL' : `${selectedReclaimSol.toFixed(4)} SOL`}`
              : 'Select Empty/Dead Accounts Below'}
          </button>
        </div>

        {/* Action 2: Sweep Liquid Dust into SOL / USDC / USDT */}
        <div className="flex flex-col justify-between rounded-xl border border-white/12 bg-black/35 p-3.5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">
                Sweep Liquid Dust → {targetSymbol}
              </span>
              <span className="font-mono-num rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] text-slate-200">
                {sweepItems.length} selected
              </span>
            </div>
            <div className="font-mono-num mt-1.5 text-lg font-bold text-cyan-300">
              {formatFiat(selectedSweepUsd, currency, fiatRates, { privacyMode })}
            </div>
            <div className="text-xs text-slate-400">
              {executionNetwork === 'mainnet-beta'
                ? `Live Jupiter Swap v1 directly into ${targetSymbol}`
                : `Safe Devnet wallet-signable sweep preview into ${targetSymbol}`}
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction !== null || sweepItems.length === 0}
            onClick={handleSweepDust}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-violet-400 px-4 py-2.5 text-xs font-semibold text-slate-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busyAction === 'sweep' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            {sweepItems.length > 0
              ? `Sweep ${sweepItems.length} Token${sweepItems.length > 1 ? 's' : ''} into ${targetSymbol}`
              : `Select Liquid Dust to Sweep into ${targetSymbol}`}
          </button>
        </div>
      </div>

      {/* Network mismatch notice when scanning own wallet on a different cluster than executionNetwork */}
      {isScanningOwnWallet && isNetworkMismatch && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          <span>
            Viewing <strong>{scan.network}</strong> accounts while Tx execution is set to{' '}
            <strong>{executionNetwork}</strong>. Switch scan network to close real accounts on{' '}
            {executionNetwork}.
          </span>
          {onSwitchScanNetwork && (
            <button
              type="button"
              onClick={() => onSwitchScanNetwork(executionNetwork)}
              className="rounded-lg border border-amber-300/40 bg-amber-300/15 px-2.5 py-1 text-[11px] font-semibold text-amber-100 transition hover:bg-amber-300/25"
            >
              Switch Scan to {executionNetwork === 'mainnet-beta' ? 'Mainnet' : 'Devnet'}
            </button>
          )}
        </div>
      )}

      {/* Read-only notice when inspecting another wallet or not connected */}
      {!isScanningOwnWallet && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-slate-300">
          <Wallet className="h-4 w-4 shrink-0 text-cyan-300" />
          <span>
            {connected
              ? 'You are auditing an external wallet in read-only mode. Click "Scan My Wallet" above to sign cleanup transactions.'
              : 'Read-only audit preview — connect Phantom or Solflare in the top bar to execute Burn, Close, or Sweep transactions.'}
          </span>
        </div>
      )}

      {/* Status & Error Banners */}
      {statusText && !errorText && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {busyAction ? (
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{statusText}</span>
        </div>
      )}

      {errorText && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{errorText}</span>
        </div>
      )}

      {/* Confirmed Explorer Links */}
      {txLogs.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {txLogs.slice(0, 4).map((log) => (
            <div
              key={log.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/35 px-3 py-1.5 text-xs"
            >
              <span className="truncate text-emerald-200">{log.label}</span>
              <a
                href={`https://solscan.io/tx/${log.signature}${
                  log.network === 'devnet' ? '?cluster=devnet' : ''
                }`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-[#14F195] hover:underline"
              >
                Solscan <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
