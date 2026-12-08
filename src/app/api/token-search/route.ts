import { NextResponse } from 'next/server';
import {
  COINGECKO_ATTRIBUTION,
  InvalidTokenInputError,
  getCoinGeckoConfig,
  searchSolanaTokens,
} from '@/lib/oriven-coingecko';

export const dynamic = 'force-dynamic';

/** GET /api/token-search?q=WIF — Search Solana tokens & pools via CoinGecko Onchain. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const query = (searchParams.get('q') ?? '').trim();

    if (!query) {
      return NextResponse.json(
        { error: 'Query parameter "q" is required.' },
        { status: 400 }
      );
    }

    const { tier } = getCoinGeckoConfig();
    const results = await searchSolanaTokens(query);

    return NextResponse.json(
      {
        results,
        tier,
        attribution: { ...COINGECKO_ATTRIBUTION },
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof InvalidTokenInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message =
      error instanceof Error ? error.message : 'Unable to search Solana tokens.';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
