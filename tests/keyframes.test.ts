import { beforeEach, describe, expect, it } from 'vitest';
import {
  addClip,
  clearClipKeyframes,
  deleteClipKeyframe,
  duplicateClips,
  resetDocument,
  setClipKeyframe,
  splitClipAtTime,
  updateClip,
  updateClipKeyframeEasing,
} from '../src/core/commands';
import {
  buildFfmpegKeyframeExpr,
  evaluateClipKeyframes,
  findKeyframeAtTime,
  normalizeClipKeyframes,
  shiftKeyframesForSplit,
  upsertKeyframe,
} from '../src/core/keyframes';
import { useDocumentStore } from '../src/core/store';
import { CanvasCompositor } from '../src/engine/compositor';
import { buildFfmpegRenderPlan } from '../src/engine/ffmpegBridge';

const baseTransform = { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 };

function createSpyCanvas(width = 1920, height = 1080) {
  const ops: { op: string; args: unknown[]; globalAlpha: number }[] = [];
  let globalAlpha = 1;
  let globalCompositeOperation = 'source-over';
  let fillStyle = '#000000';
  let filter = 'none';
  const rec = (op: string) => (...args: unknown[]) => ops.push({ op, args, globalAlpha });
  const ctx = {
    get globalAlpha() { return globalAlpha; },
    set globalAlpha(v: number) { globalAlpha = v; },
    get globalCompositeOperation() { return globalCompositeOperation; },
    set globalCompositeOperation(v: string) { globalCompositeOperation = v; },
    get fillStyle() { return fillStyle; },
    set fillStyle(v: string) { fillStyle = v; },
    get filter() { return filter; },
    set filter(v: string) { filter = v; },
    save: rec('save'),
    restore: rec('restore'),
    setTransform: rec('setTransform'),
    clearRect: rec('clearRect'),
    fillRect: rec('fillRect'),
    beginPath: rec('beginPath'),
    closePath: rec('closePath'),
    rect: rec('rect'),
    arc: rec('arc'),
    clip: rec('clip'),
    translate: rec('translate'),
    rotate: rec('rotate'),
    scale: rec('scale'),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    drawImage: rec('drawImage'),
  };
  return {
    canvas: { width, height, getContext: () => ctx } as unknown as HTMLCanvasElement,
    ops,
  };
}

describe('Clip keyframes core math', () => {
  it('sorts, clamps, and deduplicates keyframes', () => {
    const kfs = normalizeClipKeyframes(
      [
        { id: 'b', timeSec: 2, scale: 99, opacity: -2 },
        { id: 'a', timeSec: -1, x: 50 },
        { id: 'c', timeSec: 2, scale: 1.5, opacity: 0.4 },
      ],
      3
    );
    expect(kfs).toHaveLength(2);
    expect(kfs[0].timeSec).toBe(0);
    expect(kfs[0].x).toBe(50);
    expect(kfs[1].id).toBe('c');
    expect(kfs[1].scale).toBe(1.5);
    expect(kfs[1].opacity).toBe(0.4);
  });

  it('interpolates between keyframes with easing and clamps outside bounds', () => {
    const kfs = normalizeClipKeyframes(
      [
        { id: 'k1', timeSec: 0, x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 0, easing: 'linear' },
        { id: 'k2', timeSec: 2, x: 200, y: -100, scale: 2, rotationDeg: 90, opacity: 1, easing: 'easeInOut' },
      ],
      4
    );
    expect(evaluateClipKeyframes(kfs, -1, baseTransform)).toEqual({
      x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 0,
    });
    expect(evaluateClipKeyframes(kfs, 1, baseTransform)).toEqual({
      x: 100, y: -50, scale: 1.5, rotationDeg: 45, opacity: 0.5,
    });
    expect(evaluateClipKeyframes(kfs, 3, baseTransform)).toEqual({
      x: 200, y: -100, scale: 2, rotationDeg: 90, opacity: 1,
    });
  });

  it('supports upsert within tolerance and split shifting', () => {
    let kfs = upsertKeyframe([], 0.5, 4, { ...baseTransform, x: 10 }, 'easeIn');
    kfs = upsertKeyframe(kfs, 0.51, 4, { ...baseTransform, x: 42 }, 'linear');
    expect(kfs).toHaveLength(1);
    expect(kfs[0].x).toBe(42);
    expect(findKeyframeAtTime(kfs, 0.52)?.id).toBe(kfs[0].id);

    kfs = upsertKeyframe(kfs, 2.5, 4, { ...baseTransform, x: 200 }, 'easeOut');
    const split = shiftKeyframesForSplit(kfs, 1.5, 2.5);
    expect(split.left).toHaveLength(2);
    expect(split.left?.[0].timeSec).toBe(0.5);
    expect(split.left?.[1].timeSec).toBe(1.5);
    expect(split.right).toHaveLength(2);
    expect(split.right?.[0].timeSec).toBe(0);
    expect(split.right?.[1].timeSec).toBe(1);
    expect(split.left?.[1].x).toBeCloseTo(split.right?.[0].x ?? -999, 2);
  });

  it('builds valid FFmpeg keyframe expressions', () => {
    const kfs = normalizeClipKeyframes(
      [
        { id: 'k1', timeSec: 0, x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 0.2, easing: 'easeIn' },
        { id: 'k2', timeSec: 2, x: 300, y: 0, scale: 1.5, rotationDeg: 90, opacity: 1, easing: 'linear' },
      ],
      4
    );
    const exprX = buildFfmpegKeyframeExpr(kfs, 'x');
    expect(exprX).toContain('if(lt(t,0),0,if(lt(t,2),');
    expect(exprX).toContain('300');
  });
});

describe('Clip keyframes commands, preview & FFmpeg export', () => {
  beforeEach(() => resetDocument({ name: 'Keyframes test', empty: true }));

  it('adds, updates easing, duplicates, splits, deletes, and clears keyframes', () => {
    const clip = addClip({ kind: 'color', color: '#3b82f6', startSec: 1, durationSec: 4 });
    updateClip(clip.id, { transform: { x: -100, scale: 0.8 } });
    const added = setClipKeyframe(clip.id, 0, 'easeIn');
    expect(added).toHaveLength(1);
    const kfId = added![0].id;

    expect(updateClipKeyframeEasing(clip.id, kfId, 'easeOut')).toBe(true);
    updateClip(clip.id, { transform: { x: 120, scale: 1.2 } });
    const updated = setClipKeyframe(clip.id, 2, 'linear');
    expect(updated).toHaveLength(2);

    const dupes = duplicateClips([clip.id]);
    expect(dupes[0].keyframes).toHaveLength(2);
    expect(dupes[0].keyframes![0].id).not.toBe(kfId);

    const split = splitClipAtTime(clip.id, 2);
    expect(split?.left.keyframes).toHaveLength(2);
    expect(split?.left.keyframes?.[1].timeSec).toBe(1);
    expect(split?.right.keyframes).toHaveLength(2);
    expect(split?.right.keyframes?.[0].timeSec).toBe(0);
    expect(split?.right.keyframes?.[1].timeSec).toBe(1);
    // Split boundary preserves interpolated X continuity between both halves
    expect(split?.left.keyframes?.[1].x).toBeCloseTo(split?.right.keyframes?.[0].x ?? -999, 2);

    // Shortening clip duration clamps keyframes identically for Canvas & FFmpeg
    updateClip(dupes[0].id, { durationSec: 1 });
    const shortened = useDocumentStore.getState().doc.clips.find((c) => c.id === dupes[0].id);
    expect(shortened?.keyframes?.every((k) => k.timeSec <= 1)).toBe(true);

    expect(deleteClipKeyframe(clip.id, kfId)).toBe(true);
    expect(clearClipKeyframes(dupes[0].id)).toBe(true);
    const after = useDocumentStore.getState().doc.clips.find((c) => c.id === dupes[0].id);
    expect(after?.keyframes).toEqual([]);
  });

  it('evaluates keyframes inside CanvasCompositor', () => {
    const clip = addClip({ kind: 'color', color: '#f97316', startSec: 1, durationSec: 2 });
    updateClip(clip.id, {
      keyframes: [
        { id: 'k1', timeSec: 0, x: -200, y: 0, scale: 0.5, rotationDeg: 0, opacity: 1, easing: 'linear' },
        { id: 'k2', timeSec: 2, x: 200, y: 100, scale: 1.5, rotationDeg: 90, opacity: 0.5, easing: 'linear' },
      ],
    });
    const { canvas, ops } = createSpyCanvas();
    const compositor = new CanvasCompositor(canvas);
    compositor.setPreviewQuality('full');
    compositor.render(useDocumentStore.getState().doc, 1.5);
    compositor.dispose();

    const tr = ops.find((o) => o.op === 'translate');
    const sc = ops.find((o) => o.op === 'scale');
    const rot = ops.find((o) => o.op === 'rotate');
    expect(tr?.args[0]).toBeCloseTo(960 - 100, 1);
    expect(tr?.args[1]).toBeCloseTo(540 + 25, 1);
    expect(sc?.args[0]).toBeCloseTo(0.75, 2);
    expect(rot?.args[0]).toBeCloseTo((22.5 * Math.PI) / 180, 3);
  });

  it('emits FFmpeg expressions for animated position, scale, rotation, and opacity', () => {
    const clip = addClip({ kind: 'color', color: '#f97316', startSec: 1, durationSec: 2 });
    updateClip(clip.id, {
      keyframes: [
        { id: 'k1', timeSec: 0, x: -120, y: -60, scale: 0.6, rotationDeg: -20, opacity: 0.4, easing: 'linear' },
        { id: 'k2', timeSec: 2, x: 120, y: 60, scale: 1.2, rotationDeg: 20, opacity: 1, easing: 'linear' },
      ],
    });
    const plan = buildFfmpegRenderPlan(useDocumentStore.getState().doc, '/tmp/kf.mp4');
    const filter = plan.ffmpegArgs[plan.ffmpegArgs.indexOf('-filter_complex') + 1];
    expect(filter).toContain('if(lt(');
    expect(filter).toContain('rotate=');
    expect(filter).toContain('eval=frame');
    expect(filter).toContain('geq=');
  });

  it('ignores base static rotation when a keyframe sets rotation to 0deg', () => {
    const clip = addClip({ kind: 'color', color: '#f97316', startSec: 0, durationSec: 2 });
    updateClip(clip.id, {
      transform: { rotationDeg: 90 },
      keyframes: [
        { id: 'k1', timeSec: 0, x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1, easing: 'linear' },
      ],
    });
    const plan = buildFfmpegRenderPlan(useDocumentStore.getState().doc, '/tmp/kf_rot0.mp4');
    const filter = plan.ffmpegArgs[plan.ffmpegArgs.indexOf('-filter_complex') + 1];
    expect(filter).not.toContain('rotate=');
  });

  it('draws keyframed titles at scale 1 so base scale does not inflate font size floor', () => {
    const clip = addClip({ kind: 'title', text: 'Test', startSec: 0, durationSec: 2 });
    updateClip(clip.id, {
      transform: { scale: 0.25 },
      keyframes: [
        { id: 'k1', timeSec: 0, x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1, easing: 'linear' },
      ],
    });
    const plan = buildFfmpegRenderPlan(useDocumentStore.getState().doc, '/tmp/kf_title.mp4');
    const filter = plan.ffmpegArgs[plan.ffmpegArgs.indexOf('-filter_complex') + 1];
    expect(filter).toContain('fontsize=56');
  });
});
