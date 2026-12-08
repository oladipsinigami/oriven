import { NextResponse } from 'next/server';
import { getCorePrices } from '@/lib/oriven-coingecko';

export const dynamic = 'force-dynamic';

/** GET /api/prices — Return batched live SOL, USDC, USDT fiat prices & FX rates from CoinGecko. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    let forceRefresh = false;
    if (request.url) {
      const { searchParams } = new URL(request.url);
      forceRefresh =
        searchParams.get('refresh') === '1' ||
        searchParams.get('forceRefresh') === 'true';
    }

    const data = await getCorePrices(forceRefresh ? { forceRefresh: true } : undefined);
    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unable to fetch token prices from CoinGecko.';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
