import Link from 'next/link';

interface CoinGeckoBadgeProps {
  compact?: boolean;
  className?: string;
}

export function CoinGeckoBadge({ compact = false, className = '' }: CoinGeckoBadgeProps) {
  return (
    <Link
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Data by CoinGecko API"
      className={`inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/[0.07] px-2.5 py-1 text-[11px] font-medium text-emerald-200/90 transition hover:border-emerald-400/45 hover:bg-emerald-400/15 hover:text-white ${className}`}
    >
      <span className="relative flex h-2 w-2 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#14F195] opacity-70" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-[#14F195]" />
      </span>
      <span className="whitespace-nowrap">
        {compact ? 'Data by CoinGecko' : 'Data by CoinGecko'}
      </span>
    </Link>
  );
}
