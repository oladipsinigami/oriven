import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { parseMetaplexMetadataBuffer } from '@/lib/token-creator';

function writeBorshString(value: string): Buffer {
  const utf8 = Buffer.from(value, 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(utf8.length, 0);
  return Buffer.concat([len, utf8]);
}

function buildSyntheticMetadataBuffer(options: {
  updateAuthority: PublicKey;
  mint: PublicKey;
  creators: Array<{ pubkey: PublicKey; verified: boolean; share: number }> | null;
  isMutable: boolean;
}): Buffer {
  const parts: Buffer[] = [
    Buffer.from([4]), // Key.MetadataV1
    options.updateAuthority.toBuffer(),
    options.mint.toBuffer(),
    writeBorshString('dogwifhat'),
    writeBorshString('WIF'),
    writeBorshString('https://example.com/wif.json'),
    Buffer.from([0, 0]), // sellerFeeBasisPoints = 0
  ];

  if (options.creators === null) {
    parts.push(Buffer.from([0]));
  } else {
    const countBuf = Buffer.alloc(4);
    countBuf.writeUInt32LE(options.creators.length, 0);
    parts.push(Buffer.from([1]), countBuf);
    for (const c of options.creators) {
      parts.push(c.pubkey.toBuffer(), Buffer.from([c.verified ? 1 : 0, c.share]));
    }
  }

  parts.push(Buffer.from([1, options.isMutable ? 1 : 0])); // primarySaleHappened, isMutable
  return Buffer.concat(parts);
}

describe('token-creator metadata parser', () => {
  it('parses updateAuthority, creators, and isMutable from a valid Metaplex MetadataV1 buffer', () => {
    const authority = new PublicKey('9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM');
    const creatorA = new PublicKey('EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm');
    const creatorB = new PublicKey('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263');
    const mint = new PublicKey('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN');

    const buf = buildSyntheticMetadataBuffer({
      updateAuthority: authority,
      mint,
      creators: [
        { pubkey: creatorA, verified: true, share: 80 },
        { pubkey: creatorB, verified: false, share: 20 },
      ],
      isMutable: false,
    });

    const parsed = parseMetaplexMetadataBuffer(buf);
    expect(parsed).not.toBeNull();
    expect(parsed?.updateAuthority).toBe(authority.toBase58());
    expect(parsed?.isMutable).toBe(false);
    expect(parsed?.creators).toEqual([
      { address: creatorA.toBase58(), verified: true, share: 80 },
      { address: creatorB.toBase58(), verified: false, share: 20 },
    ]);
  });

  it('handles metadata buffers with Option::None creators safely', () => {
    const authority = new PublicKey('9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM');
    const mint = new PublicKey('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN');

    const buf = buildSyntheticMetadataBuffer({
      updateAuthority: authority,
      mint,
      creators: null,
      isMutable: true,
    });

    const parsed = parseMetaplexMetadataBuffer(buf);
    expect(parsed).not.toBeNull();
    expect(parsed?.creators).toEqual([]);
    expect(parsed?.isMutable).toBe(true);
  });

  it('returns null on truncated or wrong-key buffers instead of throwing', () => {
    expect(parseMetaplexMetadataBuffer(Buffer.from([4, 1, 2, 3]))).toBeNull();

    const wrongKey = Buffer.alloc(120);
    wrongKey[0] = 1; // Not MetadataV1 (4)
    expect(parseMetaplexMetadataBuffer(wrongKey)).toBeNull();
  });
});
