import type { ReactNode } from 'react';
import { NumberField } from '../controls';

export function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2.5">
      <div className="px-1">
        <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-paper-muted">
          {title}
        </h3>
        {description && (
          <p className="mt-0.5 text-[11.5px] text-paper-muted">{description}</p>
        )}
      </div>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

export function SettingsRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-[18px] bg-[var(--bg-shell)] px-4 py-3 transition-colors">
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium text-paper-ink">{label}</div>
        {hint && <div className="mt-0.5 text-[11px] text-paper-muted">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function SettingsToggleRow({
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[18px] bg-[var(--bg-shell)] px-4 py-3 transition-colors">
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium text-paper-ink">{label}</div>
        {hint && <div className="mt-0.5 text-[11px] text-paper-muted">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
        className={`ui-focus-ring flex h-6 w-11 shrink-0 items-center overflow-hidden rounded-full p-0.5 transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
          checked
            ? 'bg-[var(--m-primary)]'
            : 'bg-[var(--toggle-track-off)]'
        }`}
      >
        <span
          className={`h-5 w-5 shrink-0 rounded-full transition-transform duration-200 ease-out ${
            checked
              ? 'translate-x-5 bg-[var(--m-on-primary)]'
              : 'translate-x-0 scale-75 bg-[var(--toggle-knob-off)]'
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsNumberRow({
  label,
  hint,
  value,
  onChange,
  min,
  max,
  step = 1,
  decimals = 0,
  unit,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  unit?: string;
}) {
  return (
    <SettingsRow label={label} hint={hint}>
      <NumberField
        value={value}
        onChange={onChange}
        min={min}
        max={max}
        step={step}
        decimals={decimals}
        unit={unit}
        className="w-24"
      />
    </SettingsRow>
  );
}
