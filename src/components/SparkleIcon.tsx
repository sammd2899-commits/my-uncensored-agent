import { useId } from 'react';

interface SparkleIconProps {
  className?: string;
  size?: number;
  animated?: boolean;
  gradient?: boolean;
}

export function SparkleIcon({
  className = '',
  size = 24,
  animated = false,
  gradient = true,
}: SparkleIconProps) {
  const gradId = useId();

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`${animated ? 'animate-sparkle' : ''} ${className}`}
    >
      {gradient && (
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="26" y2="26" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="52%" stopColor="#9B72CB" />
            <stop offset="100%" stopColor="#D96570" />
          </linearGradient>
        </defs>
      )}
      <path
        d="M14 1.75C14.78 8.38 19.62 13.22 26.25 14C19.62 14.78 14.78 19.62 14 26.25C13.22 19.62 8.38 14.78 1.75 14C8.38 13.22 13.22 8.38 14 1.75Z"
        fill={gradient ? `url(#${gradId})` : 'currentColor'}
      />
    </svg>
  );
}
