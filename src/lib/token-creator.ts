import { Connection, PublicKey } from '@solana/web3.js';
import { getSolanaRpcEndpoint } from '@/lib/wallet-scanner';
import type { MetaplexCreatorEntry, TokenCreatorContext } from '@/types/oriven';

export const METAPLEX_METADATA_PROGRAM_ID =
  'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';

const CREATOR_CACHE_TTL_MS = 300_000;
const MAX_CREATORS_PER_METADATA = 10;

const creatorCache = new Map<string, TokenCreatorContext>();
const inFlightCreatorPromises = new Map<string, Promise<TokenCreatorContext>>();

export function resetTokenCreatorCache(): void {
  creatorCache.clear();
  inFlightCreatorPromises.clear();
}

/**
 * Decode a raw Metaplex Token Metadata account buffer cleanly with strict bounds checking.
 * Returns null if the buffer is truncated, malformed, or not MetadataV1.
 */
export function parseMetaplexMetadataBuffer(data: Buffer): {
  updateAuthority: string;
  creators: MetaplexCreatorEntry[];
  isMutable: boolean;
} | null {
  try {
    // Key(1) + updateAuthority(32) + mint(32) = 65 bytes minimum before Borsh strings
    if (!Buffer.isBuffer(data) || data.length < 69) return null;

    let offset = 0;
    const keyByte = data.readUInt8(offset);
    offset += 1;
    // Key enum MetadataV1 === 4 (reject non-metadata accounts)
    if (keyByte !== 4) return null;

    const updateAuthority = new PublicKey(data.subarray(offset, offset + 32)).toBase58();
    offset += 32;

    // Skip 32-byte mint
    offset += 32;

    // Skip 3 Borsh strings: name, symbol, uri
    for (let i = 0; i < 3; i++) {
      if (offset + 4 > data.length) return null;
      const strLen = data.readUInt32LE(offset);
      offset += 4;
      if (strLen > 512 || offset + strLen > data.length) return null;
      offset += strLen;
    }

    // sellerFeeBasisPoints (u16 LE)
    if (offset + 2 > data.length) return null;
    offset += 2;

    // Option<Vec<Creator>>
    if (offset + 1 > data.length) return null;
    const hasCreators = data.readUInt8(offset) === 1;
    offset += 1;

    const creators: MetaplexCreatorEntry[] = [];
    if (hasCreators) {
      if (offset + 4 > data.length) return null;
      const count = data.readUInt32LE(offset);
      offset += 4;
      if (count > MAX_CREATORS_PER_METADATA || offset + count * 34 > data.length) {
        return null;
      }

      for (let i = 0; i < count; i++) {
        const address = new PublicKey(data.subarray(offset, offset + 32)).toBase58();
        offset += 32;
        const verified = data.readUInt8(offset) === 1;
        offset += 1;
        const share = data.readUInt8(offset);
        offset += 1;
        creators.push({ address, verified, share });
      }
    }

    // primarySaleHappened (bool), isMutable (bool)
    let isMutable = false;
    if (offset + 2 <= data.length) {
      offset += 1; // skip primarySaleHappened
      isMutable = data.readUInt8(offset) === 1;
    }

    return {
      updateAuthority,
      creators,
      isMutable,
    };
  } catch {
    return null;
  }
}

async function fetchTokenCreatorFromRpc(mint: string): Promise<TokenCreatorContext> {
  const now = Date.now();
  try {
    const mintPubkey = new PublicKey(mint);
    const metadataProgram = new PublicKey(METAPLEX_METADATA_PROGRAM_ID);
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from('metadata'), metadataProgram.toBuffer(), mintPubkey.toBuffer()],
      metadataProgram
    );

    const connection = new Connection(getSolanaRpcEndpoint('mainnet-beta'), 'confirmed');
    const accountInfo = await connection.getAccountInfo(pda, 'confirmed');

    if (!accountInfo || !accountInfo.data) {
      return {
        mint: mintPubkey.toBase58(),
        updateAuthority: null,
        isMutable: null,
        creators: [],
        primaryAddress: null,
        source: 'unavailable',
        fetchedAt: now,
      };
    }

    const parsed = parseMetaplexMetadataBuffer(Buffer.from(accountInfo.data));
    if (!parsed) {
      return {
        mint: mintPubkey.toBase58(),
        updateAuthority: null,
        isMutable: null,
        creators: [],
        primaryAddress: null,
        source: 'unavailable',
        fetchedAt: now,
      };
    }

    const firstVerified = parsed.creators.find((c) => c.verified)?.address;
    const firstListed = parsed.creators[0]?.address;
    const primaryAddress = firstVerified ?? firstListed ?? parsed.updateAuthority;

    return {
      mint: mintPubkey.toBase58(),
      updateAuthority: parsed.updateAuthority,
      isMutable: parsed.isMutable,
      creators: parsed.creators,
      primaryAddress,
      source: 'metaplex_pda',
      fetchedAt: now,
    };
  } catch {
    return {
      mint,
      updateAuthority: null,
      isMutable: null,
      creators: [],
      primaryAddress: null,
      source: 'unavailable',
      fetchedAt: now,
    };
  }
}

/**
 * Resolve onchain Metaplex updateAuthority and creators in 1 lightweight PDA lookup (5m TTL cache).
 */
export async function getTokenCreatorContext(mint: string): Promise<TokenCreatorContext> {
  const trimmed = mint.trim();
  const cached = creatorCache.get(trimmed);
  if (cached && Date.now() - cached.fetchedAt < CREATOR_CACHE_TTL_MS) {
    return cached;
  }

  const existing = inFlightCreatorPromises.get(trimmed);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const result = await fetchTokenCreatorFromRpc(trimmed);
      if (result.source === 'metaplex_pda') {
        creatorCache.set(trimmed, result);
      }
      return result;
    } finally {
      inFlightCreatorPromises.delete(trimmed);
    }
  })();

  inFlightCreatorPromises.set(trimmed, promise);
  return promise;
}
