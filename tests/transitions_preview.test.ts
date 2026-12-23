import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addClip, resetDocument, updateClip } from '../src/core/commands';
import type { TransitionType } from '../src/core/effects';
import { useDocumentStore } from '../src/core/store';
import { CanvasCompositor } from '../src/engine/compositor';

interface DrawOp {
  op: string;
  args: unknown[];
  globalAlpha: number;
  fillStyle: string;
  composite: string;
}

function createSpyCanvas(width = 1920, height = 1080) {
  const ops: DrawOp[] = [];
  let globalAlpha = 1;
  let globalCompositeOperation = 'source-over';
  let fillStyle = '#000000';
  let filter = 'none';
  const stack: { globalAlpha: number; globalCompositeOperation: string; fillStyle: string; filter: string }[] = [];

  const record = (op: string) => (...args: unknown[]) => {
    ops.push({ op, args, globalAlpha, fillStyle, composite: globalCompositeOperation });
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
    save() {
      stack.push({ globalAlpha, globalCompositeOperation, fillStyle, filter });
      record('save')();
    },
    restore() {
      const saved = stack.pop();
      if (saved) ({ globalAlpha, globalCompositeOperation, fillStyle, filter } = saved);
      record('restore')();
    },
    setTransform: record('setTransform'),
    clearRect: record('clearRect'),
    fillRect: record('fillRect'),
    beginPath: record('beginPath'),
    closePath: record('closePath'),
    rect: record('rect'),
    arc: record('arc'),
    ellipse: record('ellipse'),
    fill: record('fill'),
    stroke: record('stroke'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    clip: record('clip'),
    translate: record('translate'),
    rotate: record('rotate'),
    scale: record('scale'),
    createRadialGradient: (...args: number[]) => {
      record('radialGradient')(...args);
      return { addColorStop: record('colorStop') };
    },
    createLinearGradient: (...args: number[]) => {
      record('linearGradient')(...args);
      return { addColorStop: record('colorStop') };
    },
    drawImage: record('drawImage'),
  };

  const canvas = {
    width,
    height,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;

  Object.assign(ctx, { canvas });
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

describe('CanvasCompositor clip masks', () => {
  beforeEach(() => resetDocument({ empty: true }));

  it.each([
    ['circle', 0, false, 'ellipse', [1440, 270, 480, 216, 0, 0, Math.PI * 2]],
    ['circle', 0.2, false, 'radialGradient', [0, 0, 0.8, 0, 0, 1]],
    ['rect', 0, false, 'fillRect', [960, 54, 960, 432]],
    ['rect', 0.2, false, 'linearGradient', [960, 0, 1920, 0]],
    ['linear', 0.2, true, 'linearGradient', [1440, 162, 1440, 378]],
  ] as const)('draws a %s with softness %s and inversion %s', (shape, feather, invert, op, args) => {
    const clip = addClip({
      kind: 'color', transform: { opacity: 0.5 },
      mask: { enabled: true, shape, feather, invert, width: 0.5, height: 0.4, centerX: 0.25, centerY: -0.25, angleDeg: 90 },
    });
    const main = createSpyCanvas();
    const layer = createSpyCanvas();
    const mask = createSpyCanvas();
    const createElement = vi.spyOn(document, 'createElement')
      .mockReturnValueOnce(layer.canvas)
      .mockReturnValueOnce(mask.canvas);
    const compositor = new CanvasCompositor(main.canvas);

    try {
      compositor.setPreviewQuality('full');
      compositor.render(useDocumentStore.getState().doc, 0.5, [clip.id]);
      expect(mask.ops.find((item) => item.op === op)?.args).toEqual(args);
      if (feather > 0) expect(mask.ops.some((item) => item.op === 'colorStop')).toBe(true);
      expect(layer.ops.find((item) => item.op === 'drawImage')?.composite)
        .toBe(invert ? 'destination-out' : 'destination-in');
      const drawing = main.ops.find((item) => item.op === 'drawImage');
      expect(drawing?.args[0]).toBe(layer.canvas);
      expect(drawing?.globalAlpha).toBe(0.5);
      const outline = main.ops.find((item) => item.op === 'stroke');
      expect(outline?.composite).toBe('source-over');
      expect(outline?.globalAlpha).toBe(1);
      expect(layer.ops.some((item) => item.op === 'stroke')).toBe(false);
    } finally {
      compositor.dispose();
      createElement.mockRestore();
    }
  });
});
