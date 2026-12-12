'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Loader2, RefreshCw, Share2, X } from 'lucide-react';
import { OrivenLogo } from '@/components/OrivenLogo';
import { formatFiat, shortAddress } from '@/lib/format';
import type { ExitRealityQuote, FiatCurrency, TokenXRayReport, WalletScanResponse } from '@/types/oriven';

export interface CoinRealityCardPayload {
  kind: 'coin';
  report: TokenXRayReport;
  quote: ExitRealityQuote | null;
  tradeUsd: number;
  quoteLoading?: boolean;
}

export interface WalletRealityCardPayload {
  kind: 'wallet';
  scan: WalletScanResponse;
  targetSymbol: string;
}

export type RealityCardPayload = CoinRealityCardPayload | WalletRealityCardPayload;

interface RealityCardModalProps {
  open: boolean;
  onClose: () => void;
  payload: RealityCardPayload | null;
  onQuoteResolved?: (quote: ExitRealityQuote, tradeUsd: number) => void;
  currency: FiatCurrency;
  fiatRates: Record<FiatCurrency, number>;
  privacyMode: boolean;
}

interface StampStyle {
  label: string;
  accentHex: string;
  bgCls: string;
  textCls: string;
  borderCls: string;
}

function getCoinStamp(
  quote: ExitRealityQuote | null,
  liquidityUsd: number | null,
  isLoading: boolean
): StampStyle {
  if (isLoading) {
    return {
      label: 'CHECKING…',
      accentHex: '#D49B63',
      bgCls: 'bg-[#D49B63]/15',
      textCls: 'text-[#D49B63]',
      borderCls: 'border-[#D49B63]/45',
    };
  }
  const impact =
    typeof quote?.priceImpactPct === 'number' && Number.isFinite(quote.priceImpactPct)
      ? quote.priceImpactPct
      : null;
  if (quote?.status === 'no_route' || (impact !== null && impact >= 12)) {
    return {
      label: 'EXIT TRAP',
      accentHex: '#E88D7F',
      bgCls: 'bg-[#E88D7F]/15',
      textCls: 'text-[#E88D7F]',
      borderCls: 'border-[#E88D7F]/45',
    };
  }
  if ((impact !== null && impact >= 2) || (liquidityUsd !== null && liquidityUsd < 50_000)) {
    return {
      label: 'THIN ICE',
      accentHex: '#E5B869',
      bgCls: 'bg-[#E5B869]/15',
      textCls: 'text-[#E5B869]',
      borderCls: 'border-[#E5B869]/45',
    };
  }
  if (!quote || quote.status !== 'executable') {
    return {
      label: 'UNVERIFIED EXIT',
      accentHex: '#D49B63',
      bgCls: 'bg-[#D49B63]/15',
      textCls: 'text-[#D49B63]',
      borderCls: 'border-[#D49B63]/45',
    };
  }
  return {
    label: 'CLEAN EXIT',
    accentHex: '#8EC999',
    bgCls: 'bg-[#8EC999]/15',
    textCls: 'text-[#8EC999]',
    borderCls: 'border-[#8EC999]/45',
  };
}

function getWalletStamp(cashablePct: number, deadCount: number): StampStyle {
  if (cashablePct < 55 || deadCount >= 6) {
    return {
      label: 'BAG GRAVEYARD',
      accentHex: '#E88D7F',
      bgCls: 'bg-[#E88D7F]/15',
      textCls: 'text-[#E88D7F]',
      borderCls: 'border-[#E88D7F]/45',
    };
  }
  if (cashablePct < 90 || deadCount >= 1) {
    return {
      label: 'PARTIALLY TRAPPED',
      accentHex: '#E5B869',
      bgCls: 'bg-[#E5B869]/15',
      textCls: 'text-[#E5B869]',
      borderCls: 'border-[#E5B869]/45',
    };
  }
  return {
    label: 'CLEAN BAG',
    accentHex: '#8EC999',
    bgCls: 'bg-[#8EC999]/15',
    textCls: 'text-[#8EC999]',
    borderCls: 'border-[#8EC999]/45',
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function fitCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (maxWidth <= 0 || ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${text.slice(0, mid).trimEnd()}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${text.slice(0, lo).trimEnd()}${ellipsis}` : ellipsis;
}

async function resolveCanvasFonts(): Promise<{ sans: string; mono: string }> {
  const defaultSans = '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  const defaultMono = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { sans: defaultSans, mono: defaultMono };
  }

  const rootStyle = getComputedStyle(document.documentElement);
  const bodyStyle = getComputedStyle(document.body);
  const rawSans = rootStyle.getPropertyValue('--font-sans').trim() || bodyStyle.fontFamily.trim();
  const rawMono = rootStyle.getPropertyValue('--font-mono').trim();

  const sans = rawSans ? `${rawSans}, ${defaultSans}` : defaultSans;
  const mono = rawMono ? `${rawMono}, ${defaultMono}` : defaultMono;

  try {
    if (document.fonts) {
      const loaders: Array<Promise<unknown>> = [];
      if (typeof document.fonts.load === 'function') {
        loaders.push(
          document.fonts.load(`700 44px ${sans}`),
          document.fonts.load(`600 16px ${sans}`),
          document.fonts.load(`500 19px ${mono}`)
        );
      }
      if ('ready' in document.fonts) {
        loaders.push(document.fonts.ready);
      }
      if (loaders.length > 0) {
        await Promise.race([
          Promise.allSettled(loaders),
          new Promise((resolve) => setTimeout(resolve, 1_200)),
        ]);
      }
    }
  } catch {
    // Proceed with best available fonts
  }

  return { sans, mono };
}

function renderRealityCardPng(options: {
  eyebrow: string;
  title: string;
  subtitle: string;
  stamp: StampStyle;
  leftLabel: string;
  leftValue: string;
  rightLabel: string;
  rightValue: string;
  barPct: number;
  barLeftCaption: string;
  barRightCaption: string;
  stats: Array<{ label: string; value: string }>;
  sansFont: string;
  monoFont: string;
}): string {
  const width = 1200;
  const height = 675;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const { sansFont, monoFont } = options;

  // Base deep espresso gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#2B1D15');
  bg.addColorStop(0.55, '#1D130E');
  bg.addColorStop(1, '#120B08');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Warm radial spotlight
  const glow = ctx.createRadialGradient(width * 0.5, 0, 20, width * 0.5, 0, 620);
  glow.addColorStop(0, 'rgba(212, 155, 99, 0.20)');
  glow.addColorStop(1, 'rgba(212, 155, 99, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer card frame
  const pad = 42;
  drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 28);
  const cardBg = ctx.createLinearGradient(pad, pad, width - pad, height - pad);
  cardBg.addColorStop(0, '#33231A');
  cardBg.addColorStop(0.5, '#241912');
  cardBg.addColorStop(1, '#1A110C');
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(244, 236, 224, 0.18)';
  ctx.stroke();

  // Top cream-caramel accent bar inside frame
  const barGrad = ctx.createLinearGradient(pad + 36, 0, width - pad - 36, 0);
  barGrad.addColorStop(0, '#D49B63');
  barGrad.addColorStop(0.5, '#F4ECE0');
  barGrad.addColorStop(1, '#9EB05B');
  ctx.fillStyle = barGrad;
  drawRoundedRect(ctx, pad + 36, pad + 24, width - (pad + 36) * 2, 4, 2);
  ctx.fill();

  // Brand mark + eyebrow
  const headerY = pad + 64;
  ctx.beginPath();
  ctx.arc(pad + 54, headerY + 4, 14, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(250, 246, 240, 0.28)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(pad + 54, headerY + 4, 14, -Math.PI / 2, Math.PI * 0.85);
  ctx.strokeStyle = '#C5884E';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(pad + 54, headerY + 4, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#FAF6F0';
  ctx.fill();

  const innerW = width - (pad + 38) * 2;

  ctx.fillStyle = '#FAF6F0';
  ctx.font = `700 22px ${sansFont}`;
  ctx.fillText('Oriven', pad + 82, headerY + 11);

  // Stamp badge right-aligned
  ctx.font = `700 15px ${sansFont}`;
  const badgeTextW = ctx.measureText(options.stamp.label).width;
  const badgeW = badgeTextW + 34;
  const badgeX = width - pad - 36 - badgeW;
  const badgeY = headerY - 14;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, 34, 17);
  ctx.fillStyle = `${options.stamp.accentHex}24`;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = `${options.stamp.accentHex}88`;
  ctx.stroke();
  ctx.fillStyle = options.stamp.accentHex;
  ctx.fillText(options.stamp.label, badgeX + 17, badgeY + 22);

  ctx.fillStyle = '#9A8775';
  ctx.font = `600 15px ${sansFont}`;
  const eyebrowMaxW = Math.max(120, badgeX - (pad + 162) - 18);
  ctx.fillText(fitCanvasText(ctx, `·  ${options.eyebrow}`, eyebrowMaxW), pad + 162, headerY + 10);

  // Main Title & Subtitle (clamped cleanly inside inner card frame)
  ctx.fillStyle = '#FAF5EC';
  ctx.font = `700 44px ${sansFont}`;
  ctx.fillText(fitCanvasText(ctx, options.title, innerW), pad + 38, headerY + 78);

  ctx.fillStyle = '#C8B8A6';
  ctx.font = `500 19px ${monoFont}`;
  ctx.fillText(fitCanvasText(ctx, options.subtitle, innerW), pad + 38, headerY + 112);

  // Two primary comparison wells (Spot/Paper vs Real Cash-Out)
  const boxY = headerY + 144;
  const gap = 22;
  const colW = (innerW - gap) / 2;
  const boxH = 132;
  const wellTextMaxW = colW - 52;

  // Left well
  drawRoundedRect(ctx, pad + 38, boxY, colW, boxH, 18);
  ctx.fillStyle = '#18100C';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#372920';
  ctx.stroke();
  ctx.fillStyle = '#9A8775';
  ctx.font = `600 16px ${sansFont}`;
  ctx.fillText(fitCanvasText(ctx, options.leftLabel, wellTextMaxW), pad + 64, boxY + 40);
  ctx.fillStyle = '#D6C5B3';
  ctx.font = `700 42px ${sansFont}`;
  ctx.fillText(fitCanvasText(ctx, options.leftValue, wellTextMaxW), pad + 64, boxY + 98);

  // Right focal well
  const rightX = pad + 38 + colW + gap;
  drawRoundedRect(ctx, rightX, boxY, colW, boxH, 18);
  ctx.fillStyle = '#1D140F';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = `${options.stamp.accentHex}88`;
  ctx.stroke();
  ctx.fillStyle = '#C8B8A6';
  ctx.font = `600 16px ${sansFont}`;
  ctx.fillText(fitCanvasText(ctx, options.rightLabel, wellTextMaxW), rightX + 26, boxY + 40);
  ctx.fillStyle = options.stamp.accentHex;
  ctx.font = `700 42px ${sansFont}`;
  ctx.fillText(fitCanvasText(ctx, options.rightValue, wellTextMaxW), rightX + 26, boxY + 98);

  // Retention / Reality Meter Bar
  const meterY = boxY + boxH + 34;
  ctx.fillStyle = '#C8B8A6';
  ctx.font = `600 15px ${sansFont}`;
  const leftCapText = fitCanvasText(ctx, options.barLeftCaption, innerW * 0.42);
  ctx.fillText(leftCapText, pad + 38, meterY);
  const leftCapW = ctx.measureText(leftCapText).width;
  const rightCapText = fitCanvasText(
    ctx,
    options.barRightCaption,
    Math.max(160, innerW - leftCapW - 24)
  );
  const rightCapW = ctx.measureText(rightCapText).width;
  ctx.fillStyle = options.stamp.accentHex;
  ctx.fillText(rightCapText, width - pad - 38 - rightCapW, meterY);

  drawRoundedRect(ctx, pad + 38, meterY + 12, innerW, 14, 7);
  ctx.fillStyle = '#140D0A';
  ctx.fill();
  const clamped = Math.max(0, Math.min(100, options.barPct));
  if (clamped > 0) {
    drawRoundedRect(ctx, pad + 38, meterY + 12, Math.max(14, (innerW * clamped) / 100), 14, 7);
    ctx.fillStyle = options.stamp.accentHex;
    ctx.fill();
  }

  // Bottom stats row (3 items)
  const statY = meterY + 68;
  const statStep = innerW / Math.max(1, options.stats.length);
  const statMaxW = statStep - 18;
  options.stats.forEach((stat, idx) => {
    const sx = pad + 38 + idx * statStep;
    ctx.fillStyle = '#9A8775';
    ctx.font = `600 14px ${sansFont}`;
    ctx.fillText(fitCanvasText(ctx, stat.label, statMaxW), sx, statY);
    ctx.fillStyle = '#FAF5EC';
    ctx.font = `700 24px ${sansFont}`;
    ctx.fillText(fitCanvasText(ctx, stat.value, statMaxW), sx, statY + 32);
  });

  // Footer
  const footerY = height - pad - 24;
  ctx.fillStyle = '#9A8775';
  ctx.font = `500 14px ${sansFont}`;
  ctx.fillText('Spot prices lie. Check your real cash-out at Oriven.', pad + 38, footerY);
  const attrText = 'Data by CoinGecko';
  const attrW = ctx.measureText(attrText).width;
  ctx.fillStyle = '#9EB05B';
  ctx.fillText(attrText, width - pad - 38 - attrW, footerY);

  return canvas.toDataURL('image/png');
}

export function RealityCardModal({
  open,
  onClose,
  payload,
  onQuoteResolved,
  currency,
  fiatRates,
  privacyMode,
}: RealityCardModalProps) {
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [fetchedQuote, setFetchedQuote] = useState<ExitRealityQuote | null>(null);
  const [selfFetchingQuote, setSelfFetchingQuote] = useState(false);
  const [quoteRetryTick, setQuoteRetryTick] = useState(0);
  const onQuoteResolvedRef = useRef(onQuoteResolved);
  onQuoteResolvedRef.current = onQuoteResolved;

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const coinMint = payload?.kind === 'coin' ? payload.report.mint : null;
  const coinTradeUsd = payload?.kind === 'coin' ? payload.tradeUsd : 500;
  const parentQuote = payload?.kind === 'coin' ? payload.quote : null;
  const parentQuoteLoading = payload?.kind === 'coin' ? Boolean(payload.quoteLoading) : false;

  useEffect(() => {
    setQuoteRetryTick(0);
    setFetchedQuote((prev) =>
      prev && prev.mint === coinMint && prev.inputUsd === coinTradeUsd ? prev : null
    );
  }, [open, coinMint, coinTradeUsd]);

  useEffect(() => {
    if (!open || !coinMint) {
      setSelfFetchingQuote(false);
      return;
    }
    if (
      parentQuote &&
      parentQuote.mint === coinMint &&
      parentQuote.inputUsd === coinTradeUsd &&
      parentQuote.status !== 'unavailable' &&
      quoteRetryTick === 0
    ) {
      setSelfFetchingQuote(false);
      return;
    }
    if (parentQuoteLoading && quoteRetryTick === 0) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    async function fetchLiveQuoteForModal() {
      setSelfFetchingQuote(true);
      try {
        const res = await fetch(
          `/api/exit-reality?mint=${encodeURIComponent(coinMint!)}&amountUsd=${coinTradeUsd}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }
        if (!cancelled) {
          const loaded = data as ExitRealityQuote;
          setFetchedQuote(loaded);
          onQuoteResolvedRef.current?.(loaded, coinTradeUsd);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return;
        setFetchedQuote(null);
      } finally {
        if (!cancelled) setSelfFetchingQuote(false);
      }
    }

    fetchLiveQuoteForModal();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, coinMint, coinTradeUsd, parentQuote, parentQuoteLoading, quoteRetryTick]);

  if (!open || !payload) return null;

  let eyebrow = '';
  let title = '';
  let subtitle = '';
  let stamp: StampStyle;
  let leftLabel = '';
  let leftValue = '';
  let rightLabel = '';
  let rightValue = '';
  let barPct = 100;
  let barLeftCaption = '';
  let barRightCaption = '';
  let stats: Array<{ label: string; value: string }> = [];
  let tweetText = '';
  let fileName = 'oriven-reality-card.png';
  let isQuoteLoading = false;
  let canRetryCoinQuote = false;

  if (payload.kind === 'coin') {
    const { report, tradeUsd } = payload;
    const matchingParent =
      parentQuote && parentQuote.mint === report.mint && parentQuote.inputUsd === tradeUsd
        ? parentQuote
        : null;
    const matchingSelf =
      fetchedQuote && fetchedQuote.mint === report.mint && fetchedQuote.inputUsd === tradeUsd
        ? fetchedQuote
        : null;
    const activeQuote =
      matchingSelf && matchingSelf.status !== 'unavailable'
        ? matchingSelf
        : matchingParent ?? matchingSelf;
    isQuoteLoading = (parentQuoteLoading || selfFetchingQuote) && !activeQuote;
    canRetryCoinQuote = !isQuoteLoading && (!activeQuote || activeQuote.status === 'unavailable');

    stamp = getCoinStamp(activeQuote, report.liquidityUsd, isQuoteLoading);
    eyebrow = 'EXIT REALITY CHECK';
    title = `${report.symbol} · ${report.name}`;
    subtitle = shortAddress(report.mint, 6, 6);
    leftLabel = 'Simulated sell (spot)';
    leftValue = formatFiat(tradeUsd, currency, fiatRates, { decimals: 0, privacyMode });

    const outUsd = activeQuote?.status === 'executable' ? activeQuote.executableOutUsd : null;
    rightLabel = `Real cash-out (${activeQuote?.outputSymbol ?? 'USDC'})`;
    rightValue = isQuoteLoading
      ? 'Quoting Jupiter…'
      : activeQuote?.status === 'no_route'
        ? 'No DEX route'
        : outUsd !== null
          ? formatFiat(outUsd, currency, fiatRates, { privacyMode })
          : 'Quote unavailable';

    const keptPct =
      activeQuote?.status === 'no_route'
        ? 0
        : outUsd !== null && tradeUsd > 0
          ? Math.min(100, Math.max(0, (outUsd / tradeUsd) * 100))
          : null;
    barPct = keptPct ?? 0;
    barLeftCaption = 'Exit value retained';
    barRightCaption = isQuoteLoading
      ? 'Fetching live Jupiter route…'
      : activeQuote?.status === 'no_route'
        ? '0% · Trapped'
        : keptPct === null
          ? 'Live DEX quote unavailable'
          : activeQuote?.priceImpactPct !== null && activeQuote?.priceImpactPct !== undefined
            ? `${keptPct.toFixed(1)}% kept · ${activeQuote.priceImpactPct.toFixed(2)}% slippage`
            : `${keptPct.toFixed(1)}% kept`;

    stats = [
      {
        label: 'Pool liquidity',
        value: formatFiat(report.liquidityUsd, currency, fiatRates, { compact: true, privacyMode }),
      },
      {
        label: 'Top 10 accounts',
        value:
          report.distribution.top10Pct !== null
            ? `${report.distribution.top10Pct.toFixed(1)}%`
            : 'N/A',
      },
      {
        label: 'Authorities',
        value:
          report.mintAuthority === 'revoked' && report.freezeAuthority === 'revoked'
            ? 'Revoked'
            : report.mintAuthority === 'active' || report.freezeAuthority === 'active'
              ? 'Active risk'
              : 'Mixed / Unk.',
      },
    ];

    fileName = `oriven-${report.symbol.toLowerCase().replace(/[^a-z0-9]/g, '') || 'coin'}-reality.png`;
    tweetText = `Checked ${report.symbol} on Oriven (${stamp.label}): selling ${leftValue} spot -> ${rightValue} real cash-out (${barRightCaption}). Spot prices lie — check before you buy on #Solana.`;
  } else {
    const { scan, targetSymbol } = payload;
    const realizablePortfolio =
      scan.summary.realizablePortfolioUsd ?? scan.summary.totalPortfolioUsd;
    const cashableUsd = realizablePortfolio + scan.summary.totalReclaimableUsd;
    const trappedUsd = scan.summary.trappedPaperUsd ?? 0;
    const haircutUsd = scan.summary.liquidityHaircutUsd ?? 0;
    const unexitableUsd = trappedUsd + haircutUsd;
    const paperUsd = cashableUsd + unexitableUsd;
    const cashablePct =
      paperUsd > 0 ? Math.min(100, Math.max(0, (cashableUsd / paperUsd) * 100)) : 100;
    const realizableDustUsd =
      scan.summary.realizableSweepableDustUsd ?? scan.summary.sweepableDustUsd;
    stamp = getWalletStamp(cashablePct, scan.summary.deadOrRiskyCount);

    eyebrow = 'WALLET REALITY RECEIPT';
    title = `Wallet ${shortAddress(scan.address, 4, 4)}`;
    subtitle = `${scan.network === 'mainnet-beta' ? 'Solana Mainnet' : 'Solana Devnet'} · ${scan.summary.totalAccounts} token accounts`;
    leftLabel = 'Paper portfolio value';
    leftValue = formatFiat(paperUsd, currency, fiatRates, { compact: true, privacyMode });
    rightLabel = 'Real cashable value';
    rightValue = formatFiat(cashableUsd, currency, fiatRates, { compact: true, privacyMode });

    barPct = cashablePct;
    barLeftCaption = 'Cashable vs. unexitable split';
    barRightCaption =
      haircutUsd > 0.01
        ? `${cashablePct.toFixed(0)}% cashable · ${scan.summary.deadOrRiskyCount} dead + thin-pool haircut`
        : `${cashablePct.toFixed(0)}% cashable · ${scan.summary.deadOrRiskyCount} dead bags`;

    stats = [
      {
        label: 'Reclaimable SOL rent',
        value: privacyMode ? '•••' : `+${scan.summary.reclaimableEmptyRentSol.toFixed(4)} SOL`,
      },
      {
        label: `Sweepable -> ${targetSymbol}`,
        value: formatFiat(realizableDustUsd, currency, fiatRates, { privacyMode }),
      },
      {
        label:
          haircutUsd > 0.01 && trappedUsd > 0.01
            ? 'Trapped + slippage'
            : haircutUsd > 0.01
              ? 'Pool slippage est.'
              : 'Trapped dead value',
        value: formatFiat(unexitableUsd, currency, fiatRates, { compact: true, privacyMode }),
      },
    ];

    fileName = `oriven-wallet-${scan.address.slice(0, 6)}-reality.png`;
    tweetText = `Oriven Wallet Reality Check (${stamp.label}): ${leftValue} paper value -> ${rightValue} real cashable (${scan.summary.deadOrRiskyCount} dead bags, +${scan.summary.reclaimableEmptyRentSol.toFixed(4)} SOL locked in rent). #Solana`;
  }

  async function handleDownloadPng() {
    if (isQuoteLoading || exportingPng) return;
    setExportingPng(true);
    try {
      const { sans, mono } = await resolveCanvasFonts();
      const dataUrl = renderRealityCardPng({
        eyebrow,
        title,
        subtitle,
        stamp,
        leftLabel,
        leftValue,
        rightLabel,
        rightValue,
        barPct,
        barLeftCaption,
        barRightCaption,
        stats,
        sansFont: sans,
        monoFont: mono,
      });
      if (!dataUrl) return;
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = fileName;
      a.click();
    } finally {
      setExportingPng(false);
    }
  }

  function handleCopySummary() {
    navigator.clipboard?.writeText(tweetText).catch(() => {});
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 1800);
  }

  const xIntentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(tweetText)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0C0806]/82 p-0 backdrop-blur-[4px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Share Oriven Reality Card"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-[#3D2D23] bg-[#221813] p-5 shadow-2xl sm:max-w-xl sm:rounded-2xl sm:p-6">
        <div className="flex items-center justify-between border-b border-[#34261E] pb-3.5">
          <div>
            <h2 className="text-base font-semibold text-[#F4ECE0]">Oriven Reality Card</h2>
            <p className="text-xs text-[#C8B8A6]">
              Download a clean PNG receipt or post straight to X.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reality card"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2B1F18] text-[#C8B8A6] transition hover:text-[#F4ECE0]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Luxury Espresso & Cream Preview Card */}
        <div className="surface-luxury relative mt-4 overflow-hidden rounded-2xl p-5">
          <div
            aria-hidden="true"
            className="mb-4 h-1 w-full rounded-full bg-gradient-to-r from-[#D49B63] via-[#F4ECE0] to-[#9EB05B]"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <OrivenLogo size="sm" variant="dark" />
              <span className="text-[11px] font-semibold tracking-wider text-[#9A8775]">
                · {eyebrow}
              </span>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${stamp.bgCls} ${stamp.textCls} ${stamp.borderCls}`}
            >
              {stamp.label}
            </span>
          </div>

          <div className="mt-4">
            <h3 className="truncate text-xl font-bold tracking-tight text-[#FAF5EC] sm:text-2xl">
              {title}
            </h3>
            <p className="font-mono-code text-xs text-[#C8B8A6]">{subtitle}</p>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#372920] bg-[#18100C] p-3">
              <div className="text-[11px] text-[#9A8775]">{leftLabel}</div>
              <div className="font-num mt-1 text-xl font-bold text-[#D6C5B3] sm:text-2xl">
                {leftValue}
              </div>
            </div>
            <div
              className={`rounded-xl border bg-[#1D140F] p-3 ${stamp.borderCls}`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#C8B8A6]">
                <span>{rightLabel}</span>
                {canRetryCoinQuote && (
                  <button
                    type="button"
                    onClick={() => setQuoteRetryTick((t) => t + 1)}
                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#D49B63] hover:text-[#FAF5EC]"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
              {isQuoteLoading ? (
                <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[#D49B63]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Quoting Jupiter…</span>
                </div>
              ) : (
                <div className={`font-num mt-1 text-xl font-bold sm:text-2xl ${stamp.textCls}`}>
                  {rightValue}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#C8B8A6]">{barLeftCaption}</span>
              <span className={`font-num font-semibold ${stamp.textCls}`}>{barRightCaption}</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#140D0A]">
              {isQuoteLoading ? (
                <div className="h-full w-1/3 animate-pulse rounded-full bg-[#D49B63]/50" />
              ) : (
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${barPct > 0 ? Math.max(4, Math.min(100, barPct)) : 0}%`,
                    backgroundColor: stamp.accentHex,
                  }}
                />
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-3.5">
            {stats.map((stat) => (
              <div key={stat.label}>
                <div className="text-[10px] text-[#9A8775]">{stat.label}</div>
                <div className="font-num mt-0.5 truncate text-xs font-bold text-[#FAF5EC] sm:text-sm">
                  {stat.value}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-[10px] text-[#9A8775]">
            <span>Spot prices lie. Check real cash-out.</span>
            <span className="font-semibold text-[#9EB05B]">Data by CoinGecko</span>
          </div>
        </div>

        {/* Share & Export Controls */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            disabled={isQuoteLoading || exportingPng}
            onClick={() => void handleDownloadPng()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F4ECE0] px-4 py-2.5 text-xs font-semibold text-[#1C130E] transition hover:bg-[#E7DAC6] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {isQuoteLoading || exportingPng ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>
              {isQuoteLoading
                ? 'Loading quote…'
                : exportingPng
                  ? 'Rendering PNG…'
                  : 'Download PNG'}
            </span>
          </button>

          <button
            type="button"
            disabled={isQuoteLoading}
            onClick={handleCopySummary}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#3D2D23] bg-[#19110D] px-4 py-2.5 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {copiedSummary ? (
              <Check className="h-3.5 w-3.5 text-[#8EC999]" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#C8B8A6]" />
            )}
            <span>{copiedSummary ? 'Copied text' : 'Copy summary'}</span>
          </button>

          {isQuoteLoading ? (
            <button
              type="button"
              disabled
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#D49B63]/45 bg-[#2C1F17] px-4 py-2.5 text-xs font-semibold text-[#F4ECE0] opacity-55 disabled:cursor-not-allowed"
            >
              <Share2 className="h-3.5 w-3.5 text-[#D49B63]" />
              <span>Post to X</span>
            </button>
          ) : (
            <a
              href={xIntentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#D49B63]/45 bg-[#2C1F17] px-4 py-2.5 text-xs font-semibold text-[#F4ECE0] transition hover:border-[#D49B63] hover:bg-[#38271D]"
            >
              <Share2 className="h-3.5 w-3.5 text-[#D49B63]" />
              <span>Post to X</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
