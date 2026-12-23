import { describe, expect, it } from 'vitest';
import { createDefaultDocument, type TimlineDocument } from '../src/core/types';
import { estimatePlaybackAudioLevel } from '../src/engine/audioMeter';
import {
  getLayerCornerPoints,
  hitTestClipBox,
  hitTestResizeHandle,
  previewBufferSize,
  type LayerHitBox,
} from '../src/engine/compositor';
import { buildFfmpegRenderPlan } from '../src/engine/ffmpegBridge';
import { computeLogWaveformPeaks, sampleWaveformPeaks } from '../src/engine/mediaThumbnails';
import { PlaybackEngine } from '../src/engine/playbackEngine';
import {
  formatTimecode,
  frameToTime,
  getActiveAudioClips,
  getActiveVisualClips,
  getProjectDurationSec,
  snapRangeSec,
  snapTimeSec,
  snapTimeSecDetailed,
  timeToFrame,
} from '../src/engine/timelineMath';

describe('Video engine: timelineMath, PlaybackEngine & FFmpeg render plan', () => {
  it.each([
    ['full', 1920, 1080],
    ['half', 960, 540],
    ['quarter', 480, 270],
  ] as const)('sizes both landscape and portrait preview buffers at %s quality', (quality, long, short) => {
    expect([previewBufferSize(1920, quality), previewBufferSize(1080, quality)]).toEqual([long, short]);
    expect([previewBufferSize(1080, quality), previewBufferSize(1920, quality)]).toEqual([short, long]);
  });

  it('rounds odd preview dimensions and keeps the backing buffer nonempty', () => {
    expect(previewBufferSize(1081, 'half')).toBe(541);
    expect(previewBufferSize(1079, 'quarter')).toBe(270);
    expect(previewBufferSize(1, 'quarter')).toBe(1);
  });

  it('formats timecodes, converts frames and computes project duration', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00:00');
    expect(formatTimecode(65.5, 30)).toBe('00:01:05:15');
    expect(formatTimecode(-3, 30)).toBe('00:00:00:00');
    expect(timeToFrame(2, 24)).toBe(48);
    expect(frameToTime(45, 30)).toBe(1.5);

    const emptyDoc = createDefaultDocument();
    expect(emptyDoc.clips).toEqual([]);
    expect(emptyDoc.markers).toEqual([]);
    expect(getProjectDurationSec(emptyDoc)).toBe(5);
  });

  it('resolves active visual layers bottom-to-top and respects track hide/solo/mute', () => {
    const doc = createDefaultDocument({ empty: false });
    // Default doc: V2 (title 1..6.5s) above V1 (color 0..8s)
    const layersAt2s = getActiveVisualClips(doc, 2);
    expect(layersAt2s).toHaveLength(2);
    expect(layersAt2s[0].clip.kind).toBe('color');
    expect(layersAt2s[1].clip.kind).toBe('title');

    // Hiding V2 removes title from compositor
    doc.tracks[0].hidden = true;
    const layersAfterHide = getActiveVisualClips(doc, 2);
    expect(layersAfterHide).toHaveLength(1);
    expect(layersAfterHide[0].clip.kind).toBe('color');

    // Audio solo/mute rules
    doc.assets.push({
      id: 'a1',
      name: 'music.wav',
      kind: 'audio',
      sourcePath: '/audio/music.wav',
      durationSec: 10,
      hasVideo: false,
      hasAudio: true,
    });
    doc.clips.push({
      id: 'ac1',
      trackId: 'track_a1',
      assetId: 'a1',
      kind: 'audio',
      name: 'Music',
      startSec: 0,
      durationSec: 10,
      sourceInSec: 0,
      speed: 1,
      volume: 0.8,
      muted: false,
      disabled: false,
      color: '#10b981',
      transform: { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 },
    });

    const audioActive = getActiveAudioClips(doc, 2);
    expect(audioActive).toHaveLength(1);
    expect(audioActive[0].isAudible).toBe(true);
    expect(audioActive[0].effectiveVolume).toBeCloseTo(0.8);

    // Soloing V1 mutes A1
    doc.tracks[1].solo = true;
    expect(getActiveAudioClips(doc, 2)[0].isAudible).toBe(false);
  });

  it('snaps to clip edges, markers and playhead within threshold', () => {
    const doc = createDefaultDocument({ empty: false });
    expect(snapTimeSec(doc, 1.04, { thresholdSec: 0.1 })).toBe(1);
    expect(snapTimeSec(doc, 3.06, { playheadSec: 3, thresholdSec: 0.1 })).toBe(3);
    expect(snapTimeSec(doc, 3.06, { playheadSec: 3, enabled: false })).toBe(3.06);
  });

  it('reports snap details, guide position and frame quantization', () => {
    const doc = createDefaultDocument({ empty: false });
    const snapped = snapTimeSecDetailed(doc, 1.04, { thresholdSec: 0.1 });
    expect(snapped.snapped).toBe(true);
    expect(snapped.timeSec).toBe(1);
    expect(snapped.guideSec).toBe(1);

    const free = snapTimeSecDetailed(doc, 3.06, { playheadSec: 3.5, thresholdSec: 0.1 });
    expect(free.snapped).toBe(false);
    expect(free.timeSec).toBe(3.06);
    expect(free.guideSec).toBeNull();

    const quantized = snapTimeSecDetailed(doc, 1.02, { thresholdSec: 0.01, quantizeToFrame: true });
    expect(quantized.snapped).toBe(false);
    expect(quantized.guideSec).toBeNull();
    expect(quantized.timeSec).toBeCloseTo(31 / 30, 5);

    const disabled = snapTimeSecDetailed(doc, 1.04, { thresholdSec: 0.1, enabled: false });
    expect(disabled).toEqual({ timeSec: 1.04, snapped: false, guideSec: null });
  });

  it('snaps either range edge to the nearest snap target', () => {
    const doc = createDefaultDocument({ empty: false });
    // Left edge snaps to marker/title start at 1s.
    const left = snapRangeSec(doc, 1.04, 2, { thresholdSec: 0.1 });
    expect(left.snapped).toBe(true);
    expect(left.startSec).toBe(1);
    expect(left.guideSec).toBe(1);

    // Right edge (4.46 + 2 = 6.46) snaps to title end at 6.5s.
    const right = snapRangeSec(doc, 4.46, 2, { thresholdSec: 0.1 });
    expect(right.snapped).toBe(true);
    expect(right.startSec).toBeCloseTo(4.5, 5);
    expect(right.guideSec).toBeCloseTo(6.5, 5);

    // Right edge snaps to playhead.
    const byPlayhead = snapRangeSec(doc, 3, 2.04, {
      playheadSec: 5,
      thresholdSec: 0.1,
    });
    expect(byPlayhead.snapped).toBe(true);
    expect(byPlayhead.guideSec).toBe(5);
    expect(byPlayhead.startSec).toBeCloseTo(2.96, 5);

    const free = snapRangeSec(doc, 2.5, 2, { thresholdSec: 0.1 });
    expect(free.snapped).toBe(false);
    expect(free.startSec).toBe(2.5);
    expect(free.guideSec).toBeNull();

    const disabled = snapRangeSec(doc, 1.04, 2, { thresholdSec: 0.1, enabled: false });
    expect(disabled).toEqual({ startSec: 1.04, snapped: false, guideSec: null });
  });

  it('PlaybackEngine runs outside Zustand with direct subscribers, stepping and J/K/L shuttle', () => {
    const engine = new PlaybackEngine();
    engine.syncDocumentMetrics(10, 25);

    const timeEvents: number[] = [];
    const unsub = engine.subscribeTime((t) => timeEvents.push(t));

    engine.seek(2);
    expect(engine.getTimeSec()).toBe(2);
    expect(timeEvents.at(-1)).toBe(2);

    engine.stepFrames(5);
    expect(engine.getTimeSec()).toBeCloseTo(2.2, 5);

    engine.shuttleForward();
    expect(engine.getTransport().playing).toBe(true);
    expect(engine.getTransport().playbackRate).toBe(1);

    engine.shuttleForward();
    expect(engine.getTransport().playbackRate).toBe(2);

    engine.shuttlePause();
    expect(engine.getTransport().playing).toBe(false);
    expect(engine.getTransport().playbackRate).toBe(1);

    engine.shuttleReverse();
    expect(engine.getTransport().playing).toBe(true);
    expect(engine.getTransport().playbackRate).toBe(-1);

    engine.jumpToEnd();
    expect(engine.getTimeSec()).toBe(10);

    engine.jumpToStart();
    expect(engine.getTimeSec()).toBe(0);

    unsub();
    engine.destroy();
  });

  it('buildFfmpegRenderPlan generates path-only filtergraph with codecs and faststart', () => {
    const doc = createDefaultDocument({ empty: false });
    doc.assets.push({
      id: 'v_asset',
      name: 'clip.mp4',
      kind: 'video',
      sourcePath: '/videos/clip.mp4',
      durationSec: 12,
      width: 1920,
      height: 1080,
      fps: 30,
      hasVideo: true,
      hasAudio: true,
    });
    doc.clips.push({
      id: 'v_clip',
      trackId: 'track_v1',
      assetId: 'v_asset',
      kind: 'video',
      name: 'Clip',
      startSec: 2,
      durationSec: 4,
      sourceInSec: 1,
      speed: 1,
      volume: 1,
      muted: false,
      disabled: false,
      color: '#2563eb',
      transform: { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 },
    });

    const plan = buildFfmpegRenderPlan(doc, '/tmp/out.mp4');
    expect(plan.outputPath).toBe('/tmp/out.mp4');
    expect(plan.durationSec).toBe(8);
    expect(plan.ffmpegArgs).toContain('/videos/clip.mp4');
    expect(plan.ffmpegArgs).toContain('-filter_complex');
    expect(plan.ffmpegArgs).toContain('libx264');
    expect(plan.ffmpegArgs).toContain('+faststart');

    const fcIndex = plan.ffmpegArgs.indexOf('-filter_complex');
    const fc = plan.ffmpegArgs[fcIndex + 1];
    expect(fc).toContain('drawtext=');
    expect(fc).toContain('amix=');
    expect(fc).toContain('[vout]');
    expect(fc).toContain('[aout]');
  });

  it('computeLogWaveformPeaks uses dB scaling and stays safe on empty samples', () => {
    const empty = computeLogWaveformPeaks(new Float32Array(0), 8);
    expect(empty).toHaveLength(8);
    expect(empty.every((v) => v >= 0.04 && v <= 1)).toBe(true);
    expect(Math.max(...empty)).toBeCloseTo(0.04, 5);

    const silent = computeLogWaveformPeaks(new Float32Array(1024), 16);
    expect(silent).toHaveLength(16);
    expect(silent.every((v) => v === 0.04)).toBe(true);

    // -40 dB (0.01) -> (48 - 40) / 48 ~ 0.167, distinctly visible
    const quiet = computeLogWaveformPeaks(new Float32Array(1024).fill(0.01), 8);
    expect(quiet.every((v) => v > 0.1 && v < 0.4)).toBe(true);

    // 0 dB (1.0) -> 1.0
    const loud = computeLogWaveformPeaks(new Float32Array(1024).fill(1), 8);
    expect(loud.every((v) => v === 1)).toBe(true);

    const mixed = new Float32Array(200);
    for (let i = 0; i < 100; i += 1) mixed[i] = 0.005;
    mixed[150] = 0.9;
    const peaks = computeLogWaveformPeaks(mixed, 2);
    expect(peaks[0]).toBeLessThan(0.2);
    expect(peaks[1]).toBeGreaterThan(0.9);

    const sampled = sampleWaveformPeaks([0.1, 0.5, 0.2, 1, 0.3, 0.4], 3);
    expect(sampled).toEqual([0.5, 1, 0.4]);
  });

  it('hitTestClipBox transforms canvas points into clipped local rotated/scaled box', () => {
    const base: LayerHitBox = {
      clipId: 'c1',
      centerX: 400,
      centerY: 300,
      boxW: 200,
      boxH: 100,
      scale: 1,
      rotationDeg: 0,
    };
    expect(hitTestClipBox(400, 300, base)).toBe(true);
    expect(hitTestClipBox(499, 349, base)).toBe(true);
    expect(hitTestClipBox(501, 300, base)).toBe(false);
    expect(hitTestClipBox(400, 351, base)).toBe(false);

    // Scaled by 2 -> box becomes 400x200 in canvas pixels
    const scaled: LayerHitBox = { ...base, scale: 2 };
    expect(hitTestClipBox(400 + 190, 300, scaled)).toBe(true);
    expect(hitTestClipBox(400 + 210, 300, scaled)).toBe(false);

    // Rotated 90deg: local X maps to canvas Y
    const rotated: LayerHitBox = { ...base, rotationDeg: 90 };
    expect(hitTestClipBox(400, 300 + 90, rotated)).toBe(true);
    expect(hitTestClipBox(400 + 90, 300, rotated)).toBe(false);
  });

  it('getLayerCornerPoints and hitTestResizeHandle detect rotated and scaled corner grabs', () => {
    const base: LayerHitBox = {
      clipId: 'c1',
      centerX: 400,
      centerY: 300,
      boxW: 200,
      boxH: 100,
      scale: 1,
      rotationDeg: 0,
    };
    const corners = getLayerCornerPoints(base);
    expect(corners.nw).toEqual({ x: 300, y: 250 });
    expect(corners.se).toEqual({ x: 500, y: 350 });
    expect(hitTestResizeHandle(304, 253, base, 14)).toBe('nw');
    expect(hitTestResizeHandle(498, 348, base, 14)).toBe('se');
    expect(hitTestResizeHandle(400, 300, base, 14)).toBeNull();

    const scaled: LayerHitBox = { ...base, scale: 1.5 };
    const sc = getLayerCornerPoints(scaled);
    expect(sc.ne.x).toBeCloseTo(550, 5);
    expect(sc.ne.y).toBeCloseTo(225, 5);
    expect(hitTestResizeHandle(552, 224, scaled, 14)).toBe('ne');

    const rotated: LayerHitBox = { ...base, rotationDeg: 90 };
    const rc = getLayerCornerPoints(rotated);
    expect(rc.ne.x).toBeCloseTo(450, 5);
    expect(rc.ne.y).toBeCloseTo(400, 5);
    expect(hitTestResizeHandle(450, 398, rotated, 14)).toBe('ne');
  });

  it('estimatePlaybackAudioLevel respects mute, solo, volume, fades and active range', () => {
    const buildDoc = (): TimlineDocument => {
      const doc = createDefaultDocument({ empty: true });
      doc.assets.push({
        id: 'a1',
        name: 'voice.wav',
        kind: 'audio',
        sourcePath: '/audio/voice.wav',
        durationSec: 5,
        hasVideo: false,
        hasAudio: true,
      });
      doc.clips.push({
        id: 'ac1',
        trackId: 'track_a1',
        assetId: 'a1',
        kind: 'audio',
        name: 'Voice',
        startSec: 2,
        durationSec: 4,
        sourceInSec: 0,
        speed: 1,
        volume: 1,
        muted: false,
        disabled: false,
        color: '#10b981',
        transform: { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 },
      });
      return doc;
    };
    const peaks = [0.2, 0.4, 0.6, 0.8, 1];
    const lookup = () => peaks;

    const doc = buildDoc();
    // At t=3s local time = 1s -> peaks[1] = 0.4
    const base = estimatePlaybackAudioLevel(doc, 3, lookup);
    expect(base.hasSignal).toBe(true);
    expect(base.peak).toBeCloseTo(0.4, 5);
    expect(base.level).toBeCloseTo(0.4, 5);
    expect(base.clipping).toBe(false);

    // Outside active range
    expect(estimatePlaybackAudioLevel(doc, 6.5, lookup).peak).toBe(0);
    expect(estimatePlaybackAudioLevel(doc, 1.5, lookup).peak).toBe(0);

    // Volume scales the level
    doc.clips[0].volume = 0.5;
    expect(estimatePlaybackAudioLevel(doc, 3, lookup).peak).toBeCloseTo(0.2, 5);
    doc.clips[0].volume = 1;

    // Clip mute
    doc.clips[0].muted = true;
    expect(estimatePlaybackAudioLevel(doc, 3, lookup).peak).toBe(0);
    doc.clips[0].muted = false;

    // Track mute
    doc.tracks[2].muted = true;
    expect(estimatePlaybackAudioLevel(doc, 3, lookup).peak).toBe(0);
    doc.tracks[2].muted = false;

    // Solo on another track mutes A1
    doc.tracks[1].solo = true;
    expect(estimatePlaybackAudioLevel(doc, 3, lookup).peak).toBe(0);
    doc.tracks[1].solo = false;

    // Fade-in reduces early level
    doc.clips[0].fade = { inSec: 1, outSec: 0 };
    expect(estimatePlaybackAudioLevel(doc, 2.5, lookup).peak).toBeCloseTo(0.1, 5);
    expect(estimatePlaybackAudioLevel(doc, 3, lookup).peak).toBeCloseTo(0.4, 5);

    // Source in + speed affect local time lookup: 1 + (3-2)*2 = 3s -> peaks[3] = 0.8
    doc.clips[0].fade = undefined;
    doc.clips[0].sourceInSec = 1;
    doc.clips[0].speed = 2;
    expect(estimatePlaybackAudioLevel(doc, 3, lookup).peak).toBeCloseTo(0.8, 5);

    // Missing decoded peaks -> honest empty level
    const noPeaks = estimatePlaybackAudioLevel(doc, 3, () => null);
    expect(noPeaks.peak).toBe(0);
    expect(noPeaks.hasSignal).toBe(false);

    // Clipping flag when gain pushes peak above 1
    const loudDoc = buildDoc();
    loudDoc.clips[0].volume = 2;
    loudDoc.tracks[2].volume = 2;
    const clipped = estimatePlaybackAudioLevel(loudDoc, 3, () => [1]);
    expect(clipped.clipping).toBe(true);
    expect(clipped.level).toBe(1);
  });
});
