export function AppMark({
  className = 'h-5 w-5',
  title,
}: {
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="14"
        fill="#18181b"
        stroke="#3f3f46"
        strokeWidth="2.5"
      />
      <rect x="14" y="18" width="22" height="8" rx="3" fill="#f4f4f6" />
      <rect x="20" y="30" width="30" height="8" rx="3" fill="#a1a1aa" />
      <rect x="14" y="42" width="16" height="6" rx="2.5" fill="#71717a" />
      <line
        x1="32"
        y1="13"
        x2="32"
        y2="51"
        stroke="#f4f4f5"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <polygon points="28,12 36,12 32,17" fill="#f4f4f5" />
    </svg>
  );
}
