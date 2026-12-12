import { NextResponse } from 'next/server';
import { getSolanaMarketPulse } from '@/lib/oriven-coingecko';
import type { MarketPulseFeed } from '@/types/oriven';

export const dynamic = 'force-dynamic';

/** GET /api/market-pulse?feed=trending|new&refresh=1 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawFeed = searchParams.get('feed')?.trim().toLowerCase();
  const feed: MarketPulseFeed = rawFeed === 'new' ? 'new' : 'trending';
  const forceRefresh = searchParams.get('refresh') === '1';

  try {
    const payload = await getSolanaMarketPulse(feed, { forceRefresh });
    return NextResponse.json(payload, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unable to fetch Solana market pulse.';
    return NextResponse.json({ error: detail }, { status: 502 });
  }
}
