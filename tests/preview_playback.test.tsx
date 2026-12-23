import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { loadDocument } from '../src/core/commands';
import { createDefaultDocument, createDefaultTransform } from '../src/core/types';
import { mediaPool } from '../src/engine/mediaPool';
import { PlaybackEngine, playbackEngine } from '../src/engine/playbackEngine';
import { getActiveVisualClips, getUpcomingCrossfade } from '../src/engine/timelineMath';
import { ViewportSlot } from '../src/ui/slots/ViewportSlot';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('layers an adjacent crossfade after a split with independent source positions', () => {
  const doc = createDefaultDocument();
  const trackId = doc.tracks.find((track) => track.kind === 'video')!.id;
  doc.assets.push({
    id: 'source', name: 'Source', kind: 'video', sourcePath: '/source.mp4',
    durationSec: 4, hasVideo: true, hasAudio: false,
  });
  const clip = {
    id: 'left', trackId, assetId: 'source', name: 'Source', kind: 'video' as const,
    startSec: 0, durationSec: 2, sourceInSec: 2, speed: 1, volume: 1,
    muted: false, disabled: false, color: '#000000', transform: createDefaultTransform(),
  };
  // Store order does not decide which side of a cut is drawn on top.
  doc.clips.push({
    ...clip, id: 'right', startSec: 2, sourceInSec: 0,
    transitionIn: { type: 'crossfade', durationSec: 0.5 },
  }, clip);
  const [outgoing, incoming] = getActiveVisualClips(doc, 2.25);
  expect(outgoing.clip.id).toBe('left');
  expect(outgoing).toMatchObject({ holdFrame: true, isAudible: false });
  expect(outgoing.localTimeSec).toBeLessThan(4);
  expect(outgoing.mediaKey).toBeUndefined();
  expect(incoming.clip.id).toBe('right');
  expect(incoming.localTimeSec).toBe(0.25);
  expect(incoming.mediaKey).toBeDefined();
  expect(getUpcomingCrossfade(doc, 1.5, 1)?.mediaKey).toBe(incoming.mediaKey);
  expect(getActiveVisualClips(doc, 2.8)[0].mediaKey).toBe(incoming.mediaKey);
  expect(getActiveVisualClips(doc, 2.5).map(({ clip }) => clip.id)).toEqual(['right']);
});

it('holds the playhead while video is buffering and resumes without jumping', () => {
  vi.useFakeTimers();
  const engine = new PlaybackEngine();
  try {
    engine.syncDocumentMetrics(10, 30);
    engine.play();
    engine.setBuffering(true);
    vi.advanceTimersByTime(1000);
    expect(engine.getTimeSec()).toBe(0);
    expect(engine.getTransport().playing).toBe(true);
    engine.setBuffering(false);
    vi.advanceTimersByTime(100);
    expect(engine.getTimeSec()).toBeGreaterThan(0);
    expect(engine.getTimeSec()).toBeLessThan(0.2);
  } finally {
    engine.destroy();
    vi.useRealTimers();
  }
});

it('repaints paused media on browser events, keeping the last frame while a nearby seek is pending', () => {
  vi.useFakeTimers();
  const fillRect = vi.fn();
  const drawImage = vi.fn();
  const canvasContext = {
    fillRect, drawImage,
    save() {}, restore() {}, setTransform() {}, translate() {},
    beginPath() {}, moveTo() {}, arcTo() {}, closePath() {},
    fill() {}, arc() {}, stroke() {}, fillText() {},
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(canvasContext as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  try {
    const doc = createDefaultDocument();
    doc.assets.push({
      id: 'video', name: 'Video', kind: 'video', sourcePath: '/video.mp4',
      durationSec: 2, hasVideo: true, hasAudio: false,
    });
    doc.clips.push({
      id: 'clip', trackId: doc.tracks.find((track) => track.kind === 'video')!.id,
      kind: 'video', assetId: 'video', name: 'Video',
      startSec: 0, sourceInSec: 0, durationSec: 2, speed: 1, volume: 1,
      muted: false, disabled: false, color: '#111111', transform: createDefaultTransform(),
    });
    loadDocument(doc);
    act(() => root.render(<ViewportSlot />));
    const nextFrame = () => act(() => { vi.advanceTimersToNextFrame(); });
    nextFrame();
    expect(drawImage).not.toHaveBeenCalled();

    const video = mediaPool.getEntry('video')!.element as HTMLVideoElement;
    expect(video.isConnected).toBe(true);
    let seeking = false;
    let currentTime = 0;
    const seekTo = vi.fn((time: number) => {
      currentTime = time;
      seeking = true;
    });
    Object.defineProperties(video, {
      readyState: { value: 2 },
      videoWidth: { value: 320 },
      videoHeight: { value: 180 },
      seeking: { get: () => seeking },
      currentTime: { get: () => currentTime, set: seekTo },
    });
    video.dispatchEvent(new Event('loadeddata'));
    video.dispatchEvent(new Event('canplay'));
    nextFrame();
    expect(drawImage).toHaveBeenCalledTimes(1);
    const paintsBeforeSeek = fillRect.mock.calls.length;

    playbackEngine.stepFrames(1);
    nextFrame();
    expect(seekTo).toHaveBeenCalledWith(1 / 30);
    expect(fillRect).toHaveBeenCalledTimes(paintsBeforeSeek);

    playbackEngine.seek(0.12);
    nextFrame();
    expect(seekTo).toHaveBeenCalledTimes(1);
    seeking = false;
    video.dispatchEvent(new Event('seeked'));
    nextFrame();
    expect(seekTo).toHaveBeenLastCalledWith(0.12);
    expect(fillRect).toHaveBeenCalledTimes(paintsBeforeSeek);

    seeking = false;
    video.dispatchEvent(new Event('seeked'));
    nextFrame();
    expect(drawImage).toHaveBeenCalledTimes(2);
    expect(playbackEngine.playing).toBe(false);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(drawImage).toHaveBeenCalledTimes(2);

    const play = vi.spyOn(video, 'play').mockResolvedValue(undefined);
    mediaPool.syncPlayback(doc, 1, true, 1);
    expect(seekTo).toHaveBeenLastCalledWith(1);
    expect(play).not.toHaveBeenCalled();
    seeking = false;
    mediaPool.syncPlayback(doc, 1, true, 1);
    expect(play).toHaveBeenCalledOnce();

    mediaPool.disposeAsset('video');
    expect(video.isConnected).toBe(false);
  } finally {
    act(() => root.unmount());
    mediaPool.disposeAll();
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});
