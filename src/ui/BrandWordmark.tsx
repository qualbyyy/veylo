export function BrandWordmark({ className = '' }: { className?: string }) {
  return <span role="img" aria-label="Veylo" className={`inline-block shrink-0 bg-current align-middle ${className}`} style={{ aspectRatio: '3524 / 951', mask: 'url(./veylo-wordmark.svg) center / contain no-repeat', WebkitMask: 'url(./veylo-wordmark.svg) center / contain no-repeat' }} />;
}
