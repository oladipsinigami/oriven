import { NextResponse } from 'next/server';
import { isValidSolanaAddress } from '@/lib/oriven-coingecko';
import { getTokenCreatorContext } from '@/lib/token-creator';

export const dynamic = 'force-dynamic';

/** GET /api/token-creator?mint=... — Resolve Metaplex metadata updateAuthority & creators. */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const mint = (searchParams.get('mint') ?? '').trim();

    if (!mint || !isValidSolanaAddress(mint)) {
      return NextResponse.json(
        { error: 'Valid Solana token "mint" query parameter is required.' },
        { status: 400 }
      );
    }

    const context = await getTokenCreatorContext(mint);
    return NextResponse.json(context, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unable to resolve onchain token creator context.';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
