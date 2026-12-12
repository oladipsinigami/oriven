'use client';

import '@solana/wallet-adapter-react-ui/styles.css';

import dynamic from 'next/dynamic';
import { useMemo, type ReactNode } from 'react';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import { clusterApiUrl } from '@solana/web3.js';

const DynamicWalletMultiButton = dynamic(
  () => import('@solana/wallet-adapter-react-ui').then((mod) => mod.WalletMultiButton),
  {
    ssr: false,
    loading: () => (
      <div
        aria-hidden="true"
        className="h-9 w-36 animate-pulse rounded-xl border border-[#3D2D23] bg-[#2B1F18]"
      />
    ),
  }
);

export function getClientSolanaNetwork(): 'devnet' | 'mainnet-beta' {
  return process.env.NEXT_PUBLIC_SOLANA_NETWORK?.trim().toLowerCase() === 'devnet'
    ? 'devnet'
    : 'mainnet-beta';
}

export function ConnectWalletButton({ className = '' }: { className?: string }) {
  return (
    <div className={className}>
      <DynamicWalletMultiButton />
    </div>
  );
}

export function WalletContextProvider({ children }: { children: ReactNode }) {
  const network = getClientSolanaNetwork();

  const endpoint = useMemo(() => {
    const firstUrl = (raw?: string) =>
      raw
        ?.split(',')
        .map((s) => s.trim())
        .find((s) => /^https?:\/\//i.test(s));

    if (network === 'mainnet-beta') {
      const mainnetRpc = firstUrl(process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL);
      if (mainnetRpc) {
        return mainnetRpc;
      }
    }
    const customRpc = firstUrl(process.env.NEXT_PUBLIC_SOLANA_RPC_URL);
    if (customRpc) {
      return customRpc;
    }
    return clusterApiUrl(network);
  }, [network]);

  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    []
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
