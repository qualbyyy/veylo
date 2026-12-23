import { beforeEach, describe, expect, it } from 'vitest';
import { addClip, resetDocument, updateClip } from '../src/core/commands';
import type { TransitionType } from '../src/core/effects';
import { useDocumentStore } from '../src/core/store';
import { CanvasCompositor } from '../src/engine/compositor';

interface DrawOp {
  op: string;
  args: unknown[];
  globalAlpha: number;
  fillStyle: string;
}

function createSpyCanvas(width = 1920, height = 1080) {
  const ops: DrawOp[] = [];
  let globalAlpha = 1;
  let globalCompositeOperation = 'source-over';
  let fillStyle = '#000000';
  let filter = 'none';

  const record = (op: string) => (...args: unknown[]) => {
    ops.push({ op, args, globalAlpha, fillStyle });
  };

  const ctx = {
    get globalAlpha() { return globalAlpha; },
    set globalAlpha(v: number) { globalAlpha = v; },
    get globalCompositeOperation() { return globalCompositeOperation; },
    set globalCompositeOperation(v: string) { globalCompositeOperation = v; },
    get fillStyle() { return fillStyle; },
    set fillStyle(v: string) { fillStyle = v; },
    get filter() { return filter; },
    set filter(v: string) { filter = v; },
    save: record('save'),
    restore: record('restore'),
    setTransform: record('setTransform'),
    clearRect: record('clearRect'),
    fillRect: record('fillRect'),
    beginPath: record('beginPath'),
    closePath: record('closePath'),
    rect: record('rect'),
    arc: record('arc'),
    clip: record('clip'),
    translate: record('translate'),
    rotate: record('rotate'),
    scale: record('scale'),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    drawImage: record('drawImage'),
  };

  const canvas = {
    width,
    height,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;

  return { canvas, ops, clear: () => { ops.length = 0; } };
}

function renderAt(transition: TransitionType, timeSec: number, durationSec = 0.6) {
  resetDocument({ name: 'Preview transition check', empty: true });
  const clip = addClip({
    kind: 'color',
    color: '#f97316',
    startSec: 1,
    durationSec: 2,
  });
  updateClip(clip.id, { transitionIn: { type: transition, durationSec } });
  const { canvas, ops } = createSpyCanvas();
  const compositor = new CanvasCompositor(canvas);
  compositor.setPreviewQuality('full');
  compositor.render(useDocumentStore.getState().doc, timeSec);
  compositor.dispose();
  return ops;
}

describe('CanvasCompositor preview transitions', () => {
  beforeEach(() => resetDocument({ name: 'Preview transition check', empty: true }));

  it('dipWhite flashes white fading from 1 to 0 over the transition duration', () => {
    const startOps = renderAt('dipWhite', 1.0);
    const startFlash = startOps.find((o) => o.op === 'fillRect' && o.fillStyle === '#ffffff');
    expect(startFlash?.globalAlpha).toBeCloseTo(1, 3);

    const midOps = renderAt('dipWhite', 1.3);
    const midFlash = midOps.find((o) => o.op === 'fillRect' && o.fillStyle === '#ffffff');
    expect(midFlash?.globalAlpha).toBeCloseTo(0.5, 3);

    const endOps = renderAt('dipWhite', 1.6);
    const endFlash = endOps.find((o) => o.op === 'fillRect' && o.fillStyle === '#ffffff');
    expect(endFlash).toBeUndefined();
  });

  it('wipeUp clips from bottom to top', () => {
    const ops = renderAt('wipeUp', 1.3);
    const rect = ops.find((o) => o.op === 'rect');
    expect(rect).toBeDefined();
    expect(rect!.args[0]).toBeCloseTo(0, 3);
    expect(rect!.args[1]).toBeCloseTo(540, 3);
    expect(rect!.args[2]).toBeCloseTo(1920, 3);
    expect(rect!.args[3]).toBeCloseTo(540, 3);
    expect(ops.some((o) => o.op === 'clip')).toBe(true);
  });

  it('wipeDown clips from top to bottom', () => {
    const ops = renderAt('wipeDown', 1.3);
    const rect = ops.find((o) => o.op === 'rect');
    expect(rect).toBeDefined();
    expect(rect!.args[0]).toBeCloseTo(0, 3);
    expect(rect!.args[1]).toBeCloseTo(0, 3);
    expect(rect!.args[2]).toBeCloseTo(1920, 3);
    expect(rect!.args[3]).toBeCloseTo(540, 3);
    expect(ops.some((o) => o.op === 'clip')).toBe(true);
  });

  it('iris clips with an expanding circle centered on the canvas', () => {
    const ops = renderAt('iris', 1.3);
    const arc = ops.find((o) => o.op === 'arc');
    expect(arc).toBeDefined();
    expect(arc!.args[0]).toBeCloseTo(960, 1);
    expect(arc!.args[1]).toBeCloseTo(540, 1);
    expect(arc!.args[2]).toBeCloseTo((Math.hypot(1920, 1080) / 2) * 0.5, 1);
    expect(ops.some((o) => o.op === 'clip')).toBe(true);
  });

  it('slideUp translates from +H to 0 with easeOutCubic', () => {
    const ops = renderAt('slideUp', 1.3);
    const tr = ops.find((o) => o.op === 'translate');
    const rem = 0.5 ** 3;
    expect(tr?.args[0]).toBeCloseTo(960, 1);
    expect(tr?.args[1]).toBeCloseTo(540 + 1080 * rem, 1);
  });

  it('slideDown translates from -H to 0 with easeOutCubic', () => {
    const ops = renderAt('slideDown', 1.3);
    const tr = ops.find((o) => o.op === 'translate');
    const rem = 0.5 ** 3;
    expect(tr?.args[0]).toBeCloseTo(960, 1);
    expect(tr?.args[1]).toBeCloseTo(540 - 1080 * rem, 1);
  });

  it('zoomOut scales up from 0.65 to 1.0 with easeOutCubic', () => {
    const ops = renderAt('zoomOut', 1.3);
    const sc = ops.find((o) => o.op === 'scale');
    const e = 1 - 0.5 ** 3;
    expect(sc?.args[0]).toBeCloseTo(0.65 + 0.35 * e, 3);
    expect(sc?.args[1]).toBeCloseTo(0.65 + 0.35 * e, 3);
  });

  it('spin rotates from -180deg to 0 and scales from 0.4 to 1.0 with easeOutCubic', () => {
    const ops = renderAt('spin', 1.3);
    const rot = ops.find((o) => o.op === 'rotate');
    const sc = ops.find((o) => o.op === 'scale');
    const e = 1 - 0.5 ** 3;
    expect(rot?.args[0]).toBeCloseTo((((1 - e) * -180) * Math.PI) / 180, 4);
    expect(sc?.args[0]).toBeCloseTo(0.4 + 0.6 * e, 3);
  });
});
