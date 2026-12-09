'use client';

import { useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { Transaction, VersionedTransaction } from '@solana/web3.js';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  ShieldAlert,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { formatFiat, formatTokenAmount, shortAddress } from '@/lib/format';
import { SWEEP_TARGET_LIST } from '@/lib/solana-constants';
import { ConnectWalletButton, getClientSolanaNetwork } from '@/components/WalletProvider';
import type {
  BuiltReclaimBatch,
  BuiltSweepResult,
  FiatCurrency,
  SweepTargetSymbol,
  WalletScanResponse,
  WalletTokenHolding,
} from '@/types/oriven';

export type ReviewMode = 'reclaim' | 'sweep';

type TxLifecycleState =
  | 'idle'
  | 'building'
  | 'awaiting_signature'
  | 'confirming'
  | 'confirmed'
  | 'rejected'
  | 'failed';

interface TxLogEntry {
  id: string;
  label: string;
  signature: string;
  network: 'devnet' | 'mainnet-beta';
}

interface ConsolidatePanelProps {
  scan: WalletScanResponse;
  selectedReclaimAccounts: Set<string>;
  selectedSweepAccounts: Set<string>;
  targetSymbol: SweepTargetSymbol;
  onTargetSymbolChange: (target: SweepTargetSymbol) => void;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
  reviewModalOpen: ReviewMode | null;
  onOpenReviewModal: (mode: ReviewMode) => void;
  onCloseReviewModal: () => void;
  onSuccessRefresh: () => void;
  onSwitchScanNetwork: (network: 'devnet' | 'mainnet-beta') => void;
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

function isWalletRejectionError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('reject') ||
    msg.includes('user declined') ||
    msg.includes('user canceled') ||
    msg.includes('user cancelled') ||
    msg.includes('4001')
  );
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
  reviewModalOpen,
  onCloseReviewModal,
  onSuccessRefresh,
  onSwitchScanNetwork,
}: ConsolidatePanelProps) {
  const { publicKey, sendTransaction, connected } = useWallet();
  const { connection } = useConnection();
  const executionNetwork = getClientSolanaNetwork();

  const [lifecycle, setLifecycle] = useState<TxLifecycleState>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [acknowledgeIrreversible, setAcknowledgeIrreversible] = useState(false);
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

  function resetModalTransientState() {
    setLifecycle('idle');
    setStatusMessage(null);
    setErrorMessage(null);
    setAcknowledgeIrreversible(false);
  }

  function handleCloseModal() {
    if (lifecycle === 'building' || lifecycle === 'awaiting_signature' || lifecycle === 'confirming') {
      return;
    }
    resetModalTransientState();
    onCloseReviewModal();
  }

  async function executeReclaim() {
    if (!publicKey || !connected) {
      setLifecycle('failed');
      setErrorMessage('Connect Phantom or Solflare first to authorize closing accounts.');
      return;
    }
    if (!isScanningOwnWallet) {
      setLifecycle('failed');
      setErrorMessage(
        'Read-only wallet audit: you can only sign transactions for your currently connected wallet.'
      );
      return;
    }
    if (isNetworkMismatch) {
      setLifecycle('failed');
      setErrorMessage(
        `Scanned network (${scan.network}) differs from execution network (${executionNetwork}). Switch scan network first.`
      );
      return;
    }
    if (reclaimItems.length === 0) {
      setLifecycle('failed');
      setErrorMessage('No eligible accounts selected.');
      return;
    }

    setLifecycle('building');
    setErrorMessage(null);
    setStatusMessage(`Building batched closure instructions (${reclaimItems.length} accounts)…`);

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
      if (batches.length === 0) {
        throw new Error('Server returned zero transaction batches.');
      }

      for (let i = 0; i < batches.length; i++) {
        const batch = batches[i];
        setLifecycle('awaiting_signature');
        setStatusMessage(
          `Waiting for wallet approval (${i + 1} of ${batches.length}, ${batch.accountCount} accounts)…`
        );

        const tx = deserializeAnyTransaction(batch.transactionBase64);
        const sig = await sendTransaction(tx, connection);

        setLifecycle('confirming');
        setStatusMessage(`Confirming batch ${i + 1} on Solana ${executionNetwork}…`);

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

      setLifecycle('confirmed');
      setStatusMessage(
        `Confirmed on Solana ${executionNetwork}: reclaimed ~${selectedReclaimSol.toFixed(4)} SOL across ${batches.length} transaction(s).`
      );
      onSuccessRefresh();
    } catch (err) {
      if (isWalletRejectionError(err)) {
        setLifecycle('rejected');
        setErrorMessage('Transaction signature rejected in wallet — no accounts or balances were changed.');
      } else {
        setLifecycle('failed');
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Transaction failed before confirmation. Check your RPC balance and retry.'
        );
      }
    }
  }

  async function executeSweep() {
    if (!publicKey || !connected) {
      setLifecycle('failed');
      setErrorMessage('Connect Phantom or Solflare first to sweep liquid dust.');
      return;
    }
    if (!isScanningOwnWallet) {
      setLifecycle('failed');
      setErrorMessage('Switch to your connected wallet before signing swap transactions.');
      return;
    }
    if (sweepItems.length === 0) {
      setLifecycle('failed');
      setErrorMessage('Select at least one liquid dust token to sweep.');
      return;
    }

    setLifecycle('building');
    setErrorMessage(null);
    setStatusMessage(`Quoting ${sweepItems.length} swap(s) into ${targetSymbol}…`);

    try {
      let completed = 0;
      for (const item of sweepItems) {
        setLifecycle('building');
        setStatusMessage(
          `Fetching route for ${item.symbol} → ${targetSymbol} (${completed + 1}/${sweepItems.length})…`
        );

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

        setLifecycle('awaiting_signature');
        setStatusMessage(`Approve ${item.symbol} → ${targetSymbol} in your wallet…`);
        const tx = deserializeAnyTransaction(data.transactionBase64);
        const sig = await sendTransaction(tx, connection);

        setLifecycle('confirming');
        setStatusMessage(`Confirming ${item.symbol} swap on Solana ${executionNetwork}…`);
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

      setLifecycle('confirmed');
      setStatusMessage(
        `Confirmed: swept ${completed} token account(s) into ${targetSymbol} on ${executionNetwork}.`
      );
      onSuccessRefresh();
    } catch (err) {
      if (isWalletRejectionError(err)) {
        setLifecycle('rejected');
        setErrorMessage('Signature rejected in wallet — your tokens remain untouched.');
      } else {
        setLifecycle('failed');
        setErrorMessage(err instanceof Error ? err.message : 'Sweep failed before confirmation.');
      }
    }
  }

  const activeItems = reviewModalOpen === 'sweep' ? sweepItems : reclaimItems;
  const isBusy =
    lifecycle === 'building' || lifecycle === 'awaiting_signature' || lifecycle === 'confirming';
  const requiresDestructiveAck =
    (reviewModalOpen === 'reclaim' && burnItemsCount > 0) || reviewModalOpen === 'sweep';

  const canConfirmSign =
    !isBusy &&
    lifecycle !== 'confirmed' &&
    isScanningOwnWallet &&
    !isNetworkMismatch &&
    activeItems.length > 0 &&
    (!requiresDestructiveAck || acknowledgeIrreversible);

  const estimatedBatches =
    reviewModalOpen === 'reclaim'
      ? Math.max(1, Math.ceil(reclaimItems.length / 10))
      : Math.max(1, sweepItems.length);
  const estimatedFeeSol = estimatedBatches * 0.000005;

  return (
    <>
      {txLogs.length > 0 && (
        <section className="surface-card rounded-2xl p-4">
          <div className="mb-2 text-xs font-semibold text-[#F4ECE0]">
            Confirmed recovery transactions
          </div>
          <div className="space-y-1.5">
            {txLogs.slice(0, 4).map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#8EC999]/25 bg-[#8EC999]/10 px-3 py-2 text-xs"
              >
                <span className="truncate font-medium text-[#D2F0D8]">{log.label}</span>
                <a
                  href={`https://solscan.io/tx/${log.signature}${
                    log.network === 'devnet' ? '?cluster=devnet' : ''
                  }`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono-code inline-flex shrink-0 items-center gap-1 font-semibold text-[#8EC999] hover:underline"
                >
                  Solscan <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ))}
          </div>
        </section>
      )}

      {reviewModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0C0806]/75 p-0 backdrop-blur-[3px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Review Solana recovery transaction"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseModal();
          }}
        >
          <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border border-[#3D2D23] bg-[#221813] p-5 shadow-2xl sm:max-w-lg sm:rounded-2xl sm:p-6">
            {/* Sheet Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[#34261E] pb-3.5">
              <div>
                <h3 className="text-base font-semibold text-[#F4ECE0]">
                  {reviewModalOpen === 'sweep'
                    ? `Review dust sweep to ${targetSymbol}`
                    : 'Review rent recovery'}
                </h3>
                <p className="mt-0.5 text-xs text-[#C8B8A6]">
                  Inspect network, exact accounts, fees, and consequences before signing.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                disabled={isBusy}
                aria-label="Close review"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[#C8B8A6] hover:text-[#F4ECE0] disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Key Facts Summary Grid */}
            <dl className="mt-4 space-y-2.5 rounded-xl border border-[#362820] bg-[#19110D] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#C8B8A6]">Execution network</dt>
                <dd className="inline-flex items-center gap-1.5 font-semibold text-[#F4ECE0]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      executionNetwork === 'mainnet-beta' ? 'bg-[#8EC999]' : 'bg-[#D49B63]'
                    }`}
                  />
                  {executionNetwork === 'mainnet-beta' ? 'Solana Mainnet' : 'Solana Devnet Preview'}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#C8B8A6]">Scanned wallet</dt>
                <dd className="font-mono-code font-medium text-[#F4ECE0]">
                  {shortAddress(scan.address, 5, 5)} (
                  {scan.network === 'mainnet-beta' ? 'Mainnet' : 'Devnet'})
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#C8B8A6]">Accounts included</dt>
                <dd className="font-num font-semibold text-[#F4ECE0]">{activeItems.length}</dd>
              </div>

              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#C8B8A6]">
                  {reviewModalOpen === 'sweep' ? 'Estimated sweep value' : 'Estimated rent release'}
                </dt>
                <dd className="font-num font-bold text-[#F4ECE0]">
                  {reviewModalOpen === 'sweep'
                    ? formatFiat(selectedSweepUsd, currency, fiatRates, { privacyMode })
                    : privacyMode
                      ? '•••'
                      : `+${selectedReclaimSol.toFixed(5)} SOL (${formatFiat(
                          selectedReclaimUsd,
                          currency,
                          fiatRates
                        )})`}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#C8B8A6]">Destination</dt>
                <dd className="font-semibold text-[#F4ECE0]">
                  {reviewModalOpen === 'sweep'
                    ? `${targetSymbol} in connected wallet`
                    : 'SOL in connected wallet'}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#C8B8A6]">Estimated network fee</dt>
                <dd className="font-num text-[#C8B8A6]">
                  ~{estimatedFeeSol.toFixed(6)} SOL ({estimatedBatches} tx
                  {estimatedBatches > 1 ? 's' : ''})
                </dd>
              </div>
            </dl>

            {/* Target Output Switcher for Sweep */}
            {reviewModalOpen === 'sweep' && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-2.5">
                <span className="text-xs font-medium text-[#C8B8A6]">Sweep target asset</span>
                <div className="inline-flex rounded-lg bg-[#2B1F18] p-0.5">
                  {SWEEP_TARGET_LIST.map((target) => {
                    const active = targetSymbol === target.symbol;
                    return (
                      <button
                        key={target.symbol}
                        type="button"
                        disabled={isBusy}
                        onClick={() => onTargetSymbolChange(target.symbol)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                          active
                            ? 'bg-[#F4ECE0] text-[#1C130E]'
                            : 'text-[#C8B8A6] hover:text-[#F4ECE0]'
                        }`}
                      >
                        {target.symbol}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Exact Selected Accounts List */}
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between text-xs text-[#C8B8A6]">
                <span className="font-medium">Selected token accounts</span>
                <span className="font-num">{activeItems.length} total</span>
              </div>
              <div className="max-h-40 divide-y divide-[#34261E] overflow-y-auto rounded-xl border border-[#362820] bg-[#19110D]">
                {activeItems.map((item) => (
                  <div
                    key={item.tokenAccount}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[#F4ECE0]">{item.symbol}</span>
                        <span className="font-mono-code text-[11px] text-[#9A8775]">
                          {shortAddress(item.tokenAccount, 4, 4)}
                        </span>
                      </div>
                      <div className="font-num text-[11px] text-[#C8B8A6]">
                        {formatTokenAmount(item.uiAmount, privacyMode)} {item.symbol}
                      </div>
                    </div>
                    <div className="font-num shrink-0 text-right font-semibold text-[#F4ECE0]">
                      {reviewModalOpen === 'sweep'
                        ? formatFiat(item.valueUsd, currency, fiatRates, { privacyMode })
                        : privacyMode
                          ? '•••'
                          : `+${item.rentSol.toFixed(5)} SOL`}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Irreversible Consequences Notice */}
            <div className="mt-4 rounded-xl border border-[#E5B869]/30 bg-[#322414] px-3.5 py-3 text-xs text-[#E7DAC6]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E5B869]" />
                <div className="space-y-1">
                  <p className="font-semibold text-[#FAF5EC]">Onchain consequences</p>
                  {reviewModalOpen === 'sweep' ? (
                    <p>
                      {executionNetwork === 'mainnet-beta'
                        ? `Submitting this swap converts your selected tokens into ${targetSymbol} via Jupiter Swap v1. Swaps are irreversible once confirmed.`
                        : `Devnet Preview mode sends an onchain SPL Memo preview transaction so you can verify wallet signing safely without swapping real funds.`}
                    </p>
                  ) : burnItemsCount > 0 ? (
                    <p>
                      Closing permanently removes{' '}
                      {reclaimItems.length === 1
                        ? 'this 1 token account'
                        : `these ${reclaimItems.length} token accounts`}{' '}
                      and{' '}
                      <strong className="text-[#F5B7AD]">
                        irreversibly burns non-zero balances in {burnItemsCount} selected{' '}
                        {burnItemsCount === 1 ? 'account' : 'accounts'}
                      </strong>
                      . Burned tokens cannot be recovered.
                    </p>
                  ) : (
                    <p>
                      Closing permanently removes{' '}
                      {reclaimItems.length === 1
                        ? '1 empty (0-balance) SPL token account'
                        : `${reclaimItems.length} empty (0-balance) SPL token accounts`}{' '}
                      and releases its locked SOL rent to your wallet.
                    </p>
                  )}
                </div>
              </div>

              {requiresDestructiveAck && (
                <label className="mt-2.5 flex cursor-pointer items-start gap-2 border-t border-white/10 pt-2.5 text-xs font-medium text-[#FAF5EC]">
                  <input
                    type="checkbox"
                    checked={acknowledgeIrreversible}
                    onChange={(e) => setAcknowledgeIrreversible(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#D49B63] accent-[#F4ECE0]"
                  />
                  <span>
                    {reviewModalOpen === 'sweep'
                      ? `I confirm swapping ${sweepItems.length} token(s) into ${targetSymbol} on ${executionNetwork}.`
                      : `I understand burning non-zero tokens in ${burnItemsCount} account(s) is permanent and irreversible.`}
                  </span>
                </label>
              )}
            </div>

            {/* Authorization / Network Safety Guards */}
            {!connected && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#3D2D23] bg-[#2B1F18] px-3.5 py-2.5 text-xs text-[#F4ECE0]">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-[#D49B63]" />
                  <span>Read-only audit. Connect your wallet to authorize signing.</span>
                </div>
                <ConnectWalletButton />
              </div>
            )}

            {connected && !isScanningOwnWallet && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#E5B869]/35 bg-[#362815] px-3.5 py-2.5 text-xs text-[#F1CF8E]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Connected wallet ({shortAddress(publicKey?.toBase58() ?? '', 4, 4)}) does not own the audited address ({shortAddress(scan.address, 4, 4)}). Connecting is not permission to transact on external wallets.
                </span>
              </div>
            )}

            {connected && isScanningOwnWallet && isNetworkMismatch && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E88D7F]/35 bg-[#3B1E1A] px-3.5 py-2.5 text-xs text-[#F5B7AD]">
                <span>
                  Scanned accounts are on <strong>{scan.network}</strong>, while execution is{' '}
                  <strong>{executionNetwork}</strong>.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onSwitchScanNetwork(executionNetwork);
                    handleCloseModal();
                  }}
                  className="rounded-lg bg-[#F4ECE0] px-2.5 py-1 text-[11px] font-semibold text-[#1C130E]"
                >
                  Switch scan to {executionNetwork}
                </button>
              </div>
            )}

            {/* Lifecycle State Output */}
            {lifecycle !== 'idle' && (
              <div
                className={`mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  lifecycle === 'confirmed'
                    ? 'border-[#8EC999]/35 bg-[#8EC999]/10 text-[#D2F0D8]'
                    : lifecycle === 'rejected' || lifecycle === 'failed'
                      ? 'border-[#E88D7F]/35 bg-[#3B1E1A] text-[#F5B7AD]'
                      : 'border-[#3D2D23] bg-[#2B1F18] text-[#F4ECE0]'
                }`}
              >
                {lifecycle === 'confirmed' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#8EC999]" />
                ) : lifecycle === 'rejected' || lifecycle === 'failed' ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E88D7F]" />
                ) : (
                  <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#D49B63]" />
                )}
                <span>{errorMessage || statusMessage}</span>
              </div>
            )}

            {/* Footer Action Row */}
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleCloseModal}
                disabled={isBusy}
                className="rounded-xl border border-[#3D2D23] bg-[#19110D] px-4 py-2.5 text-xs font-semibold text-[#F4ECE0] transition hover:bg-[#2B1F18] disabled:opacity-40"
              >
                {lifecycle === 'confirmed' ? 'Done' : 'Cancel'}
              </button>

              {lifecycle !== 'confirmed' && (
                <button
                  type="button"
                  disabled={!canConfirmSign}
                  onClick={reviewModalOpen === 'sweep' ? executeSweep : executeReclaim}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#F4ECE0] px-5 py-2.5 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isBusy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>
                        {lifecycle === 'awaiting_signature'
                          ? 'Approve in wallet…'
                          : lifecycle === 'confirming'
                            ? 'Confirming…'
                            : 'Preparing…'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>
                        {reviewModalOpen === 'sweep'
                          ? `Approve sweep to ${targetSymbol}`
                          : 'Approve & Sign'}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
