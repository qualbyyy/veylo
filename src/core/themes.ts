import { storageKey } from './appConfig';

export type ThemeId = 'obsidian' | 'studio';

const THEME_CACHE_KEY = storageKey('theme-cache');

export type UiScale = number;
export const UI_SCALE_MIN = 80;
export const UI_SCALE_MAX = 120;
export const UI_SCALE_DEFAULT = 100;
export const UI_SCALE_STEP = 5;

export function normalizeThemeId(raw: unknown): ThemeId {
  if (raw === 'studio' || raw === 'paper' || raw === 'light') {
    return 'studio';
  }
  return 'obsidian';
}

export function getSelectionAccentColor(themeId: ThemeId): string {
  return themeId === 'studio' ? '#2B4C65' : '#A6C8FF';
}

export function normalizeUiScale(raw: unknown): UiScale {
  if (raw === 'compact') return 90;
  if (raw === 'normal') return 100;
  if (raw === 'large') return 112;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, Math.round(raw)));
  }
  return UI_SCALE_DEFAULT;
}

export function uiScaleToTier(scale: UiScale): 'compact' | 'normal' | 'large' {
  if (scale <= 92) return 'compact';
  if (scale >= 108) return 'large';
  return 'normal';
}

export interface ThemeTokens {
  shell: string;
  bg: string;
  canvas: string;
  panel: string;
  control: string;
  elevated: string;
  hover: string;
  border: string;
  borderSoft: string;
  ink: string;
  muted: string;
  danger: string;
}

export interface ThemePreset {
  id: ThemeId;
  label: string;
  isDark: boolean;
  defaultAccent: string;
  tokens: ThemeTokens;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'obsidian',
    label: 'Графит OLED',
    isDark: true,
    defaultAccent: '#A6C8FF',
    tokens: {
      shell: '#0E1013',
      bg: '#13161A',
      canvas: '#0E1013',
      panel: '#171A1F',
      control: '#21252C',
      elevated: '#1B1F26',
      hover: '#262C36',
      border: 'rgba(232, 236, 242, 0.10)',
      borderSoft: 'rgba(232, 236, 242, 0.05)',
      ink: '#E8ECF2',
      muted: '#929AA6',
      danger: '#F2B8B5',
    },
  },
  {
    id: 'studio',
    label: 'Тёплая бумага',
    isDark: false,
    defaultAccent: '#2B4C65',
    tokens: {
      shell: '#F7F6F2',
      bg: '#F0EFEA',
      canvas: '#E3E1DA',
      panel: '#EEEDE7',
      control: '#FFFFFF',
      elevated: '#FFFFFF',
      hover: '#E3E1DA',
      border: 'rgba(24, 25, 27, 0.10)',
      borderSoft: 'rgba(24, 25, 27, 0.06)',
      ink: '#18191B',
      muted: '#5F6268',
      danger: '#B3261E',
    },
  },
];

export function isValidHexColor(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex);
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  if (!isValidHexColor(hex)) return null;
  const raw = hex.slice(1);
  return {
    r: Number.parseInt(raw.slice(0, 2), 16),
    g: Number.parseInt(raw.slice(2, 4), 16),
    b: Number.parseInt(raw.slice(4, 6), 16),
  };
}

function toHexChannel(value: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(value)));
  return clamped.toString(16).padStart(2, '0');
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

export interface HsvColor {
  /** Оттенок: 0..360° */
  h: number;
  /** Насыщенность: 0..1 */
  s: number;
  /** Яркость (Value): 0..1 */
  v: number;
}

export function rgbToHsv(r: number, g: number, b: number): HsvColor {
  const rn = Math.max(0, Math.min(1, r / 255));
  const gn = Math.max(0, Math.min(1, g / 255));
  const bn = Math.max(0, Math.min(1, b / 255));
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const v = max;
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d > 1e-8) {
    if (max === rn) {
      h = 60 * (((gn - bn) / d) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / d + 2);
    } else {
      h = 60 * ((rn - gn) / d + 4);
    }
    if (h < 0) h += 360;
  }
  return { h, s, v };
}

export function hsvToRgb(
  h: number,
  s: number,
  v: number
): { r: number; g: number; b: number } {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(1, s));
  const vv = Math.max(0, Math.min(1, v));
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hh < 60) {
    r1 = c;
    g1 = x;
  } else if (hh < 120) {
    r1 = x;
    g1 = c;
  } else if (hh < 180) {
    g1 = c;
    b1 = x;
  } else if (hh < 240) {
    g1 = x;
    b1 = c;
  } else if (hh < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export function hexToHsv(hex: string): HsvColor | null {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHsv(rgb.r, rgb.g, rgb.b) : null;
}

export function hsvToHex(h: number, s: number, v: number): string {
  const { r, g, b } = hsvToRgb(h, s, v);
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

export function computeAccentHover(hex: string, isDark: boolean): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return isDark ? '#e89578' : '#c86443';
  const factor = 0.12;
  const r = isDark ? rgb.r + (255 - rgb.r) * factor : rgb.r * (1 - factor);
  const g = isDark ? rgb.g + (255 - rgb.g) * factor : rgb.g * (1 - factor);
  const b = isDark ? rgb.b + (255 - rgb.b) * factor : rgb.b * (1 - factor);
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

export function getThemePreset(themeId: ThemeId): ThemePreset {
  return THEME_PRESETS.find((preset) => preset.id === themeId) ?? THEME_PRESETS[0];
}

export function resolveThemeTokens(themeId: ThemeId): ThemeTokens {
  return getThemePreset(themeId).tokens;
}

export function applyThemeToDom(opts: {
  themeId: ThemeId | string;
  customCanvasBg?: string | null;
  uiScale?: number | 'compact' | 'normal' | 'large';
}): void {
  if (typeof document === 'undefined') return;

  const normalizedId = normalizeThemeId(opts.themeId);
  const preset = getThemePreset(normalizedId);
  const tokens = preset.tokens;
  const accent = preset.defaultAccent;
  const accentHover = preset.isDark ? '#BDD6FF' : '#213B4F';
  const canvasBg =
    opts.customCanvasBg && isValidHexColor(opts.customCanvasBg)
      ? opts.customCanvasBg
      : tokens.canvas;

  const root = document.documentElement;
  root.style.setProperty('--color-ui-shell', tokens.shell);
  root.style.setProperty('--color-paper-bg', tokens.bg);
  root.style.setProperty('--color-paper-canvas', canvasBg);
  root.style.setProperty('--color-paper-panel', tokens.panel);
  root.style.setProperty('--color-ui-control', tokens.control);
  root.style.setProperty('--color-ui-elevated', tokens.elevated);
  root.style.setProperty('--color-paper-hover', tokens.hover);
  root.style.setProperty('--color-paper-border', tokens.border);
  root.style.setProperty('--color-ui-border-soft', tokens.borderSoft);
  root.style.setProperty('--color-paper-accent', accent);
  root.style.setProperty('--color-paper-accent-hover', accentHover);
  root.style.setProperty('--color-paper-ink', tokens.ink);
  root.style.setProperty('--color-paper-muted', tokens.muted);
  root.style.setProperty('--color-paper-danger', tokens.danger);

  root.style.setProperty('--bg-shell', tokens.shell);
  root.style.setProperty('--bg-chrome', tokens.bg);
  root.style.setProperty('--bg-panel', tokens.panel);
  root.style.setProperty('--bg-modal', tokens.elevated);
  root.style.setProperty('--bg-field', tokens.control);
  root.style.setProperty(
    '--field-shadow',
    preset.isDark
      ? 'inset 0 1px 2px rgba(0, 0, 0, 0.25)'
      : 'inset 0 1px 2px rgba(0, 0, 0, 0.06)'
  );
  root.style.setProperty('--bg-seg-track', preset.isDark ? '#0E1013' : '#E3E1DA');
  root.style.setProperty('--bg-canvas', canvasBg);
  root.style.setProperty('--m-primary', accent);
  root.style.setProperty('--m-on-primary', preset.isDark ? '#07264D' : '#FFFFFF');
  root.style.setProperty('--m-primary-container', preset.isDark ? '#203A5E' : '#D5E4F0');
  root.style.setProperty('--m-on-primary-container', preset.isDark ? '#D4E4FF' : '#122B3F');
  root.style.setProperty('--m-secondary-container', preset.isDark ? '#262C36' : '#E3E1DA');
  root.style.setProperty('--m-on-secondary-container', preset.isDark ? '#DCE3ED' : '#1E2024');
  root.style.setProperty('--border-subtle', 'transparent');
  root.style.setProperty(
    '--border-hover',
    preset.isDark ? 'rgba(232, 236, 242, 0.12)' : 'rgba(24, 25, 27, 0.12)'
  );
  root.style.setProperty(
    '--border-active',
    preset.isDark ? 'rgba(166, 200, 255, 0.55)' : 'rgba(43, 76, 101, 0.45)'
  );
  root.style.setProperty('--inner-highlight', 'none');
  root.style.setProperty(
    '--surface-shadow',
    preset.isDark
      ? '0 10px 30px rgba(0, 0, 0, 0.38)'
      : '0 8px 24px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.05)'
  );
  root.style.setProperty('--shadow-btn', 'none');
  root.style.setProperty('--shadow-card', 'none');
  root.style.setProperty(
    '--shadow-artboard',
    preset.isDark
      ? '0 6px 18px rgba(0, 0, 0, 0.42)'
      : '0 4px 12px rgba(0, 0, 0, 0.10)'
  );
  root.style.setProperty(
    '--toggle-track-off',
    preset.isDark ? '#262C36' : '#D5D3CC'
  );
  root.style.setProperty(
    '--toggle-knob-off',
    preset.isDark ? '#929AA6' : '#FFFFFF'
  );
  root.style.setProperty('--text-primary', tokens.ink);
  root.style.setProperty('--text-secondary', preset.isDark ? '#C5CCD6' : '#404349');
  root.style.setProperty('--text-muted', tokens.muted);
  root.style.setProperty(
    '--seg-active-bg',
    preset.isDark ? '#203A5E' : '#D5E4F0'
  );
  root.style.setProperty('--seg-active-shadow', 'none');
  root.style.setProperty(
    '--card-active-bg',
    preset.isDark ? '#203A5E' : '#D5E4F0'
  );
  root.style.setProperty('--card-active-shadow', 'none');
  root.style.setProperty('--cta-bg', accent);
  root.style.setProperty('--cta-bg-hover', accentHover);
  root.style.setProperty('--cta-text', preset.isDark ? '#07264D' : '#FFFFFF');
  root.style.setProperty('--cta-shadow', 'none');
  root.style.setProperty('--tool-active-bg', preset.isDark ? '#203A5E' : '#D5E4F0');
  root.style.setProperty('--tool-active-fg', preset.isDark ? '#D4E4FF' : '#122B3F');
  root.style.setProperty('--canvas-selection', getSelectionAccentColor(preset.id));

  const scalePct = normalizeUiScale(opts.uiScale);
  root.style.setProperty('--ui-scale', (scalePct / 100).toFixed(3));
  root.style.colorScheme = preset.isDark ? 'dark' : 'light';
  root.dataset.theme = preset.id;
  root.dataset.uiScale = uiScaleToTier(scalePct);

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        THEME_CACHE_KEY,
        JSON.stringify({
          themeId: preset.id,
          customCanvasBg: opts.customCanvasBg ?? null,
          uiScale: scalePct,
        })
      );
    }
  } catch {
    // Ignore storage errors (e.g. private mode or restricted environments).
  }
}

export function applyCachedThemeEarly(): void {
  if (typeof document === 'undefined') return;
  let cached: {
    themeId?: unknown;
    customCanvasBg?: unknown;
    uiScale?: unknown;
  } = {};
  try {
    const raw =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(THEME_CACHE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object') {
        cached = parsed as typeof cached;
      }
    }
  } catch {
    cached = {};
  }

  applyThemeToDom({
    themeId: normalizeThemeId(cached.themeId),
    customCanvasBg:
      typeof cached.customCanvasBg === 'string' ? cached.customCanvasBg : null,
    uiScale: normalizeUiScale(cached.uiScale),
  });
}
