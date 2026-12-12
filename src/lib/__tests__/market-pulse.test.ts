import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyPoolExitRisk,
  getSolanaMarketPulse,
  resetOrivenCoinGeckoCaches,
} from '@/lib/oriven-coingecko';
import { USDC_MINT, WRAPPED_SOL_MINT } from '@/lib/solana-constants';

const WIF_MINT = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const THIN_MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const TRAP_MINT = '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr';

describe('market-pulse', () => {
  beforeEach(() => {
    resetOrivenCoinGeckoCaches();
    delete process.env.COINGECKO_PRO_API_KEY;
    delete process.env.COINGECKO_DEMO_API_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetOrivenCoinGeckoCaches();
  });

  it('classifies pool liquidity into clean, thin, and trap exit risk tiers', () => {
    expect(classifyPoolExitRisk(250_000)).toEqual({ tier: 'clean', label: 'Clean exit' });
    expect(classifyPoolExitRisk(45_000)).toEqual({ tier: 'thin', label: 'Thin pool' });
    expect(classifyPoolExitRisk(3_200)).toEqual({ tier: 'trap', label: 'High risk' });
    expect(classifyPoolExitRisk(null)).toEqual({ tier: 'trap', label: 'High risk' });
  });

  it('parses, deduplicates, excludes base WSOL/USDC, filters missing.png, and caches for 60s', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          data: [
            {
              attributes: {
                name: 'SOL / USDC',
                base_token_price_usd: '150.0',
                reserve_in_usd: '90000000',
                fdv_usd: '75000000000',
                price_change_percentage: { h24: '2.1' },
                volume_usd: { h24: '5000000' },
              },
              relationships: {
                base_token: { data: { id: `solana_${WRAPPED_SOL_MINT}` } },
              },
            },
            {
              attributes: {
                name: 'USDC / USDT',
                base_token_price_usd: '1.0',
                reserve_in_usd: '40000000',
                volume_usd: { h24: '2000000' },
              },
              relationships: {
                base_token: { data: { id: `solana_${USDC_MINT}` } },
              },
            },
            {
              attributes: {
                name: 'WIF / SOL',
                base_token_price_usd: '0.45',
                reserve_in_usd: '45000',
                fdv_usd: '450000000',
                price_change_percentage: { h24: '14.5' },
                volume_usd: { h24: '120000' },
              },
              relationships: {
                base_token: { data: { id: `solana_${WIF_MINT}` } },
              },
            },
            {
              // Duplicate WIF with deeper reserve — should win deduplication
              attributes: {
                name: 'WIF / USDC',
                base_token_price_usd: '0.46',
                reserve_in_usd: '2500000',
                fdv_usd: '460000000',
                price_change_percentage: { h24: '15.2' },
                volume_usd: { h24: '950000' },
              },
              relationships: {
                base_token: { data: { id: `solana_${WIF_MINT}` } },
              },
            },
            {
              attributes: {
                name: 'JUP / SOL',
                base_token_price_usd: '0.82',
                reserve_in_usd: '32000',
                price_change_percentage: { h24: '-4.2' },
                volume_usd: { h24: '8400' },
              },
              relationships: {
                base_token: { data: { id: `solana_${THIN_MINT}` } },
              },
            },
            {
              attributes: {
                name: 'TRAP / SOL',
                base_token_price_usd: '0.0012',
                reserve_in_usd: '4200',
                price_change_percentage: { h24: '-55.0' },
                volume_usd: { h24: '300' },
              },
              relationships: {
                base_token: { data: { id: `solana_${TRAP_MINT}` } },
              },
            },
            {
              attributes: {
                name: 'BONK / SOL',
                base_token_price_usd: '0.00002',
                reserve_in_usd: '850000',
                volume_usd: { h24: '120000' },
              },
              relationships: {
                base_token: { data: { id: `solana_${BONK_MINT}` } },
              },
            },
          ],
          included: [
            {
              id: `solana_${WIF_MINT}`,
              type: 'token',
              attributes: {
                address: WIF_MINT,
                symbol: 'WIF',
                name: 'dogwifhat',
                image_url: 'https://assets.coingecko.com/wif.png',
              },
            },
            {
              id: `solana_${TRAP_MINT}`,
              type: 'token',
              attributes: {
                address: TRAP_MINT,
                symbol: 'TRAP',
                name: 'Thin Trap Coin',
                image_url: 'https://assets.coingecko.com/missing.png',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await getSolanaMarketPulse('trending');
    expect(first.feed).toBe('trending');
    expect(first.tokens).toHaveLength(4);
    expect(first.tokens.find((t) => t.mint === WRAPPED_SOL_MINT)).toBeUndefined();
    expect(first.tokens.find((t) => t.mint === USDC_MINT)).toBeUndefined();

    const wif = first.tokens.find((t) => t.mint === WIF_MINT);
    expect(wif?.liquidityUsd).toBe(2_500_000);
    expect(wif?.exitRiskTier).toBe('clean');
    expect(wif?.imageUrl).toBe('https://assets.coingecko.com/wif.png');

    const jup = first.tokens.find((t) => t.mint === THIN_MINT);
    expect(jup?.exitRiskTier).toBe('thin');

    const trap = first.tokens.find((t) => t.mint === TRAP_MINT);
    expect(trap?.exitRiskTier).toBe('trap');
    expect(trap?.imageUrl).toBeNull();

    // Cached second call should not trigger another upstream fetch
    const second = await getSolanaMarketPulse('trending');
    expect(second.tokens).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
