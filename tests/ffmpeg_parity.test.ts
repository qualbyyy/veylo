import { beforeEach, describe, expect, it } from 'vitest';
import { addAsset, addClip, resetDocument, updateClip } from '../src/core/commands';
import { computeEnvelopeAlpha } from '../src/core/effects';
import { useDocumentStore } from '../src/core/store';
import { buildFfmpegRenderPlan } from '../src/engine/ffmpegBridge';

function graph() {
  const { ffmpegArgs } = buildFfmpegRenderPlan(useDocumentStore.getState().doc, '/tmp/out.mp4');
  return ffmpegArgs[ffmpegArgs.indexOf('-filter_complex') + 1];
}

function addVideo() {
  const asset = addAsset({
    kind: 'video', name: 'source.mp4', sourcePath: '/tmp/source.mp4', durationSec: 4,
    width: 720, height: 480, hasVideo: true, hasAudio: false,
  });
  return addClip({ kind: 'video', assetId: asset.id, startSec: 1, durationSec: 2 });
}

describe('FFmpeg export parity', () => {
  beforeEach(() => resetDocument({ name: 'Export parity', empty: true }));

  it.each([
    ['circle', 'clip((1-hypot(', false],
    ['rect', 'clip((1-abs(', false],
    ['linear', 'clip(0.5-', false],
    ['circle', '1-(clip((1-hypot(', true],
  ] as const)('places a %s mask on the canvas via %s (invert=%s)', (shape, expression, invert) => {
    const clip = addVideo();
    updateClip(clip.id, {
      mask: { enabled: true, shape, invert, centerX: 0.25, centerY: -0.25, width: 0.8, height: 0.4, angleDeg: 90 },
      transform: { x: 20, opacity: 0.5 },
    });
    const filter = graph();
    expect(filter).toContain("overlay=x='(W-w)/2+20'");
    expect(filter).toContain("[v_0_placed]format=gbrap,geq=");
    expect(filter).toContain(`a='alpha(X,Y)*(${expression}`);
    expect(filter).toContain('[v_0_masked]settb=AVTB');
    expect(filter).toContain('/W-1440');
    expect(filter).toContain('/H-270');
    if (shape === 'linear') expect(filter).toContain('*(0)+((Y+0.5)*1080/H-270)*(1)');
    else expect(filter).toContain('/768');

    updateClip(clip.id, { mask: { enabled: false } });
    expect(graph()).not.toContain('[v_0_masked]');
  });

  it('keeps the outgoing picture under an adjacent crossfade, including at source EOF', () => {
    const incoming = addVideo();
    const outgoing = addClip({ kind: 'video', assetId: incoming.assetId!, startSec: 0, durationSec: 1 });
    updateClip(incoming.id, { transitionIn: { type: 'crossfade', durationSec: 0.5 } });
    const filter = graph();
    expect(filter).toContain("enable='between(t,0,1.5)':eof_action=repeat");
    expect(filter).toContain('trim=start=0:end=1.5');
    expect(filter).toContain('fade=t=in:st=0:d=0.5:alpha=1');

    updateClip(outgoing.id, { durationSec: 0.8 });
    expect(graph()).not.toContain('eof_action=repeat');
  });

  it('exports short clips without padding and uses the preview fade timing for picture and sound', () => {
    const asset = addAsset({ kind: 'video', name: 'short.mp4', sourcePath: '/short.mp4', durationSec: 2, hasAudio: true });
    const clip = addClip({
      kind: 'video', assetId: asset.id, durationSec: 2,
      fade: { outSec: 3 }, transitionIn: { type: 'dipBlack', durationSec: 3 },
    });
    expect(computeEnvelopeAlpha(1, 2, clip.fade, clip.transitionIn)).toBe(0.25);
    const plan = buildFfmpegRenderPlan(useDocumentStore.getState().doc, '/tmp/out.mp4');
    expect(plan.durationSec).toBe(2);
    expect(graph()).toContain('fade=t=in:st=0:d=2:alpha=1,fade=t=out:st=0:d=2:alpha=1');
    expect(graph()).toContain('afade=t=in:st=0:d=2,afade=t=out:st=0:d=2');
  });

  it.each([
    ['multiply', 'multiply'], ['screen', 'screen'], ['overlay', 'overlay'],
    ['soft-light', 'softlight'], ['darken', 'darken'], ['lighten', 'lighten'],
  ] as const)('composites %s in RGB with a timed, canvas-sized alpha mask', (blendMode, ffmpegMode) => {
    const clip = addVideo();
    updateClip(clip.id, { effects: { blendMode }, transform: { scale: 0.5, opacity: 0.4 } });
    const filter = graph();
    expect(filter).toContain('color=c=black@0:s=');
    expect(filter).toContain('force_original_aspect_ratio=decrease');
    expect(filter).toContain('colorchannelmixer=aa=0.4');
    expect(filter).toContain('format=gbrp,split');
    expect(filter).toContain('alphaextract');
    expect(filter).toContain('alphamerge');
    expect(filter).toContain(`blend=all_mode=${ffmpegMode}:enable='between(t,1,3)'`);
  });

  it.each([
    ['crossfade', 'fade=t=in:st=0:d=0.5:alpha=1'],
    ['dipBlack', 'fade=t=in:st=0:d=0.5:alpha=1'],
    ['dipWhite', 'color=c=white:'],
    ['wipeLeft', 'gte(X,W*(1-clip(T/0.5,0,1)))'],
    ['wipeRight', 'lt(X,W*clip(T/0.5,0,1))'],
    ['wipeUp', 'gte(Y,H*(1-clip(T/0.5,0,1)))'],
    ['wipeDown', 'lt(Y,H*clip(T/0.5,0,1))'],
    ['iris', 'lte(hypot(X-W/2,Y-H/2),hypot(W,H)/2*clip(T/0.5,0,1))'],
    ['slideLeft', '+1920*(1-clip((t-1)/0.5,0,1))^3'],
    ['slideRight', '+(-1920)*(1-clip((t-1)/0.5,0,1))^3'],
    ['slideUp', '+1080*(1-clip((t-1)/0.5,0,1))^3'],
    ['slideDown', '+(-1080)*(1-clip((t-1)/0.5,0,1))^3'],
    ['zoomIn', '1+0.35*(1-clip(t/0.5,0,1))^3'],
    ['zoomOut', '1-0.35*(1-clip(t/0.5,0,1))^3'],
    ['spin', '(-180)*(1-clip(t/0.5,0,1))^3'],
    ['blur', 'sigmaV 18*(1-TI)^3'],
  ] as const)('builds %s in clip time with the preview direction and easing', (type, expression) => {
    const clip = addVideo();
    const { doc } = useDocumentStore.getState();
    updateClip(clip.id, { transitionIn: { type, durationSec: 0.5 } });
    expect(graph()).toContain(
      expression
        .replaceAll('1920', String(doc.exportSettings.width))
        .replaceAll('1080', String(doc.exportSettings.height))
    );
  });

  it.each([
    [{ inType: 'fadeIn', outType: 'fadeOut' }, ['alpha(X,Y)*', 'clip(T/0.4,0,1)', 'clip((2-T)/0.6,0,1)']],
    [{ inType: 'popZoom', outType: 'shrinkOut', loopType: 'breathe' }, ['2.70158', 'max(0.05,1-', 'sin(t*2.2)']],
    [{ inType: 'slideUp', outType: 'slideRightOut', loopType: 'handheld' }, ['(W-w)/2', 'sin((t-1)*2.7)', 'sin(t*1.9)*0.9']],
    [{ inType: 'blurIn', loopType: 'kenBurnsIn' }, ['sigmaV 14*(1-TI)^3', '0.14*clip(t/2,0,1)']],
    [{ loopType: 'kenBurnsOut' }, ['1.14-0.14*clip(t/2,0,1)']],
  ] as const)('builds clip animation expressions for %j', (animations, expressions) => {
    const clip = addVideo();
    updateClip(clip.id, { animations: { ...animations, inSec: 0.4, outSec: 0.6 } });
    for (const expression of expressions) expect(graph()).toContain(expression);
  });

  it.each([
    ['shake', ['sin(((t-1)+1)*36)', 'sin((t+1)*22)*1.4']],
    ['rgbShift', ['rgbashift=rh=-']],
    ['glow', ['gblur=sigma=12', 'colorchannelmixer=aa=0.45']],
    ['glitch', ['sin((t+1)*19.7)', 'rgbashift=rh=-']],
  ] as const)('includes %s for clips with motion effects', (motionEffect, expressions) => {
    const clip = addVideo();
    updateClip(clip.id, { effects: { motionEffect } });
    for (const expression of expressions) expect(graph()).toContain(expression);
  });

  it('uses an installed font family or Fontconfig fallback for a title', () => {
    const clip = addClip({ kind: 'title', text: "Титр: 100% 'тест'" });
    updateClip(clip.id, { titleStyle: { fontFamily: 'JetBrains Mono' } });
    const filter = graph();
    expect(filter).toContain("drawtext=font='JetBrains Mono'");
    expect(filter).toContain(':expansion=none');
    expect(filter).not.toContain('fontfile=');
  });

  it('retains title transparency when a vignette is applied', () => {
    const clip = addClip({ kind: 'title' });
    updateClip(clip.id, { effects: { vignette: 50 } });
    expect(graph()).toMatch(/vignette=angle=[^;]+;[^;]+alphaextract[^;]+;[^;]+alphamerge/);
  });

  it('uses one centered overlay and no extra compositing filters for a normal video', () => {
    addVideo();
    const filter = graph();
    expect(filter.match(/\]overlay=/g)).toHaveLength(1);
    expect(filter).toContain("overlay=x='(W-w)/2+0':y='(H-h)/2+0'");
    expect(filter).not.toMatch(/black@0|blend=|alphaextract|geq=|sendcmd=|:eval=frame/);
  });
});
