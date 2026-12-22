import { beforeEach, describe, expect, it } from 'vitest';
import {
  addAsset,
  addClip,
  applyEffectPreset,
  applyTransitionToAllCuts,
  closeTrackGaps,
  copyClips,
  copyClipStyle,
  extractAudioFromClip,
  pasteClipsAtTime,
  pasteClipStyle,
  resetClipEffects,
  resetDocument,
  rippleDeleteClips,
  updateClip,
} from '../src/core/commands';
import {
  applyChromaKeyToImageData,
  buildCanvasFilterString,
  computeAnimationTransform,
  computeEnvelopeAlpha,
  hasActiveEffects,
  normalizeChromaKey,
  normalizeClipEffects,
} from '../src/core/effects';
import { useDocumentStore } from '../src/core/store';
import { buildFfmpegRenderPlan } from '../src/engine/ffmpegBridge';

describe('Effects, Ripple Delete, Clipboard & FFmpeg parity', () => {
  beforeEach(() => {
    resetDocument({ name: 'NLE Test', empty: true });
  });

  it('applies and resets effect presets and computes canvas filter & fade envelope', () => {
    const clip = addClip({ kind: 'color', startSec: 0, durationSec: 4, color: '#1e293b' });
    expect(applyEffectPreset([clip.id], 'cinema')).toBe(1);

    const afterPreset = useDocumentStore.getState().doc.clips.find((c) => c.id === clip.id);
    expect(afterPreset?.effects?.presetId).toBe('cinema');
    expect(hasActiveEffects(afterPreset?.effects)).toBe(true);

    const filterStr = buildCanvasFilterString(normalizeClipEffects(afterPreset?.effects));
    expect(filterStr).toContain('contrast(');
    expect(filterStr).toContain('saturate(');

    expect(computeEnvelopeAlpha(0.5, 4, { inSec: 1, outSec: 1 })).toBeCloseTo(0.5, 3);
    expect(computeEnvelopeAlpha(2.0, 4, { inSec: 1, outSec: 1 })).toBeCloseTo(1, 3);
    expect(computeEnvelopeAlpha(3.5, 4, { inSec: 1, outSec: 1 })).toBeCloseTo(0.5, 3);

    expect(resetClipEffects([clip.id])).toBe(1);
    const afterReset = useDocumentStore.getState().doc.clips.find((c) => c.id === clip.id);
    expect(hasActiveEffects(afterReset?.effects)).toBe(false);
  });

  it('rippleDeleteClips removes clip and shifts subsequent clips left', () => {
    const c1 = addClip({ kind: 'color', startSec: 0, durationSec: 3, trackId: 'track_v1' });
    const c2 = addClip({ kind: 'color', startSec: 3, durationSec: 4, trackId: 'track_v1' });
    const c3 = addClip({ kind: 'color', startSec: 7, durationSec: 2, trackId: 'track_v1' });

    expect(rippleDeleteClips([c1.id])).toBe(1);
    const clips = useDocumentStore.getState().doc.clips;
    expect(clips.find((c) => c.id === c1.id)).toBeUndefined();
    expect(clips.find((c) => c.id === c2.id)?.startSec).toBe(0);
    expect(clips.find((c) => c.id === c3.id)?.startSec).toBe(4);
  });

  it('copies and pastes clips preserving effects and relative timing', () => {
    const c1 = addClip({ kind: 'color', startSec: 2, durationSec: 3 });
    applyEffectPreset([c1.id], 'noir');
    expect(copyClips([c1.id])).toBe(1);

    const pasted = pasteClipsAtTime(10);
    expect(pasted).toHaveLength(1);
    expect(pasted[0].startSec).toBe(10);
    expect(pasted[0].effects?.presetId).toBe('noir');
  });

  it('compiles effects, rotation, fade and audio speed into FFmpeg filtergraph', () => {
    const asset = addAsset({
      name: 'clip.mp4',
      kind: 'video',
      sourcePath: '/tmp/clip.mp4',
      durationSec: 10,
      hasVideo: true,
      hasAudio: true,
    });
    const clip = addClip({
      assetId: asset.id,
      kind: 'video',
      startSec: 1,
      durationSec: 4,
      speed: 2,
    });
    updateClip(clip.id, {
      transform: { rotationDeg: 15 },
      effects: { exposure: 20, contrast: 15, blurPx: 2, vignette: 30 },
      fade: { inSec: 0.5, outSec: 0.5 },
    });

    const plan = buildFfmpegRenderPlan(useDocumentStore.getState().doc, '/tmp/out.mp4');
    const fcIdx = plan.ffmpegArgs.indexOf('-filter_complex');
    expect(fcIdx).toBeGreaterThan(-1);
    const filterGraph = plan.ffmpegArgs[fcIdx + 1];
    expect(filterGraph).toContain('eq=brightness=');
    expect(filterGraph).toContain('gblur=sigma=2');
    expect(filterGraph).toContain('vignette=angle=');
    expect(filterGraph).toContain('rotate=');
    expect(filterGraph).toContain('fade=t=in');
    expect(filterGraph).toContain('atempo=2');
    expect(filterGraph).toContain('afade=t=in');
  });

  it('keys out green/neutral pixels, computes animations and emits FFmpeg chromakey/hflip/blurFill', () => {
    const px = new Uint8ClampedArray([
      0, 177, 64, 255, // green key
      220, 40, 40, 255, // red subject
    ]);
    applyChromaKeyToImageData(px, normalizeChromaKey({ enabled: true, color: '#00b140' }));
    expect(px[3]).toBe(0);
    expect(px[7]).toBe(255);

    const animIn = computeAnimationTransform(0.1, 4, {
      inType: 'fadeIn',
      inSec: 0.5,
      outType: 'none',
      outSec: 0.5,
      loopType: 'kenBurnsIn',
    });
    expect(animIn.alphaMul).toBeLessThan(1);
    expect(animIn.scaleMul).toBeGreaterThan(1);

    const asset = addAsset({
      name: 'gs.mp4',
      kind: 'video',
      sourcePath: '/tmp/gs.mp4',
      durationSec: 5,
      hasVideo: true,
      hasAudio: true,
    });
    const clip = addClip({ assetId: asset.id, kind: 'video', startSec: 0, durationSec: 3 });
    updateClip(clip.id, {
      flipX: true,
      chromaKey: { enabled: true, color: '#00b140', similarity: 0.32, blend: 0.12, spill: 0.4 },
    });
    const plan = buildFfmpegRenderPlan(useDocumentStore.getState().doc, '/tmp/out.mp4');
    const graph = plan.ffmpegArgs[plan.ffmpegArgs.indexOf('-filter_complex') + 1];
    expect(graph).toContain('chromakey=0x00b140:');
    expect(graph).toContain('despill=type=green:');
    expect(graph).toContain('hflip');

    updateClip(clip.id, { chromaKey: { enabled: true, color: '#000000' } });
    const planBlack = buildFfmpegRenderPlan(useDocumentStore.getState().doc, '/tmp/out2.mp4');
    const graphBlack = planBlack.ffmpegArgs[planBlack.ffmpegArgs.indexOf('-filter_complex') + 1];
    expect(graphBlack).toContain('colorkey=0x000000:');

    updateClip(clip.id, { chromaKey: { enabled: false }, blurFill: true });
    const planBlur = buildFfmpegRenderPlan(useDocumentStore.getState().doc, '/tmp/out3.mp4');
    const graphBlur = planBlur.ffmpegArgs[planBlur.ffmpegArgs.indexOf('-filter_complex') + 1];
    expect(graphBlur).toContain('gblur=sigma=22');
  });

  it('closes gaps, extracts audio, applies transition to all cuts and copies style', () => {
    const asset = addAsset({
      name: 'talk.mp4',
      kind: 'video',
      sourcePath: '/tmp/talk.mp4',
      durationSec: 12,
      hasVideo: true,
      hasAudio: true,
    });
    const c1 = addClip({
      assetId: asset.id,
      kind: 'video',
      trackId: 'track_v1',
      startSec: 2,
      durationSec: 3,
    });
    const c2 = addClip({
      assetId: asset.id,
      kind: 'video',
      trackId: 'track_v1',
      startSec: 8,
      durationSec: 3,
    });

    expect(closeTrackGaps('track_v1')).toBe(2);
    const afterGaps = useDocumentStore.getState().doc.clips;
    expect(afterGaps.find((c) => c.id === c1.id)?.startSec).toBe(0);
    expect(afterGaps.find((c) => c.id === c2.id)?.startSec).toBe(3);

    expect(applyTransitionToAllCuts({ type: 'zoomIn', durationSec: 0.5 }, 'track_v1')).toBe(1);
    expect(
      useDocumentStore.getState().doc.clips.find((c) => c.id === c2.id)?.transitionIn?.type
    ).toBe('zoomIn');

    updateClip(c1.id, { chromaKey: { enabled: true, color: '#0047bb' }, blurFill: true });
    expect(copyClipStyle(c1.id)).toBe(true);
    expect(pasteClipStyle([c2.id])).toBe(1);
    expect(
      useDocumentStore.getState().doc.clips.find((c) => c.id === c2.id)?.chromaKey?.color
    ).toBe('#0047bb');

    const extracted = extractAudioFromClip(c1.id);
    expect(extracted?.kind).toBe('audio');
    expect(useDocumentStore.getState().doc.clips.find((c) => c.id === c1.id)?.muted).toBe(true);
  });
});
