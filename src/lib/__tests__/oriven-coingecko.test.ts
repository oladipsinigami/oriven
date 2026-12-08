import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  InvalidTokenInputError,
  TokenNotFoundError,
  classifyHolderTrend,
  computeOwnershipVerdict,
  getCoinGeckoConfig,
  getCorePrices,
  getSolanaTokensBatch,
  getSolanaTokensBatchWithStatus,
  getTokenOwnershipXRay,
  resetOrivenCoinGeckoCaches,
  searchSolanaTokens,
} from '@/lib/oriven-coingecko';

const WIF_MINT = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm';
const WIF_POOL = 'EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKkirfPm5eyMx';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeFullSixEndpointMock(overrides?: {
  infoStatus?: number;
  topHoldersStatus?: number;
  holdersChartStatus?: number;
  tradesStatus?: number;
  ohlcvStatus?: number;
  holdersChartList?: Array<[string, number]>;
}) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.includes(`/tokens/${WIF_MINT}?include=top_pools`)) {
      return makeJsonResponse({
        data: {
          attributes: {
            address: WIF_MINT,
            name: 'dogwifhat',
            symbol: '$WIF',
            decimals: 6,
            image_url: 'https://example.com/wif.jpg',
            coingecko_coin_id: 'dogwifcoin',
            price_usd: '0.125',
            fdv_usd: '125000000',
            market_cap_usd: '125000000',
            total_reserve_in_usd: '2400000',
            volume_usd: { h24: '550000' },
          },
          relationships: {
            top_pools: { data: [{ id: `solana_${WIF_POOL}`, type: 'pool' }] },
          },
        },
        included: [
          {
            id: `solana_${WIF_POOL}`,
            type: 'pool',
            attributes: {
              address: WIF_POOL,
              name: '$WIF / SOL',
              pool_created_at: '2023-11-20T00:00:00Z',
              reserve_in_usd: '2400000',
              volume_usd: { h24: '550000' },
              price_change_percentage: { h24: '4.5' },
            },
          },
        ],
      });
    }

    if (url.includes(`/tokens/${WIF_MINT}/info`)) {
      if (overrides?.infoStatus && overrides.infoStatus !== 200) {
        return makeJsonResponse({ error: 'not found' }, overrides.infoStatus);
      }
      return makeJsonResponse({
        data: {
          attributes: {
            gt_score: 84,
            mint_authority: 'no',
            freeze_authority: 'no',
            is_honeypot: 'no',
            developer_holding_percentage: '0.0',
            holders: {
              count: 265000,
              last_updated: '2026-12-08T10:00:00Z',
              distribution_percentage: {
                top_10: '42.5',
                '11_20': '11.5',
                '21_40': '14.0',
                rest: '32.0',
              },
            },
          },
        },
      });
    }

    if (url.includes(`/tokens/${WIF_MINT}/top_holders`)) {
      if (overrides?.topHoldersStatus && overrides.topHoldersStatus !== 200) {
        return makeJsonResponse({ error: 'not found' }, overrides.topHoldersStatus);
      }
      return makeJsonResponse({
        data: {
          attributes: {
            holders: [
              {
                rank: 1,
                address: '51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j',
                label: 'Raydium Vault',
                amount: '175000000',
                percentage: '17.5',
                value: '21875000',
              },
              {
                rank: 2,
                address: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
                label: null,
                amount: '100000000',
                percentage: '10.0',
                value: '12500000',
              },
            ],
          },
        },
      });
    }

    if (url.includes(`/tokens/${WIF_MINT}/holders_chart`)) {
      if (overrides?.holdersChartStatus && overrides.holdersChartStatus !== 200) {
        return makeJsonResponse({ error: 'not found' }, overrides.holdersChartStatus);
      }
      const list = overrides?.holdersChartList ?? [
        ['2026-11-10T00:00:00.000Z', 240000],
        ['2026-11-24T00:00:00.000Z', 255000],
        ['2026-12-08T00:00:00.000Z', 265000],
      ];
      return makeJsonResponse({
        data: {
          attributes: {
            token_holders_list: list,
          },
        },
      });
    }

    if (url.includes(`/tokens/${WIF_MINT}/trades`)) {
      if (overrides?.tradesStatus && overrides.tradesStatus !== 200) {
        return makeJsonResponse({ error: 'not found' }, overrides.tradesStatus);
      }
      return makeJsonResponse({
        data: [
          {
            attributes: {
              tx_hash: 'tx1',
              block_timestamp: '2026-12-08T10:20:00Z',
              kind: 'buy',
              volume_in_usd: '12000',
              tx_from_address: 'Buyer11111111111111111111111111111111111111',
              pool_dex: 'raydium',
              is_anomalous: false,
            },
          },
          {
            attributes: {
              tx_hash: 'tx2',
              block_timestamp: '2026-12-08T10:19:00Z',
              kind: 'sell',
              volume_in_usd: '4000',
              tx_from_address: 'Seller1111111111111111111111111111111111111',
              pool_dex: 'orca',
              is_anomalous: false,
            },
          },
        ],
      });
    }

    if (url.includes(`/pools/${WIF_POOL}/ohlcv/day`)) {
      if (overrides?.ohlcvStatus && overrides.ohlcvStatus !== 200) {
        return makeJsonResponse({ error: 'not found' }, overrides.ohlcvStatus);
      }
      // Deliberately newest-first like live CoinGecko response to verify chronological sort
      return makeJsonResponse({
        data: {
          attributes: {
            ohlcv_list: [
              [1796688000, 0.13, 0.14, 0.12, 0.125, 450000],
              [1796601600, 0.15, 0.25, 0.13, 0.13, 980000],
            ],
          },
        },
      });
    }

    return makeJsonResponse({ error: `Unmocked URL: ${url}` }, 404);
  });
}

describe('oriven-coingecko', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    resetOrivenCoinGeckoCaches();
    process.env.COINGECKO_PRO_API_KEY = 'test-pro-key';
    delete process.env.COINGECKO_DEMO_API_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
    resetOrivenCoinGeckoCaches();
  });

  it('auto-detects CoinGecko tier cleanly from env', () => {
    expect(getCoinGeckoConfig().tier).toBe('pro');
    expect(getCoinGeckoConfig().headers['x-cg-pro-api-key']).toBe('test-pro-key');

    delete process.env.COINGECKO_PRO_API_KEY;
    process.env.COINGECKO_DEMO_API_KEY = 'demo-key';
    expect(getCoinGeckoConfig().tier).toBe('demo');

    delete process.env.COINGECKO_DEMO_API_KEY;
    expect(getCoinGeckoConfig().tier).toBe('public');
  });

  it('maps all 6 CoinGecko Analyst endpoints into a complete TokenXRayReport', async () => {
    const fetchMock = makeFullSixEndpointMock();
    vi.stubGlobal('fetch', fetchMock);

    const report = await getTokenOwnershipXRay(WIF_MINT);

    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(report.mint).toBe(WIF_MINT);
    expect(report.symbol).toBe('$WIF');
    expect(report.priceUsd).toBe(0.125);
    expect(report.liquidityUsd).toBe(2_400_000);
    expect(report.volume24hUsd).toBe(550_000);
    expect(report.topPoolAddress).toBe(WIF_POOL);
    expect(report.gtScore).toBe(84);
    expect(report.mintAuthority).toBe('revoked');
    expect(report.freezeAuthority).toBe('revoked');
    expect(report.isHoneypot).toBe('no');

    // Ownership bands
    expect(report.distribution).toEqual({
      top10Pct: 42.5,
      band11To20Pct: 11.5,
      band21To40Pct: 14.0,
      restPct: 32.0,
    });
    expect(report.topHolders).toHaveLength(2);
    expect(report.topHolders[0].percentage).toBe(17.5);

    // Topped-up holder math
    expect(report.holderDelta30dCount).toBe(25_000);
    expect(report.holderDelta30dPct).toBeCloseTo(10.4167, 2);
    expect(report.verdict.holderTrendDirection).toBe('topped_up');
    expect(report.verdict.holderTrendSummary).toContain('Holders topped up');

    // 30d OHLCV sorted ascending & drawdown from peak (0.125 vs 0.25 => -50%)
    expect(report.ohlcv30d).toHaveLength(2);
    expect(report.ohlcv30d[0].timestampMs).toBeLessThan(report.ohlcv30d[1].timestampMs);
    expect(report.pricePeak30dUsd).toBe(0.25);
    expect(report.drawdownFrom30dPeakPct).toBeCloseTo(-50, 1);

    // Live DEX buy/sell ratio (12k buy vs 4k sell => 75% buy share)
    expect(report.dexActivity.buysCount).toBe(1);
    expect(report.dexActivity.sellsCount).toBe(1);
    expect(report.dexActivity.buyVolumeSharePct).toBeCloseTo(75, 1);
    expect(report.dexActivity.largestTradeUsd).toBe(12_000);

    // Safe verdict & attribution
    expect(report.verdict.level).toBe('safe');
    expect(report.unavailableSections).toEqual([]);
    expect(report.attribution.text).toBe('Data by CoinGecko');
  });

  it('degrades gracefully when optional sub-endpoints return 404 without fabricating data', async () => {
    const fetchMock = makeFullSixEndpointMock({
      infoStatus: 404,
      topHoldersStatus: 404,
      holdersChartStatus: 404,
      tradesStatus: 404,
      ohlcvStatus: 404,
    });
    vi.stubGlobal('fetch', fetchMock);

    const report = await getTokenOwnershipXRay(WIF_MINT);

    expect(report.priceUsd).toBe(0.125);
    expect(report.gtScore).toBeNull();
    expect(report.mintAuthority).toBe('unknown');
    expect(report.distribution.top10Pct).toBeNull();
    expect(report.topHolders).toEqual([]);
    expect(report.holderHistory).toEqual([]);
    expect(report.holderDelta30dPct).toBeNull();
    expect(report.ohlcv30d).toEqual([]);
    expect(report.drawdownFrom30dPeakPct).toBeNull();
    expect(report.dexActivity.buyVolumeSharePct).toBeNull();
    expect(report.verdict.holderTrendDirection).toBe('unavailable');
    expect(report.unavailableSections).toEqual(
      expect.arrayContaining([
        'token_info',
        'top_holders',
        'holders_chart',
        'price_history_30d',
        'recent_trades',
      ])
    );
  });

  it('coalesces concurrent X-Ray requests and serves cached results within 30s TTL', async () => {
    const fetchMock = makeFullSixEndpointMock();
    vi.stubGlobal('fetch', fetchMock);

    const [a, b] = await Promise.all([
      getTokenOwnershipXRay(WIF_MINT),
      getTokenOwnershipXRay(WIF_MINT),
    ]);
    const c = await getTokenOwnershipXRay(WIF_MINT);

    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(a.fetchedAt).toBe(b.fetchedAt);
    expect(c.fetchedAt).toBe(a.fetchedAt);
  });

  it('detects topped_down holder trend accurately', async () => {
    const fetchMock = makeFullSixEndpointMock({
      holdersChartList: [
        ['2026-11-10T00:00:00.000Z', 100000],
        ['2026-12-08T00:00:00.000Z', 88000],
      ],
    });
    vi.stubGlobal('fetch', fetchMock);

    const report = await getTokenOwnershipXRay(WIF_MINT);
    expect(report.holderDelta30dCount).toBe(-12000);
    expect(report.holderDelta30dPct).toBeCloseTo(-12, 1);
    expect(report.verdict.holderTrendDirection).toBe('topped_down');
    expect(report.verdict.holderTrendSummary).toContain('Holders topped down');
  });

  it('classifies verdict severity accurately across risk rules', () => {
    expect(classifyHolderTrend(null)).toBe('unavailable');
    expect(classifyHolderTrend(5)).toBe('topped_up');
    expect(classifyHolderTrend(-4)).toBe('topped_down');
    expect(classifyHolderTrend(0.4)).toBe('flat');

    const highRiskHoneypot = computeOwnershipVerdict({
      symbol: 'SCAM',
      liquidityUsd: 500_000,
      volume24hUsd: 100_000,
      gtScore: 70,
      mintAuthority: 'revoked',
      freezeAuthority: 'revoked',
      isHoneypot: 'yes',
      developerHoldingPct: 0,
      distribution: { top10Pct: 20, band11To20Pct: 10, band21To40Pct: 10, restPct: 60 },
      holderCount: 1000,
      holderDelta30dCount: 100,
      holderDelta30dPct: 10,
      drawdownFrom30dPeakPct: -5,
    });
    expect(highRiskHoneypot.level).toBe('high_risk');

    const highRiskConcentrated = computeOwnershipVerdict({
      symbol: 'WHALE',
      liquidityUsd: 400_000,
      volume24hUsd: 80_000,
      gtScore: 72,
      mintAuthority: 'revoked',
      freezeAuthority: 'revoked',
      isHoneypot: 'no',
      developerHoldingPct: 2,
      distribution: { top10Pct: 78, band11To20Pct: 10, band21To40Pct: 5, restPct: 7 },
      holderCount: 500,
      holderDelta30dCount: -50,
      holderDelta30dPct: -10,
      drawdownFrom30dPeakPct: -40,
    });
    expect(highRiskConcentrated.level).toBe('high_risk');

    const cautionActiveMint = computeOwnershipVerdict({
      symbol: 'MINTY',
      liquidityUsd: 500_000,
      volume24hUsd: 120_000,
      gtScore: 75,
      mintAuthority: 'active',
      freezeAuthority: 'revoked',
      isHoneypot: 'no',
      developerHoldingPct: 1,
      distribution: { top10Pct: 35, band11To20Pct: 15, band21To40Pct: 15, restPct: 35 },
      holderCount: 8000,
      holderDelta30dCount: 0,
      holderDelta30dPct: 0,
      drawdownFrom30dPeakPct: -10,
    });
    expect(cautionActiveMint.level).toBe('caution');
  });

  it('throws InvalidTokenInputError on blank input and TokenNotFoundError on 404 mint', async () => {
    await expect(getTokenOwnershipXRay('   ')).rejects.toThrow(InvalidTokenInputError);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => makeJsonResponse({ error: 'not found' }, 404))
    );
    await expect(getTokenOwnershipXRay(WIF_MINT)).rejects.toThrow(TokenNotFoundError);
  });

  it('batches multi-token pricing in chunks of 30 and computes core fiat FX rates', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/simple/price')) {
        return makeJsonResponse({
          solana: { usd: 150, ngn: 240000, eur: 138, gbp: 118, usd_24h_change: 3.2, last_updated_at: 1730000000 },
          'usd-coin': { usd: 1, ngn: 1600, eur: 0.92, gbp: 0.79, usd_24h_change: 0.01, last_updated_at: 1730000000 },
          tether: { usd: 1, ngn: 1600, eur: 0.92, gbp: 0.79, usd_24h_change: 0.0, last_updated_at: 1730000000 },
        });
      }
      if (url.includes('/tokens/multi/')) {
        return makeJsonResponse({
          data: [
            {
              attributes: {
                address: WIF_MINT,
                symbol: '$WIF',
                name: 'dogwifhat',
                decimals: 6,
                price_usd: '0.125',
                total_reserve_in_usd: '2400000',
                volume_usd: { h24: '500000' },
              },
            },
          ],
        });
      }
      if (url.includes('/search/pools')) {
        return makeJsonResponse({
          data: [
            {
              id: `solana_${WIF_POOL}`,
              attributes: {
                name: 'WIF / SOL',
                base_token_price_usd: '0.125',
                reserve_in_usd: '2400000',
                volume_usd: { h24: '500000' },
              },
              relationships: {
                base_token: { data: { id: `solana_${WIF_MINT}` } },
                network: { data: { id: 'solana' } },
              },
            },
          ],
          included: [],
        });
      }
      return makeJsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    const core = await getCorePrices();
    expect(core.prices.SOL.usd).toBe(150);
    expect(core.fiatRates.ngn).toBeCloseTo(1600, 1);
    expect(core.fiatRates.eur).toBeCloseTo(0.92, 2);

    // 35 unique valid base58 mints -> 2 chunks (30 + 5)
    const base58Chars = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    const mints = [WIF_MINT];
    for (let i = 1; i < 35; i++) {
      const c1 = base58Chars[Math.floor(i / 58)];
      const c2 = base58Chars[i % 58];
      mints.push(`11111111111111111111111111111111${c1}${c2}`);
    }
    const batch = await getSolanaTokensBatch(mints);
    expect(batch.get(WIF_MINT)?.priceUsd).toBe(0.125);
    const multiCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/tokens/multi/'));
    expect(multiCalls).toHaveLength(2);

    const search = await searchSolanaTokens('WIF');
    expect(search).toHaveLength(1);
    expect(search[0].mint).toBe(WIF_MINT);
  });

  it('tracks failedMints when CoinGecko multi-token chunks return HTTP 429/500', async () => {
    const fetchMock = vi.fn(async () => makeJsonResponse({ error: 'rate limited' }, 429));
    vi.stubGlobal('fetch', fetchMock);

    const { data, failedMints } = await getSolanaTokensBatchWithStatus([WIF_MINT]);
    expect(data.size).toBe(0);
    expect(failedMints.has(WIF_MINT)).toBe(true);
    // Retried once on 429 -> 2 total attempts
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
