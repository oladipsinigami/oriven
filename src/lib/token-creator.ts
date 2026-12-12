import { PublicKey } from '@solana/web3.js';
import { withSolanaRpcFallback } from '@/lib/solana-rpc';
import type {
  AuthorityAddressKind,
  CreatorPrimaryRole,
  MetaplexCreatorEntry,
  TokenCreatorContext,
} from '@/types/oriven';

export const METAPLEX_METADATA_PROGRAM_ID =
  'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';

const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
const CREATOR_CACHE_TTL_MS = 300_000;
const MAX_CREATORS_PER_METADATA = 10;

const creatorCache = new Map<string, TokenCreatorContext>();
const inFlightCreatorPromises = new Map<string, Promise<TokenCreatorContext>>();

export function resetTokenCreatorCache(): void {
  creatorCache.clear();
  inFlightCreatorPromises.clear();
}

/**
 * Deterministically classify an onchain authority/creator address so UI copy never
 * misrepresents a PDA, executable program, or protocol vault as a human dev wallet.
 *
 * - `accountInfo === null` means RPC confirmed the account does not exist yet (empty on-curve wallet or off-curve PDA).
 * - `accountInfo === undefined` means account info was not probed or RPC failed.
 */
export function classifyAuthorityAddressKind(
  address: string,
  accountInfo?: { executable?: boolean; owner?: PublicKey | string } | null
): AuthorityAddressKind {
  const trimmed = address.trim();
  if (!trimmed) return 'unknown';
  if (trimmed === SYSTEM_PROGRAM_ID) return 'program';

  let pubkey: PublicKey;
  try {
    pubkey = new PublicKey(trimmed);
  } catch {
    return 'unknown';
  }

  if (accountInfo?.executable === true) {
    return 'program';
  }

  const onCurve = PublicKey.isOnCurve(pubkey.toBytes());
  if (!onCurve) {
    return 'pda';
  }

  if (accountInfo === undefined) {
    return 'unknown';
  }

  if (accountInfo === null) {
    return 'wallet';
  }

  const ownerStr =
    typeof accountInfo.owner === 'string'
      ? accountInfo.owner
      : accountInfo.owner?.toBase58();
  if (ownerStr && ownerStr !== SYSTEM_PROGRAM_ID) {
    return 'program_account';
  }

  return 'wallet';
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

    const accountInfo = await withSolanaRpcFallback('mainnet-beta', (connection) =>
      connection.getAccountInfo(pda, 'confirmed')
    );

    if (!accountInfo || !accountInfo.data) {
      return {
        mint: mintPubkey.toBase58(),
        updateAuthority: null,
        isMutable: null,
        creators: [],
        primaryAddress: null,
        primaryRole: null,
        primaryAddressKind: 'unknown',
        unavailableReason: 'no_metadata',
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
        primaryRole: null,
        primaryAddressKind: 'unknown',
        unavailableReason: 'no_metadata',
        source: 'unavailable',
        fetchedAt: now,
      };
    }

    const firstVerified = parsed.creators.find((c) => c.verified)?.address;
    const firstListed = parsed.creators[0]?.address;
    const primaryAddress = firstVerified ?? firstListed ?? parsed.updateAuthority;
    const primaryRole: CreatorPrimaryRole = firstVerified
      ? 'verified_creator'
      : firstListed
        ? 'listed_creator'
        : 'update_authority';

    let primaryAddressKind = classifyAuthorityAddressKind(primaryAddress);
    if (primaryAddressKind === 'unknown') {
      try {
        const primaryPubkey = new PublicKey(primaryAddress);
        const primaryAccountInfo = await withSolanaRpcFallback(
          'mainnet-beta',
          (connection) => connection.getAccountInfo(primaryPubkey, 'confirmed'),
          { maxRetriesPerEndpoint: 0, timeoutMs: 4_000 }
        );
        primaryAddressKind = classifyAuthorityAddressKind(primaryAddress, primaryAccountInfo);
      } catch {
        // Keep 'unknown' if secondary authority probe fails — metadata itself is valid
      }
    }

    return {
      mint: mintPubkey.toBase58(),
      updateAuthority: parsed.updateAuthority,
      isMutable: parsed.isMutable,
      creators: parsed.creators,
      primaryAddress,
      primaryRole,
      primaryAddressKind,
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
      primaryRole: null,
      primaryAddressKind: 'unknown',
      unavailableReason: 'rpc_error',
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
