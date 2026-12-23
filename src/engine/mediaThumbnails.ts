import type { MediaAsset } from '../core/types';
import { resolveMediaUrl } from '../platform/io';
import { attachVideoFrameSource } from './videoFrameSource';

export interface AssetPreviewData {
  key: string;
  /** Data URL миниатюры кадра (160x90 JPEG) для video/image. */
  thumbnailUrl: string | null;
  /** Нормализованные пики (0..1) для отображения волны аудио. */
  waveformPeaks: number[] | null;
  status: 'loading' | 'ready' | 'error';
}

const MAX_CACHE_ENTRIES = 64;
const THUMB_W = 160;
const THUMB_H = 90;
const WAVEFORM_BARS = 64;
const MAX_AUDIO_DECODE_BYTES = 60 * 1024 * 1024;
const AUDIO_DECODE_TIMEOUT_MS = 8000;
const WAVEFORM_FLOOR_DB = -48;
const WAVEFORM_MIN_LEVEL = 0.04;

const cache = new Map<string, AssetPreviewData>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();

let sharedAudioContext: AudioContext | null = null;
let activeAudioDecodes = 0;

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

function makeKey(asset: Pick<MediaAsset, 'id' | 'sourcePath'>): string {
  return `${asset.id}|${asset.sourcePath}`;
}

function setCacheEntry(key: string, data: AssetPreviewData): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, data);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
    else break;
  }
  notify();
}

async function resolvePlayableUrl(sourcePath: string): Promise<string | null> {
  return resolveMediaUrl(sourcePath);
}

/**
 * Вычисляет пики по корзинам из моно-сэмплов и переводит их в перцептивную
 * логарифмическую (dB) шкалу: floor -48 dB -> 0, 0 dB -> 1, с минимумом 0.04.
 * Тихая речь остаётся различимой, громкая музыка не выравнивается в плато.
 */
export function computeLogWaveformPeaks(samples: Float32Array, bars: number): number[] {
  const count = Math.max(1, Math.floor(bars));
  const result = new Array<number>(count);
  const total = samples.length;
  if (total <= 0) {
    result.fill(WAVEFORM_MIN_LEVEL);
    return result;
  }
  for (let b = 0; b < count; b += 1) {
    const start = Math.floor((b * total) / count);
    const end = Math.max(start + 1, Math.floor(((b + 1) * total) / count));
    let peak = 0;
    for (let i = start; i < end && i < total; i += 1) {
      const v = Math.abs(samples[i]);
      if (Number.isFinite(v) && v > peak) peak = v;
    }
    if (peak <= 0) {
      result[b] = WAVEFORM_MIN_LEVEL;
      continue;
    }
    const db = 20 * Math.log10(peak);
    const norm = (db - WAVEFORM_FLOOR_DB) / -WAVEFORM_FLOOR_DB;
    result[b] = Math.min(1, Math.max(WAVEFORM_MIN_LEVEL, norm));
  }
  return result;
}

export function sampleWaveformPeaks(peaks: readonly number[], bars: number): number[] {
  const count = Math.max(1, Math.floor(bars));
  if (peaks.length === 0) return [];
  if (peaks.length <= count) return peaks.slice();
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = Math.floor((i * peaks.length) / count);
    const end = Math.max(start + 1, Math.floor(((i + 1) * peaks.length) / count));
    let max = 0;
    for (let j = start; j < end && j < peaks.length; j += 1) {
      if (peaks[j] > max) max = peaks[j];
    }
    out.push(max);
  }
  return out;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!ctor) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    try {
      sharedAudioContext = new ctor();
    } catch {
      sharedAudioContext = null;
    }
  }
  return sharedAudioContext;
}

async function decodeAudioBuffer(buffer: ArrayBuffer): Promise<AudioBuffer | null> {
  const ctx = getAudioContext();
  if (!ctx) return null;
  activeAudioDecodes += 1;
  try {
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // decodeAudioData работает и в suspended-состоянии
      }
    }
    const copy = buffer.slice(0);
    return await new Promise<AudioBuffer | null>((resolve) => {
      try {
        const maybe = ctx.decodeAudioData(
          copy,
          (decoded) => resolve(decoded),
          () => resolve(null)
        );
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(
            (decoded) => resolve(decoded),
            () => resolve(null)
          );
        }
      } catch {
        resolve(null);
      }
    });
  } finally {
    activeAudioDecodes = Math.max(0, activeAudioDecodes - 1);
    if (activeAudioDecodes === 0 && sharedAudioContext?.state === 'running') {
      void sharedAudioContext.suspend().catch(() => {});
    }
  }
}

export async function decodeAudioWaveform(
  url: string,
  bars = WAVEFORM_BARS
): Promise<number[] | null> {
  if (!url || typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AUDIO_DECODE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const contentLength = response.headers?.get?.('content-length');
    if (contentLength) {
      const size = Number.parseInt(contentLength, 10);
      if (Number.isFinite(size) && size > MAX_AUDIO_DECODE_BYTES) return null;
    }
    const buffer = await response.arrayBuffer();
    if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_AUDIO_DECODE_BYTES) {
      return null;
    }
    const decoded = await decodeAudioBuffer(buffer);
    if (!decoded || decoded.numberOfChannels < 1 || decoded.length < 1) return null;

    const count = Math.max(1, Math.floor(bars));
    const bucketPeak = new Float32Array(count);
    const frames = decoded.length;
    for (let ch = 0; ch < decoded.numberOfChannels; ch += 1) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < frames && i < data.length; i += 1) {
        const v = Math.abs(data[i]);
        if (!Number.isFinite(v)) continue;
        const bucket = Math.min(count - 1, Math.floor((i * count) / frames));
        if (v > bucketPeak[bucket]) bucketPeak[bucket] = v;
      }
    }
    return computeLogWaveformPeaks(bucketPeak, count);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function captureImageThumbnail(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (/^https?:\/\//i.test(url)) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const timeout = window.setTimeout(() => resolve(null), 6000);
    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = THUMB_W;
        canvas.height = THUMB_H;
        const ctx = canvas.getContext('2d');
        if (!ctx || img.naturalWidth === 0 || img.naturalHeight === 0) {
          resolve(null);
          return;
        }
        const scale = Math.max(THUMB_W / img.naturalWidth, THUMB_H / img.naturalHeight);
        const w = img.naturalWidth * scale;
        const h = img.naturalHeight * scale;
        ctx.drawImage(img, (THUMB_W - w) / 2, (THUMB_H - h) / 2, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };
    img.src = url;
  });
}

async function captureVideoThumbnail(url: string, durationSec: number): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    if (/^https?:\/\//i.test(url)) video.crossOrigin = 'anonymous';

    let settled = false;
    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
      resolve(result);
    };

    const timeout = window.setTimeout(() => finish(null), 7000);

    const drawFrame = () => {
      try {
        if (video.videoWidth === 0 || video.videoHeight === 0) {
          finish(null);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = THUMB_W;
        canvas.height = THUMB_H;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        const scale = Math.max(THUMB_W / video.videoWidth, THUMB_H / video.videoHeight);
        const w = video.videoWidth * scale;
        const h = video.videoHeight * scale;
        ctx.drawImage(video, (THUMB_W - w) / 2, (THUMB_H - h) / 2, w, h);
        finish(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        finish(null);
      }
    };

    video.onloadeddata = () => {
      const target = Math.min(0.6, Math.max(0.05, (video.duration || durationSec) * 0.15));
      if (target <= 0.06 || !Number.isFinite(target)) {
        drawFrame();
        return;
      }
      try {
        video.currentTime = target;
      } catch {
        drawFrame();
      }
    };
    video.onseeked = drawFrame;
    video.onerror = () => finish(null);
    attachVideoFrameSource(video);
    video.src = url;
    video.load();
  });
}

export function getAssetPreview(asset: Pick<MediaAsset, 'id' | 'sourcePath'>): AssetPreviewData | null {
  return cache.get(makeKey(asset)) ?? null;
}

export function requestAssetPreview(asset: MediaAsset): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const key = makeKey(asset);
  if (cache.has(key) || inFlight.has(key)) return;
  inFlight.add(key);

  setCacheEntry(key, {
    key,
    thumbnailUrl: null,
    waveformPeaks: null,
    status: 'loading',
  });

  if (asset.kind === 'audio') {
    void resolvePlayableUrl(asset.sourcePath)
      .then(async (url) => {
        if (!url) {
          setCacheEntry(key, {
            key,
            thumbnailUrl: null,
            waveformPeaks: null,
            status: 'error',
          });
          return;
        }
        const peaks = await decodeAudioWaveform(url, WAVEFORM_BARS);
        setCacheEntry(key, {
          key,
          thumbnailUrl: null,
          waveformPeaks: peaks,
          status: peaks ? 'ready' : 'error',
        });
      })
      .catch(() => {
        setCacheEntry(key, {
          key,
          thumbnailUrl: null,
          waveformPeaks: null,
          status: 'error',
        });
      })
      .finally(() => {
        inFlight.delete(key);
      });
    return;
  }

  void resolvePlayableUrl(asset.sourcePath)
    .then(async (url) => {
      if (!url) {
        setCacheEntry(key, {
          key,
          thumbnailUrl: null,
          waveformPeaks: null,
          status: 'error',
        });
        return;
      }
      const [thumbResult, peaksResult] = await Promise.allSettled([
        asset.kind === 'image'
          ? captureImageThumbnail(url)
          : captureVideoThumbnail(url, asset.durationSec),
        asset.kind === 'video' && asset.hasAudio
          ? decodeAudioWaveform(url, WAVEFORM_BARS)
          : Promise.resolve<number[] | null>(null),
      ]);
      const thumb = thumbResult.status === 'fulfilled' ? thumbResult.value : null;
      const peaks = peaksResult.status === 'fulfilled' ? peaksResult.value : null;
      setCacheEntry(key, {
        key,
        thumbnailUrl: thumb,
        waveformPeaks: peaks,
        status: thumb ? 'ready' : 'error',
      });
    })
    .catch(() => {
      setCacheEntry(key, {
        key,
        thumbnailUrl: null,
        waveformPeaks: null,
        status: 'error',
      });
    })
    .finally(() => {
      inFlight.delete(key);
    });
}

export function subscribeAssetPreviews(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
