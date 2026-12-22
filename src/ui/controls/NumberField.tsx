import { useEffect, useState } from 'react';

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  decimals = 0,
  unit,
  disabled,
  className = '',
}: {
  label?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  unit?: string;
  disabled?: boolean;
  className?: string;
}) {
  const format = (n: number) =>
    decimals > 0 ? String(Number(n.toFixed(decimals))) : String(Math.round(n));
  const [draft, setDraft] = useState(() => format(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(format(value));
    }
  }, [value, focused, decimals]);

  const commit = (raw: string) => {
    const parsed = Number.parseFloat(raw.replace(',', '.'));
    if (!Number.isFinite(parsed)) {
      setDraft(format(value));
      return;
    }
    let next = parsed;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    onChange(next);
    setDraft(format(next));
  };

  return (
    <label
      className={`ui-field flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] ${
        disabled ? 'opacity-50' : ''
      } ${className}`}
    >
      {label && <span className="shrink-0 text-paper-muted">{label}</span>}
      <input
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={draft}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit(draft);
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(draft);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const delta = (e.shiftKey ? 10 : 1) * step * (e.key === 'ArrowUp' ? 1 : -1);
            let next = value + delta;
            if (min !== undefined) next = Math.max(min, next);
            if (max !== undefined) next = Math.min(max, next);
            onChange(next);
            setDraft(format(next));
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-right text-[11.5px] font-medium text-paper-ink outline-none tabular-nums"
      />
      {unit && <span className="shrink-0 text-[10px] text-paper-muted">{unit}</span>}
    </label>
  );
}
