import type {
  FeaturedTokenConfig,
  FiatCurrency,
  SweepTargetConfig,
  SweepTargetSymbol,
} from '@/types/oriven';

export const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

/** Standard rent-exempt reserve locked in a 165-byte Solana SPL token account (~0.00203928 SOL). */
export const RENT_PER_TOKEN_ACCOUNT_SOL = 0.00203928;

export const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

export const SWEEP_TARGETS: Record<SweepTargetSymbol, SweepTargetConfig> = {
  SOL: {
    symbol: 'SOL',
    name: 'Solana',
    coingeckoId: 'solana',
    mint: WRAPPED_SOL_MINT,
    decimals: 9,
    accentColor: '#14F195',
  },
  USDC: {
    symbol: 'USDC',
    name: 'USD Coin',
    coingeckoId: 'usd-coin',
    mint: USDC_MINT,
    decimals: 6,
    accentColor: '#38BDF8',
  },
  USDT: {
    symbol: 'USDT',
    name: 'Tether USD',
    coingeckoId: 'tether',
    mint: USDT_MINT,
    decimals: 6,
    accentColor: '#26A17B',
  },
};

export const SWEEP_TARGET_LIST: SweepTargetConfig[] = [
  SWEEP_TARGETS.SOL,
  SWEEP_TARGETS.USDC,
  SWEEP_TARGETS.USDT,
];

export const CORE_STABLE_OR_NATIVE_MINTS = new Set<string>([
  WRAPPED_SOL_MINT,
  USDC_MINT,
  USDT_MINT,
]);

export const FEATURED_XRAY_TOKENS: FeaturedTokenConfig[] = [
  {
    symbol: 'WIF',
    name: 'dogwifhat',
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    tagline: 'Community meme coin',
    accentColor: '#F59E0B',
  },
  {
    symbol: 'BONK',
    name: 'Bonk',
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    tagline: 'Solana dog coin',
    accentColor: '#FB923C',
  },
  {
    symbol: 'JUP',
    name: 'Jupiter',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    tagline: 'Solana DEX aggregator',
    accentColor: '#A3E635',
  },
  {
    symbol: 'PENGU',
    name: 'Pudgy Penguins',
    mint: '2zMMhcVQEXDtdE4vsFS7S7D5oUodfJHE8vd1gnBouauv',
    tagline: 'Consumer IP token',
    accentColor: '#38BDF8',
  },
  {
    symbol: 'SOL',
    name: 'Wrapped SOL',
    mint: WRAPPED_SOL_MINT,
    tagline: 'Native Solana asset',
    accentColor: '#14F195',
  },
];

export const KNOWN_MINTS_BY_SYMBOL: Record<string, { mint: string; symbol: string; name: string }> = {
  SOL: { mint: WRAPPED_SOL_MINT, symbol: 'SOL', name: 'Solana' },
  WSOL: { mint: WRAPPED_SOL_MINT, symbol: 'SOL', name: 'Wrapped SOL' },
  USDC: { mint: USDC_MINT, symbol: 'USDC', name: 'USD Coin' },
  USDT: { mint: USDT_MINT, symbol: 'USDT', name: 'Tether USD' },
  WIF: {
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    symbol: 'WIF',
    name: 'dogwifhat',
  },
  BONK: {
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    symbol: 'BONK',
    name: 'Bonk',
  },
  JUP: {
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    symbol: 'JUP',
    name: 'Jupiter',
  },
  PENGU: {
    mint: '2zMMhcVQEXDtdE4vsFS7S7D5oUodfJHE8vd1gnBouauv',
    symbol: 'PENGU',
    name: 'Pudgy Penguins',
  },
  POPCAT: {
    mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
    symbol: 'POPCAT',
    name: 'Popcat',
  },
};

export const FIAT_CURRENCY_META: Record<
  FiatCurrency,
  { code: FiatCurrency; label: string; symbol: string; locale: string }
> = {
  usd: { code: 'usd', label: 'USD', symbol: '$', locale: 'en-US' },
  ngn: { code: 'ngn', label: 'NGN', symbol: '₦', locale: 'en-NG' },
  eur: { code: 'eur', label: 'EUR', symbol: '€', locale: 'de-DE' },
  gbp: { code: 'gbp', label: 'GBP', symbol: '£', locale: 'en-GB' },
};

export const SAMPLE_DEMO_WALLET = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';

export function normalizeSweepTargetSymbol(value: unknown): SweepTargetSymbol | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  if (upper === 'SOL' || upper === 'USDC' || upper === 'USDT') {
    return upper;
  }
  return null;
}

export function isSweepTargetSymbol(value: unknown): value is SweepTargetSymbol {
  return normalizeSweepTargetSymbol(value) !== null;
}

export function getSweepTarget(symbol: SweepTargetSymbol): SweepTargetConfig {
  const normalized = normalizeSweepTargetSymbol(symbol);
  if (!normalized) {
    throw new Error(`Unsupported sweep target symbol: "${String(symbol)}".`);
  }
  return SWEEP_TARGETS[normalized];
}

export function findKnownTokenByMint(
  mint: string
): { mint: string; symbol: string; name: string } | undefined {
  const trimmed = mint.trim();
  return Object.values(KNOWN_MINTS_BY_SYMBOL).find((item) => item.mint === trimmed);
}
