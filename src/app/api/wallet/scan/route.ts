import { NextResponse } from 'next/server';
import { InvalidWalletAddressError, scanSolanaWallet } from '@/lib/wallet-scanner';
import type { SolanaNetwork } from '@/types/oriven';

export const dynamic = 'force-dynamic';

/** GET /api/wallet/scan?address=...&network=mainnet-beta|devnet */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const address = (searchParams.get('address') ?? '').trim();
    const rawNetwork = (searchParams.get('network') ?? 'mainnet-beta').trim().toLowerCase();
    const network: SolanaNetwork = rawNetwork === 'devnet' ? 'devnet' : 'mainnet-beta';
    const forceRefresh = searchParams.get('refresh') === '1';

    if (!address) {
      return NextResponse.json(
        { error: 'Query parameter "address" is required.' },
        { status: 400 }
      );
    }

    const result = await scanSolanaWallet(address, network, { forceRefresh });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof InvalidWalletAddressError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message =
      error instanceof Error ? error.message : 'Unable to scan Solana wallet.';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
