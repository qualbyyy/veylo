export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'soft-light';

export type TransitionType =
  | 'none'
  | 'crossfade'
  | 'dipBlack'
  | 'dipWhite'
  | 'wipeLeft'
  | 'wipeRight'
  | 'wipeUp'
  | 'wipeDown'
  | 'iris'
  | 'zoomIn'
  | 'zoomOut'
  | 'slideLeft'
  | 'slideRight'
  | 'slideUp'
  | 'slideDown'
  | 'spin'
  | 'blur';

export type MotionEffect = 'none' | 'glitch' | 'shake' | 'rgbShift' | 'glow';

export type ClipAnimIn =
  | 'none'
  | 'fadeIn'
  | 'popZoom'
  | 'slideUp'
  | 'slideDown'
  | 'slideLeft'
  | 'slideRight'
  | 'blurIn';

export type ClipAnimOut =
  | 'none'
  | 'fadeOut'
  | 'shrinkOut'
  | 'slideDownOut'
  | 'slideUpOut'
  | 'slideLeftOut'
  | 'slideRightOut';

export type ClipAnimLoop =
  | 'none'
  | 'kenBurnsIn'
  | 'kenBurnsOut'
  | 'breathe'
  | 'handheld';

export interface ChromaKeySettings {
  enabled: boolean;
  /** Цвет выреза (#rrggbb), по умолчанию зелёный (#00b140). */
  color: string;
  /** Допуск / сила выреза: 0.05..0.75. */
  similarity: number;
  /** Мягкость краёв: 0..0.4. */
  blend: number;
  /** Подавление цветного отсвета (spill): 0..1. */
  spill: number;
}

export interface ClipAnimations {
  inType: ClipAnimIn;
  inSec: number;
  outType: ClipAnimOut;
  outSec: number;
  loopType: ClipAnimLoop;
}

export interface ClipEffects {
  /** Яркость / экспозиция: -100..100 (0 = без изменений). */
  exposure: number;
  /** Контраст: -100..100 (0 = без изменений). */
  contrast: number;
  /** Насыщенность: -100..100 (0 = без изменений, -100 = ч/б). */
  saturation: number;
  /** Цветовая температура: -100..100 (холодный ↔ тёплый). */
  temperature: number;
  /** Сдвиг оттенка в градусах: -180..180. */
  hueDeg: number;
  /** Размытие по Гауссу в пикселях: 0..24. */
  blurPx: number;
  /** Виньетка: 0..100. */
  vignette: number;
  /** Сепия: 0..100. */
  sepia: number;
  /** Режим наложения слоя. */
  blendMode: BlendMode;
  /** Эффект движения / атмосферы. */
  motionEffect?: MotionEffect;
  /** ID применённого пресета (опционально, для подсветки в UI). */
  presetId?: string | null;
}

export interface ClipFade {
  /** Плавное появление в секундах (0..10). */
  inSec: number;
  /** Плавное затухание в секундах (0..10). */
  outSec: number;
}

export interface ClipTransition {
  type: TransitionType;
  /** Длительность перехода в секундах (0.1..5). */
  durationSec: number;
}

export interface TitleStyle {
  fontFamily: 'Google Sans Variable' | 'Inter' | 'Lytkin' | 'Unbounded' | 'JetBrains Mono';
  /** Размер шрифта в % от высоты кадра (2..14, по умолчанию 5.2 ≈ 56px на 1080p). */
  fontSizePct: number;
  fontWeight: 400 | 500 | 600 | 700;
  color: string;
  align: 'left' | 'center' | 'right';
  backgroundColor: string;
  backgroundOpacity: number;
  outlineColor: string;
  outlineWidth: number;
  shadow: boolean;
  accentBar: boolean;
}

export interface EffectPreset {
  id: string;
  name: string;
  category: 'color' | 'stylize' | 'cinema';
  swatch: [string, string];
  effects: Partial<ClipEffects>;
}

export type MaskShape = 'circle' | 'rect' | 'linear';

export interface ClipMaskSettings {
  enabled: boolean;
  shape: MaskShape;
  invert: boolean;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  feather: number;
  angleDeg: number;
}

export const DEFAULT_CLIP_MASK: Readonly<ClipMaskSettings> = Object.freeze({
  enabled: false,
  shape: 'circle',
  invert: false,
  centerX: 0,
  centerY: 0,
  width: 0.6,
  height: 0.6,
  feather: 0.08,
  angleDeg: 0,
});

export const MASK_SHAPE_OPTIONS: ReadonlyArray<{ value: MaskShape; label: string }> = [
  { value: 'circle', label: 'Круг / Эллипс' },
  { value: 'rect', label: 'Прямоугольник' },
  { value: 'linear', label: 'Градиент' },
];

export const DEFAULT_CHROMA_KEY: Readonly<ChromaKeySettings> = Object.freeze({
  enabled: false,
  color: '#00b140',
  similarity: 0.32,
  blend: 0.12,
  spill: 0.35,
});

export const DEFAULT_CLIP_ANIMATIONS: Readonly<ClipAnimations> = Object.freeze({
  inType: 'none',
  inSec: 0.5,
  outType: 'none',
  outSec: 0.5,
  loopType: 'none',
});

export const DEFAULT_CLIP_EFFECTS: Readonly<ClipEffects> = Object.freeze({
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  hueDeg: 0,
  blurPx: 0,
  vignette: 0,
  sepia: 0,
  blendMode: 'normal',
  motionEffect: 'none',
  presetId: null,
});

export const CHROMA_KEY_SWATCHES: ReadonlyArray<{ label: string; color: string }> = [
  { label: 'Зелёный', color: '#00b140' },
  { label: 'Синий', color: '#0047bb' },
  { label: 'Белый', color: '#ffffff' },
  { label: 'Чёрный', color: '#000000' },
];

export const MOTION_EFFECT_OPTIONS: ReadonlyArray<{ value: MotionEffect; label: string }> = [
  { value: 'none', label: 'Без эффекта' },
  { value: 'glitch', label: 'Глитч' },
  { value: 'shake', label: 'Тряска' },
  { value: 'rgbShift', label: 'RGB-сдвиг' },
  { value: 'glow', label: 'Неон-свечение' },
];

export const ANIM_IN_OPTIONS: ReadonlyArray<{ value: ClipAnimIn; label: string }> = [
  { value: 'none', label: 'Нет' },
  { value: 'fadeIn', label: 'Появление' },
  { value: 'popZoom', label: 'Поп-зум' },
  { value: 'slideUp', label: 'Снизу' },
  { value: 'slideDown', label: 'Сверху' },
  { value: 'slideLeft', label: 'Слева' },
  { value: 'slideRight', label: 'Справа' },
  { value: 'blurIn', label: 'Из блюра' },
];

export const ANIM_OUT_OPTIONS: ReadonlyArray<{ value: ClipAnimOut; label: string }> = [
  { value: 'none', label: 'Нет' },
  { value: 'fadeOut', label: 'Затухание' },
  { value: 'shrinkOut', label: 'Уменьшение' },
  { value: 'slideDownOut', label: 'Вниз' },
  { value: 'slideUpOut', label: 'Вверх' },
  { value: 'slideLeftOut', label: 'Влево' },
  { value: 'slideRightOut', label: 'Вправо' },
];

export const ANIM_LOOP_OPTIONS: ReadonlyArray<{ value: ClipAnimLoop; label: string }> = [
  { value: 'none', label: 'Нет' },
  { value: 'kenBurnsIn', label: 'Наезд' },
  { value: 'kenBurnsOut', label: 'Отдаление' },
  { value: 'breathe', label: 'Дыхание' },
  { value: 'handheld', label: 'Камера' },
];

export const TITLE_STYLE_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  text: string;
  style: Partial<TitleStyle>;
}> = [
  {
    id: 'reels-bold',
    label: 'Reels / TikTok',
    text: 'Смотри до конца',
    style: {
      fontFamily: 'Google Sans Variable',
      fontSizePct: 6.4,
      fontWeight: 700,
      color: '#ffffff',
      align: 'center',
      backgroundOpacity: 0,
      outlineColor: '#000000',
      outlineWidth: 5,
      shadow: true,
      accentBar: false,
    },
  },
  {
    id: 'yt-badge',
    label: 'YouTube-плашка',
    text: 'Главная мысль выпуска',
    style: {
      fontFamily: 'Google Sans Variable',
      fontSizePct: 4.4,
      fontWeight: 600,
      color: '#E8ECF2',
      align: 'left',
      backgroundColor: '#13161A',
      backgroundOpacity: 0.88,
      outlineWidth: 0,
      shadow: true,
      accentBar: true,
    },
  },
  {
    id: 'minimal',
    label: 'Минимал',
    text: 'Тихий заголовок',
    style: {
      fontFamily: 'Google Sans Variable',
      fontSizePct: 5.0,
      fontWeight: 500,
      color: '#f8fafc',
      align: 'center',
      backgroundOpacity: 0,
      outlineWidth: 0,
      shadow: true,
      accentBar: false,
    },
  },
  {
    id: 'neon',
    label: 'Неон',
    text: 'НОЧНОЙ ВАЙБ',
    style: {
      fontFamily: 'Unbounded',
      fontSizePct: 5.6,
      fontWeight: 700,
      color: '#A6C8FF',
      align: 'center',
      backgroundColor: '#07264D',
      backgroundOpacity: 0.55,
      outlineColor: '#38bdf8',
      outlineWidth: 2,
      shadow: true,
      accentBar: false,
    },
  },
  {
    id: 'impact',
    label: 'Заголовок-удар',
    text: 'ВАЖНО!',
    style: {
      fontFamily: 'Unbounded',
      fontSizePct: 8.2,
      fontWeight: 700,
      color: '#07264D',
      align: 'center',
      backgroundColor: '#A6C8FF',
      backgroundOpacity: 0.96,
      outlineWidth: 0,
      shadow: true,
      accentBar: false,
    },
  },
];

export const DEFAULT_CLIP_FADE: Readonly<ClipFade> = Object.freeze({
  inSec: 0,
  outSec: 0,
});

export const DEFAULT_CLIP_TRANSITION: Readonly<ClipTransition> = Object.freeze({
  type: 'none',
  durationSec: 0.6,
});

export const DEFAULT_TITLE_STYLE: Readonly<TitleStyle> = Object.freeze({
  fontFamily: 'Inter',
  fontSizePct: 5.2,
  fontWeight: 700,
  color: '#f8fafc',
  align: 'center',
  backgroundColor: '#09090b',
  backgroundOpacity: 0.72,
  outlineColor: '#000000',
  outlineWidth: 0,
  shadow: true,
  accentBar: true,
});

export const BLEND_MODE_OPTIONS: ReadonlyArray<{ value: BlendMode; label: string }> = [
  { value: 'normal', label: 'Обычный' },
  { value: 'multiply', label: 'Умножение' },
  { value: 'screen', label: 'Экран' },
  { value: 'overlay', label: 'Перекрытие' },
  { value: 'soft-light', label: 'Мягкий свет' },
  { value: 'darken', label: 'Затемнение' },
  { value: 'lighten', label: 'Осветление' },
];

export const TRANSITION_OPTIONS: ReadonlyArray<{ value: TransitionType; label: string }> = [
  { value: 'none', label: 'Без перехода' },
  { value: 'crossfade', label: 'Плавный наплыв' },
  { value: 'dipBlack', label: 'Через чёрный' },
  { value: 'dipWhite', label: 'Через вспышку' },
  { value: 'wipeLeft', label: 'Шторка влево' },
  { value: 'wipeRight', label: 'Шторка вправо' },
  { value: 'wipeUp', label: 'Шторка вверх' },
  { value: 'wipeDown', label: 'Шторка вниз' },
  { value: 'iris', label: 'Диафрагма' },
  { value: 'zoomIn', label: 'Зум-переход' },
  { value: 'zoomOut', label: 'Отдаление' },
  { value: 'slideLeft', label: 'Слайд влево' },
  { value: 'slideRight', label: 'Слайд вправо' },
  { value: 'slideUp', label: 'Слайд вверх' },
  { value: 'slideDown', label: 'Слайд вниз' },
  { value: 'spin', label: 'Поворот' },
  { value: 'blur', label: 'Размытый переход' },
];

export const EFFECT_PRESETS: readonly EffectPreset[] = [
  {
    id: 'cinema',
    name: 'Кино',
    category: 'cinema',
    swatch: ['#0f172a', '#f59e0b'],
    effects: {
      exposure: -4,
      contrast: 18,
      saturation: -12,
      temperature: -8,
      vignette: 32,
      sepia: 6,
    },
  },
  {
    id: 'warm-sunset',
    name: 'Тёплый',
    category: 'color',
    swatch: ['#ea580c', '#fde68a'],
    effects: {
      exposure: 6,
      contrast: 10,
      saturation: 14,
      temperature: 38,
      vignette: 14,
    },
  },
  {
    id: 'arctic',
    name: 'Холодный',
    category: 'color',
    swatch: ['#0284c7', '#e0f2fe'],
    effects: {
      exposure: 2,
      contrast: 14,
      saturation: -6,
      temperature: -40,
      vignette: 18,
    },
  },
  {
    id: 'vintage',
    name: 'Винтаж',
    category: 'stylize',
    swatch: ['#78350f', '#fef3c7'],
    effects: {
      exposure: 4,
      contrast: -8,
      saturation: -24,
      temperature: 20,
      sepia: 42,
      vignette: 38,
    },
  },
  {
    id: 'noir',
    name: 'Ч/Б Нуар',
    category: 'stylize',
    swatch: ['#09090b', '#e4e4e7'],
    effects: {
      exposure: -4,
      contrast: 36,
      saturation: -100,
      vignette: 45,
    },
  },
  {
    id: 'vivid',
    name: 'Сочный',
    category: 'color',
    swatch: ['#ec4899', '#38bdf8'],
    effects: {
      exposure: 5,
      contrast: 16,
      saturation: 32,
      temperature: 6,
    },
  },
  {
    id: 'faded-film',
    name: 'Плёнка',
    category: 'cinema',
    swatch: ['#3f3f46', '#d6d3d1'],
    effects: {
      exposure: 8,
      contrast: -16,
      saturation: -18,
      temperature: 10,
      sepia: 14,
      vignette: 22,
    },
  },
  {
    id: 'soft-dream',
    name: 'Мягкий фокус',
    category: 'stylize',
    swatch: ['#a855f7', '#fbcfe8'],
    effects: {
      exposure: 10,
      contrast: -10,
      saturation: 8,
      blurPx: 2.5,
      vignette: 16,
    },
  },
  {
    id: 'warm-cinema',
    name: 'Тёплое кино',
    category: 'cinema',
    swatch: ['#7c2d12', '#fbbf24'],
    effects: {
      exposure: -2,
      contrast: 22,
      saturation: -6,
      temperature: 26,
      vignette: 28,
      sepia: 10,
    },
  },
  {
    id: 'cold-cinema',
    name: 'Холодное кино',
    category: 'cinema',
    swatch: ['#0c4a6e', '#7dd3fc'],
    effects: {
      exposure: -3,
      contrast: 20,
      saturation: -16,
      temperature: -30,
      vignette: 30,
    },
  },
  {
    id: 'reels-pop',
    name: 'Reels-контраст',
    category: 'color',
    swatch: ['#2563eb', '#f472b6'],
    effects: {
      exposure: 6,
      contrast: 28,
      saturation: 22,
      vignette: 12,
    },
  },
  {
    id: 'pastel',
    name: 'Пастель',
    category: 'color',
    swatch: ['#f5d0fe', '#bae6fd'],
    effects: {
      exposure: 12,
      contrast: -14,
      saturation: -16,
      temperature: 8,
    },
  },
  {
    id: 'golden-hour',
    name: 'Золотой час',
    category: 'color',
    swatch: ['#f97316', '#fef08a'],
    effects: {
      exposure: 8,
      contrast: 12,
      saturation: 18,
      temperature: 46,
      sepia: 12,
      vignette: 18,
    },
  },
  {
    id: 'vhs-retro',
    name: 'VHS / Ретро',
    category: 'stylize',
    swatch: ['#312e81', '#ec4899'],
    effects: {
      exposure: -2,
      contrast: 16,
      saturation: -18,
      sepia: 20,
      vignette: 40,
      motionEffect: 'rgbShift',
    },
  },
];

function clampNum(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function normalizeClipMask(raw?: Partial<ClipMaskSettings> | null): ClipMaskSettings {
  const defaults = DEFAULT_CLIP_MASK;
  return {
    enabled: raw?.enabled === true,
    shape: raw?.shape === 'rect' || raw?.shape === 'linear' ? raw.shape : defaults.shape,
    invert: raw?.invert === true,
    centerX: clampNum(raw?.centerX, defaults.centerX, -0.5, 0.5),
    centerY: clampNum(raw?.centerY, defaults.centerY, -0.5, 0.5),
    width: clampNum(raw?.width, defaults.width, 0.05, 1.5),
    height: clampNum(raw?.height, defaults.height, 0.05, 1.5),
    feather: clampNum(raw?.feather, defaults.feather, 0, 1),
    angleDeg: clampNum(raw?.angleDeg, defaults.angleDeg, -180, 180),
  };
}

export function getClipMaskGeometry(mask: ClipMaskSettings, width: number, height: number) {
  const radians = (mask.angleDeg * Math.PI) / 180;
  const directionX = Math.round(Math.cos(radians) * 1e12) / 1e12;
  const directionY = Math.round(Math.sin(radians) * 1e12) / 1e12;
  return {
    x: (0.5 + mask.centerX) * width,
    y: (0.5 + mask.centerY) * height,
    radiusX: mask.width * width / 2,
    radiusY: mask.height * height / 2,
    directionX,
    directionY,
    // Full width of the soft band is a fraction of the frame projected onto the gradient axis.
    halfBand: (Math.abs(directionX) * width + Math.abs(directionY) * height) * mask.feather / 2,
  };
}

export function normalizeChromaKey(raw?: Partial<ChromaKeySettings> | null): ChromaKeySettings {
  if (!raw) return { ...DEFAULT_CHROMA_KEY };
  const color =
    typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)
      ? raw.color.toLowerCase()
      : DEFAULT_CHROMA_KEY.color;
  return {
    enabled: Boolean(raw.enabled),
    color,
    similarity: clampNum(raw.similarity, DEFAULT_CHROMA_KEY.similarity, 0.05, 0.75),
    blend: clampNum(raw.blend, DEFAULT_CHROMA_KEY.blend, 0, 0.4),
    spill: clampNum(raw.spill, DEFAULT_CHROMA_KEY.spill, 0, 1),
  };
}

export function normalizeClipAnimations(raw?: Partial<ClipAnimations> | null): ClipAnimations {
  if (!raw) return { ...DEFAULT_CLIP_ANIMATIONS };
  const inType = ANIM_IN_OPTIONS.some((o) => o.value === raw.inType)
    ? (raw.inType as ClipAnimIn)
    : 'none';
  const outType = ANIM_OUT_OPTIONS.some((o) => o.value === raw.outType)
    ? (raw.outType as ClipAnimOut)
    : 'none';
  const loopType = ANIM_LOOP_OPTIONS.some((o) => o.value === raw.loopType)
    ? (raw.loopType as ClipAnimLoop)
    : 'none';
  return {
    inType,
    inSec: clampNum(raw.inSec, 0.5, 0.15, 2.5),
    outType,
    outSec: clampNum(raw.outSec, 0.5, 0.15, 2.5),
    loopType,
  };
}

export function normalizeClipEffects(raw?: Partial<ClipEffects> | null): ClipEffects {
  if (!raw) return { ...DEFAULT_CLIP_EFFECTS };
  const validBlend = BLEND_MODE_OPTIONS.some((b) => b.value === raw.blendMode)
    ? (raw.blendMode as BlendMode)
    : 'normal';
  const validMotion = MOTION_EFFECT_OPTIONS.some((m) => m.value === raw.motionEffect)
    ? (raw.motionEffect as MotionEffect)
    : 'none';
  return {
    exposure: clampNum(raw.exposure, 0, -100, 100),
    contrast: clampNum(raw.contrast, 0, -100, 100),
    saturation: clampNum(raw.saturation, 0, -100, 100),
    temperature: clampNum(raw.temperature, 0, -100, 100),
    hueDeg: clampNum(raw.hueDeg, 0, -180, 180),
    blurPx: clampNum(raw.blurPx, 0, 0, 24),
    vignette: clampNum(raw.vignette, 0, 0, 100),
    sepia: clampNum(raw.sepia, 0, 0, 100),
    blendMode: validBlend,
    motionEffect: validMotion,
    presetId: raw.presetId ?? null,
  };
}

export function normalizeClipFade(raw?: Partial<ClipFade> | null): ClipFade {
  if (!raw) return { ...DEFAULT_CLIP_FADE };
  return {
    inSec: clampNum(raw.inSec, 0, 0, 10),
    outSec: clampNum(raw.outSec, 0, 0, 10),
  };
}

export function normalizeClipTransition(raw?: Partial<ClipTransition> | null): ClipTransition {
  if (!raw) return { ...DEFAULT_CLIP_TRANSITION };
  const validType = TRANSITION_OPTIONS.some((t) => t.value === raw.type)
    ? (raw.type as TransitionType)
    : 'none';
  return {
    type: validType,
    durationSec: clampNum(raw.durationSec, 0.6, 0.1, 5),
  };
}

export function normalizeTitleStyle(raw?: Partial<TitleStyle> | null): TitleStyle {
  if (!raw) return { ...DEFAULT_TITLE_STYLE };
  const fontFamily =
    raw.fontFamily === 'Google Sans Variable' ||
    raw.fontFamily === 'Lytkin' ||
    raw.fontFamily === 'Unbounded' ||
    raw.fontFamily === 'JetBrains Mono'
      ? raw.fontFamily
      : 'Inter';
  const fontWeight =
    raw.fontWeight === 400 || raw.fontWeight === 500 || raw.fontWeight === 600
      ? raw.fontWeight
      : 700;
  const align = raw.align === 'left' || raw.align === 'right' ? raw.align : 'center';
  return {
    fontFamily,
    fontSizePct: clampNum(raw.fontSizePct, DEFAULT_TITLE_STYLE.fontSizePct, 2, 14),
    fontWeight,
    color: typeof raw.color === 'string' && raw.color.startsWith('#') ? raw.color : DEFAULT_TITLE_STYLE.color,
    align,
    backgroundColor:
      typeof raw.backgroundColor === 'string' && raw.backgroundColor.startsWith('#')
        ? raw.backgroundColor
        : DEFAULT_TITLE_STYLE.backgroundColor,
    backgroundOpacity: clampNum(raw.backgroundOpacity, DEFAULT_TITLE_STYLE.backgroundOpacity, 0, 1),
    outlineColor:
      typeof raw.outlineColor === 'string' && raw.outlineColor.startsWith('#')
        ? raw.outlineColor
        : DEFAULT_TITLE_STYLE.outlineColor,
    outlineWidth: clampNum(raw.outlineWidth, DEFAULT_TITLE_STYLE.outlineWidth, 0, 12),
    shadow: raw.shadow !== undefined ? Boolean(raw.shadow) : DEFAULT_TITLE_STYLE.shadow,
    accentBar: raw.accentBar !== undefined ? Boolean(raw.accentBar) : DEFAULT_TITLE_STYLE.accentBar,
  };
}

export function hasActiveEffects(effects?: ClipEffects | null): boolean {
  if (!effects) return false;
  return (
    Math.abs(effects.exposure) > 0.01 ||
    Math.abs(effects.contrast) > 0.01 ||
    Math.abs(effects.saturation) > 0.01 ||
    Math.abs(effects.temperature) > 0.01 ||
    Math.abs(effects.hueDeg) > 0.01 ||
    effects.blurPx > 0.01 ||
    effects.vignette > 0.01 ||
    effects.sepia > 0.01 ||
    effects.blendMode !== 'normal' ||
    (effects.motionEffect !== undefined && effects.motionEffect !== 'none')
  );
}

export interface ComputedAnimTransform {
  dxPct: number;
  dyPct: number;
  scaleMul: number;
  rotDeg: number;
  alphaMul: number;
  blurPx: number;
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

export function computeAnimationTransform(
  localSec: number,
  durationSec: number,
  anim?: ClipAnimations | null
): ComputedAnimTransform {
  const out: ComputedAnimTransform = {
    dxPct: 0,
    dyPct: 0,
    scaleMul: 1,
    rotDeg: 0,
    alphaMul: 1,
    blurPx: 0,
  };
  if (!anim) return out;

  // Вход
  if (anim.inType !== 'none' && anim.inSec > 0.01 && localSec < anim.inSec) {
    const t = Math.max(0, Math.min(1, localSec / anim.inSec));
    const e = easeOutCubic(t);
    switch (anim.inType) {
      case 'fadeIn':
        out.alphaMul *= e;
        break;
      case 'popZoom':
        out.scaleMul *= Math.max(0.05, easeOutBack(t));
        out.alphaMul *= Math.min(1, t * 2.4);
        break;
      case 'slideUp':
        out.dyPct += (1 - e) * 28;
        out.alphaMul *= Math.min(1, t * 1.8);
        break;
      case 'slideDown':
        out.dyPct -= (1 - e) * 28;
        out.alphaMul *= Math.min(1, t * 1.8);
        break;
      case 'slideLeft':
        out.dxPct -= (1 - e) * 32;
        out.alphaMul *= Math.min(1, t * 1.8);
        break;
      case 'slideRight':
        out.dxPct += (1 - e) * 32;
        out.alphaMul *= Math.min(1, t * 1.8);
        break;
      case 'blurIn':
        out.blurPx += (1 - e) * 14;
        out.scaleMul *= 1 + (1 - e) * 0.08;
        out.alphaMul *= e;
        break;
    }
  }

  // Выход
  const remainSec = durationSec - localSec;
  if (anim.outType !== 'none' && anim.outSec > 0.01 && remainSec < anim.outSec) {
    const t = Math.max(0, Math.min(1, remainSec / anim.outSec));
    const e = easeOutCubic(t);
    switch (anim.outType) {
      case 'fadeOut':
        out.alphaMul *= e;
        break;
      case 'shrinkOut':
        out.scaleMul *= Math.max(0.05, e);
        out.alphaMul *= e;
        break;
      case 'slideDownOut':
        out.dyPct += (1 - e) * 28;
        out.alphaMul *= e;
        break;
      case 'slideUpOut':
        out.dyPct -= (1 - e) * 28;
        out.alphaMul *= e;
        break;
      case 'slideLeftOut':
        out.dxPct -= (1 - e) * 32;
        out.alphaMul *= e;
        break;
      case 'slideRightOut':
        out.dxPct += (1 - e) * 32;
        out.alphaMul *= e;
        break;
    }
  }

  // Петля / движение
  if (anim.loopType !== 'none' && durationSec > 0.05) {
    const p = Math.max(0, Math.min(1, localSec / durationSec));
    switch (anim.loopType) {
      case 'kenBurnsIn':
        out.scaleMul *= 1 + p * 0.14;
        break;
      case 'kenBurnsOut':
        out.scaleMul *= 1.14 - p * 0.14;
        break;
      case 'breathe':
        out.scaleMul *= 1 + Math.sin(localSec * 2.2) * 0.035;
        break;
      case 'handheld':
        out.dxPct += Math.sin(localSec * 2.7) * 0.8 + Math.sin(localSec * 5.1) * 0.35;
        out.dyPct += Math.cos(localSec * 2.3) * 0.7;
        out.rotDeg += Math.sin(localSec * 1.9) * 0.9;
        break;
    }
  }

  return out;
}

/**
 * Удаляет заданный цвет из ImageData (быстрый проход для лёгкого scratch-канваса).
 * Работает с любым цветом: зелёный (по умолчанию), синий, чёрный, белый или из пипетки.
 */
export function applyChromaKeyToImageData(
  data: Uint8ClampedArray,
  key: ChromaKeySettings
): void {
  if (!key.enabled) return;
  const raw = /^#[0-9a-fA-F]{6}$/.test(key.color) ? key.color : '#00b140';
  const kr = Number.parseInt(raw.slice(1, 3), 16);
  const kg = Number.parseInt(raw.slice(3, 5), 16);
  const kb = Number.parseInt(raw.slice(5, 7), 16);

  const maxDist = 441.67295593; // sqrt(255^2 * 3)
  const simDist = key.similarity * maxDist;
  const blendDist = Math.max(1, key.blend * maxDist);
  const spill = Math.max(0, Math.min(1, key.spill));
  const isGreenKey = kg > kr * 1.15 && kg > kb * 1.15;
  const isBlueKey = kb > kr * 1.15 && kb > kg * 1.15;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const dr = r - kr;
    const dg = g - kg;
    const db = b - kb;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);

    if (dist <= simDist) {
      data[i + 3] = 0;
      continue;
    }

    if (dist < simDist + blendDist) {
      const ratio = (dist - simDist) / blendDist;
      data[i + 3] = Math.round(a * ratio * ratio);
    }

    if (spill > 0.01) {
      if (isGreenKey) {
        const limit = Math.max(r, b);
        if (g > limit) {
          data[i + 1] = Math.round(g - (g - limit) * spill);
        }
      } else if (isBlueKey) {
        const limit = Math.max(r, g);
        if (b > limit) {
          data[i + 2] = Math.round(b - (b - limit) * spill);
        }
      }
    }
  }
}

export function getClipFadeTimings(
  durationSec: number,
  fade?: ClipFade | null,
  transitionIn?: ClipTransition | null
): { inSec: number; outSec: number; dipSec: number } {
  return {
    inSec: Math.min(durationSec, Math.max(
      fade?.inSec ?? 0,
      transitionIn?.type === 'crossfade' ? transitionIn.durationSec : 0
    )),
    outSec: Math.min(durationSec, fade?.outSec ?? 0),
    dipSec: Math.min(durationSec, transitionIn?.type === 'dipBlack' ? transitionIn.durationSec : 0),
  };
}

/** Вычисляет множитель огибающей (0..1) в локальной точке клипа. */
export function computeEnvelopeAlpha(
  localSec: number,
  durationSec: number,
  fade?: ClipFade | null,
  transitionIn?: ClipTransition | null
): number {
  let alpha = 1;
  const { inSec, outSec, dipSec } = getClipFadeTimings(durationSec, fade, transitionIn);

  if (inSec > 0.001 && localSec < inSec) {
    alpha *= Math.max(0, Math.min(1, localSec / inSec));
  }
  if (outSec > 0.001 && durationSec - localSec < outSec) {
    alpha *= Math.max(0, Math.min(1, (durationSec - localSec) / outSec));
  }
  if (dipSec > 0.001) {
    const t = localSec / dipSec;
    if (t < 1) {
      alpha *= Math.max(0, Math.min(1, t));
    }
  }
  return alpha;
}

/** Строит CSS/Canvas 2D filter string из ClipEffects. */
export function buildCanvasFilterString(effects: ClipEffects): string {
  const parts: string[] = [];
  if (Math.abs(effects.exposure) > 0.01) {
    // -100..100 -> 0.25..1.85
    const b = Math.max(0.1, 1 + (effects.exposure / 100) * 0.75);
    parts.push(`brightness(${b.toFixed(3)})`);
  }
  if (Math.abs(effects.contrast) > 0.01) {
    const c = Math.max(0.1, 1 + (effects.contrast / 100) * 0.85);
    parts.push(`contrast(${c.toFixed(3)})`);
  }
  if (Math.abs(effects.saturation) > 0.01) {
    const s = Math.max(0, 1 + effects.saturation / 100);
    parts.push(`saturate(${s.toFixed(3)})`);
  }
  if (Math.abs(effects.hueDeg) > 0.01) {
    parts.push(`hue-rotate(${effects.hueDeg.toFixed(1)}deg)`);
  }
  if (effects.sepia > 0.01) {
    parts.push(`sepia(${(effects.sepia / 100).toFixed(3)})`);
  }
  if (effects.blurPx > 0.01) {
    parts.push(`blur(${effects.blurPx.toFixed(2)}px)`);
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function blendModeToCanvasComposite(mode: BlendMode): GlobalCompositeOperation {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    case 'soft-light':
      return 'soft-light';
    case 'darken':
      return 'darken';
    case 'lighten':
      return 'lighten';
    default:
      return 'source-over';
  }
}

export function getContrastTextColor(hex: string): '#09090b' | '#f8fafc' {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return '#f8fafc';
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma > 0.62 ? '#09090b' : '#f8fafc';
}
