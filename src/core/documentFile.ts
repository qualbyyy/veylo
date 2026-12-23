import { pickOpenFile, saveFileBytes, type FileFilter } from '../platform/io';
import { APP_CONFIG } from './appConfig';
import { loadDocument } from './commands';
import { normalizeClipMask } from './effects';
import { normalizeClipKeyframes } from './keyframes';
import { recordRecentProject } from './recentProjects';
import { clearDocumentDraft } from './settings';
import { useDocumentStore } from './store';
import {
  createDefaultTracks,
  createDefaultTransform,
  DEFAULT_EXPORT_SETTINGS,
  DEFAULT_SEQUENCE_SETTINGS,
  type ClipKind,
  type ExportAudioCodec,
  type ExportFormat,
  type ExportPreset,
  type ExportSettings,
  type ExportVideoCodec,
  type MediaAsset,
  type MediaAssetKind,
  type SequenceSettings,
  type TimelineClip,
  type TimelineMarker,
  type TimelineTrack,
  type TimlineDocument,
  type TrackKind,
} from './types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function getProjectFileFilters(includeLegacy = false): FileFilter[] {
  return [{ name: APP_CONFIG.fileFilterName, extensions: includeLegacy ? [APP_CONFIG.fileExtension, 'timline'] : [APP_CONFIG.fileExtension] }];
}

export function isProjectFileName(name: string): boolean {
  return /\.(veylo|timline)$/i.test(name);
}

export function projectFileName(name: string): string {
  const safe = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ');
  const base = safe || 'project';
  const ext = `.${APP_CONFIG.fileExtension}`;
  return base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`;
}

export function serializeDocument(doc: TimlineDocument): Uint8Array {
  return encoder.encode(JSON.stringify(doc, null, 2));
}

function isTrackKind(value: unknown): value is TrackKind {
  return value === 'video' || value === 'audio' || value === 'overlay';
}

function isAssetKind(value: unknown): value is MediaAssetKind {
  return value === 'video' || value === 'audio' || value === 'image';
}

function isClipKind(value: unknown): value is ClipKind {
  return (
    value === 'video' ||
    value === 'audio' ||
    value === 'image' ||
    value === 'color' ||
    value === 'title'
  );
}

function isExportFormat(value: unknown): value is ExportFormat {
  return value === 'mp4' || value === 'webm' || value === 'mov';
}

function isExportVideoCodec(value: unknown): value is ExportVideoCodec {
  return value === 'libx264' || value === 'libx265' || value === 'libvpx-vp9';
}

function isExportAudioCodec(value: unknown): value is ExportAudioCodec {
  return value === 'aac' || value === 'libopus';
}

function isExportPreset(value: unknown): value is ExportPreset {
  return (
    value === 'ultrafast' ||
    value === 'veryfast' ||
    value === 'fast' ||
    value === 'medium' ||
    value === 'slow'
  );
}

function parseAsset(raw: unknown, index: number): MediaAsset {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Медиафайл #${index + 1} имеет неверный формат`);
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !rec.id.trim()) {
    throw new Error(`У медиафайла #${index + 1} отсутствует id`);
  }
  if (typeof rec.sourcePath !== 'string' || !rec.sourcePath.trim()) {
    throw new Error(`У медиафайла #${index + 1} отсутствует sourcePath`);
  }
  const kind = isAssetKind(rec.kind) ? rec.kind : 'video';
  return {
    id: rec.id,
    name: typeof rec.name === 'string' && rec.name.trim() ? rec.name : `Медиа ${index + 1}`,
    kind,
    sourcePath: rec.sourcePath,
    durationSec:
      typeof rec.durationSec === 'number' && Number.isFinite(rec.durationSec)
        ? Math.max(0.05, rec.durationSec)
        : 5,
    hasVideo: typeof rec.hasVideo === 'boolean' ? rec.hasVideo : kind !== 'audio',
    hasAudio: typeof rec.hasAudio === 'boolean' ? rec.hasAudio : kind !== 'image',
    ...(typeof rec.width === 'number' && Number.isFinite(rec.width) ? { width: Math.round(rec.width) } : {}),
    ...(typeof rec.height === 'number' && Number.isFinite(rec.height) ? { height: Math.round(rec.height) } : {}),
    ...(typeof rec.fps === 'number' && Number.isFinite(rec.fps) ? { fps: rec.fps } : {}),
    ...(typeof rec.videoCodec === 'string' ? { videoCodec: rec.videoCodec } : {}),
    ...(typeof rec.audioCodec === 'string' ? { audioCodec: rec.audioCodec } : {}),
    ...(typeof rec.sampleRate === 'number' && Number.isFinite(rec.sampleRate) ? { sampleRate: rec.sampleRate } : {}),
    ...(typeof rec.channels === 'number' && Number.isFinite(rec.channels) ? { channels: rec.channels } : {}),
    ...(typeof rec.fileSizeBytes === 'number' && Number.isFinite(rec.fileSizeBytes) ? { fileSizeBytes: rec.fileSizeBytes } : {}),
    ...(typeof rec.proxyPath === 'string' ? { proxyPath: rec.proxyPath } : {}),
  };
}

function parseTrack(raw: unknown, index: number): TimelineTrack {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Дорожка #${index + 1} имеет неверный формат`);
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !rec.id.trim()) {
    throw new Error(`У дорожки #${index + 1} отсутствует id`);
  }
  const kind = isTrackKind(rec.kind) ? rec.kind : 'video';
  return {
    id: rec.id,
    name: typeof rec.name === 'string' && rec.name.trim() ? rec.name : `Дорожка ${index + 1}`,
    kind,
    muted: typeof rec.muted === 'boolean' ? rec.muted : false,
    locked: typeof rec.locked === 'boolean' ? rec.locked : false,
    hidden: typeof rec.hidden === 'boolean' ? rec.hidden : false,
    solo: typeof rec.solo === 'boolean' ? rec.solo : false,
    volume:
      typeof rec.volume === 'number' && Number.isFinite(rec.volume)
        ? Math.max(0, Math.min(2, rec.volume))
        : 1,
    heightPx:
      typeof rec.heightPx === 'number' && Number.isFinite(rec.heightPx)
        ? Math.max(36, Math.min(120, Math.round(rec.heightPx)))
        : 52,
  };
}

function parseClip(raw: unknown, index: number, fallbackTrackId: string): TimelineClip {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Клип #${index + 1} имеет неверный формат`);
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !rec.id.trim()) {
    throw new Error(`У клипа #${index + 1} отсутствует id`);
  }
  const kind = isClipKind(rec.kind) ? rec.kind : 'color';
  const rawTransform =
    rec.transform && typeof rec.transform === 'object'
      ? (rec.transform as Record<string, unknown>)
      : {};

  return {
    id: rec.id,
    trackId:
      typeof rec.trackId === 'string' && rec.trackId.trim() ? rec.trackId : fallbackTrackId,
    assetId: typeof rec.assetId === 'string' && rec.assetId.trim() ? rec.assetId : null,
    kind,
    name: typeof rec.name === 'string' && rec.name.trim() ? rec.name : `Клип ${index + 1}`,
    startSec:
      typeof rec.startSec === 'number' && Number.isFinite(rec.startSec)
        ? Math.max(0, rec.startSec)
        : 0,
    durationSec:
      typeof rec.durationSec === 'number' && Number.isFinite(rec.durationSec)
        ? Math.max(0.05, rec.durationSec)
        : 4,
    sourceInSec:
      typeof rec.sourceInSec === 'number' && Number.isFinite(rec.sourceInSec)
        ? Math.max(0, rec.sourceInSec)
        : 0,
    speed:
      typeof rec.speed === 'number' && Number.isFinite(rec.speed)
        ? Math.max(0.25, Math.min(4, rec.speed))
        : 1,
    volume:
      typeof rec.volume === 'number' && Number.isFinite(rec.volume)
        ? Math.max(0, Math.min(2, rec.volume))
        : 1,
    muted: typeof rec.muted === 'boolean' ? rec.muted : false,
    disabled: typeof rec.disabled === 'boolean' ? rec.disabled : false,
    color: typeof rec.color === 'string' && HEX_COLOR_RE.test(rec.color) ? rec.color : '#3b82f6',
    ...(rec.mask && typeof rec.mask === 'object' ? { mask: normalizeClipMask(rec.mask) } : {}),
    ...(Array.isArray(rec.keyframes) && rec.keyframes.length > 0
      ? {
          keyframes: normalizeClipKeyframes(
            rec.keyframes,
            typeof rec.durationSec === 'number' && Number.isFinite(rec.durationSec)
              ? Math.max(0.05, rec.durationSec)
              : 86400
          ),
        }
      : {}),
    ...(typeof rec.text === 'string' ? { text: rec.text } : {}),
    transform: createDefaultTransform({
      x: typeof rawTransform.x === 'number' ? rawTransform.x : undefined,
      y: typeof rawTransform.y === 'number' ? rawTransform.y : undefined,
      scale: typeof rawTransform.scale === 'number' ? rawTransform.scale : undefined,
      rotationDeg: typeof rawTransform.rotationDeg === 'number' ? rawTransform.rotationDeg : undefined,
      opacity: typeof rawTransform.opacity === 'number' ? rawTransform.opacity : undefined,
    }),
    ...(typeof rec.notes === 'string' ? { notes: rec.notes } : {}),
  };
}

function parseMarker(raw: unknown, index: number): TimelineMarker {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Маркер #${index + 1} имеет неверный формат`);
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !rec.id.trim()) {
    throw new Error(`У маркера #${index + 1} отсутствует id`);
  }
  return {
    id: rec.id,
    timeSec:
      typeof rec.timeSec === 'number' && Number.isFinite(rec.timeSec)
        ? Math.max(0, rec.timeSec)
        : 0,
    label: typeof rec.label === 'string' && rec.label.trim() ? rec.label : `Маркер ${index + 1}`,
    color: typeof rec.color === 'string' && HEX_COLOR_RE.test(rec.color) ? rec.color : '#f59e0b',
  };
}

function parseSequence(raw: unknown): SequenceSettings {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    width:
      typeof rec.width === 'number' && Number.isFinite(rec.width)
        ? Math.max(160, Math.min(7680, Math.round(rec.width)))
        : DEFAULT_SEQUENCE_SETTINGS.width,
    height:
      typeof rec.height === 'number' && Number.isFinite(rec.height)
        ? Math.max(160, Math.min(4320, Math.round(rec.height)))
        : DEFAULT_SEQUENCE_SETTINGS.height,
    fps:
      typeof rec.fps === 'number' && Number.isFinite(rec.fps)
        ? Math.max(1, Math.min(240, rec.fps))
        : DEFAULT_SEQUENCE_SETTINGS.fps,
    sampleRate:
      typeof rec.sampleRate === 'number' && Number.isFinite(rec.sampleRate)
        ? Math.max(8000, Math.min(192000, Math.round(rec.sampleRate)))
        : DEFAULT_SEQUENCE_SETTINGS.sampleRate,
    backgroundColor:
      typeof rec.backgroundColor === 'string' && HEX_COLOR_RE.test(rec.backgroundColor)
        ? rec.backgroundColor
        : DEFAULT_SEQUENCE_SETTINGS.backgroundColor,
  };
}

function parseExportSettings(raw: unknown, seq: SequenceSettings): ExportSettings {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    format: isExportFormat(rec.format) ? rec.format : DEFAULT_EXPORT_SETTINGS.format,
    videoCodec: isExportVideoCodec(rec.videoCodec)
      ? rec.videoCodec
      : DEFAULT_EXPORT_SETTINGS.videoCodec,
    audioCodec: isExportAudioCodec(rec.audioCodec)
      ? rec.audioCodec
      : DEFAULT_EXPORT_SETTINGS.audioCodec,
    width:
      typeof rec.width === 'number' && Number.isFinite(rec.width)
        ? Math.max(160, Math.min(7680, Math.round(rec.width)))
        : seq.width,
    height:
      typeof rec.height === 'number' && Number.isFinite(rec.height)
        ? Math.max(160, Math.min(4320, Math.round(rec.height)))
        : seq.height,
    fps:
      typeof rec.fps === 'number' && Number.isFinite(rec.fps)
        ? Math.max(1, Math.min(240, rec.fps))
        : seq.fps,
    crf:
      typeof rec.crf === 'number' && Number.isFinite(rec.crf)
        ? Math.max(0, Math.min(51, Math.round(rec.crf)))
        : DEFAULT_EXPORT_SETTINGS.crf,
    preset: isExportPreset(rec.preset) ? rec.preset : DEFAULT_EXPORT_SETTINGS.preset,
    audioBitrateKbps:
      typeof rec.audioBitrateKbps === 'number' && Number.isFinite(rec.audioBitrateKbps)
        ? Math.max(64, Math.min(512, Math.round(rec.audioBitrateKbps)))
        : DEFAULT_EXPORT_SETTINGS.audioBitrateKbps,
    ...(typeof rec.outputPath === 'string' && rec.outputPath.trim()
      ? { outputPath: rec.outputPath }
      : {}),
  };
}

export function parseDocumentBytes(bytes: Uint8Array): TimlineDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bytes));
  } catch {
    throw new Error(`Файл не является корректным JSON .${APP_CONFIG.fileExtension}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Некорректная структура файла проекта');
  }
  const rec = parsed as Record<string, unknown>;
  if (rec.version !== 1) {
    throw new Error(`Неподдерживаемая версия формата: ${String(rec.version)}`);
  }
  if (typeof rec.name !== 'string' || !rec.name.trim()) {
    throw new Error('В файле проекта отсутствует имя документа');
  }
  if (!Array.isArray(rec.tracks)) {
    throw new Error('В файле проекта отсутствует массив tracks');
  }
  if (!Array.isArray(rec.clips)) {
    throw new Error('В файле проекта отсутствует массив clips');
  }

  const now = new Date().toISOString();
  const sequence = parseSequence(rec.sequence);
  const exportSettings = parseExportSettings(rec.exportSettings, sequence);
  const tracks =
    rec.tracks.length > 0
      ? rec.tracks.map((track, idx) => parseTrack(track, idx))
      : createDefaultTracks();
  const assets = Array.isArray(rec.assets)
    ? rec.assets.map((asset, idx) => parseAsset(asset, idx))
    : [];
  const fallbackTrackId = tracks[0].id;
  const clips = rec.clips.map((clip, idx) => parseClip(clip, idx, fallbackTrackId));
  const markers = Array.isArray(rec.markers)
    ? rec.markers.map((marker, idx) => parseMarker(marker, idx))
    : [];

  return {
    version: 1,
    name: rec.name.trim(),
    createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : now,
    updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : now,
    sequence,
    exportSettings,
    assets,
    tracks,
    clips,
    markers,
  };
}

export async function openProjectDialog(): Promise<{
  doc: TimlineDocument;
  path?: string;
} | null> {
  const file = await pickOpenFile({
    title: `Открыть проект ${APP_CONFIG.name}`,
    filters: getProjectFileFilters(true),
  });
  if (!file) return null;
  const doc = parseDocumentBytes(file.bytes);
  loadDocument(doc, file.path ?? null);
  await clearDocumentDraft().catch(() => {});
  recordRecentProject({
    name: doc.name,
    format: APP_CONFIG.fileExtension,
    path: file.path,
    itemCount: doc.clips.length,
  });
  return { doc, path: file.path };
}

export async function saveProjectDialog(forceSaveAs = false): Promise<string | null> {
  const state = useDocumentStore.getState();
  const bytes = serializeDocument(state.doc);
  const savedPath = await saveFileBytes(bytes, {
    defaultName: projectFileName(state.doc.name),
    filters: getProjectFileFilters(),
    currentPath: forceSaveAs ? undefined : (state.currentFilePath ?? undefined),
  });
  if (!savedPath) return null;
  useDocumentStore.setState({
    currentFilePath: savedPath,
    isDirty: false,
  });
  await clearDocumentDraft().catch(() => {});
  recordRecentProject({
    name: state.doc.name,
    format: APP_CONFIG.fileExtension,
    path: savedPath,
    itemCount: state.doc.clips.length,
  });
  return savedPath;
}
