import type {
  ActionError,
  ActionGetResponse,
  ActionPostRequest,
  ActionPostResponse,
} from '@solana/actions';
import { PublicKey } from '@solana/web3.js';
import { NextResponse } from 'next/server';
import { getTokenOwnershipXRay } from '@/lib/oriven-coingecko';
import {
  ACTION_HEADERS,
  ConsolidateActionError,
  buildBlinkTradeTransaction,
  getSolanaNetwork,
} from '@/lib/solana-consolidate';
import {
  KNOWN_MINTS_BY_SYMBOL,
  USDC_MINT,
  WRAPPED_SOL_MINT,
  findKnownTokenByMint,
} from '@/lib/solana-constants';

export const dynamic = 'force-dynamic';

interface ParsedBlinkQuery {
  side: 'buy' | 'sell';
  mint: string;
  symbol: string;
  hasExplicitSymbol: boolean;
  amount: number;
}

function parseBlinkQuery(requestUrl: string): ParsedBlinkQuery {
  const { searchParams } = new URL(requestUrl);

  const rawSide = (searchParams.get('side') ?? 'buy').trim().toLowerCase();
  if (rawSide !== 'buy' && rawSide !== 'sell') {
    throw new ConsolidateActionError('Invalid trade side. Expected "buy" or "sell".', 400);
  }

  const explicitSymbol = (searchParams.get('token') ?? searchParams.get('symbol') ?? '').trim();
  const rawMint = searchParams.get('mint')?.trim();

  let mint: string;
  if (rawMint) {
    try {
      mint = new PublicKey(rawMint).toBase58();
    } catch {
      throw new ConsolidateActionError('Invalid Solana token mint address.', 400);
    }
  } else {
    const lookupKey = (explicitSymbol || 'SOL').toUpperCase();
    const known = KNOWN_MINTS_BY_SYMBOL[lookupKey];
    if (!known) {
      throw new ConsolidateActionError(
        `Unknown token symbol "${lookupKey}". Pass a valid Solana "mint" address.`,
        400
      );
    }
    mint = known.mint;
  }

  const knownByMint = findKnownTokenByMint(mint);
  const symbol = (explicitSymbol || knownByMint?.symbol || mint.slice(0, 6)).toUpperCase();

  const rawAmount = (searchParams.get('amount') ?? '1').trim();
  const amount = Number(rawAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ConsolidateActionError('Trade amount must be a positive number.', 400);
  }

  return {
    side: rawSide,
    mint,
    symbol,
    hasExplicitSymbol: Boolean(explicitSymbol),
    amount,
  };
}

function getRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedProto = request.headers.get('x-forwarded-proto');
  const forwardedHost = request.headers.get('x-forwarded-host');
  if (forwardedProto && forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return url.origin;
}

function formatCompactUsd(amount: number): string {
  if (amount >= 1_000_000_000) return `$${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `$${(amount / 1_000).toFixed(1)}K`;
  return `$${amount.toFixed(2)}`;
}

function errorResponse(message: string, status: number): NextResponse<ActionError> {
  return NextResponse.json(
    { message },
    {
      status,
      headers: ACTION_HEADERS(),
    }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: ACTION_HEADERS(),
  });
}

export async function GET(request: Request) {
  const network = getSolanaNetwork();
  const headers = ACTION_HEADERS(network);

  let parsed: ParsedBlinkQuery;
  try {
    parsed = parseBlinkQuery(request.url);
  } catch (err) {
    const msg =
      err instanceof ConsolidateActionError ? err.message : 'Invalid trade request parameters.';
    return errorResponse(msg, 400);
  }

  let displaySymbol = parsed.symbol;
  let xraySummary = 'Ownership X-Ray temporarily unavailable.';

  try {
    const report = await getTokenOwnershipXRay(parsed.mint);
    if (!parsed.hasExplicitSymbol && report.symbol?.trim()) {
      displaySymbol = report.symbol.trim().toUpperCase();
    }

    const parts: string[] = [];
    if (report.priceUsd !== null) {
      const priceLabel =
        report.priceUsd < 0.01
          ? `$${report.priceUsd.toFixed(6)}`
          : report.priceUsd < 1
            ? `$${report.priceUsd.toFixed(4)}`
            : `$${report.priceUsd.toFixed(2)}`;
      parts.push(`Price ${priceLabel}`);
    }
    if (report.liquidityUsd !== null) {
      parts.push(`DEX Liq ${formatCompactUsd(report.liquidityUsd)}`);
    }
    if (report.distribution.top10Pct !== null) {
      parts.push(`Top 10 own ${report.distribution.top10Pct.toFixed(1)}%`);
    }
    if (report.gtScore !== null) {
      parts.push(`GT Score ${Math.round(report.gtScore)}/100`);
    }

    const verdictTag =
      report.verdict.level === 'safe'
        ? 'Looks Safe'
        : report.verdict.level === 'high_risk'
          ? 'High Risk'
          : 'Caution';

    xraySummary = `${verdictTag}: ${parts.join(' · ')}. ${report.verdict.holderTrendSummary}`;
  } catch {
    // Gracefully degrade if CoinGecko fetch fails so Blink card still renders cleanly
  }

  const origin = getRequestOrigin(request);
  const sideTitle = parsed.side === 'buy' ? 'Buy' : 'Sell';
  const amountLabel = Number.isInteger(parsed.amount)
    ? String(parsed.amount)
    : String(Number(parsed.amount.toFixed(6)));
  const networkLabel =
    network === 'mainnet-beta'
      ? 'Solana Mainnet (Jupiter swap)'
      : 'Solana Devnet (memo preview)';
  const disabled = network === 'mainnet-beta' && parsed.mint === USDC_MINT;

  const encodedMint = encodeURIComponent(parsed.mint);
  const encodedToken = encodeURIComponent(displaySymbol);

  const payload: ActionGetResponse = {
    type: 'action',
    icon: `${origin}/api/actions/icon`,
    title: `Oriven X-Ray • ${sideTitle} ${amountLabel} ${displaySymbol}`,
    description: `${xraySummary} Network: ${networkLabel}. Data by CoinGecko.`,
    label: `${sideTitle} ${amountLabel} ${displaySymbol}`,
    disabled,
    ...(disabled
      ? {
          error: {
            message: 'USDC cannot be swapped for USDC on mainnet.',
          },
        }
      : {}),
    links: {
      actions: [
        ...[0.5, 1, 5].map((preset) => ({
          type: 'transaction' as const,
          label: `${sideTitle} ${preset} ${displaySymbol}`,
          href: `/api/actions/trade?side=${parsed.side}&mint=${encodedMint}&token=${encodedToken}&amount=${preset}`,
        })),
        {
          type: 'transaction' as const,
          label: `${sideTitle} ${displaySymbol}`,
          href: `/api/actions/trade?side=${parsed.side}&mint=${encodedMint}&token=${encodedToken}&amount={amount}`,
          parameters: [
            {
              type: 'number',
              name: 'amount',
              label: 'Custom amount',
              required: true,
            },
          ],
        },
      ],
    },
  };

  return NextResponse.json(payload, { status: 200, headers });
}

export async function POST(request: Request) {
  const network = getSolanaNetwork();
  const headers = ACTION_HEADERS(network);

  let parsed: ParsedBlinkQuery;
  try {
    parsed = parseBlinkQuery(request.url);
  } catch (err) {
    const msg =
      err instanceof ConsolidateActionError ? err.message : 'Invalid trade parameters.';
    return errorResponse(msg, 400);
  }

  let body: ActionPostRequest;
  try {
    body = (await request.json()) as ActionPostRequest;
  } catch {
    return errorResponse('Request body must be valid JSON.', 400);
  }

  const account = typeof body?.account === 'string' ? body.account.trim() : '';
  if (!account) {
    return errorResponse('Missing "account" public key in request body.', 400);
  }

  try {
    new PublicKey(account);
  } catch {
    return errorResponse('Invalid Solana wallet public key.', 400);
  }

  let refPriceUsd: number | null = null;
  let decimals = parsed.mint === WRAPPED_SOL_MINT ? 9 : 6;
  try {
    const report = await getTokenOwnershipXRay(parsed.mint);
    refPriceUsd = report.priceUsd;
    if (report.decimals !== null) decimals = report.decimals;
  } catch {
    refPriceUsd = null;
  }

  try {
    const result = await buildBlinkTradeTransaction({
      account,
      side: parsed.side,
      mint: parsed.mint,
      symbol: parsed.symbol,
      amount: parsed.amount,
      decimals,
      refPriceUsd,
      network,
    });

    const responseBody: ActionPostResponse = {
      type: 'transaction',
      transaction: result.transaction,
      message: result.message,
    };

    return NextResponse.json(responseBody, { status: 200, headers });
  } catch (err) {
    if (err instanceof ConsolidateActionError) {
      return errorResponse(err.message, err.statusCode);
    }
    const msg =
      err instanceof Error ? err.message : 'Failed to build Solana Blink transaction.';
    return errorResponse(msg, 500);
  }
}
