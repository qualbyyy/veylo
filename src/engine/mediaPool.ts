import { computeEnvelopeAlpha } from '../core/effects';
import { useDocumentStore } from '../core/store';
import type { MediaAsset, TimlineDocument } from '../core/types';
import type { PreviewQuality } from '../core/settings';
import { isTauri, resolveMediaUrl } from '../platform/io';
import { getActiveAudioClips, getActiveVisualClips, getUpcomingCrossfade, type ActiveClipLayer } from './timelineMath';
import { attachVideoFrameSource } from './videoFrameSource';

export interface MediaPoolEntry {
  assetId: string;
  kind: 'video' | 'audio' | 'image';
  element: HTMLVideoElement | HTMLAudioElement | HTMLImageElement;
  ready: boolean;
  error: string | null;
  preparingProxy?: boolean;
}

const DIRECT_URL_RE = /^(blob:|data:|https?:\/\/|asset:\/\/)/i;
const CROSSFADE_PREROLL_SEC = 2;

function canUseDom(): boolean {
  return typeof document !== 'undefined' && typeof window !== 'undefined';
}

export class MediaPool {
  private previewQuality: PreviewQuality = 'half';
  private entries = new Map<string, MediaPoolEntry>();
  private sourceByAsset = new Map<string, string>();
  private resolvedUrls = new Map<string, string>();
  private frameListeners = new Set<(entry: MediaPoolEntry) => void>();

  setPreviewQuality(quality: PreviewQuality): void {
    if (this.previewQuality === quality) return;
    this.previewQuality = quality;
    for (const [id, entry] of this.entries) {
      if (entry.kind === 'video') this.disposeAsset(id);
    }
  }

  subscribeFrameChanges(listener: (entry: MediaPoolEntry) => void): () => void {
    this.frameListeners.add(listener);
    return () => { this.frameListeners.delete(listener); };
  }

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

  ensureAsset(asset: MediaAsset, mediaKey = asset.id): MediaPoolEntry | null {
    if (!canUseDom()) return null;

    const existing = this.entries.get(mediaKey);
    if (existing && this.sourceByAsset.get(mediaKey) === asset.sourcePath) {
      return existing;
    }
    if (existing) {
      this.disposeAsset(mediaKey);
    }

    let element: HTMLVideoElement | HTMLAudioElement | HTMLImageElement;
    if (asset.kind === 'video') {
      const video = document.createElement('video');
      video.preload = 'auto';
      video.playsInline = true;
      attachVideoFrameSource(video);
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
    const notifyFrameChange = () => {
      if (this.entries.get(mediaKey) !== entry) return;
      for (const listener of this.frameListeners) listener(entry);
    };

    if (asset.kind === 'image') {
      const img = element as HTMLImageElement;
      img.onload = () => {
        entry.ready = true;
        entry.error = null;
        notifyFrameChange();
      };
      img.onerror = () => {
        entry.ready = false;
        entry.error = 'Не удалось загрузить изображение';
        notifyFrameChange();
      };
    } else {
      const media = element as HTMLMediaElement;
      const markReady = () => {
        entry.ready = true;
        entry.error = null;
        notifyFrameChange();
      };
      media.addEventListener('loadedmetadata', notifyFrameChange);
      media.addEventListener('loadeddata', markReady);
      media.addEventListener('canplay', markReady);
      media.addEventListener('seeked', notifyFrameChange);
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
        notifyFrameChange();
        console.error('[MediaPool]', asset.name, { code, message: media.error?.message, src: media.src });
      });
    }

    this.entries.set(mediaKey, entry);
    this.sourceByAsset.set(mediaKey, asset.sourcePath);

    const loadSource = (sourcePath: string) => this.resolveSrc(sourcePath, (url) => {
      if (this.entries.get(mediaKey) !== entry) return;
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

    if (asset.kind === 'video' && isTauri() && this.previewQuality !== 'full' && !DIRECT_URL_RE.test(asset.sourcePath)) {
      entry.preparingProxy = true;
      const quality = this.previewQuality;
      void import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke<string>('prepare_preview_proxy', { path: asset.sourcePath, quality }))
        .catch((error) => {
          console.warn('[MediaPool] Не удалось подготовить копию для предпросмотра:', error);
          return asset.sourcePath;
        })
        .then((path) => {
          if (this.entries.get(mediaKey) !== entry) return;
          entry.preparingProxy = false;
          notifyFrameChange();
          loadSource(path);
        });
    } else {
      loadSource(asset.sourcePath);
    }

    return entry;
  }

  getEntry(assetId: string): MediaPoolEntry | undefined {
    return this.entries.get(assetId);
  }

  syncPlayback(
    doc: TimlineDocument,
    timeSec: number,
    playing: boolean,
    playbackRate: number,
    visualLayers: readonly ActiveClipLayer[] = getActiveVisualClips(doc, timeSec)
  ): void {
    if (!canUseDom()) return;

    const audioLayers = getActiveAudioClips(doc, timeSec);
    const forwardPlaying = playing && playbackRate > 0;
    const visualKeys = new Map<string, string>();

    const activeAssetState = new Map<
      string,
      {
        asset: MediaAsset;
        localTimeSec: number;
        speed: number;
        audible: boolean;
        volume: number;
        holdFrame?: boolean;
        seekTolerance?: number;
      }
    >();

    for (const layer of visualLayers) {
      if (!layer.asset) continue;
      const key = layer.mediaKey ?? layer.asset.id;
      if (layer.mediaKey) visualKeys.set(layer.clip.id, key);
      const env = computeEnvelopeAlpha(
        Math.max(0, timeSec - layer.clip.startSec),
        layer.clip.durationSec,
        layer.clip.fade,
        layer.clip.transitionIn
      );
      activeAssetState.set(key, {
        asset: layer.asset,
        localTimeSec: layer.localTimeSec,
        speed: layer.clip.speed,
        audible: layer.isAudible,
        volume: layer.effectiveVolume * env,
        holdFrame: layer.holdFrame,
        seekTolerance: layer.holdFrame ? 0.5 / (layer.asset.fps || doc.sequence.fps) : undefined,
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
      const key = visualKeys.get(layer.clip.id) ?? layer.asset.id;
      const prev = activeAssetState.get(key);
      if (prev) {
        prev.audible = prev.audible || layer.isAudible;
        prev.volume = Math.max(prev.volume, effVol);
      } else {
        activeAssetState.set(key, {
          asset: layer.asset,
          localTimeSec: layer.localTimeSec,
          speed: layer.clip.speed,
          audible: layer.isAudible,
          volume: effVol,
        });
      }
    }

    if (playbackRate > 0) {
      const upcoming = getUpcomingCrossfade(doc, timeSec, CROSSFADE_PREROLL_SEC * playbackRate);
      const asset = upcoming && doc.assets.find(({ id }) => id === upcoming.clip.assetId);
      if (upcoming && asset) {
        const key = upcoming.mediaKey ?? asset.id;
        if (!activeAssetState.has(key)) {
          activeAssetState.set(key, {
            asset, localTimeSec: upcoming.clip.sourceInSec, speed: upcoming.clip.speed,
            audible: false, volume: 0, holdFrame: true,
          });
        }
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

    for (const [mediaKey, info] of activeAssetState) {
      const entry = this.ensureAsset(info.asset, mediaKey);
      if (!entry || entry.kind === 'image') continue;
      const media = entry.element as HTMLMediaElement;
      const advanceMedia = forwardPlaying && !info.holdFrame;
      const driftThreshold = info.seekTolerance ?? (playing && !info.holdFrame ? 0.25 : 0.001);
      const targetTime = Math.max(
        0,
        Math.min(
          Number.isFinite(media.duration) && media.duration > 0 ? media.duration : info.asset.durationSec,
          info.localTimeSec
        )
      );

      const muted = !info.audible || !advanceMedia;
      if (media.muted !== muted) media.muted = muted;
      const volume = Math.max(0, Math.min(1, info.volume));
      if (media.volume !== volume) media.volume = volume;
      const targetRate = Math.max(0.25, Math.min(4, Math.abs(playbackRate * info.speed) || 1));
      if (Math.abs(media.playbackRate - targetRate) > 0.01) {
        try {
          media.playbackRate = targetRate;
        } catch {
          // Some WebViews limit playbackRate range
        }
      }

      // Дожидаемся декодирования, затем seeked подтянет последнюю позицию курсора.
      if (media.readyState >= 1 && !media.seeking && Math.abs(media.currentTime - targetTime) > driftThreshold) {
        try {
          media.currentTime = targetTime;
        } catch {
          // Ignore seek while loading
        }
      }

      if (advanceMedia) {
        if (media.paused && media.readyState >= 2 && !media.seeking) {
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
      media.remove();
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
