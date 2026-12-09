interface OrivenLogoProps {
  size?: 'sm' | 'md';
  variant?: 'light' | 'dark';
  showWordmark?: boolean;
  className?: string;
}

export function OrivenLogo({
  size = 'md',
  variant = 'dark',
  showWordmark = true,
  className = '',
}: OrivenLogoProps) {
  const iconSize = size === 'sm' ? 'h-5 w-5' : 'h-6 w-6';
  const textSize = size === 'sm' ? 'text-base' : 'text-lg';
  const isDark = variant === 'dark';

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={`${iconSize} shrink-0`}
      >
        <circle
          cx="12"
          cy="12"
          r="9.25"
          stroke={isDark ? '#FAF6F0' : '#2C1F17'}
          strokeWidth="1.75"
          opacity={isDark ? '0.28' : '0.22'}
        />
        <path
          d="M12 2.75A9.25 9.25 0 1 1 3.98 16.6"
          stroke={isDark ? '#C5884E' : '#B47943'}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="3.4" fill={isDark ? '#FAF6F0' : '#2C1F17'} />
      </svg>
      {showWordmark && (
        <span
          className={`${textSize} font-bold tracking-tight ${
            isDark ? 'text-[#FAF6F0]' : 'text-[#241A13]'
          }`}
        >
          Oriven
        </span>
      )}
    </span>
  );
}

export function SolanaMark({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <path
        d="M4.2 5.4h10.2l1.4-1.8H5.6L4.2 5.4Zm1.4 3.7h10.2l-1.4 1.8H4.2l1.4-1.8Zm-1.4 5.5h10.2l1.4-1.8H5.6l-1.4 1.8Z"
        fill="currentColor"
      />
    </svg>
  );
}
