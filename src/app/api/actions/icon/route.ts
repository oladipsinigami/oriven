import { NextResponse } from 'next/server';
import { ACTIONS_CORS_HEADERS } from '@/lib/solana-consolidate';

const ORIVEN_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" fill="none">
  <defs>
    <radialGradient id="orivenBg" cx="50%" cy="45%" r="60%">
      <stop offset="0%" stop-color="#14F195" stop-opacity="0.24" />
      <stop offset="55%" stop-color="#22D3EE" stop-opacity="0.14" />
      <stop offset="100%" stop-color="#05070D" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="orivenRing" x1="88" y1="88" x2="424" y2="424" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#14F195" />
      <stop offset="50%" stop-color="#22D3EE" />
      <stop offset="100%" stop-color="#9945FF" />
    </linearGradient>
    <filter id="orivenGlow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="8" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  </defs>
  <rect width="512" height="512" rx="112" fill="#05070D" />
  <rect width="512" height="512" rx="112" fill="url(#orivenBg)" />
  <rect x="20" y="20" width="472" height="472" rx="96" stroke="url(#orivenRing)" stroke-opacity="0.28" stroke-width="2" />
  <circle cx="256" cy="256" r="152" stroke="url(#orivenRing)" stroke-opacity="0.35" stroke-width="10" stroke-dasharray="18 14" />
  <circle cx="256" cy="256" r="108" stroke="url(#orivenRing)" stroke-width="20" filter="url(#orivenGlow)" />
  <path d="M256 148 A108 108 0 0 1 364 256" stroke="#14F195" stroke-width="22" stroke-linecap="round" />
  <circle cx="256" cy="256" r="36" fill="url(#orivenRing)" fill-opacity="0.25" stroke="#14F195" stroke-width="4" />
  <circle cx="256" cy="256" r="12" fill="#14F195" />
  <line x1="256" y1="104" x2="256" y2="148" stroke="#14F195" stroke-width="6" stroke-linecap="round" />
  <line x1="256" y1="364" x2="256" y2="408" stroke="#9945FF" stroke-width="6" stroke-linecap="round" />
  <line x1="104" y1="256" x2="148" y2="256" stroke="#22D3EE" stroke-width="6" stroke-linecap="round" />
  <line x1="364" y1="256" x2="408" y2="256" stroke="#14F195" stroke-width="6" stroke-linecap="round" />
</svg>`;

const ICON_HEADERS: Record<string, string> = {
  ...ACTIONS_CORS_HEADERS,
  'Content-Type': 'image/svg+xml; charset=utf-8',
  'Cache-Control': 'public, max-age=3600',
};

export async function GET() {
  return new NextResponse(ORIVEN_ICON_SVG, {
    status: 200,
    headers: ICON_HEADERS,
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: ICON_HEADERS,
  });
}
