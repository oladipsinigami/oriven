import type { ActionsJson } from '@solana/actions';
import { NextResponse } from 'next/server';
import { ACTION_HEADERS } from '@/lib/solana-consolidate';

export const dynamic = 'force-dynamic';

export async function GET() {
  const payload: ActionsJson = {
    rules: [
      {
        pathPattern: '/api/actions/**',
        apiPath: '/api/actions/**',
      },
    ],
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: ACTION_HEADERS(),
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: ACTION_HEADERS(),
  });
}
