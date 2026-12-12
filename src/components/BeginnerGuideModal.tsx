'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { FEATURED_XRAY_TOKENS } from '@/lib/solana-constants';
import type { ExploreSubTab } from '@/components/TokenXRayView';

interface BeginnerGuideModalProps {
  open: boolean;
  onClose: () => void;
  onTryToken: (mint: string, subTab?: ExploreSubTab) => void;
  onTryWallet: () => void;
}

const WIF_MINT = FEATURED_XRAY_TOKENS[0].mint;

export function BeginnerGuideModal({
  open,
  onClose,
  onTryToken,
  onTryWallet,
}: BeginnerGuideModalProps) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const steps = [
    {
      number: 1,
      shortLabel: 'Check coin',
      title: 'Step 1 — Check any coin before you buy',
      icon: ShieldCheck,
      description:
        'Paste any Solana coin name or contract address on the Home screen. Oriven tests if you can actually sell it right now ("Can you actually sell this?"), checks whether the creator can still print or freeze coins, and shows how concentrated the top wallets are.',
      tip: 'No wallet connection needed. Everything in Check Coin is 100% read-only.',
      showLegend: true,
      ctaLabel: 'Try a live coin (WIF)',
      onCta: () => onTryToken(WIF_MINT, 'overview'),
    },
    {
      number: 2,
      shortLabel: 'Who owns it',
      title: 'Step 2 — Check who owns & created it',
      icon: Users,
      description:
        'Inside any coin report, open the "Who Owns It" tab to see the biggest wallets and the onchain metadata authority. Tap "Footprint" or "Check holdings" next to any address to inspect its current SPL holdings (including illiquid/dead bags).',
      tip: 'Compare the top-10 supply share against pool liquidity so one big holder cannot trap buyers.',
      showLegend: false,
      ctaLabel: "See WIF's top holders",
      onCta: () => onTryToken(WIF_MINT, 'holders'),
    },
    {
      number: 3,
      shortLabel: 'My Wallet',
      title: 'Step 3 — Recover stuck SOL from your wallet',
      icon: Wallet,
      description:
        'Every Solana token you ever held locks ~0.002 SOL inside a hidden token account. Open "My Wallet" and paste any address (or connect Phantom / Solflare) to see how much of your balance is actually cashable vs. trapped, and claim locked SOL back.',
      tip: 'Scanning any wallet address is completely read-only — you only sign if you choose to reclaim rent.',
      showLegend: false,
      ctaLabel: 'Try Example Wallet',
      onCta: onTryWallet,
    },
  ] as const;

  const current = steps[step];
  const Icon = current.icon;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0C0806]/80 p-0 backdrop-blur-[3px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="How Oriven works"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full rounded-t-2xl border border-[#3D2D23] bg-[#221813] p-5 shadow-2xl sm:max-w-lg sm:rounded-2xl sm:p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#34261E] pb-3.5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-[#F4ECE0]">How Oriven works</h2>
              <span className="rounded-full border border-[#3D2D23] bg-[#19110D] px-2.5 py-0.5 text-[11px] font-semibold text-[#D49B63]">
                Step {step + 1} of 3
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#C8B8A6]">
              Quick 30-second guide for checking coins and reclaiming stuck SOL.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2B1F18] text-[#C8B8A6] transition hover:text-[#F4ECE0]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Interactive Step Pills */}
        <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-xl border border-[#362820] bg-[#19110D] p-1">
          {steps.map((item, idx) => {
            const active = idx === step;
            return (
              <button
                key={item.number}
                type="button"
                onClick={() => setStep(idx)}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#F4ECE0] text-[#1C130E]'
                    : 'text-[#A89582] hover:text-[#F4ECE0]'
                }`}
              >
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                    active ? 'bg-[#1C130E] text-[#F4ECE0]' : 'bg-[#2B1F18] text-[#D49B63]'
                  }`}
                >
                  {item.number}
                </span>
                <span className="truncate">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Active Step Card */}
        <div className="mt-4 space-y-4 rounded-2xl border border-[#362820] bg-[#19110D] p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2B1F18] text-[#D49B63]">
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#F4ECE0]">{current.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-[#D6C5B3]">
                {current.description}
              </p>
            </div>
          </div>

          {current.showLegend && (
            <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#34261E] bg-[#140D0A] p-3 text-xs sm:grid-cols-3">
              <div className="flex items-center gap-2 text-[#8EC999]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#8EC999]" />
                <span>Green = healthy exit</span>
              </div>
              <div className="flex items-center gap-2 text-[#E5B869]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#E5B869]" />
                <span>Amber = watch out</span>
              </div>
              <div className="flex items-center gap-2 text-[#E88D7F]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#E88D7F]" />
                <span>Red = high risk</span>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl border border-[#34261E] bg-[#221813]/70 px-3 py-2 text-[11px] text-[#C8B8A6]">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8EC999]" />
            <span>{current.tip}</span>
          </div>

          <button
            type="button"
            onClick={current.onCta}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#D49B63]/45 bg-[#2C1F17] px-4 py-2.5 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#38271D]"
          >
            <span>{current.ctaLabel}</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#D49B63]" />
          </button>
        </div>

        {/* Footer Controls */}
        <div className="mt-4 flex items-center justify-between gap-2">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#3D2D23] bg-[#2B1F18] px-3.5 py-2 text-xs font-semibold text-[#F4ECE0] transition hover:bg-[#382920]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3 py-2 text-xs font-medium text-[#9A8775] transition hover:text-[#F4ECE0]"
            >
              Close
            </button>
          )}

          {step < steps.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F4ECE0] px-4 py-2 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6]"
            >
              <span>Next</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setStep(0);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F4ECE0] px-4 py-2 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6]"
            >
              <span>Start exploring</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
