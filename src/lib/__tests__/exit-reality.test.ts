import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computePoolOverhang,
  getExitRealityQuote,
  resetExitRealityCache,
} from '@/lib/exit-reality';
import { USDC_MINT } from '@/lib/solana-constants';
import type { HolderSlice } from '@/types/oriven';

const WIF_MINT = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';

describe('exit-reality', () => {
  afterEach(() => {
    resetExitRealityCache();
    vi.unstubAllGlobals();
  });

  it('computes executable sell payout, gap vs spot, impact, and AMM route labels', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          outAmount: '492500000',
          priceImpactPct: '0.0145',
          routePlan: [
            { swapInfo: { label: 'Raydium CLMM' } },
            { swapInfo: { label: 'Orca' } },
            { swapInfo: { label: 'Raydium CLMM' } },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', mockFetch);

    const quote = await getExitRealityQuote({
      mint: WIF_MINT,
      symbol: '$WIF',
      priceUsd: 0.25,
      decimals: 6,
      amountUsd: 500,
    });

    expect(quote.status).toBe('executable');
    expect(quote.outputSymbol).toBe('USDC');
    expect(quote.inputTokenAmountUi).toBeCloseTo(2000, 6);
    expect(quote.executableOutUsd).toBeCloseTo(492.5, 4);
    expect(quote.effectiveGapPct).toBeCloseTo(-1.5, 4);
    expect(quote.priceImpactPct).toBeCloseTo(1.45, 4);
    expect(quote.routeLabels).toEqual(['Raydium CLMM', 'Orca']);
  });

  it('returns clean no_route state when Jupiter returns HTTP 400 (no liquid route)', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(new Response('{"error":"No routes found"}', { status: 400 }));
    vi.stubGlobal('fetch', mockFetch);

    const quote = await getExitRealityQuote({
      mint: WIF_MINT,
      symbol: '$DEAD',
      priceUsd: 0.01,
      decimals: 6,
      amountUsd: 500,
    });

    expect(quote.status).toBe('no_route');
    expect(quote.executableOutUsd).toBeNull();
    expect(quote.priceImpactPct).toBeNull();
  });

  it('quotes USDC into SOL using live SOL price', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          outAmount: '2500000000', // 2.5 SOL
          priceImpactPct: '0.0005',
          routePlan: [{ swapInfo: { label: 'Meteora DLMM' } }],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', mockFetch);

    const quote = await getExitRealityQuote({
      mint: USDC_MINT,
      symbol: 'USDC',
      priceUsd: 1,
      decimals: 6,
      amountUsd: 500,
      solPriceUsd: 200,
    });

    expect(quote.status).toBe('executable');
    expect(quote.outputSymbol).toBe('SOL');
    expect(quote.executableOutUsd).toBeCloseTo(500, 4);
    expect(quote.routeLabels).toEqual(['Meteora DLMM']);
  });

  it('computes Top-10 vs pool liquidity overhang cleanly', () => {
    const holders: HolderSlice[] = [
      { rank: 1, address: 'A', label: null, amount: null, percentage: 15, valueUsd: 3_000_000 },
      { rank: 2, address: 'B', label: null, amount: null, percentage: 10, valueUsd: 1_500_000 },
    ];
    const overhang = computePoolOverhang(holders, 500_000);
    expect(overhang.top10CombinedUsd).toBe(4_500_000);
    expect(overhang.ratioToLiquidity).toBe(9);

    expect(computePoolOverhang(holders, null).ratioToLiquidity).toBeNull();
    expect(computePoolOverhang([], 500_000).top10CombinedUsd).toBeNull();
  });
});
