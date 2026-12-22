import { addAsset } from '../core/commands';
import { useDocumentStore } from '../core/store';
import type { MediaAsset, MediaAssetKind } from '../core/types';
import { isTauri } from '../platform/io';
import { probeMediaFile } from './ffmpegBridge';
import { requestAssetPreview } from './mediaThumbnails';

export const DRAG_ASSET_MIME = 'application/x-timline-asset';
export const DRAG_EFFECT_PRESET_MIME = 'application/x-timline-effect-preset';
export const DRAG_GENERATOR_MIME = 'application/x-timline-generator';

export interface ActiveDragPreview {
  label: string;
  durationSec: number;
  kind: 'asset' | 'title' | 'color';
}

let activeDragPreview: ActiveDragPreview | null = null;

export function setActiveDragPreview(preview: ActiveDragPreview | null): void {
  activeDragPreview = preview;
}

export function getActiveDragPreview(): ActiveDragPreview | null {
  return activeDragPreview;
}

const MEDIA_EXT_RE = /\.(mp4|mov|mkv|webm|avi|m4v|mp3|wav|flac|ogg|m4a|aac|opus|png|jpg|jpeg|webp|gif|bmp|svg)$/i;

export function isSupportedMediaFileName(name: string): boolean {
  return MEDIA_EXT_RE.test(name.trim());
}

export function inferKindFromName(name: string): MediaAssetKind {
  const lower = name.toLowerCase();
  if (/\.(mp3|wav|flac|ogg|m4a|aac|opus)$/.test(lower)) return 'audio';
  if (/\.(png|jpg|jpeg|webp|gif|bmp|svg)$/.test(lower)) return 'image';
  return 'video';
}

function fileNameFromPath(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function probeBrowserMedia(
  url: string,
  kind: MediaAssetKind
): Promise<{ durationSec: number; width?: number; height?: number }> {
  if (typeof document === 'undefined') {
    return Promise.resolve({ durationSec: 5 });
  }
  if (kind === 'image') {
    return new Promise((resolve) => {
      const img = document.createElement('img');
      img.onload = () =>
        resolve({
          durationSec: 5,
          width: img.naturalWidth || undefined,
          height: img.naturalHeight || undefined,
        });
      img.onerror = () => resolve({ durationSec: 5 });
      img.src = url;
    });
  }
  return new Promise((resolve) => {
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata';
    const done = () => {
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 5;
      const width =
        kind === 'video' ? (el as HTMLVideoElement).videoWidth || undefined : undefined;
      const height =
        kind === 'video' ? (el as HTMLVideoElement).videoHeight || undefined : undefined;
      el.removeAttribute('src');
      resolve({ durationSec: dur, width, height });
    };
    el.onloadedmetadata = done;
    el.onerror = () => resolve({ durationSec: 5 });
    el.src = url;
  });
}

export async function importMediaItems(
  items: ReadonlyArray<{ name: string; sourcePath: string; fileSizeBytes?: number }>
): Promise<MediaAsset[]> {
  const imported: MediaAsset[] = [];
  for (const item of items) {
    const existing = useDocumentStore
      .getState()
      .doc.assets.find((a) => a.sourcePath === item.sourcePath);
    if (existing) {
      requestAssetPreview(existing);
      imported.push(existing);
      continue;
    }

    if (isTauri() && !item.sourcePath.startsWith('blob:')) {
      try {
        const probed = await probeMediaFile(item.sourcePath);
        const asset = addAsset({
          name: probed.name || item.name,
          kind: probed.kind,
          sourcePath: probed.path || item.sourcePath,
          durationSec: probed.durationSec > 0 ? probed.durationSec : 5,
          width: probed.width ?? undefined,
          height: probed.height ?? undefined,
          fps: probed.fps ?? undefined,
          hasVideo: probed.hasVideo,
          hasAudio: probed.hasAudio,
          videoCodec: probed.videoCodec ?? undefined,
          audioCodec: probed.audioCodec ?? undefined,
          sampleRate: probed.sampleRate ?? undefined,
          channels: probed.channels ?? undefined,
          fileSizeBytes: probed.fileSizeBytes ?? item.fileSizeBytes,
        });
        requestAssetPreview(asset);
        imported.push(asset);
        continue;
      } catch {
        // Fallback to browser metadata probing
      }
    }

    const kind = inferKindFromName(item.name);
    const meta = await probeBrowserMedia(item.sourcePath, kind);
    const asset = addAsset({
      name: item.name,
      kind,
      sourcePath: item.sourcePath,
      durationSec: meta.durationSec,
      width: meta.width,
      height: meta.height,
      hasVideo: kind !== 'audio',
      hasAudio: kind !== 'image',
      fileSizeBytes: item.fileSizeBytes,
    });
    requestAssetPreview(asset);
    imported.push(asset);
  }
  return imported;
}

export async function importMediaPaths(paths: readonly string[]): Promise<MediaAsset[]> {
  const mediaPaths = paths.filter((p) => isSupportedMediaFileName(p));
  if (mediaPaths.length === 0) return [];
  return importMediaItems(
    mediaPaths.map((sourcePath) => ({
      name: fileNameFromPath(sourcePath),
      sourcePath,
    }))
  );
}

export async function importBrowserFiles(files: readonly File[]): Promise<MediaAsset[]> {
  const mediaFiles = files.filter((f) => isSupportedMediaFileName(f.name));
  if (mediaFiles.length === 0) return [];
  return importMediaItems(
    mediaFiles.map((file) => ({
      name: file.name,
      sourcePath: URL.createObjectURL(file),
      fileSizeBytes: file.size,
    }))
  );
}
