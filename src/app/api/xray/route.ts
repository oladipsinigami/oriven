import { NextResponse } from 'next/server';
import {
  InvalidTokenInputError,
  TokenNotFoundError,
  getTokenOwnershipXRay,
} from '@/lib/oriven-coingecko';

export const dynamic = 'force-dynamic';

/** GET /api/xray?mint=... or ?q=... — Full 6-endpoint CoinGecko Ownership X-Ray report. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const input = (searchParams.get('mint') ?? searchParams.get('q') ?? '').trim();
    const forceRefresh = searchParams.get('refresh') === '1';

    if (!input) {
      return NextResponse.json(
        { error: 'Query parameter "mint" or "q" is required.' },
        { status: 400 }
      );
    }

    const report = await getTokenOwnershipXRay(input, { forceRefresh });
    return NextResponse.json(report, { status: 200 });
  } catch (error) {
    if (error instanceof InvalidTokenInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof TokenNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    const message =
      error instanceof Error ? error.message : 'Unable to generate Ownership X-Ray report.';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
