import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { hexToRgb, isValidHexColor } from '../../core/themes';

const QUICK_SWATCHES = [
  '#09090b',
  '#1e293b',
  '#3f3f46',
  '#f8fafc',
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#a855f7',
  '#ec4899',
];

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (n: number) =>
    Math.round(Math.max(0, Math.min(255, (n + m) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function HexColorRow({
  value,
  onChange,
  label,
  disabled,
  className = '',
}: {
  value: string;
  onChange: (hex: string) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  const safeHex = isValidHexColor(value) ? value.toLowerCase() : '#3b82f6';
  const [draft, setDraft] = useState(safeHex);
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const [hsv, setHsv] = useState(() => {
    const rgb = hexToRgb(safeHex) ?? { r: 59, g: 130, b: 246 };
    return rgbToHsv(rgb.r, rgb.g, rgb.b);
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const svBoxRef = useRef<HTMLDivElement | null>(null);
  const hueBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!focused) setDraft(safeHex);
    const rgb = hexToRgb(safeHex);
    if (rgb) {
      const next = rgbToHsv(rgb.r, rgb.g, rgb.b);
      setHsv((prev) => ({
        h: next.s < 0.01 ? prev.h : next.h,
        s: next.s,
        v: next.v,
      }));
    }
  }, [safeHex, focused]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popW = 224;
    const popH = 248;
    const margin = 8;
    let left = rect.left;
    if (left + popW > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popW - margin);
    }
    let top = rect.bottom + 6;
    if (top + popH > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - popH - 6);
    }
    setPos({ left, top });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!popoverRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const commit = (raw: string) => {
    const trimmed = raw.trim();
    const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    if (isValidHexColor(withHash)) {
      const lower = withHash.toLowerCase();
      onChange(lower);
      setDraft(lower);
    } else {
      setDraft(safeHex);
    }
  };

  const updateSvFromPointer = (clientX: number, clientY: number) => {
    const box = svBoxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    setHsv((prev) => {
      const next = { ...prev, s, v };
      onChange(hsvToHex(next.h, next.s, next.v));
      return next;
    });
  };

  const updateHueFromPointer = (clientX: number) => {
    const bar = hueBarRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const h = Math.max(0, Math.min(359.9, ((clientX - rect.left) / rect.width) * 360));
    setHsv((prev) => {
      const next = { ...prev, h };
      onChange(hsvToHex(next.h, next.s, next.v));
      return next;
    });
  };

  const startSvDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    updateSvFromPointer(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => updateSvFromPointer(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startHueDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    updateHueFromPointer(e.clientX);
    const onMove = (ev: PointerEvent) => updateHueFromPointer(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const pureHueHex = hsvToHex(hsv.h, 1, 1);

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {label && <span className="shrink-0 text-[11px] text-paper-muted">{label}</span>}
      <div
        className={`ui-field flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full px-2.5 ${
          disabled ? 'opacity-50' : ''
        }`}
      >
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-label={label ?? 'Выбор цвета'}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="ui-focus-ring h-4.5 w-4.5 shrink-0 cursor-pointer rounded-full transition-transform hover:scale-105 disabled:cursor-default"
          style={{ backgroundColor: safeHex }}
        />
        <input
          type="text"
          disabled={disabled}
          aria-label={label ? `${label} HEX` : 'HEX цвет'}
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
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              setDraft(safeHex);
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-[11.5px] font-medium uppercase tabular-nums text-paper-ink outline-none"
        />
      </div>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            data-context-menu="true"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            style={{ left: pos.left, top: pos.top }}
            className="animate-menu-in fixed z-[105] w-[228px] rounded-[22px] bg-[var(--bg-modal)] p-3 text-paper-ink ui-surface-shadow"
          >
            <div
              ref={svBoxRef}
              onPointerDown={startSvDrag}
              className="relative h-32 w-full cursor-crosshair overflow-hidden rounded-2xl"
              style={{
                backgroundColor: pureHueHex,
                backgroundImage:
                  'linear-gradient(to top, #000000, transparent), linear-gradient(to right, #ffffff, transparent)',
              }}
            >
              <div
                className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
                style={{
                  left: `${hsv.s * 100}%`,
                  top: `${(1 - hsv.v) * 100}%`,
                  backgroundColor: safeHex,
                }}
              />
            </div>

            <div
              ref={hueBarRef}
              onPointerDown={startHueDrag}
              className="relative mt-2.5 h-3 w-full cursor-ew-resize rounded-full"
              style={{
                background:
                  'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
              }}
            >
              <div
                className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.55)]"
                style={{
                  left: `${(hsv.h / 360) * 100}%`,
                  backgroundColor: pureHueHex,
                }}
              />
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {QUICK_SWATCHES.map((sw) => (
                <button
                  key={sw}
                  type="button"
                  aria-label={`Цвет ${sw}`}
                  onClick={() => onChange(sw)}
                  className={`h-4.5 w-4.5 rounded-full transition-transform hover:scale-110 ${
                    safeHex === sw
                      ? 'ring-2 ring-[var(--m-primary)] ring-offset-1 ring-offset-[var(--bg-modal)]'
                      : ''
                  }`}
                  style={{ backgroundColor: sw }}
                />
              ))}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
