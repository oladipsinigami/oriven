import { FIAT_CURRENCY_META } from '@/lib/solana-constants';
import type { FiatCurrency } from '@/types/oriven';

export function formatFiat(
  usdAmount: number | null | undefined,
  currency: FiatCurrency,
  fiatRates: Record<FiatCurrency, number>,
  options?: { compact?: boolean; privacyMode?: boolean; decimals?: number }
): string {
  if (options?.privacyMode) return '•••';
  if (usdAmount === null || usdAmount === undefined || !Number.isFinite(usdAmount)) {
    return 'Unavailable';
  }

  const rate = fiatRates[currency] ?? 1;
  const converted = usdAmount * rate;
  const meta = FIAT_CURRENCY_META[currency];

  if (options?.compact) {
    const abs = Math.abs(converted);
    const sign = converted < 0 ? '-' : '';
    if (abs >= 1_000_000_000) return `${sign}${meta.symbol}${(abs / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `${sign}${meta.symbol}${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}${meta.symbol}${(abs / 1_000).toFixed(1)}K`;
  }

  const abs = Math.abs(converted);
  const digits =
    options?.decimals !== undefined
      ? options.decimals
      : abs === 0
        ? 2
        : abs < 0.0001
          ? 8
          : abs < 0.01
            ? 6
            : abs < 1
              ? 4
              : currency === 'ngn' && abs >= 100
                ? 0
                : 2;

  return new Intl.NumberFormat(meta.locale, {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(converted);
}

export function formatTokenAmount(amount: number | null | undefined, privacyMode = false): string {
  if (privacyMode) return '•••';
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  if (amount === 0) return '0';
  if (amount >= 1_000_000_000) return `${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 10_000) return `${(amount / 1_000).toFixed(1)}K`;
  if (amount >= 1) return amount.toLocaleString('en-US', { maximumFractionDigits: 4 });
  if (amount >= 0.0001) return amount.toLocaleString('en-US', { maximumFractionDigits: 6 });
  return amount.toExponential(2);
}

export function formatPct(
  value: number | null | undefined,
  options?: { signed?: boolean; decimals?: number }
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Unavailable';
  const decimals = options?.decimals ?? 1;
  const sign = options?.signed && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}%`;
}

export function shortAddress(address: string, head = 4, tail = 4): string {
  if (!address) return '';
  if (address.length <= head + tail + 3) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

export function formatRelativeTime(isoTimestamp: string): string {
  const ts = Date.parse(isoTimestamp);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}
