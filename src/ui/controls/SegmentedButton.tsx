import type { ReactNode } from 'react';
import { HintTooltip } from '../HintTooltip';

export function SegmentedButton({
  active,
  onClick,
  children,
  title,
  disabled,
  className = '',
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
  disabled?: boolean;
  className?: string;
}) {
  const button = (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`ui-press flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-3 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
        active
          ? 'bg-[var(--m-primary-container)] font-semibold text-[var(--m-on-primary-container)]'
          : 'text-paper-muted hover:text-paper-ink'
      } ${disabled ? 'cursor-not-allowed opacity-40' : ''} ${className}`}
    >
      {children}
    </button>
  );
  return title ? <HintTooltip title={title} className="flex min-w-0 flex-1">{button}</HintTooltip> : button;
}
