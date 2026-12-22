import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export function CollapsibleSection({
  title,
  defaultOpen = true,
  rightSlot,
  children,
  className = '',
}: {
  title: string;
  defaultOpen?: boolean;
  rightSlot?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className={`border-b border-ui-border-soft ${className}`}>
      <div className="flex h-8 items-center justify-between gap-1 px-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-medium text-paper-ink hover:text-paper-accent"
        >
          <ChevronDown
            className={`h-3 w-3 shrink-0 text-paper-muted transition-transform duration-150 ${
              open ? '' : '-rotate-90'
            }`}
            strokeWidth={2}
          />
          <span className="truncate">{title}</span>
        </button>
        {rightSlot}
      </div>
      {open && <div className="px-3 pb-3">{children}</div>}
    </section>
  );
}
