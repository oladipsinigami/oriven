import { PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  InvalidWalletAddressError,
  classifyWalletHolding,
  computeWalletScanSummary,
  estimateRealizableExitValue,
  parseTokenAccountEntry,
  scanSolanaWallet,
} from '@/lib/wallet-scanner';
import { RENT_PER_TOKEN_ACCOUNT_SOL, USDC_MINT } from '@/lib/solana-constants';
import type { MultiTokenMarketData } from '@/lib/oriven-coingecko';

const WIF_MINT = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';
const DEAD_MINT = '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr';
const DUST_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const FAKE_ATA_1 = '51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j';
const FAKE_ATA_2 = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const FAKE_ATA_3 = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const FAKE_ATA_4 = '2zMMhcVQEXDtdE4vsFS7S7D5oUodfJHE8vd1gnBouauv';

describe('wallet-scanner', () => {
  it('parses SPL Token and Token-2022 parsed RPC entries accurately', () => {
    const parsedSpl = parseTokenAccountEntry(
      {
        pubkey: new PublicKey(FAKE_ATA_1),
        account: {
          lamports: 2_039_280,
          data: {
            parsed: {
              info: {
                mint: WIF_MINT,
                state: 'initialized',
                tokenAmount: {
                  amount: '1500000',
                  decimals: 6,
                  uiAmount: 1.5,
                },
              },
            },
          },
        },
      },
      'spl-token'
    );

    expect(parsedSpl).toEqual({
      tokenAccount: FAKE_ATA_1,
      mint: WIF_MINT,
      program: 'spl-token',
      rawAmount: '1500000',
      decimals: 6,
      uiAmount: 1.5,
      rentSol: 2_039_280 / LAMPORTS_PER_SOL,
      isFrozen: false,
    });

    const parsedFrozen2022 = parseTokenAccountEntry(
      {
        pubkey: new PublicKey(FAKE_ATA_2),
        account: {
          lamports: 2_074_080,
          data: {
            parsed: {
              info: {
                mint: DEAD_MINT,
                state: 'frozen',
                tokenAmount: {
                  amount: '0',
                  decimals: 9,
                  uiAmount: 0,
                },
              },
            },
          },
        },
      },
      'token-2022'
    );
    expect(parsedFrozen2022?.program).toBe('token-2022');
    expect(parsedFrozen2022?.isFrozen).toBe(true);
  });

  it('classifies holdings deterministically into the 4 actionable buckets', () => {
    // 1. empty_rent
    const empty = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_1,
        mint: DEAD_MINT,
        program: 'spl-token',
        rawAmount: '0',
        decimals: 6,
        uiAmount: 0,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: false,
      },
      undefined
    );
    expect(empty.bucket).toBe('empty_rent');
    expect(empty.canCloseForRent).toBe(true);
    expect(empty.canSweep).toBe(false);

    // 2. dead_or_risky (low liquidity < $5k)
    const deadMarket: MultiTokenMarketData = {
      mint: DEAD_MINT,
      symbol: 'RUG',
      name: 'Rug Coin',
      decimals: 6,
      imageUrl: null,
      priceUsd: 0.001,
      liquidityUsd: 450,
      volume24hUsd: 20,
      fetchedAt: Date.now(),
    };
    const dead = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_2,
        mint: DEAD_MINT,
        program: 'spl-token',
        rawAmount: '5000000000',
        decimals: 6,
        uiAmount: 5000,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: false,
      },
      deadMarket
    );
    expect(dead.bucket).toBe('dead_or_risky');
    expect(dead.canCloseForRent).toBe(true);
    expect(dead.canSweep).toBe(false);

    // 3. liquid_dust ($5k+ liquidity, $0.05 <= value < $25)
    const dustMarket: MultiTokenMarketData = {
      mint: DUST_MINT,
      symbol: 'BONK',
      name: 'Bonk',
      decimals: 5,
      imageUrl: null,
      priceUsd: 0.00002,
      liquidityUsd: 4_500_000,
      volume24hUsd: 900_000,
      fetchedAt: Date.now(),
    };
    const dust = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_3,
        mint: DUST_MINT,
        program: 'spl-token',
        rawAmount: '25000000000',
        decimals: 5,
        uiAmount: 250_000,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: false,
      },
      dustMarket
    );
    expect(dust.bucket).toBe('liquid_dust');
    expect(dust.valueUsd).toBeCloseTo(5.0, 2);
    expect(dust.canSweep).toBe(true);
    expect(dust.canCloseForRent).toBe(false);

    // 4. core_holding (USDC or >= $25)
    const usdcCore = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_4,
        mint: USDC_MINT,
        program: 'spl-token',
        rawAmount: '10000000',
        decimals: 6,
        uiAmount: 10,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: false,
      },
      {
        mint: USDC_MINT,
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
        imageUrl: null,
        priceUsd: 1,
        liquidityUsd: 90_000_000,
        volume24hUsd: 50_000_000,
        fetchedAt: Date.now(),
      }
    );
    expect(usdcCore.bucket).toBe('core_holding');
    expect(usdcCore.canSweep).toBe(false);
    expect(usdcCore.canCloseForRent).toBe(false);

    // Summary totals
    const summary = computeWalletScanSummary([empty, dead, dust, usdcCore], 150, 150);
    expect(summary.emptyRentCount).toBe(1);
    expect(summary.deadOrRiskyCount).toBe(1);
    expect(summary.liquidDustCount).toBe(1);
    expect(summary.coreHoldingCount).toBe(1);
    expect(summary.totalReclaimableSol).toBeCloseTo(RENT_PER_TOKEN_ACCOUNT_SOL * 2, 6);
    expect(summary.totalReclaimableUsd).toBeCloseTo(RENT_PER_TOKEN_ACCOUNT_SOL * 2 * 150, 4);
    expect(summary.sweepableDustUsd).toBeCloseTo(5.0, 2);
    expect(summary.coreHoldingsUsd).toBeCloseTo(10.0, 2);
    expect(summary.totalPortfolioUsd).toBeCloseTo(165.0, 2);
  });

  it('rejects frozen accounts from rent closure or sweeping', () => {
    const frozen = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_1,
        mint: DEAD_MINT,
        program: 'token-2022',
        rawAmount: '0',
        decimals: 6,
        uiAmount: 0,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: true,
      },
      undefined
    );
    expect(frozen.bucket).toBe('empty_rent');
    expect(frozen.canCloseForRent).toBe(false);
  });

  it('protects Solana NFTs (0 decimals, qty 1) and pricing-failed holdings from burn or sweep', () => {
    const nftHolding = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_1,
        mint: DEAD_MINT,
        program: 'spl-token',
        rawAmount: '1',
        decimals: 0,
        uiAmount: 1,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: false,
      },
      undefined
    );
    expect(nftHolding.bucket).toBe('core_holding');
    expect(nftHolding.canCloseForRent).toBe(false);
    expect(nftHolding.canSweep).toBe(false);
    expect(nftHolding.bucketReason).toContain('NFT');

    const rateLimitedHolding = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_2,
        mint: WIF_MINT,
        program: 'spl-token',
        rawAmount: '500000000',
        decimals: 6,
        uiAmount: 500,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: false,
      },
      undefined,
      { pricingFailed: true }
    );
    expect(rateLimitedHolding.bucket).toBe('core_holding');
    expect(rateLimitedHolding.canCloseForRent).toBe(false);
    expect(rateLimitedHolding.canSweep).toBe(false);
  });

  it('applies transparent AMM liquidity-depth haircuts when a bag is large relative to pool reserve', () => {
    // 1. Bag of $5,000 in a $10,000 pool (quote reserve = $5,000 -> impactRatio = 1.0 -> 50% haircut)
    const thinPoolBag = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_1,
        mint: WIF_MINT,
        program: 'spl-token',
        rawAmount: '5000000000',
        decimals: 6,
        uiAmount: 5000,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: false,
      },
      {
        mint: WIF_MINT,
        symbol: 'THIN',
        name: 'Thin Pool Coin',
        decimals: 6,
        imageUrl: null,
        priceUsd: 1,
        liquidityUsd: 10_000,
        volume24hUsd: 2_500,
        fetchedAt: Date.now(),
      }
    );
    expect(thinPoolBag.bucket).toBe('core_holding');
    expect(thinPoolBag.valueUsd).toBeCloseTo(5_000, 2);
    expect(thinPoolBag.realizableValueUsd).toBeCloseTo(2_500, 2);
    expect(thinPoolBag.liquidityHaircutUsd).toBeCloseTo(2_500, 2);
    expect(thinPoolBag.bucketReason).toContain('Thin exit depth');
    expect(thinPoolBag.bucketReason).toContain('50%');

    // 2. Massive $50,000 paper bag in a $10,000 pool (quote reserve $5,000) -> capped below $5,000
    const whaleOverhang = estimateRealizableExitValue({
      mint: WIF_MINT,
      bucket: 'core_holding',
      valueUsd: 50_000,
      liquidityUsd: 10_000,
    });
    expect(whaleOverhang.realizableValueUsd).toBeLessThan(5_000);
    expect(whaleOverhang.realizableValueUsd).toBeCloseTo(50_000 / 11, 2);
    expect(whaleOverhang.liquidityHaircutUsd).toBeCloseTo(50_000 - 50_000 / 11, 2);

    // 3. $500 paper bag with ZERO indexed DEX liquidity -> protected from auto-burn, 0 realizable
    const zeroLiqCore = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_2,
        mint: DEAD_MINT,
        program: 'spl-token',
        rawAmount: '500000000',
        decimals: 6,
        uiAmount: 500,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: false,
      },
      {
        mint: DEAD_MINT,
        symbol: 'GHOST',
        name: 'Ghost Liquidity Coin',
        decimals: 6,
        imageUrl: null,
        priceUsd: 1,
        liquidityUsd: null,
        volume24hUsd: 0,
        fetchedAt: Date.now(),
      }
    );
    expect(zeroLiqCore.bucket).toBe('core_holding');
    expect(zeroLiqCore.realizableValueUsd).toBe(0);
    expect(zeroLiqCore.liquidityHaircutUsd).toBeCloseTo(500, 2);
    expect(zeroLiqCore.bucketReason).toContain('no indexed DEX liquidity');

    // 4. Core stablecoin (USDC) is exempt from single-pool haircut
    const usdcEstimate = estimateRealizableExitValue({
      mint: USDC_MINT,
      bucket: 'core_holding',
      valueUsd: 50_000,
      liquidityUsd: 10_000,
    });
    expect(usdcEstimate.realizableValueUsd).toBe(50_000);
    expect(usdcEstimate.liquidityHaircutUsd).toBe(0);

    // 5. Summary reconciles paper = realizable + haircut + trapped with zero double-counting
    const summary = computeWalletScanSummary([thinPoolBag, zeroLiqCore], 100, 150);
    expect(summary.totalPortfolioUsd).toBeCloseTo(5_600, 2);
    expect(summary.realizablePortfolioUsd).toBeCloseTo(2_600, 2);
    expect(summary.liquidityHaircutUsd).toBeCloseTo(3_000, 2);
    expect((summary.realizablePortfolioUsd ?? 0) + (summary.liquidityHaircutUsd ?? 0)).toBeCloseTo(
      summary.totalPortfolioUsd,
      4
    );

    // 6. Frozen core holding (even USDC) is routed to trappedPaperUsd, NOT pool-slippage haircut
    const frozenUsdc = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_3,
        mint: USDC_MINT,
        program: 'spl-token',
        rawAmount: '500000000',
        decimals: 6,
        uiAmount: 500,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: true,
      },
      {
        mint: USDC_MINT,
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
        imageUrl: null,
        priceUsd: 1,
        liquidityUsd: 90_000_000,
        volume24hUsd: 50_000_000,
        fetchedAt: Date.now(),
      }
    );
    expect(frozenUsdc.bucket).toBe('core_holding');
    expect(frozenUsdc.isFrozen).toBe(true);
    expect(frozenUsdc.realizableValueUsd).toBe(0);
    expect(frozenUsdc.liquidityHaircutUsd).toBe(0);
    expect(frozenUsdc.bucketReason).toContain('frozen');

    const frozenSummary = computeWalletScanSummary([frozenUsdc], 100, 150);
    expect(frozenSummary.realizablePortfolioUsd).toBeCloseTo(100, 2);
    expect(frozenSummary.liquidityHaircutUsd).toBeCloseTo(0, 2);
    expect(frozenSummary.trappedPaperUsd).toBeCloseTo(500, 2);

    // 7. Split accounts for the same mint use combinedMintValueUsd so AMM impact cannot be gamed
    const splitA = classifyWalletHolding(
      {
        tokenAccount: FAKE_ATA_1,
        mint: WIF_MINT,
        program: 'spl-token',
        rawAmount: '2500000000',
        decimals: 6,
        uiAmount: 2500,
        rentSol: RENT_PER_TOKEN_ACCOUNT_SOL,
        isFrozen: false,
      },
      {
        mint: WIF_MINT,
        symbol: 'THIN',
        name: 'Thin Pool Coin',
        decimals: 6,
        imageUrl: null,
        priceUsd: 1,
        liquidityUsd: 10_000,
        volume24hUsd: 2_500,
        fetchedAt: Date.now(),
      },
      { combinedMintValueUsd: 5_000 }
    );
    // Combined $5,000 against $5,000 quote reserve => impactRatio = 1.0 => 50% haircut => $1,250 each
    expect(splitA.realizableValueUsd).toBeCloseTo(1_250, 2);
    expect(splitA.liquidityHaircutUsd).toBeCloseTo(1_250, 2);
  });

  it('throws InvalidWalletAddressError on malformed wallet addresses', async () => {
    await expect(scanSolanaWallet('not-a-valid-pubkey')).rejects.toThrow(
      InvalidWalletAddressError
    );
  });
});
