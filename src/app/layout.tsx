import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import type { ReactNode } from 'react';
import { WalletContextProvider } from '@/components/WalletProvider';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Oriven — Solana Ownership X-Ray & Wallet Consolidator',
  description:
    'See who actually holds any Solana token, check real DEX liquidity and 30-day holder trends with CoinGecko data, reclaim locked SOL rent, and sweep dust into SOL, USDC, or USDT.',
};

export const viewport: Viewport = {
  themeColor: '#05070D',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} dark`}>
      <body className="min-h-screen bg-[#05070D] text-slate-50 antialiased selection:bg-[#14F195]/30 selection:text-white">
        <WalletContextProvider>{children}</WalletContextProvider>
      </body>
    </html>
  );
}
