import {
  ACTIONS_CORS_HEADERS,
  BLOCKCHAIN_IDS,
  MEMO_PROGRAM_ID,
  createActionHeaders,
} from '@solana/actions';
import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import {
  RENT_PER_TOKEN_ACCOUNT_SOL,
  SPL_TOKEN_PROGRAM_ID,
  SWEEP_TARGETS,
  TOKEN_2022_PROGRAM_ID,
  USDC_MINT,
  getSweepTarget,
  normalizeSweepTargetSymbol,
} from '@/lib/solana-constants';
import {
  getConfiguredExecutionNetwork,
  getSolanaRpcEndpoint,
  withSolanaRpcFallback,
} from '@/lib/solana-rpc';
import type {
  BuiltReclaimBatch,
  BuiltSweepResult,
  ReclaimAccountItem,
  SolanaNetwork,
  SweepTargetSymbol,
  TokenProgramKind,
} from '@/types/oriven';

export { ACTIONS_CORS_HEADERS };

const DEFAULT_JUPITER_SWAP_BASE_URL = 'https://lite-api.jup.ag/swap/v1';
const JUPITER_TIMEOUT_MS = 10_000;
const ACTION_VERSION = '2.1.3';
const DEVNET_MEMO_LAMPORTS = 1000;
export const MAX_ACCOUNTS_PER_RECLAIM_TX = 10;
export const MAX_RECLAIM_ITEMS_PER_REQUEST = 200;
export const MAX_U64 = (BigInt(1) << BigInt(64)) - BigInt(1);

function getJupiterSwapBaseUrl(): string {
  const custom = process.env.JUPITER_API_BASE_URL?.trim();
  return custom ? custom.replace(/\/+$/, '') : DEFAULT_JUPITER_SWAP_BASE_URL;
}

async function fetchJupiterWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), JUPITER_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new ConsolidateActionError(`Jupiter swap service unreachable: ${detail}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

export class ConsolidateActionError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ConsolidateActionError';
    this.statusCode = statusCode;
  }
}

export function getSolanaNetwork(): SolanaNetwork {
  return getConfiguredExecutionNetwork();
}

export function getSolanaConnection(network?: SolanaNetwork): Connection {
  const resolved = network ?? getSolanaNetwork();
  return new Connection(getSolanaRpcEndpoint(resolved), 'confirmed');
}

export function getBlockchainCaip2Id(network: SolanaNetwork): string {
  return network === 'mainnet-beta'
    ? BLOCKCHAIN_IDS.mainnet
    : BLOCKCHAIN_IDS.devnet;
}

export function ACTION_HEADERS(network?: SolanaNetwork): Record<string, string> {
  const resolved = network ?? getSolanaNetwork();
  return createActionHeaders({
    headers: ACTIONS_CORS_HEADERS,
    chainId: getBlockchainCaip2Id(resolved),
    actionVersion: ACTION_VERSION,
  });
}

function resolveProgramId(program: TokenProgramKind): PublicKey {
  return new PublicKey(
    program === 'token-2022' ? TOKEN_2022_PROGRAM_ID : SPL_TOKEN_PROGRAM_ID
  );
}

function parsePubkey(value: string, label: string): PublicKey {
  if (!value || typeof value !== 'string') {
    throw new ConsolidateActionError(`Missing ${label}.`, 400);
  }
  try {
    return new PublicKey(value.trim());
  } catch {
    throw new ConsolidateActionError(`Invalid ${label}: "${value}".`, 400);
  }
}

function parseNonNegativeBigInt(rawAmount: unknown): bigint {
  if (typeof rawAmount !== 'string' && typeof rawAmount !== 'number' && typeof rawAmount !== 'bigint') {
    throw new ConsolidateActionError(`Invalid raw token amount: "${String(rawAmount)}".`, 400);
  }
  const trimmed = String(rawAmount).trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new ConsolidateActionError(`Invalid raw token amount: "${String(rawAmount)}".`, 400);
  }
  const value = BigInt(trimmed);
  if (value > MAX_U64) {
    throw new ConsolidateActionError(
      `Raw token amount exceeds Solana u64 maximum (${MAX_U64.toString()}).`,
      400
    );
  }
  return value;
}

/**
 * Pure @solana/web3.js SPL Token / Token-2022 `Burn` instruction (opcode 8, 9-byte data).
 */
export function createSplBurnInstruction(params: {
  tokenAccount: PublicKey;
  mint: PublicKey;
  owner: PublicKey;
  rawAmount: bigint;
  program: TokenProgramKind;
}): TransactionInstruction {
  if (params.rawAmount <= BigInt(0) || params.rawAmount > MAX_U64) {
    throw new ConsolidateActionError(
      'Burn amount must be greater than zero and within Solana u64 bounds.',
      400
    );
  }
  const data = Buffer.alloc(9);
  data.writeUInt8(8, 0); // TokenInstruction.Burn
  data.writeBigUInt64LE(params.rawAmount, 1);

  return new TransactionInstruction({
    programId: resolveProgramId(params.program),
    keys: [
      { pubkey: params.tokenAccount, isSigner: false, isWritable: true },
      { pubkey: params.mint, isSigner: false, isWritable: true },
      { pubkey: params.owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

/**
 * Pure @solana/web3.js SPL Token / Token-2022 `CloseAccount` instruction (opcode 9, 1-byte data).
 */
export function createSplCloseAccountInstruction(params: {
  tokenAccount: PublicKey;
  destination: PublicKey;
  owner: PublicKey;
  program: TokenProgramKind;
}): TransactionInstruction {
  const data = Buffer.from([9]); // TokenInstruction.CloseAccount

  return new TransactionInstruction({
    programId: resolveProgramId(params.program),
    keys: [
      { pubkey: params.tokenAccount, isSigner: false, isWritable: true },
      { pubkey: params.destination, isSigner: false, isWritable: true },
      { pubkey: params.owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

/**
 * Construct batched legacy transactions (max 10 accounts per tx) to Burn any remaining dead dust
 * and Close SPL Token / Token-2022 accounts to reclaim locked SOL rent.
 */
export async function buildReclaimRentTransactions(params: {
  owner: string;
  items: ReclaimAccountItem[];
  network?: SolanaNetwork;
  recentBlockhashOverride?: { blockhash: string; lastValidBlockHeight: number };
}): Promise<BuiltReclaimBatch[]> {
  const ownerPubkey = parsePubkey(params.owner, 'Solana wallet owner');
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new ConsolidateActionError('Select at least one token account to reclaim rent.', 400);
  }
  if (params.items.length > MAX_RECLAIM_ITEMS_PER_REQUEST) {
    throw new ConsolidateActionError(
      `Too many token accounts in a single request (max ${MAX_RECLAIM_ITEMS_PER_REQUEST}).`,
      400
    );
  }

  // Validate all items up-front and reject duplicate token accounts before hitting RPC
  const seenAccounts = new Set<string>();
  const validatedItems = params.items.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new ConsolidateActionError('Invalid reclaim item entry.', 400);
    }
    const tokenAccountPubkey = parsePubkey(item.tokenAccount, 'token account');
    const tokenAccountKey = tokenAccountPubkey.toBase58();
    if (seenAccounts.has(tokenAccountKey)) {
      throw new ConsolidateActionError(
        `Duplicate token account in reclaim request: "${tokenAccountKey}".`,
        400
      );
    }
    seenAccounts.add(tokenAccountKey);

    const mintPubkey = parsePubkey(item.mint, 'token mint');
    const rawAmount = parseNonNegativeBigInt(item.rawAmount);
    const program: TokenProgramKind =
      item.program === 'token-2022' ? 'token-2022' : 'spl-token';
    return { tokenAccountPubkey, mintPubkey, rawAmount, program };
  });

  const network = params.network ?? getSolanaNetwork();
  const blockhashInfo =
    params.recentBlockhashOverride ??
    (await withSolanaRpcFallback(network, (conn) => conn.getLatestBlockhash('confirmed')));

  const chunks: Array<typeof validatedItems> = [];
  for (let i = 0; i < validatedItems.length; i += MAX_ACCOUNTS_PER_RECLAIM_TX) {
    chunks.push(validatedItems.slice(i, i + MAX_ACCOUNTS_PER_RECLAIM_TX));
  }

  return chunks.map((chunk, batchIndex) => {
    const tx = new Transaction({
      feePayer: ownerPubkey,
      blockhash: blockhashInfo.blockhash,
      lastValidBlockHeight: blockhashInfo.lastValidBlockHeight,
    });

    let burnCount = 0;
    const tokenAccounts: string[] = [];

    for (const item of chunk) {
      if (item.rawAmount > BigInt(0)) {
        tx.add(
          createSplBurnInstruction({
            tokenAccount: item.tokenAccountPubkey,
            mint: item.mintPubkey,
            owner: ownerPubkey,
            rawAmount: item.rawAmount,
            program: item.program,
          })
        );
        burnCount += 1;
      }

      tx.add(
        createSplCloseAccountInstruction({
          tokenAccount: item.tokenAccountPubkey,
          destination: ownerPubkey,
          owner: ownerPubkey,
          program: item.program,
        })
      );

      tokenAccounts.push(item.tokenAccountPubkey.toBase58());
    }

    const serialized = tx.serialize({
      requireAllSignatures: false,
      verifySignatures: false,
    });

    return {
      batchIndex,
      accountCount: chunk.length,
      burnCount,
      estimatedReclaimSol: chunk.length * RENT_PER_TOKEN_ACCOUNT_SOL,
      transactionBase64: serialized.toString('base64'),
      tokenAccounts,
      blockhash: blockhashInfo.blockhash,
      lastValidBlockHeight: blockhashInfo.lastValidBlockHeight,
    };
  });
}

/**
 * Build a dust consolidation swap into SOL, USDC, or USDT via Jupiter v6 (mainnet-beta)
 * or a real wallet-signable SPL Memo preview transaction (devnet).
 */
export async function buildSweepToTargetTransaction(params: {
  owner: string;
  inputMint: string;
  inputSymbol?: string;
  rawAmount: string;
  targetSymbol: SweepTargetSymbol;
  network?: SolanaNetwork;
  slippageBps?: number;
  recentBlockhashOverride?: { blockhash: string; lastValidBlockHeight: number };
}): Promise<BuiltSweepResult> {
  const ownerPubkey = parsePubkey(params.owner, 'Solana wallet owner');
  const inputMintPubkey = parsePubkey(params.inputMint, 'input token mint');
  const rawAmount = parseNonNegativeBigInt(params.rawAmount);

  if (rawAmount <= BigInt(0)) {
    throw new ConsolidateActionError('Sweep amount must be greater than zero.', 400);
  }

  const normalizedTarget = normalizeSweepTargetSymbol(params.targetSymbol);
  if (!normalizedTarget) {
    throw new ConsolidateActionError(
      `Unsupported sweep target "${String(params.targetSymbol)}". Expected SOL, USDC, or USDT.`,
      400
    );
  }

  const target = getSweepTarget(normalizedTarget);
  const inputMintStr = inputMintPubkey.toBase58();
  const inputSymbol = (params.inputSymbol?.trim() || inputMintStr.slice(0, 6)).toUpperCase();

  if (inputMintStr === target.mint) {
    throw new ConsolidateActionError(
      `Cannot sweep ${inputSymbol} into ${target.symbol} — already the target currency.`,
      400
    );
  }

  const network = params.network ?? getSolanaNetwork();

  if (network === 'devnet') {
    const blockhashInfo =
      params.recentBlockhashOverride ??
      (await withSolanaRpcFallback('devnet', (conn) => conn.getLatestBlockhash('confirmed')));

    const memoText = `ORIVEN|SWEEP|INPUT=${inputSymbol}|MINT=${inputMintStr}|RAW=${rawAmount.toString()}|TARGET=${target.symbol}|SOURCE=COINGECKO`;
    const tx = new Transaction({
      feePayer: ownerPubkey,
      blockhash: blockhashInfo.blockhash,
      lastValidBlockHeight: blockhashInfo.lastValidBlockHeight,
    });

    tx.add(
      SystemProgram.transfer({
        fromPubkey: ownerPubkey,
        toPubkey: ownerPubkey,
        lamports: DEVNET_MEMO_LAMPORTS,
      }),
      new TransactionInstruction({
        programId: new PublicKey(MEMO_PROGRAM_ID),
        keys: [{ pubkey: ownerPubkey, isSigner: true, isWritable: false }],
        data: Buffer.from(memoText, 'utf8'),
      })
    );

    const serialized = tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString('base64');

    return {
      transactionBase64: serialized,
      mode: 'devnet-memo',
      inputMint: inputMintStr,
      inputSymbol,
      targetSymbol: target.symbol,
      targetMint: target.mint,
      quotedOutAmountUi: null,
      priceImpactPct: null,
      message: `Devnet consolidation preview ready: Sweep ${inputSymbol} → ${target.symbol}.`,
    };
  }

  // Mainnet Jupiter Swap API v1 Quote + Swap
  const slippageBps =
    typeof params.slippageBps === 'number' &&
    params.slippageBps >= 10 &&
    params.slippageBps <= 500
      ? Math.round(params.slippageBps)
      : 100;

  const jupBase = getJupiterSwapBaseUrl();
  const quoteUrl = new URL(`${jupBase}/quote`);
  quoteUrl.searchParams.set('inputMint', inputMintStr);
  quoteUrl.searchParams.set('outputMint', target.mint);
  quoteUrl.searchParams.set('amount', rawAmount.toString());
  quoteUrl.searchParams.set('slippageBps', String(slippageBps));

  const quoteRes = await fetchJupiterWithTimeout(quoteUrl.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!quoteRes.ok) {
    const errText = await quoteRes.text().catch(() => '');
    throw new ConsolidateActionError(
      `Jupiter quote failed (${quoteRes.status}): ${errText || 'No liquid route found'}`,
      502
    );
  }

  const quoteData = (await quoteRes.json()) as {
    error?: unknown;
    outAmount?: unknown;
    priceImpactPct?: unknown;
  };
  if (quoteData.error) {
    throw new ConsolidateActionError(`Jupiter quote error: ${String(quoteData.error)}`, 400);
  }

  const outAmountRaw =
    typeof quoteData.outAmount === 'string' && /^\d+$/.test(quoteData.outAmount)
      ? Number(quoteData.outAmount)
      : null;
  const quotedOutAmountUi =
    outAmountRaw !== null ? outAmountRaw / 10 ** target.decimals : null;
  const priceImpactPct =
    typeof quoteData.priceImpactPct === 'string' && Number.isFinite(Number(quoteData.priceImpactPct))
      ? Number(quoteData.priceImpactPct) * 100
      : null;

  const swapRes = await fetchJupiterWithTimeout(`${jupBase}/swap`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      quoteResponse: quoteData,
      userPublicKey: ownerPubkey.toBase58(),
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
    }),
  });

  if (!swapRes.ok) {
    const errText = await swapRes.text().catch(() => '');
    throw new ConsolidateActionError(
      `Jupiter swap build failed (${swapRes.status}): ${errText || 'upstream error'}`,
      502
    );
  }

  const swapData = (await swapRes.json()) as { swapTransaction?: unknown };
  if (typeof swapData.swapTransaction !== 'string' || !swapData.swapTransaction) {
    throw new ConsolidateActionError(
      'Jupiter swap response did not include a serialized transaction.',
      502
    );
  }

  const outLabel =
    quotedOutAmountUi !== null
      ? ` (~${quotedOutAmountUi.toFixed(target.symbol === 'SOL' ? 4 : 2)} ${target.symbol})`
      : '';

  return {
    transactionBase64: swapData.swapTransaction,
    mode: 'mainnet-jupiter',
    inputMint: inputMintStr,
    inputSymbol,
    targetSymbol: target.symbol,
    targetMint: target.mint,
    quotedOutAmountUi,
    priceImpactPct,
    message: `Mainnet Jupiter sweep ready: ${inputSymbol} → ${target.symbol}${outLabel}.`,
  };
}

/**
 * Build a Solana Blink trade transaction for `/api/actions/trade` (buy/sell token vs USDC).
 */
export async function buildBlinkTradeTransaction(params: {
  account: string;
  side: 'buy' | 'sell';
  mint: string;
  symbol: string;
  amount: number;
  decimals: number;
  refPriceUsd: number | null;
  network?: SolanaNetwork;
  recentBlockhashOverride?: { blockhash: string; lastValidBlockHeight: number };
}): Promise<{ transaction: string; message: string; mode: 'devnet-memo' | 'mainnet-jupiter' }> {
  const ownerPubkey = parsePubkey(params.account, 'Solana wallet account');
  const mintPubkey = parsePubkey(params.mint, 'Solana token mint');

  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new ConsolidateActionError('Trade amount must be a positive number.', 400);
  }

  const network = params.network ?? getSolanaNetwork();
  const mintStr = mintPubkey.toBase58();
  const symbol = params.symbol.trim().toUpperCase() || mintStr.slice(0, 6);

  if (network === 'devnet') {
    const blockhashInfo =
      params.recentBlockhashOverride ??
      (await withSolanaRpcFallback('devnet', (conn) => conn.getLatestBlockhash('confirmed')));

    const refUsd =
      params.refPriceUsd !== null && Number.isFinite(params.refPriceUsd)
        ? params.refPriceUsd < 1
          ? params.refPriceUsd.toFixed(6)
          : params.refPriceUsd.toFixed(2)
        : 'N/A';

    const memoText = `ORIVEN|${params.side.toUpperCase()}|${params.amount} ${symbol}|MINT=${mintStr}|REF_USD=${refUsd}|SOURCE=COINGECKO`;
    const tx = new Transaction({
      feePayer: ownerPubkey,
      blockhash: blockhashInfo.blockhash,
      lastValidBlockHeight: blockhashInfo.lastValidBlockHeight,
    });

    tx.add(
      SystemProgram.transfer({
        fromPubkey: ownerPubkey,
        toPubkey: ownerPubkey,
        lamports: DEVNET_MEMO_LAMPORTS,
      }),
      new TransactionInstruction({
        programId: new PublicKey(MEMO_PROGRAM_ID),
        keys: [{ pubkey: ownerPubkey, isSigner: true, isWritable: false }],
        data: Buffer.from(memoText, 'utf8'),
      })
    );

    const serialized = tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString('base64');

    return {
      transaction: serialized,
      message: `Oriven Devnet preview ready: ${params.side === 'buy' ? 'Buy' : 'Sell'} ${params.amount} ${symbol}.`,
      mode: 'devnet-memo',
    };
  }

  // Mainnet Jupiter trade vs USDC
  if (mintStr === USDC_MINT) {
    throw new ConsolidateActionError('Cannot swap USDC for USDC on mainnet.', 400);
  }

  if (params.side === 'sell') {
    const scaled = Math.round(params.amount * 10 ** params.decimals);
    if (!Number.isSafeInteger(scaled) || scaled <= 0) {
      throw new ConsolidateActionError('Trade amount is out of supported atomic bounds.', 400);
    }
    const rawAmount = BigInt(scaled);
    const sweep = await buildSweepToTargetTransaction({
      owner: ownerPubkey.toBase58(),
      inputMint: mintStr,
      inputSymbol: symbol,
      rawAmount: rawAmount.toString(),
      targetSymbol: 'USDC',
      network: 'mainnet-beta',
    });
    return {
      transaction: sweep.transactionBase64,
      message: sweep.message,
      mode: sweep.mode,
    };
  }

  // Buy with USDC
  if (params.refPriceUsd === null || !Number.isFinite(params.refPriceUsd) || params.refPriceUsd <= 0) {
    throw new ConsolidateActionError(
      `Cannot quote USDC input for buying ${symbol} without a live CoinGecko USD price.`,
      503
    );
  }

  const usdcScaled = Math.round(
    params.amount * params.refPriceUsd * 10 ** SWEEP_TARGETS.USDC.decimals
  );
  if (!Number.isSafeInteger(usdcScaled) || usdcScaled <= 0) {
    throw new ConsolidateActionError('Trade USD value is out of supported atomic bounds.', 400);
  }
  const usdcAtomic = BigInt(usdcScaled);

  const jupBase = getJupiterSwapBaseUrl();
  const quoteUrl = new URL(`${jupBase}/quote`);
  quoteUrl.searchParams.set('inputMint', USDC_MINT);
  quoteUrl.searchParams.set('outputMint', mintStr);
  quoteUrl.searchParams.set('amount', usdcAtomic.toString());
  quoteUrl.searchParams.set('slippageBps', '75');

  const quoteRes = await fetchJupiterWithTimeout(quoteUrl.toString(), {
    headers: { Accept: 'application/json' },
  });
  if (!quoteRes.ok) {
    throw new ConsolidateActionError(`Jupiter quote failed (${quoteRes.status}).`, 502);
  }
  const quoteResponse = (await quoteRes.json()) as Record<string, unknown>;
  if (quoteResponse.error) {
    throw new ConsolidateActionError(`Jupiter quote error: ${String(quoteResponse.error)}`, 400);
  }

  const swapRes = await fetchJupiterWithTimeout(`${jupBase}/swap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      quoteResponse,
      userPublicKey: ownerPubkey.toBase58(),
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
    }),
  });
  if (!swapRes.ok) {
    throw new ConsolidateActionError(`Jupiter swap failed (${swapRes.status}).`, 502);
  }
  const swapData = (await swapRes.json()) as { swapTransaction?: unknown };
  if (typeof swapData.swapTransaction !== 'string' || !swapData.swapTransaction) {
    throw new ConsolidateActionError('Jupiter did not return a swap transaction.', 502);
  }

  return {
    transaction: swapData.swapTransaction,
    message: `Oriven Mainnet swap ready: Buy ${params.amount} ${symbol} via Jupiter.`,
    mode: 'mainnet-jupiter',
  };
}
