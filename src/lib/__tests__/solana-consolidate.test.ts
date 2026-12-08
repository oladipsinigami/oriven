import { Keypair, PublicKey, Transaction } from '@solana/web3.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getActionsJson } from '@/app/actions.json/route';
import {
  GET as getTradeAction,
  OPTIONS as optionsTradeAction,
  POST as postTradeAction,
} from '@/app/api/actions/trade/route';
import { POST as postReclaimRoute } from '@/app/api/wallet/reclaim/route';
import { POST as postSweepRoute } from '@/app/api/wallet/sweep/route';
import {
  ConsolidateActionError,
  MAX_ACCOUNTS_PER_RECLAIM_TX,
  MAX_U64,
  buildReclaimRentTransactions,
  buildSweepToTargetTransaction,
  createSplBurnInstruction,
  createSplCloseAccountInstruction,
} from '@/lib/solana-consolidate';
import {
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  USDC_MINT,
  USDT_MINT,
  WRAPPED_SOL_MINT,
} from '@/lib/solana-constants';
import { resetOrivenCoinGeckoCaches } from '@/lib/oriven-coingecko';

const FAKE_BLOCKHASH = '11111111111111111111111111111111';
const WIF_MINT = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';

describe('solana-consolidate & Oriven Blinks', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetOrivenCoinGeckoCaches();
    process.env.NEXT_PUBLIC_SOLANA_NETWORK = 'devnet';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
    resetOrivenCoinGeckoCaches();
  });

  it('encodes exact SPL Token and Token-2022 Burn (opcode 8) and CloseAccount (opcode 9) byte layouts', () => {
    const owner = Keypair.generate().publicKey;
    const tokenAccount = Keypair.generate().publicKey;
    const mint = new PublicKey(WIF_MINT);

    const burnIx = createSplBurnInstruction({
      tokenAccount,
      mint,
      owner,
      rawAmount: BigInt(1_500_000),
      program: 'spl-token',
    });

    expect(burnIx.programId.toBase58()).toBe(SPL_TOKEN_PROGRAM_ID);
    expect(burnIx.data.length).toBe(9);
    expect(burnIx.data.readUInt8(0)).toBe(8);
    expect(burnIx.data.readBigUInt64LE(1)).toBe(BigInt(1_500_000));
    expect(burnIx.keys.map((k) => k.pubkey.toBase58())).toEqual([
      tokenAccount.toBase58(),
      mint.toBase58(),
      owner.toBase58(),
    ]);
    expect(burnIx.keys[2].isSigner).toBe(true);

    const closeIx = createSplCloseAccountInstruction({
      tokenAccount,
      destination: owner,
      owner,
      program: 'token-2022',
    });

    expect(closeIx.programId.toBase58()).toBe(TOKEN_2022_PROGRAM_ID);
    expect(closeIx.data.length).toBe(1);
    expect(closeIx.data.readUInt8(0)).toBe(9);
    expect(closeIx.keys.map((k) => k.pubkey.toBase58())).toEqual([
      tokenAccount.toBase58(),
      owner.toBase58(),
      owner.toBase58(),
    ]);
  });

  it('chunks rent-reclaim transactions into batches of max 10 accounts and stays below 1232-byte MTU', async () => {
    const owner = Keypair.generate().publicKey.toBase58();
    const items = Array.from({ length: 12 }, (_, idx) => ({
      tokenAccount: Keypair.generate().publicKey.toBase58(),
      mint: Keypair.generate().publicKey.toBase58(),
      rawAmount: idx % 2 === 0 ? '0' : '500000',
      program: (idx % 3 === 0 ? 'token-2022' : 'spl-token') as 'spl-token' | 'token-2022',
    }));

    const batches = await buildReclaimRentTransactions({
      owner,
      items,
      network: 'devnet',
      recentBlockhashOverride: { blockhash: FAKE_BLOCKHASH, lastValidBlockHeight: 100 },
    });

    expect(batches).toHaveLength(2);
    expect(batches[0].accountCount).toBe(MAX_ACCOUNTS_PER_RECLAIM_TX);
    expect(batches[0].burnCount).toBe(5);
    expect(batches[1].accountCount).toBe(2);

    // Verify serialized wire size < 1232 bytes and deserializes cleanly
    for (const batch of batches) {
      const rawBytes = Buffer.from(batch.transactionBase64, 'base64');
      expect(rawBytes.length).toBeLessThan(1232);
      const tx = Transaction.from(rawBytes);
      expect(tx.feePayer?.toBase58()).toBe(owner);
      expect(tx.instructions.length).toBe(batch.accountCount + batch.burnCount);
    }
  });

  it('builds devnet sweep preview and mainnet Jupiter v6 sweep transactions into SOL, USDC, or USDT', async () => {
    const owner = Keypair.generate().publicKey.toBase58();

    // Devnet preview into USDT
    const devnetRes = await buildSweepToTargetTransaction({
      owner,
      inputMint: WIF_MINT,
      inputSymbol: 'WIF',
      rawAmount: '2000000',
      targetSymbol: 'USDT',
      network: 'devnet',
      recentBlockhashOverride: { blockhash: FAKE_BLOCKHASH, lastValidBlockHeight: 100 },
    });

    expect(devnetRes.mode).toBe('devnet-memo');
    expect(devnetRes.targetMint).toBe(USDT_MINT);
    const decodedTx = Transaction.from(Buffer.from(devnetRes.transactionBase64, 'base64'));
    expect(decodedTx.instructions).toHaveLength(2);
    expect(decodedTx.instructions[1].data.toString('utf8')).toContain('ORIVEN|SWEEP|INPUT=WIF');

    // Reject sweeping SOL into SOL
    await expect(
      buildSweepToTargetTransaction({
        owner,
        inputMint: WRAPPED_SOL_MINT,
        rawAmount: '1000000',
        targetSymbol: 'SOL',
        network: 'devnet',
        recentBlockhashOverride: { blockhash: FAKE_BLOCKHASH, lastValidBlockHeight: 100 },
      })
    ).rejects.toThrow(ConsolidateActionError);

    // Mainnet Jupiter Swap API v1 mock into USDC
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('lite-api.jup.ag/swap/v1/quote')) {
        expect(url).toContain(`outputMint=${USDC_MINT}`);
        return new Response(
          JSON.stringify({
            inputMint: WIF_MINT,
            outputMint: USDC_MINT,
            outAmount: '4250000',
            priceImpactPct: '0.002',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('lite-api.jup.ag/swap/v1/swap')) {
        return new Response(
          JSON.stringify({ swapTransaction: 'AQIDBA==' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const mainnetRes = await buildSweepToTargetTransaction({
      owner,
      inputMint: WIF_MINT,
      inputSymbol: 'WIF',
      rawAmount: '25000000',
      targetSymbol: 'USDC',
      network: 'mainnet-beta',
    });

    expect(mainnetRes.mode).toBe('mainnet-jupiter');
    expect(mainnetRes.quotedOutAmountUi).toBeCloseTo(4.25, 2);
    expect(mainnetRes.transactionBase64).toBe('AQIDBA==');
  });

  it('serves spec-compliant Solana Actions v2.1.3 /actions.json and /api/actions/trade GET/OPTIONS/POST', async () => {
    const actionsRes = await getActionsJson();
    expect(actionsRes.status).toBe(200);
    expect(actionsRes.headers.get('x-action-version')).toBe('2.1.3');
    const actionsJson = await actionsRes.json();
    expect(actionsJson.rules[0].pathPattern).toBe('/api/actions/**');

    const optRes = await optionsTradeAction();
    expect(optRes.status).toBe(200);
    expect(optRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(optRes.headers.get('x-action-version')).toBe('2.1.3');

    // Mock CoinGecko X-Ray for GET /api/actions/trade
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('?include=top_pools')) {
          return new Response(
            JSON.stringify({
              data: {
                attributes: {
                  symbol: 'WIF',
                  name: 'dogwifhat',
                  decimals: 6,
                  price_usd: '0.125',
                  total_reserve_in_usd: '2400000',
                  volume_usd: { h24: '500000' },
                },
                relationships: { top_pools: { data: [] } },
              },
              included: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/info')) {
          return new Response(
            JSON.stringify({
              data: {
                attributes: {
                  gt_score: 84,
                  mint_authority: 'no',
                  freeze_authority: 'no',
                  holders: {
                    count: 265000,
                    distribution_percentage: { top_10: '45.0', rest: '30.0' },
                  },
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('{}', { status: 404 });
      })
    );

    const getRes = await getTradeAction(
      new Request(`http://localhost:3000/api/actions/trade?side=buy&mint=${WIF_MINT}&amount=2`)
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('x-action-version')).toBe('2.1.3');
    const getBody = await getRes.json();
    expect(getBody.title).toContain('Oriven X-Ray');
    expect(getBody.description).toContain('Top 10 own 45.0%');
    expect(getBody.description).toContain('Data by CoinGecko');

    // Reject missing account on POST
    const badPost = await postTradeAction(
      new Request(`http://localhost:3000/api/actions/trade?side=buy&mint=${WIF_MINT}&amount=2`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
    );
    expect(badPost.status).toBe(400);
  });

  it('rejects u64 overflow, duplicate token accounts, non-string targets, and malformed JSON cleanly with 400', async () => {
    const owner = Keypair.generate().publicKey.toBase58();
    const ata = Keypair.generate().publicKey.toBase58();
    const mint = Keypair.generate().publicKey.toBase58();

    // u64 overflow -> ConsolidateActionError (400), not RangeError
    await expect(
      buildReclaimRentTransactions({
        owner,
        network: 'devnet',
        recentBlockhashOverride: { blockhash: FAKE_BLOCKHASH, lastValidBlockHeight: 100 },
        items: [
          {
            tokenAccount: ata,
            mint,
            rawAmount: (MAX_U64 + BigInt(1)).toString(),
            program: 'spl-token',
          },
        ],
      })
    ).rejects.toThrow(ConsolidateActionError);

    // Duplicate token account -> ConsolidateActionError (400)
    await expect(
      buildReclaimRentTransactions({
        owner,
        network: 'devnet',
        recentBlockhashOverride: { blockhash: FAKE_BLOCKHASH, lastValidBlockHeight: 100 },
        items: [
          { tokenAccount: ata, mint, rawAmount: '0', program: 'spl-token' },
          { tokenAccount: ata, mint, rawAmount: '0', program: 'spl-token' },
        ],
      })
    ).rejects.toThrow(ConsolidateActionError);

    // Worst-case 10 accounts ALL burning MAX_U64 + mixed SPL/Token-2022 stays under 1232 bytes
    const worst10 = Array.from({ length: 10 }, (_, idx) => ({
      tokenAccount: Keypair.generate().publicKey.toBase58(),
      mint: Keypair.generate().publicKey.toBase58(),
      rawAmount: MAX_U64.toString(),
      program: (idx % 2 === 0 ? 'spl-token' : 'token-2022') as 'spl-token' | 'token-2022',
    }));
    const worstBatches = await buildReclaimRentTransactions({
      owner,
      network: 'devnet',
      recentBlockhashOverride: { blockhash: FAKE_BLOCKHASH, lastValidBlockHeight: 100 },
      items: worst10,
    });
    expect(worstBatches).toHaveLength(1);
    expect(Buffer.from(worstBatches[0].transactionBase64, 'base64').length).toBeLessThan(1232);

    // Lowercase targetSymbol ('usdc') normalizes cleanly instead of crashing
    const lowerRes = await buildSweepToTargetTransaction({
      owner,
      inputMint: WIF_MINT,
      rawAmount: '1000000',
      targetSymbol: 'usdc' as 'USDC',
      network: 'devnet',
      recentBlockhashOverride: { blockhash: FAKE_BLOCKHASH, lastValidBlockHeight: 100 },
    });
    expect(lowerRes.targetSymbol).toBe('USDC');
    expect(lowerRes.targetMint).toBe(USDC_MINT);

    // Malformed & null JSON on /api/wallet/reclaim and /api/wallet/sweep -> 400
    const badReclaimJson = await postReclaimRoute(
      new Request('http://localhost:3000/api/wallet/reclaim', { method: 'POST', body: '{bad' })
    );
    expect(badReclaimJson.status).toBe(400);

    const nullReclaimJson = await postReclaimRoute(
      new Request('http://localhost:3000/api/wallet/reclaim', { method: 'POST', body: 'null' })
    );
    expect(nullReclaimJson.status).toBe(400);

    const badSweepJson = await postSweepRoute(
      new Request('http://localhost:3000/api/wallet/sweep', { method: 'POST', body: '{bad' })
    );
    expect(badSweepJson.status).toBe(400);

    const numericTargetSweep = await postSweepRoute(
      new Request('http://localhost:3000/api/wallet/sweep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner,
          inputMint: WIF_MINT,
          rawAmount: '1000000',
          targetSymbol: 123,
          network: 'devnet',
        }),
      })
    );
    expect(numericTargetSweep.status).toBe(400);
  });
});
