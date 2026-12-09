import Link from 'next/link';

interface CoinGeckoBadgeProps {
  compact?: boolean;
  snapshotAt?: number | null;
  className?: string;
}

export function CoinGeckoBadge({
  compact = false,
  snapshotAt = null,
  className = '',
}: CoinGeckoBadgeProps) {
  const formattedSnapshot =
    snapshotAt !== null && Number.isFinite(snapshotAt)
      ? new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }).format(new Date(snapshotAt))
      : null;

  return (
    <div className={`inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#9A8775] ${className}`}>
      <Link
        href="https://www.coingecko.com/en/api"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Data by CoinGecko API"
        className="inline-flex items-center gap-2 font-medium text-[#C8B8A6] transition hover:text-[#F4ECE0]"
      >
        <span
          aria-hidden="true"
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#9EB05B]/15"
        >
          <span className="h-2 w-2 rounded-full bg-[#9EB05B]" />
        </span>
        <span className="whitespace-nowrap">Data by CoinGecko</span>
      </Link>
      {!compact && formattedSnapshot && (
        <>
          <span aria-hidden="true" className="text-[#594639]">
            ·
          </span>
          <span className="font-num text-[#9A8775]">Snapshot: {formattedSnapshot}</span>
        </>
      )}
    </div>
  );
}
