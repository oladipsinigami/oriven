import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import { WalletContextProvider } from '@/components/WalletProvider';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Oriven — Solana Token Intelligence & Wallet Recovery',
  description:
    'Inspect Solana token ownership concentration, real DEX liquidity and 30-day holder trends with CoinGecko data, reclaim locked SOL rent, and sweep liquid dust into SOL, USDC, or USDT.',
};

export const viewport: Viewport = {
  themeColor: '#160F0B',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-[#160F0B] text-[#F4ECE0] antialiased selection:bg-[#F4ECE0]/20 selection:text-[#FAF5EC]">
        <WalletContextProvider>{children}</WalletContextProvider>
      </body>
    </html>
  );
}
