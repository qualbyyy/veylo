import { useEffect, useRef, useState } from 'react';
import { roundStepped } from './math';
import { HintTooltip } from '../HintTooltip';

export function ScrubPill({
  label,
  value,
  min,
  max,
  step = 1,
  decimals = 0,
  unit = '',
  defaultValue,
  onChange,
  onChangeStart,
  onChangeEnd,
  className = '',
  ariaLabel,
  disabled,
}: {
  label?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  unit?: string;
  defaultValue?: number;
  onChange: (value: number) => void;
  onChangeStart?: () => void;
  onChangeEnd?: () => void;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const safeMax = max > min ? max : min + 1;
  const clamped = Math.min(safeMax, Math.max(min, value));
  const percent = ((clamped - min) / (safeMax - min)) * 100;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);
  const onChangeEndRef = useRef(onChangeEnd);
  onChangeEndRef.current = onChangeEnd;
  const dragRef = useRef<{
    startX: number;
    startVal: number;
    lastVal: number;
    moved: boolean;
    width: number;
  } | null>(null);

  const abortActiveDrag = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    onChangeEndRef.current?.();
  };
  const abortActiveDragRef = useRef(abortActiveDrag);
  abortActiveDragRef.current = abortActiveDrag;

  const formatNum = (n: number) =>
    decimals > 0 ? Number(n.toFixed(decimals)).toString() : String(Math.round(n));

  useEffect(() => {
    return () => {
      abortActiveDragRef.current();
    };
  }, []);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commitDraft = () => {
    const parsed = Number.parseFloat(draft.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      const next = Math.min(safeMax, Math.max(min, parsed));
      onChange(roundStepped(next, min, step));
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <div
        className={`flex h-7 items-center rounded-lg border border-paper-accent bg-ui-control px-2 ${className}`}
      >
        {label && (
          <span className="mr-1.5 shrink-0 text-[11px] text-paper-muted">{label}</span>
        )}
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          aria-label={ariaLabel ?? label}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setEditing(false);
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-right font-display text-[11px] text-paper-ink outline-none"
        />
      </div>
    );
  }

  return (
    <HintTooltip title="Перетащите бегунок (Shift — точнее), нажмите на число для ввода, Alt + клик — сброс" className="block min-w-0">
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel ?? label}
      aria-valuemin={min}
      aria-valuemax={safeMax}
      aria-valuenow={clamped}
      aria-disabled={disabled || undefined}
      onDoubleClick={() => {
        if (disabled || defaultValue === undefined) return;
        onChange(Math.min(safeMax, Math.max(min, defaultValue)));
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        let next: number | null = null;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = clamped - step;
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = clamped + step;
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(roundStepped(Math.min(safeMax, Math.max(min, next)), min, step));
      }}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.preventDefault();
        if (e.altKey && defaultValue !== undefined) {
          onChange(Math.min(safeMax, Math.max(min, defaultValue)));
          return;
        }
        const rect = trackRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0) return;
        if (typeof e.currentTarget.setPointerCapture === 'function') {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Synthetic pointer events in tests may not register a pointerId
          }
        }
        onChangeStart?.();
        const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        const next = roundStepped(min + ratio * (safeMax - min), min, step);
        if (next !== clamped) onChange(next);
        dragRef.current = {
          startX: e.clientX,
          startVal: next,
          lastVal: next,
          moved: false,
          width: Math.max(60, rect.width),
        };
      }}
      onPointerMove={(e) => {
        const drag = dragRef.current;
        if (!drag || disabled) return;
        const dx = e.clientX - drag.startX;
        if (!drag.moved && Math.abs(dx) >= 3) {
          drag.moved = true;
        }
        if (!drag.moved) return;
        const mult = e.shiftKey ? 0.1 : 1;
        const delta = ((dx * mult) / drag.width) * (safeMax - min);
        const next = Math.min(safeMax, Math.max(min, drag.startVal + delta));
        const stepped = roundStepped(next, min, step);
        drag.lastVal = stepped;
        onChange(stepped);
      }}
      onPointerUp={(e) => {
        if (
          typeof e.currentTarget.hasPointerCapture === 'function' &&
          e.currentTarget.hasPointerCapture(e.pointerId)
        ) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        const drag = dragRef.current;
        dragRef.current = null;
        if (!drag) return;
        onChangeEnd?.();
      }}
      onPointerCancel={() => {
        abortActiveDrag();
      }}
      className={`relative flex h-[60px] select-none flex-col items-start justify-center rounded-[18px] bg-ui-control px-3.5 pr-[53%] text-[12px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-paper-accent ${
        disabled ? 'cursor-default opacity-50' : 'cursor-ew-resize'
      } ${className}`}
    >
      <span ref={trackRef} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 h-3.5 w-[38%] -translate-y-1/2 rounded-full bg-[var(--m-secondary-container)]">
        <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--m-primary)]" style={{ width: `${percent}%` }} />
        <span className="absolute right-[5px] top-1/2 h-1 w-1 -translate-y-1/2 rounded-full bg-[var(--m-primary)] opacity-70" />
        <span className="absolute top-1/2 h-[26px] w-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--m-primary)] shadow-[0_0_0_3px_var(--color-ui-control)]" style={{ left: `clamp(2.5px, ${percent}%, calc(100% - 2.5px))` }} />
      </span>
      {label && (
        <span className="relative z-10 w-full truncate font-medium text-paper-ink">{label}</span>
      )}
      <button type="button" disabled={disabled} aria-label={`Изменить значение ${ariaLabel ?? label ?? ''}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setDraft(formatNum(clamped)); setEditing(true); }} className="relative z-10 mt-0.5 max-w-full truncate font-display text-[11px] text-paper-muted tabular-nums">
        {formatNum(clamped)}
        {unit}
      </button>
    </div>
    </HintTooltip>
  );
}
