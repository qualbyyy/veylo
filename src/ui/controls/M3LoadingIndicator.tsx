export function M3LoadingIndicator({
  size = 20,
  strokeWidth = 2.8,
  className = '',
  label = 'Загрузка',
}: {
  size?: number;
  strokeWidth?: number;
  className?: string;
  label?: string;
}) {
  const r = 10;
  return (
    <span
      role="status"
      aria-label={label}
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
    >
      <svg
        viewBox="0 0 28 28"
        width={size}
        height={size}
        fill="none"
        className="block"
        style={{ animation: 'timline-m3-rotate 1.35s linear infinite' }}
      >
        <circle
          cx="14"
          cy="14"
          r={r}
          stroke="var(--m-primary-container)"
          strokeWidth={strokeWidth}
          opacity="0.55"
        />
        <circle
          cx="14"
          cy="14"
          r={r}
          stroke="var(--m-primary)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          style={{ animation: 'timline-m3-dash 1.35s cubic-bezier(0.4, 0, 0.2, 1) infinite' }}
        />
      </svg>
    </span>
  );
}
