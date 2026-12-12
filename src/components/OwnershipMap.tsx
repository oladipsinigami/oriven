'use client';

import { useState } from 'react';
import { ArrowRight, ArrowUp, Check, Copy, ExternalLink } from 'lucide-react';
import { formatFiat, formatRelativeTime, shortAddress } from '@/lib/format';
import type {
  FiatCurrency,
  HolderDistributionBands,
  HolderSlice,
  TokenCreatorContext,
} from '@/types/oriven';

interface OwnershipMapProps {
  symbol: string;
  holderCount: number | null;
  holdersLastUpdated?: string | null;
  distribution: HolderDistributionBands;
  topHolders: HolderSlice[];
  creatorContext?: TokenCreatorContext | null;
  onInspectFootprint?: (address: string, roleLabel: string) => void;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
}

export function OwnershipMap({
  symbol,
  holderCount,
  holdersLastUpdated = null,
  distribution,
  topHolders,
  creatorContext = null,
  onInspectFootprint,
  currency,
  fiatRates,
  privacyMode,
}: OwnershipMapProps) {
  const [showAllHolders, setShowAllHolders] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);

  const hasBands =
    distribution.top10Pct !== null ||
    distribution.band11To20Pct !== null ||
    distribution.band21To40Pct !== null ||
    distribution.restPct !== null;

  const top10 = Math.max(0, distribution.top10Pct ?? 0);
  const b1120 = Math.max(0, distribution.band11To20Pct ?? 0);
  const b2140 = Math.max(0, distribution.band21To40Pct ?? 0);
  const rest = Math.max(0, distribution.restPct ?? 0);
  const bandSum = top10 + b1120 + b2140 + rest;
  const barScale = Math.max(100, bandSum);

  const bandItems = [
    {
      label: 'Top 10 accounts',
      value: distribution.top10Pct,
      colorHex: '#F4ECE0',
    },
    {
      label: 'Ranks 11–20',
      value: distribution.band11To20Pct,
      colorHex: '#D49B63',
    },
    {
      label: 'Ranks 21–40',
      value: distribution.band21To40Pct,
      colorHex: '#8F6B52',
    },
    {
      label: 'Other accounts',
      value: distribution.restPct,
      colorHex: '#46352A',
    },
  ];

  const visibleHolders = showAllHolders ? topHolders.slice(0, 10) : topHolders.slice(0, 3);
  const maxHolderPct = Math.max(1, ...topHolders.map((h) => h.percentage));

  function handleCopyAddress(address: string) {
    navigator.clipboard?.writeText(address).catch(() => {});
    setCopiedAddr(address);
    setTimeout(() => setCopiedAddr((prev) => (prev === address ? null : prev)), 1500);
  }

  return (
    <section className="surface-card rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold tracking-tight text-[#F4ECE0]">
            Ownership Distribution
          </h3>
          <p className="mt-0.5 text-xs text-[#C8B8A6]">
            Share of total {symbol} supply across onchain token accounts (vaults &amp; LPs included, not beneficial owners).
          </p>
        </div>
        {holdersLastUpdated && (
          <span className="font-num text-[11px] text-[#9A8775]">
            Updated {formatRelativeTime(holdersLastUpdated) || holdersLastUpdated.slice(0, 10)}
          </span>
        )}
      </div>

      {/* Primary Top-10 & Total Recorded Holders figures */}
      <div className="mt-4 grid grid-cols-2 gap-4 border-b border-[#34261E] pb-4">
        <div>
          <div className="font-num text-2xl font-bold tracking-tight text-[#F4ECE0]">
            {distribution.top10Pct !== null ? `${distribution.top10Pct.toFixed(1)}%` : 'Unavailable'}
          </div>
          <div className="text-xs text-[#C8B8A6]">Top 10 accounts</div>
        </div>
        <div>
          <div className="font-num text-2xl font-bold tracking-tight text-[#F4ECE0]">
            {holderCount !== null ? holderCount.toLocaleString('en-US') : 'Unavailable'}
          </div>
          <div className="text-xs text-[#C8B8A6]">Recorded holders</div>
        </div>
      </div>

      {/* Proportional Distribution Bar */}
      {hasBands && bandSum > 0 ? (
        <div className="mt-4">
          <div
            className="flex h-3 w-full overflow-hidden rounded-full bg-[#19110D]"
            role="img"
            aria-label={`Supply ownership breakdown for ${symbol}`}
          >
            {bandItems.map((band) => {
              const pct = Math.max(0, band.value ?? 0);
              if (pct <= 0) return null;
              return (
                <div
                  key={band.label}
                  style={{
                    width: `${(pct / barScale) * 100}%`,
                    backgroundColor: band.colorHex,
                  }}
                  title={`${band.label}: ${pct.toFixed(1)}%`}
                />
              );
            })}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            {bandItems.map((band) => (
              <div key={band.label} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-[#C8B8A6]">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/15"
                    style={{ backgroundColor: band.colorHex }}
                  />
                  <span className="truncate">{band.label}</span>
                </span>
                <span className="font-num shrink-0 font-semibold text-[#F4ECE0]">
                  {band.value !== null ? `${band.value.toFixed(1)}%` : 'N/A'}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-3 text-xs text-[#C8B8A6]">
          Distribution band percentages are unavailable from CoinGecko for this mint.
        </div>
      )}

      {/* Onchain Authority & Holdings Strip */}
      <div className="mt-4 rounded-xl border border-[#362820] bg-[#19110D] p-3.5">
        {(() => {
          const isContractAuthority =
            creatorContext?.primaryAddressKind === 'pda' ||
            creatorContext?.primaryAddressKind === 'program' ||
            creatorContext?.primaryAddressKind === 'program_account';

          const authorityHeading =
            creatorContext?.primaryRole === 'verified_creator'
              ? 'Verified Metaplex creator'
              : creatorContext?.primaryRole === 'listed_creator'
                ? 'Listed Metaplex creator'
                : 'Onchain metadata authority';

          const roleLabelForDrawer =
            isContractAuthority
              ? 'Metadata Authority (Program / PDA)'
              : creatorContext?.primaryRole === 'verified_creator'
                ? 'Verified Creator'
                : creatorContext?.primaryRole === 'listed_creator'
                  ? 'Listed Creator'
                  : 'Metadata Update Authority';

          return (
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-[#F4ECE0]">{authorityHeading}</span>
                  {creatorContext?.source === 'metaplex_pda' && (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        creatorContext.isMutable
                          ? 'bg-[#E5B869]/15 text-[#E5B869]'
                          : 'bg-[#8EC999]/15 text-[#8EC999]'
                      }`}
                    >
                      {creatorContext.isMutable ? 'Mutable' : 'Immutable'}
                    </span>
                  )}
                  {creatorContext?.source === 'metaplex_pda' && isContractAuthority && (
                    <span className="rounded bg-[#34251C] px-1.5 py-0.5 text-[10px] font-semibold text-[#D49B63]">
                      {creatorContext.primaryAddressKind === 'pda'
                        ? 'Program PDA'
                        : creatorContext.primaryAddressKind === 'program'
                          ? 'Program / System'
                          : 'Program Account'}
                    </span>
                  )}
                </div>

                {creatorContext?.source === 'metaplex_pda' && creatorContext.primaryAddress ? (
                  <>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#C8B8A6]">
                      <a
                        href={`https://solscan.io/account/${creatorContext.primaryAddress}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono-code inline-flex items-center gap-1 text-[#F4ECE0] hover:text-[#D49B63]"
                      >
                        {shortAddress(creatorContext.primaryAddress, 6, 6)}
                        <ExternalLink className="h-3 w-3 text-[#9A8775]" />
                      </a>
                      {creatorContext.updateAuthority &&
                        creatorContext.updateAuthority !== creatorContext.primaryAddress && (
                          <span className="text-[11px] text-[#9A8775]">
                            Update auth: {shortAddress(creatorContext.updateAuthority, 4, 4)}
                          </span>
                        )}
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#9A8775]">
                      {isContractAuthority
                        ? 'This address is a Solana program/PDA (often a launchpad or renounced authority), not a personal dev wallet. Inspecting it shows current SPL holdings only, not historical burner-wallet deployments.'
                        : 'Inspects current SPL holdings of this authority address only — not a full historical trace of separate burner wallets.'}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-[11px] leading-relaxed text-[#9A8775]">
                    {creatorContext
                      ? creatorContext.unavailableReason === 'rpc_error'
                        ? 'Mainnet RPC temporarily unavailable — could not verify Metaplex metadata authority.'
                        : 'No Metaplex Token Metadata PDA found for this mint (common for Token-2022 or legacy SPL mints).'
                      : 'Checking Metaplex metadata PDA…'}
                  </p>
                )}
              </div>

              {creatorContext?.source === 'metaplex_pda' &&
                creatorContext.primaryAddress &&
                onInspectFootprint && (
                  <button
                    type="button"
                    onClick={() =>
                      onInspectFootprint(creatorContext.primaryAddress!, roleLabelForDrawer)
                    }
                    className="shrink-0 rounded-lg border border-[#3D2D23] bg-[#221813] px-3 py-1.5 text-[11px] font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#2B1F18]"
                  >
                    {isContractAuthority ? 'Check account' : 'Check holdings'}
                  </button>
                )}
            </div>
          );
        })()}
      </div>

      {/* Ranked Largest Holders */}
      <div className="mt-5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-[#F4ECE0]">Largest holders</h4>
          <span className="text-[11px] text-[#9A8775]">% of total supply</span>
        </div>

        {topHolders.length > 0 ? (
          <>
            <div className="divide-y divide-[#34261E] overflow-hidden rounded-xl border border-[#372920] bg-[#19110D]">
              {visibleHolders.map((holder) => {
                const barWidth = Math.min(100, Math.max(3, (holder.percentage / maxHolderPct) * 100));
                const isCopied = copiedAddr === holder.address;
                return (
                  <div
                    key={`${holder.rank}-${holder.address}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition hover:bg-[#2B1F18]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span className="font-num flex h-6 w-7 shrink-0 items-center justify-center rounded-md bg-[#2B1F18] text-[11px] font-semibold text-[#D6C5B3]">
                        #{holder.rank}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {holder.label && (
                            <span className="rounded bg-[#34251C] px-1.5 py-0.5 text-[10px] font-semibold text-[#E8D9C5]">
                              {holder.label}
                            </span>
                          )}
                          <a
                            href={`https://solscan.io/account/${holder.address}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono-code inline-flex items-center gap-1 text-xs font-medium text-[#F4ECE0] hover:text-[#D49B63]"
                          >
                            <span>{shortAddress(holder.address, 5, 4)}</span>
                            <ExternalLink className="h-3 w-3 shrink-0 text-[#9A8775]" />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyAddress(holder.address)}
                            aria-label={`Copy address ${holder.address}`}
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-[#9A8775] hover:bg-[#34251C] hover:text-[#F4ECE0]"
                          >
                            {isCopied ? (
                              <Check className="h-3 w-3 text-[#8EC999]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>

                        <div className="mt-1.5 h-1.5 w-full max-w-[160px] overflow-hidden rounded-full bg-[#34261E]">
                          <div
                            style={{ width: `${barWidth}%` }}
                            className="h-full rounded-full bg-[#F4ECE0]"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <div className="font-num text-right">
                        <div className="text-xs font-semibold text-[#F4ECE0]">
                          {holder.percentage.toFixed(2)}%
                        </div>
                        <div className="text-[11px] text-[#C8B8A6]">
                          {holder.valueUsd !== null
                            ? formatFiat(holder.valueUsd, currency, fiatRates, {
                                compact: true,
                                privacyMode,
                              })
                            : 'Value unknown'}
                        </div>
                      </div>
                      {onInspectFootprint && (
                        <button
                          type="button"
                          onClick={() =>
                            onInspectFootprint(
                              holder.address,
                              holder.label ? `Holder #${holder.rank} · ${holder.label}` : `Holder #${holder.rank}`
                            )
                          }
                          aria-label={`Inspect footprint of holder #${holder.rank}`}
                          className="rounded-lg border border-[#3D2D23] bg-[#221813] px-2 py-1 text-[11px] font-medium text-[#C8B8A6] transition hover:border-[#D49B63] hover:text-[#F4ECE0]"
                        >
                          Footprint
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {topHolders.length > 3 && (
              <button
                type="button"
                onClick={() => setShowAllHolders((v) => !v)}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#3D2D23] bg-[#19110D] px-4 py-2.5 text-xs font-semibold text-[#F4ECE0] transition hover:bg-[#2B1F18]"
              >
                {showAllHolders ? (
                  <>
                    Show top 3 holders
                    <ArrowUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    View all {topHolders.length} holders
                    <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            )}
          </>
        ) : (
          <div className="rounded-xl border border-[#362820] bg-[#19110D] px-3.5 py-3 text-xs text-[#C8B8A6]">
            Ranked individual holder accounts are unavailable on CoinGecko for this mint.
          </div>
        )}
      </div>
    </section>
  );
}
