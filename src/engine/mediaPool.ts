import { computeEnvelopeAlpha } from '../core/effects';
import { useDocumentStore } from '../core/store';
import type { MediaAsset, TimlineDocument } from '../core/types';
import { isTauri, resolveMediaUrl } from '../platform/io';
import { getActiveAudioClips, getActiveVisualClips } from './timelineMath';

export interface MediaPoolEntry {
  assetId: string;
  kind: 'video' | 'audio' | 'image';
  element: HTMLVideoElement | HTMLAudioElement | HTMLImageElement;
  ready: boolean;
  error: string | null;
}

const DIRECT_URL_RE = /^(blob:|data:|https?:\/\/|asset:\/\/)/i;

function canUseDom(): boolean {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
}

export class MediaPool {
  private entries = new Map<string, MediaPoolEntry>();
  private sourceByAsset = new Map<string, string>();
  private resolvedUrls = new Map<string, string>();

  private resolveSrc(sourcePath: string, onResolved: (url: string) => void): void {
    const trimmed = sourcePath.trim();
    if (!trimmed) return;
    const cached = this.resolvedUrls.get(trimmed);
    if (cached) {
      onResolved(cached);
      return;
    }
    if (DIRECT_URL_RE.test(trimmed)) {
      this.resolvedUrls.set(trimmed, trimmed);
      onResolved(trimmed);
      return;
    }
    if (isTauri()) {
      void resolveMediaUrl(trimmed)
        .then((url) => {
          if (!url) return;
          this.resolvedUrls.set(trimmed, url);
          onResolved(url);
        })
        .catch(() => {});
      return;
    }
    this.resolvedUrls.set(trimmed, trimmed);
    onResolved(trimmed);
  }

  ensureAsset(asset: MediaAsset): MediaPoolEntry | null {
    if (!canUseDom()) return null;

    const existing = this.entries.get(asset.id);
    if (existing && this.sourceByAsset.get(asset.id) === asset.sourcePath) {
      return existing;
    }
    if (existing) {
      this.disposeAsset(asset.id);
    }

    let element: HTMLVideoElement | HTMLAudioElement | HTMLImageElement;
    if (asset.kind === 'video') {
      const video = document.createElement('video');
      video.preload = 'auto';
      video.playsInline = true;
      element = video;
    } else if (asset.kind === 'audio') {
      const audio = document.createElement('audio');
      audio.preload = 'auto';
      element = audio;
    } else {
      const img = document.createElement('img');
      img.decoding = 'async';
      element = img;
    }

    const entry: MediaPoolEntry = {
      assetId: asset.id,
      kind: asset.kind,
      element,
      ready: false,
      error: null,
    };

    if (asset.kind === 'image') {
      const img = element as HTMLImageElement;
      img.onload = () => {
        entry.ready = true;
        entry.error = null;
      };
      img.onerror = () => {
        entry.ready = false;
        entry.error = 'Не удалось загрузить изображение';
      };
    } else {
      const media = element as HTMLMediaElement;
      const markReady = () => {
        entry.ready = true;
        entry.error = null;
      };
      media.addEventListener('loadeddata', markReady);
      media.addEventListener('canplay', markReady);
      media.addEventListener('error', () => {
        const code = media.error?.code;
        const reason =
          code === 2
            ? 'Ошибка чтения файла'
            : code === 3
              ? 'Ошибка декодирования'
              : code === 4
                ? 'Формат не поддерживается'
                : 'Не удалось открыть медиафайл';
        entry.ready = false;
        entry.error = reason;
        console.error('[MediaPool]', asset.name, { code, message: media.error?.message, src: media.src });
      });
    }

    this.entries.set(asset.id, entry);
    this.sourceByAsset.set(asset.id, asset.sourcePath);

    this.resolveSrc(asset.sourcePath, (url) => {
      if (this.entries.get(asset.id) !== entry) return;
      const needsCors = /^https?:\/\//i.test(url);
      if (asset.kind === 'image') {
        const img = entry.element as HTMLImageElement;
        if (needsCors) img.crossOrigin = 'anonymous';
        else img.removeAttribute('crossorigin');
        img.src = url;
      } else {
        const media = entry.element as HTMLMediaElement;
        if (needsCors) media.crossOrigin = 'anonymous';
        else media.removeAttribute('crossorigin');
        if (media.src !== url) {
          media.src = url;
          media.load();
        }
      }
    });

    return entry;
  }

  getEntry(assetId: string): MediaPoolEntry | undefined {
    return this.entries.get(assetId);
  }

  syncPlayback(
    doc: TimlineDocument,
    timeSec: number,
    playing: boolean,
    playbackRate: number
  ): void {
    if (!canUseDom()) return;

    const visualLayers = getActiveVisualClips(doc, timeSec);
    const audioLayers = getActiveAudioClips(doc, timeSec);

    const activeAssetState = new Map<
      string,
      {
        asset: MediaAsset;
        localTimeSec: number;
        speed: number;
        audible: boolean;
        volume: number;
      }
    >();

    for (const layer of visualLayers) {
      if (!layer.asset) continue;
      const env = computeEnvelopeAlpha(
        Math.max(0, timeSec - layer.clip.startSec),
        layer.clip.durationSec,
        layer.clip.fade,
        layer.clip.transitionIn
      );
      activeAssetState.set(layer.asset.id, {
        asset: layer.asset,
        localTimeSec: layer.localTimeSec,
        speed: layer.clip.speed,
        audible: layer.isAudible,
        volume: layer.effectiveVolume * env,
      });
    }

    for (const layer of audioLayers) {
      if (!layer.asset) continue;
      const env = computeEnvelopeAlpha(
        Math.max(0, timeSec - layer.clip.startSec),
        layer.clip.durationSec,
        layer.clip.fade,
        layer.clip.transitionIn
      );
      const effVol = layer.effectiveVolume * env;
      const prev = activeAssetState.get(layer.asset.id);
      if (prev) {
        prev.audible = prev.audible || layer.isAudible;
        prev.volume = Math.max(prev.volume, effVol);
      } else {
        activeAssetState.set(layer.asset.id, {
          asset: layer.asset,
          localTimeSec: layer.localTimeSec,
          speed: layer.clip.speed,
          audible: layer.isAudible,
          volume: effVol,
        });
      }
    }

    // Ставим на паузу все неактивные медиаэлементы
    for (const [assetId, entry] of this.entries.entries()) {
      if (entry.kind === 'image') continue;
      if (!activeAssetState.has(assetId)) {
        const media = entry.element as HTMLMediaElement;
        if (!media.paused) {
          media.pause();
        }
      }
    }

    const driftThreshold = playing ? 0.25 : 0.04;
    const forwardPlaying = playing && playbackRate > 0;

    for (const info of activeAssetState.values()) {
      const entry = this.ensureAsset(info.asset);
      if (!entry || entry.kind === 'image') continue;
      const media = entry.element as HTMLMediaElement;
      const targetTime = Math.max(
        0,
        Math.min(
          Number.isFinite(media.duration) && media.duration > 0 ? media.duration : info.asset.durationSec,
          info.localTimeSec
        )
      );

      media.muted = !info.audible || !forwardPlaying;
      media.volume = Math.max(0, Math.min(1, info.volume));
      const targetRate = Math.max(0.25, Math.min(4, Math.abs(playbackRate * info.speed) || 1));
      if (Math.abs(media.playbackRate - targetRate) > 0.01) {
        try {
          media.playbackRate = targetRate;
        } catch {
          // Some WebViews limit playbackRate range
        }
      }

      if (media.readyState >= 1 && Math.abs(media.currentTime - targetTime) > driftThreshold) {
        try {
          media.currentTime = targetTime;
        } catch {
          // Ignore seek while loading
        }
      }

      if (forwardPlaying) {
        if (media.paused && media.readyState >= 2) {
          void media.play().catch(() => {});
        }
      } else if (!media.paused) {
        media.pause();
      }
    }
  }

  pauseAll(): void {
    for (const entry of this.entries.values()) {
      if (entry.kind === 'image') continue;
      const media = entry.element as HTMLMediaElement;
      if (!media.paused) {
        media.pause();
      }
    }
  }

  disposeAsset(assetId: string): void {
    const entry = this.entries.get(assetId);
    if (!entry) return;
    if (entry.kind !== 'image') {
      const media = entry.element as HTMLMediaElement;
      media.pause();
      media.removeAttribute('src');
      media.load();
    } else {
      (entry.element as HTMLImageElement).removeAttribute('src');
    }
    this.entries.delete(assetId);
    this.sourceByAsset.delete(assetId);
  }

  disposeAll(): void {
    for (const id of Array.from(this.entries.keys())) {
      this.disposeAsset(id);
    }
  }
}

export const mediaPool = new MediaPool();

let lastPoolSessionId = useDocumentStore.getState().documentSessionId;
useDocumentStore.subscribe((state) => {
  if (state.documentSessionId !== lastPoolSessionId) {
    lastPoolSessionId = state.documentSessionId;
    mediaPool.disposeAll();
  }
});
