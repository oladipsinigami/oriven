import { clusterApiUrl, type Connection } from '@solana/web3.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PUBLIC_MAINNET_FALLBACK_RPCS,
  getSolanaRpcEndpoints,
  isRateLimitError,
  isRetryableSolanaRpcError,
  withSolanaRpcFallback,
} from '@/lib/solana-rpc';

const ENV_KEYS = [
  'NEXT_PUBLIC_SOLANA_NETWORK',
  'SOLANA_MAINNET_RPC_URL',
  'NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL',
  'NEXT_PUBLIC_SOLANA_RPC_URL',
  'SOLANA_MAINNET_RPC_FALLBACK_URLS',
  'NEXT_PUBLIC_SOLANA_MAINNET_RPC_FALLBACK_URLS',
] as const;

describe('solana-rpc resilience', () => {
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const val = savedEnv[key];
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    vi.restoreAllMocks();
  });

  it('orders, splits comma-separated, and deduplicates Mainnet RPC endpoints', () => {
    process.env.SOLANA_MAINNET_RPC_URL = 'https://primary.rpc.example/, https://secondary.rpc.example';
    process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL = 'https://secondary.rpc.example/';
    process.env.SOLANA_MAINNET_RPC_FALLBACK_URLS =
      'https://fallback-a.rpc.example, not-a-url, https://fallback-b.rpc.example';

    const endpoints = getSolanaRpcEndpoints('mainnet-beta');
    expect(endpoints[0]).toBe('https://primary.rpc.example/');
    expect(endpoints[1]).toBe('https://secondary.rpc.example');
    expect(endpoints[2]).toBe('https://fallback-a.rpc.example');
    expect(endpoints[3]).toBe('https://fallback-b.rpc.example');
    expect(endpoints).toContain(clusterApiUrl('mainnet-beta'));
    expect(endpoints).toContain(PUBLIC_MAINNET_FALLBACK_RPCS[0]);
    expect(endpoints.filter((e) => e.startsWith('https://secondary.rpc.example'))).toHaveLength(1);
  });

  it('omits public Mainnet fallbacks for devnet or when includePublicFallbacks is false', () => {
    const devnetEndpoints = getSolanaRpcEndpoints('devnet');
    expect(devnetEndpoints).toEqual([clusterApiUrl('devnet')]);

    const mainnetNoFallback = getSolanaRpcEndpoints('mainnet-beta', {
      includePublicFallbacks: false,
    });
    expect(mainnetNoFallback).toEqual([clusterApiUrl('mainnet-beta')]);
  });

  it('identifies retryable HTTP 429/403/5xx/network errors vs non-retryable client errors', () => {
    expect(isRateLimitError(new Error('429 Too Many Requests'))).toBe(true);
    expect(isRetryableSolanaRpcError(new Error('429 Too Many Requests'))).toBe(true);
    expect(isRetryableSolanaRpcError(new Error('403 Forbidden: Request blocked'))).toBe(true);
    expect(isRetryableSolanaRpcError(new Error('503 Service Unavailable'))).toBe(true);
    expect(isRetryableSolanaRpcError(new Error('fetch failed: ECONNRESET'))).toBe(true);
    expect(isRetryableSolanaRpcError(new Error('Invalid param: could not find account'))).toBe(false);
  });

  it('fails over immediately from a rate-limited (429) primary RPC to a healthy fallback endpoint', async () => {
    const visited: string[] = [];
    const sleepCalls: number[] = [];

    const result = await withSolanaRpcFallback(
      'mainnet-beta',
      async (_conn, endpoint) => {
        visited.push(endpoint);
        if (endpoint === 'https://rpc-1.example') {
          throw new Error('429 Too Many Requests');
        }
        return 'ok-from-fallback';
      },
      {
        endpointsOverride: ['https://rpc-1.example', 'https://rpc-2.example'],
        connectionFactory: () => ({}) as Connection,
        sleepFn: async (ms) => {
          sleepCalls.push(ms);
        },
      }
    );

    expect(result).toBe('ok-from-fallback');
    expect(visited).toEqual(['https://rpc-1.example', 'https://rpc-2.example']);
    expect(sleepCalls).toHaveLength(0);
  });

  it('retries with backoff on transient 429 when on the last endpoint and succeeds on retry', async () => {
    let attempts = 0;
    const sleepCalls: number[] = [];

    const result = await withSolanaRpcFallback(
      'mainnet-beta',
      async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error('HTTP 429 rate limit exceeded');
        }
        return 42;
      },
      {
        endpointsOverride: ['https://only-rpc.example'],
        maxRetriesPerEndpoint: 2,
        baseDelayMs: 50,
        connectionFactory: () => ({}) as Connection,
        sleepFn: async (ms) => {
          sleepCalls.push(ms);
        },
      }
    );

    expect(result).toBe(42);
    expect(attempts).toBe(3);
    expect(sleepCalls).toHaveLength(2);
    expect(sleepCalls[0]).toBeGreaterThanOrEqual(50);
  });

  it('does not retry non-retryable RPC errors', async () => {
    let attempts = 0;

    await expect(
      withSolanaRpcFallback(
        'mainnet-beta',
        async () => {
          attempts += 1;
          throw new Error('Invalid param: expected base58 pubkey');
        },
        {
          endpointsOverride: ['https://rpc-1.example', 'https://rpc-2.example'],
          connectionFactory: () => ({}) as Connection,
          sleepFn: async () => {},
        }
      )
    ).rejects.toThrow('Invalid param');

    expect(attempts).toBe(1);
  });
});
