import { NextResponse } from 'next/server';
import {
  ConsolidateActionError,
  buildSweepToTargetTransaction,
  getSolanaNetwork,
} from '@/lib/solana-consolidate';
import type { SolanaNetwork, SweepTargetSymbol } from '@/types/oriven';

export const dynamic = 'force-dynamic';

/** POST /api/wallet/sweep — Build dust consolidation swap transaction into SOL, USDC, or USDT. */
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
    owner?: unknown;
    inputMint?: unknown;
    inputSymbol?: unknown;
    rawAmount?: unknown;
    targetSymbol?: unknown;
    network?: SolanaNetwork;
  };

  try {
    const network: SolanaNetwork =
      body.network === 'mainnet-beta' || body.network === 'devnet'
        ? body.network
        : getSolanaNetwork();

    const result = await buildSweepToTargetTransaction({
      owner: typeof body.owner === 'string' ? body.owner : '',
      inputMint: typeof body.inputMint === 'string' ? body.inputMint : '',
      inputSymbol: typeof body.inputSymbol === 'string' ? body.inputSymbol : undefined,
      rawAmount:
        typeof body.rawAmount === 'string' || typeof body.rawAmount === 'number'
          ? String(body.rawAmount)
          : '0',
      targetSymbol: (body.targetSymbol ?? 'SOL') as SweepTargetSymbol,
      network,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof ConsolidateActionError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    const message =
      error instanceof Error ? error.message : 'Unable to build sweep swap transaction.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
