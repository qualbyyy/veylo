import { createEntityId, type ClipTransform } from './types';

export type KeyframeEasing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';

export interface ClipKeyframe {
  id: string;
  /** Локальное время внутри клипа в секундах (0..durationSec). */
  timeSec: number;
  x: number;
  y: number;
  scale: number;
  rotationDeg: number;
  opacity: number;
  easing: KeyframeEasing;
}

export const KEYFRAME_EASING_OPTIONS: ReadonlyArray<{ value: KeyframeEasing; label: string }> = [
  { value: 'linear', label: 'Линейно' },
  { value: 'easeIn', label: 'Плавный старт' },
  { value: 'easeOut', label: 'Плавный стоп' },
  { value: 'easeInOut', label: 'Плавно' },
];

export const KEYFRAME_MATCH_TOLERANCE_SEC = 0.03;

function clamp(v: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function roundTime(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function fmtNum(n: number): string {
  return Number(n.toFixed(4)).toString();
}

export function applyEasing(t: number, easing: KeyframeEasing): number {
  const u = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'easeIn':
      return u * u;
    case 'easeOut':
      return 1 - (1 - u) * (1 - u);
    case 'easeInOut':
      return u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2;
    case 'linear':
    default:
      return u;
  }
}

export function ffmpegEasingExpr(uExpr: string, easing: KeyframeEasing): string {
  switch (easing) {
    case 'easeIn':
      return `(${uExpr})*(${uExpr})`;
    case 'easeOut':
      return `(1-(1-(${uExpr}))*(1-(${uExpr})))`;
    case 'easeInOut':
      return `if(lt(${uExpr},0.5),2*(${uExpr})*(${uExpr}),1-((-2*(${uExpr})+2)^2)/2)`;
    case 'linear':
    default:
      return `(${uExpr})`;
  }
}

export function normalizeKeyframe(raw: Partial<ClipKeyframe>, durationSec = 86400): ClipKeyframe {
  const maxDur = Math.max(0, Number.isFinite(durationSec) ? durationSec : 86400);
  const easing = KEYFRAME_EASING_OPTIONS.some((o) => o.value === raw.easing)
    ? (raw.easing as KeyframeEasing)
    : 'linear';
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : createEntityId('kf'),
    timeSec: roundTime(clamp(raw.timeSec ?? 0, 0, maxDur, 0)),
    x: clamp(raw.x ?? 0, -10000, 10000, 0),
    y: clamp(raw.y ?? 0, -10000, 10000, 0),
    scale: clamp(raw.scale ?? 1, 0.05, 8, 1),
    rotationDeg: clamp(raw.rotationDeg ?? 0, -360, 360, 0),
    opacity: clamp(raw.opacity ?? 1, 0, 1, 1),
    easing,
  };
}

export function normalizeClipKeyframes(
  raw?: readonly Partial<ClipKeyframe>[] | null,
  durationSec = 86400
): ClipKeyframe[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const list = raw
    .filter((item): item is Partial<ClipKeyframe> => Boolean(item && typeof item === 'object'))
    .map((item) => normalizeKeyframe(item, durationSec))
    .sort((a, b) => a.timeSec - b.timeSec);

  const deduped: ClipKeyframe[] = [];
  for (const kf of list) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(prev.timeSec - kf.timeSec) < 0.001) {
      deduped[deduped.length - 1] = kf;
    } else {
      deduped.push(kf);
    }
  }
  return deduped;
}

export function evaluateClipKeyframes(
  keyframes: readonly ClipKeyframe[] | undefined | null,
  localSec: number,
  fallback: ClipTransform
): ClipTransform {
  if (!keyframes || keyframes.length === 0) return fallback;
  if (keyframes.length === 1) {
    const k = keyframes[0];
    return { x: k.x, y: k.y, scale: k.scale, rotationDeg: k.rotationDeg, opacity: k.opacity };
  }
  const sorted = [...keyframes].sort((a, b) => a.timeSec - b.timeSec);
  if (localSec <= sorted[0].timeSec) {
    const k = sorted[0];
    return { x: k.x, y: k.y, scale: k.scale, rotationDeg: k.rotationDeg, opacity: k.opacity };
  }
  const last = sorted[sorted.length - 1];
  if (localSec >= last.timeSec) {
    return {
      x: last.x,
      y: last.y,
      scale: last.scale,
      rotationDeg: last.rotationDeg,
      opacity: last.opacity,
    };
  }
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localSec >= a.timeSec && localSec <= b.timeSec) {
      const span = b.timeSec - a.timeSec;
      const rawU = span > 1e-6 ? (localSec - a.timeSec) / span : 1;
      const u = applyEasing(rawU, a.easing);
      return {
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        scale: a.scale + (b.scale - a.scale) * u,
        rotationDeg: a.rotationDeg + (b.rotationDeg - a.rotationDeg) * u,
        opacity: a.opacity + (b.opacity - a.opacity) * u,
      };
    }
  }
  return fallback;
}

export function upsertKeyframe(
  keyframes: readonly ClipKeyframe[] | undefined,
  localSec: number,
  durationSec: number,
  transform: ClipTransform,
  easing: KeyframeEasing = 'easeInOut'
): ClipKeyframe[] {
  const list = normalizeClipKeyframes(keyframes, durationSec);
  const clampedTime = roundTime(clamp(localSec, 0, durationSec, 0));
  const matchIdx = list.findIndex(
    (k) => Math.abs(k.timeSec - clampedTime) <= KEYFRAME_MATCH_TOLERANCE_SEC
  );
  if (matchIdx >= 0) {
    const existing = list[matchIdx];
    list[matchIdx] = normalizeKeyframe(
      {
        ...existing,
        timeSec: existing.timeSec,
        x: transform.x,
        y: transform.y,
        scale: transform.scale,
        rotationDeg: transform.rotationDeg,
        opacity: transform.opacity,
      },
      durationSec
    );
    return list;
  }
  const created = normalizeKeyframe(
    {
      id: createEntityId('kf'),
      timeSec: clampedTime,
      x: transform.x,
      y: transform.y,
      scale: transform.scale,
      rotationDeg: transform.rotationDeg,
      opacity: transform.opacity,
      easing,
    },
    durationSec
  );
  return [...list, created].sort((a, b) => a.timeSec - b.timeSec);
}

export function findKeyframeAtTime(
  keyframes: readonly ClipKeyframe[] | undefined,
  localSec: number
): ClipKeyframe | undefined {
  if (!keyframes || keyframes.length === 0) return undefined;
  return keyframes.find((k) => Math.abs(k.timeSec - localSec) <= KEYFRAME_MATCH_TOLERANCE_SEC);
}

export function shiftKeyframesForSplit(
  keyframes: readonly ClipKeyframe[] | undefined,
  splitLocalSec: number,
  rightDurationSec: number
): { left?: ClipKeyframe[]; right?: ClipKeyframe[] } {
  if (!keyframes || keyframes.length === 0) return {};
  const sorted = [...keyframes].sort((a, b) => a.timeSec - b.timeSec);
  const splitTime = roundTime(splitLocalSec);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const strictlyInside = splitTime > first.timeSec + 0.001 && splitTime < last.timeSec - 0.001;
  const fallback: ClipTransform = { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 };
  const boundaryTr = strictlyInside ? evaluateClipKeyframes(sorted, splitTime, fallback) : null;

  const left = sorted
    .filter((k) => k.timeSec <= splitTime + 0.001)
    .map((k) => ({ ...k }));
  if (boundaryTr && !left.some((k) => Math.abs(k.timeSec - splitTime) < 0.001)) {
    const prev = left[left.length - 1];
    left.push(normalizeKeyframe({
      id: createEntityId('kf'),
      timeSec: splitTime,
      ...boundaryTr,
      easing: prev?.easing ?? 'linear',
    }, splitTime));
  }

  const right = sorted
    .filter((k) => k.timeSec >= splitTime - 0.001)
    .map((k) => ({
      ...k,
      id: createEntityId('kf'),
      timeSec: roundTime(Math.max(0, Math.min(rightDurationSec, k.timeSec - splitTime))),
    }));
  if (boundaryTr && !right.some((k) => Math.abs(k.timeSec) < 0.001)) {
    const prev = sorted.filter((k) => k.timeSec < splitTime).pop();
    right.unshift(normalizeKeyframe({
      id: createEntityId('kf'),
      timeSec: 0,
      ...boundaryTr,
      easing: prev?.easing ?? 'linear',
    }, rightDurationSec));
  }

  return {
    ...(left.length > 0 ? { left } : {}),
    ...(right.length > 0 ? { right } : {}),
  };
}

export type KeyframeField = 'x' | 'y' | 'scale' | 'rotationDeg' | 'opacity';

/**
 * Строит FFmpeg-выражение в локальном времени клипа `t` для указанного поля трансформы.
 */
export function buildFfmpegKeyframeExpr(
  keyframes: readonly ClipKeyframe[],
  field: KeyframeField
): string {
  const sorted = [...keyframes].sort((a, b) => a.timeSec - b.timeSec);
  if (sorted.length === 0) return field === 'scale' || field === 'opacity' ? '1' : '0';
  if (sorted.length === 1) return fmtNum(sorted[0][field]);

  let expr = fmtNum(sorted[sorted.length - 1][field]);
  for (let i = sorted.length - 2; i >= 0; i -= 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const v0 = a[field];
    const v1 = b[field];
    const span = b.timeSec - a.timeSec;
    const segExpr =
      span <= 1e-6 || Math.abs(v1 - v0) < 1e-6
        ? fmtNum(v0)
        : `(${fmtNum(v0)}+${fmtNum(v1 - v0)}*${ffmpegEasingExpr(
            `clip((t-${fmtNum(a.timeSec)})/${fmtNum(span)},0,1)`,
            a.easing
          )})`;
    expr = `if(lt(t,${fmtNum(b.timeSec)}),${segExpr},${expr})`;
  }
  return `if(lt(t,${fmtNum(sorted[0].timeSec)}),${fmtNum(sorted[0][field])},${expr})`;
}
