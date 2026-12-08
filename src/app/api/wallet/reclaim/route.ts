import { NextResponse } from 'next/server';
import {
  ConsolidateActionError,
  buildReclaimRentTransactions,
  getSolanaNetwork,
} from '@/lib/solana-consolidate';
import type { ReclaimAccountItem, SolanaNetwork } from '@/types/oriven';

export const dynamic = 'force-dynamic';

/** POST /api/wallet/reclaim — Build batched SPL Burn + CloseAccount rent-reclaim transactions. */
export async function POST(request: Request): Promise<NextResponse> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }

  const body = rawBody as {
    owner?: string;
    items?: ReclaimAccountItem[];
    network?: SolanaNetwork;
  };

  try {
    const network: SolanaNetwork =
      body.network === 'mainnet-beta' || body.network === 'devnet'
        ? body.network
        : getSolanaNetwork();

    const batches = await buildReclaimRentTransactions({
      owner: typeof body.owner === 'string' ? body.owner : '',
      items: Array.isArray(body.items) ? body.items : [],
      network,
    });

    return NextResponse.json({ batches, network }, { status: 200 });
  } catch (error) {
    if (error instanceof ConsolidateActionError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    const message =
      error instanceof Error ? error.message : 'Unable to build rent reclaim transaction.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
