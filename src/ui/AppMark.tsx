export function AppMark({
  className = 'h-5 w-5',
  title,
}: {
  className?: string;
  title?: string;
}) {
  return (
    <svg viewBox="0 0 256 256" className={className} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <rect width="256" height="256" rx="60" fill="#171a24" />
      <path d="M26 151C43 120 51 70 93 66c37-4 58 18 76 49-25-13-45-16-63-8-20 9-25 32-43 41-11 5-24 4-37 3Z" fill="#f3f4fa" />
      <path d="M87 131c25 13 45 16 63 8 20-9 25-32 43-41 11-5 24-4 37-3-17 31-25 81-67 85-37 4-58-18-76-49Z" fill="#849bff" />
    </svg>
  );
}
