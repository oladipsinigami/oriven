import { NextResponse } from 'next/server';
import { getExitRealityQuote } from '@/lib/exit-reality';
import {
  getCorePrices,
  getTokenOwnershipXRay,
  isValidSolanaAddress,
} from '@/lib/oriven-coingecko';
import { USDC_MINT } from '@/lib/solana-constants';

export const dynamic = 'force-dynamic';

/** GET /api/exit-reality?mint=...&amountUsd=500 — Real executable Jupiter Swap v1 sell quote. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const mint = (searchParams.get('mint') ?? '').trim();
    const rawAmountUsd = Number(searchParams.get('amountUsd') ?? '500');
    const amountUsd =
      Number.isFinite(rawAmountUsd) && rawAmountUsd > 0
        ? Math.min(100_000, Math.max(10, Math.round(rawAmountUsd)))
        : 500;

    if (!mint || !isValidSolanaAddress(mint)) {
      return NextResponse.json(
        { error: 'Valid Solana token "mint" query parameter is required.' },
        { status: 400 }
      );
    }

    const report = await getTokenOwnershipXRay(mint);
    if (
      report.priceUsd === null ||
      !Number.isFinite(report.priceUsd) ||
      report.priceUsd <= 0 ||
      report.decimals === null
    ) {
      return NextResponse.json(
        {
          mint: report.mint,
          symbol: report.symbol,
          inputUsd: amountUsd,
          inputTokenAmountUi: 0,
          outputSymbol: report.mint === USDC_MINT ? 'SOL' : 'USDC',
          executableOutUsd: null,
          effectiveGapPct: null,
          priceImpactPct: null,
          routeLabels: [],
          status: 'unavailable',
          note: 'Spot price or token decimals unavailable — exit quote cannot be calculated.',
          fetchedAt: Date.now(),
        },
        { status: 200 }
      );
    }

    let solPriceUsd: number | null = null;
    if (report.mint === USDC_MINT) {
      try {
        const prices = await getCorePrices();
        solPriceUsd = prices.prices.SOL.usd;
      } catch {
        solPriceUsd = null;
      }
    }

    const quote = await getExitRealityQuote({
      mint: report.mint,
      symbol: report.symbol,
      priceUsd: report.priceUsd,
      decimals: report.decimals,
      amountUsd,
      solPriceUsd,
    });

    return NextResponse.json(quote, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unable to compute exit reality quote.';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
