import { Connection, clusterApiUrl } from '@solana/web3.js';
import type { SolanaNetwork } from '@/types/oriven';

export const PUBLIC_MAINNET_FALLBACK_RPCS = [
  'https://solana-rpc.publicnode.com',
] as const;

export function getConfiguredExecutionNetwork(): SolanaNetwork {
  return process.env.NEXT_PUBLIC_SOLANA_NETWORK?.trim().toLowerCase() === 'devnet'
    ? 'devnet'
    : 'mainnet-beta';
}

function parseUrlList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => /^https?:\/\//i.test(item));
}

/**
 * Resolve an ordered, deduplicated list of Solana RPC endpoints for the given network.
 * Priority:
 *  1. Server-only `SOLANA_MAINNET_RPC_URL` (mainnet-beta only)
 *  2. Public `NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL` (mainnet-beta only)
 *  3. Custom `NEXT_PUBLIC_SOLANA_RPC_URL` (when matching configured execution network)
 *  4. Comma-separated `SOLANA_MAINNET_RPC_FALLBACK_URLS` / `NEXT_PUBLIC_SOLANA_MAINNET_RPC_FALLBACK_URLS`
 *  5. Official cluster RPC (`clusterApiUrl(network)`)
 *  6. Built-in public Mainnet fallback RPCs (for lightweight calls when primary hits 429/5xx)
 */
export function getSolanaRpcEndpoints(
  network: SolanaNetwork,
  options?: { includePublicFallbacks?: boolean }
): string[] {
  const candidates: string[] = [];

  if (network === 'mainnet-beta') {
    candidates.push(...parseUrlList(process.env.SOLANA_MAINNET_RPC_URL));
    candidates.push(...parseUrlList(process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL));
  }

  const customRpc = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim();
  if (customRpc && network === getConfiguredExecutionNetwork()) {
    candidates.push(...parseUrlList(customRpc));
  }

  if (network === 'mainnet-beta') {
    candidates.push(...parseUrlList(process.env.SOLANA_MAINNET_RPC_FALLBACK_URLS));
    candidates.push(...parseUrlList(process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC_FALLBACK_URLS));
  }

  candidates.push(clusterApiUrl(network));

  if (network === 'mainnet-beta' && options?.includePublicFallbacks !== false) {
    candidates.push(...PUBLIC_MAINNET_FALLBACK_RPCS);
  }

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const url of candidates) {
    const normalized = url.replace(/\/+$/, '');
    if (!seen.has(normalized)) {
      seen.add(normalized);
      unique.push(url);
    }
  }
  return unique;
}

export function getSolanaRpcEndpoint(network: SolanaNetwork): string {
  return getSolanaRpcEndpoints(network)[0] ?? clusterApiUrl(network);
}

export function isRetryableSolanaRpcError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
        ? error
        : String(error ?? '');
  return /\b(429|403|408|500|502|503|504)\b|too many requests|rate.?limit|request blocked|timeout|timed out|aborted|fetch failed|econnreset|enotfound|etimedout|socket hang up|network error/i.test(
    msg
  );
}

export function isRateLimitError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /\b429\b|too many requests|rate.?limit/i.test(msg);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RpcFallbackOptions {
  /** Retries per endpoint on transient 429/5xx errors (default: 2 retries when single endpoint, 1 otherwise). */
  maxRetriesPerEndpoint?: number;
  /** Base backoff in ms before retry (default: 400ms). */
  baseDelayMs?: number;
  /** Per-request timeout in ms for default Connection fetch (default: 8000ms). */
  timeoutMs?: number;
  /** Include public fallback endpoints such as PublicNode (default: true). */
  includePublicFallbacks?: boolean;
  /** Override endpoints (useful for tests). */
  endpointsOverride?: string[];
  /** Custom sleep implementation (useful for tests). */
  sleepFn?: (ms: number) => Promise<void>;
  /** Custom Connection factory (useful for tests). */
  connectionFactory?: (endpoint: string) => Connection;
}

function createTimedFetch(timeoutMs: number): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const parentSignal = init?.signal;
    const onParentAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) {
        clearTimeout(timer);
        controller.abort();
      } else {
        parentSignal.addEventListener('abort', onParentAbort, { once: true });
      }
    }
    try {
      return await fetch(input, {
        ...init,
        cache: 'no-store',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    }
  };
}

/**
 * Execute a Solana RPC operation with controlled retry backoff on HTTP 429/5xx
 * and automatic failover across configured + public fallback endpoints.
 */
export async function withSolanaRpcFallback<T>(
  network: SolanaNetwork,
  operation: (connection: Connection, endpoint: string) => Promise<T>,
  options?: RpcFallbackOptions
): Promise<T> {
  const endpoints =
    options?.endpointsOverride && options.endpointsOverride.length > 0
      ? options.endpointsOverride
      : getSolanaRpcEndpoints(network, {
          includePublicFallbacks: options?.includePublicFallbacks,
        });

  const defaultRetries = endpoints.length === 1 ? 2 : 1;
  const maxRetries = Math.max(0, options?.maxRetriesPerEndpoint ?? defaultRetries);
  const baseDelayMs = Math.max(0, options?.baseDelayMs ?? 400);
  const timeoutMs = Math.max(1_000, options?.timeoutMs ?? 8_000);
  const sleep = options?.sleepFn ?? defaultSleep;
  const timedFetch = createTimedFetch(timeoutMs);
  const makeConnection =
    options?.connectionFactory ??
    ((endpoint: string) =>
      new Connection(endpoint, {
        commitment: 'confirmed',
        disableRetryOnRateLimit: true,
        fetch: timedFetch,
      }));

  let lastError: unknown = new Error(`No Solana RPC endpoints available for ${network}.`);

  for (let epIndex = 0; epIndex < endpoints.length; epIndex += 1) {
    const endpoint = endpoints[epIndex];
    const connection = makeConnection(endpoint);
    const hasMoreEndpoints = epIndex < endpoints.length - 1;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await operation(connection, endpoint);
      } catch (err) {
        lastError = err;
        const retryable = isRetryableSolanaRpcError(err);
        if (!retryable) {
          throw err;
        }

        // Fail over immediately when another endpoint is available and this endpoint is
        // blocking the method (403) or rate-limiting (429).
        const msg = err instanceof Error ? err.message : String(err ?? '');
        const methodBlocked = /\b403\b|request blocked/i.test(msg);
        if (hasMoreEndpoints && (methodBlocked || isRateLimitError(err))) {
          break;
        }

        if (attempt < maxRetries) {
          const jitter = baseDelayMs > 0 ? Math.round(Math.random() * 120) : 0;
          const delayMs = baseDelayMs * (attempt + 1) + jitter;
          if (delayMs > 0) {
            await sleep(delayMs);
          }
          continue;
        }
      }
    }
  }

  throw lastError;
}
