import type {
  ChromaKeySettings,
  ClipAnimations,
  ClipEffects,
  ClipFade,
  ClipMaskSettings,
  ClipTransition,
  TitleStyle,
} from './effects';
import type { ClipKeyframe } from './keyframes';

export type ToolId = 'select' | 'razor' | 'trim' | 'hand' | 'zoom';

export type TrackKind = 'video' | 'audio' | 'overlay';
export type MediaAssetKind = 'video' | 'audio' | 'image';
export type ClipKind = MediaAssetKind | 'color' | 'title';

export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaAssetKind;
  /** Локальный путь к файлу на диске (или blob: URL в web demo). Байты в Zustand не хранятся. */
  sourcePath: string;
  durationSec: number;
  width?: number;
  height?: number;
  fps?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  videoCodec?: string;
  audioCodec?: string;
  sampleRate?: number;
  channels?: number;
  fileSizeBytes?: number;
  proxyPath?: string;
}

export interface TimelineTrack {
  id: string;
  name: string;
  kind: TrackKind;
  muted: boolean;
  locked: boolean;
  hidden: boolean;
  solo: boolean;
  /** Множитель громкости дорожки: 0..2 (1 = 100%). */
  volume: number;
  /** Высота дорожки в пикселях (36..120). */
  heightPx: number;
}

export interface ClipTransform {
  /** Смещение по X от центра кадра в пикселях. */
  x: number;
  /** Смещение по Y от центра кадра в пикселях. */
  y: number;
  /** Масштаб (0.05..8, 1 = 100%). */
  scale: number;
  /** Поворот в градусах (-360..360). */
  rotationDeg: number;
  /** Непрозрачность (0..1). */
  opacity: number;
}

export interface TimelineClip {
  id: string;
  trackId: string;
  /** null для генераторных клипов ('color' | 'title'). */
  assetId: string | null;
  kind: ClipKind;
  name: string;
  /** Начало клипа на таймлайне в секундах (>= 0). */
  startSec: number;
  /** Длительность клипа на таймлайне в секундах (>= 0.05). */
  durationSec: number;
  /** Точка входа внутри исходного медиафайла в секундах (>= 0). */
  sourceInSec: number;
  /** Скорость воспроизведения (0.25..4, 1 = нормальная). */
  speed: number;
  /** Громкость клипа (0..2, 1 = 100%). */
  volume: number;
  muted: boolean;
  disabled: boolean;
  /** Цвет плашки клипа (или цвет заливки для kind === 'color') в формате #rrggbb. */
  color: string;
  /** Текст титра для kind === 'title'. */
  text?: string;
  /** Стиль титра для kind === 'title'. */
  titleStyle?: TitleStyle;
  /** Цветокоррекция, размытие, виньетка, режим наложения. */
  effects?: ClipEffects;
  /** Плавное появление / затухание (видео и аудио). */
  fade?: ClipFade;
  /** Входной переход на начале клипа. */
  transitionIn?: ClipTransition;
  /** Хромакей (вырез любого цвета, по умолчанию зелёный). */
  chromaKey?: ChromaKeySettings;
  /** Альфа-маска в координатах кадра. */
  mask?: ClipMaskSettings;
  /** Анимации входа, выхода и движения (петли). */
  animations?: ClipAnimations;
  /** Отзеркаливание по горизонтали / вертикали. */
  flipX?: boolean;
  flipY?: boolean;
  /** Размытый фон для заполнения пустых полей под другой формат кадра. */
  blurFill?: boolean;
  /** Ключевые кадры трансформации (позиция, масштаб, поворот, прозрачность). */
  keyframes?: ClipKeyframe[];
  transform: ClipTransform;
  notes?: string;
}

export interface TimelineMarker {
  id: string;
  timeSec: number;
  label: string;
  color: string;
}

export interface SequenceSettings {
  width: number;
  height: number;
  fps: number;
  sampleRate: number;
  backgroundColor: string;
}

export type ExportFormat = 'mp4' | 'webm' | 'mov';
export type ExportVideoCodec = 'libx264' | 'libx265' | 'libvpx-vp9';
export type ExportAudioCodec = 'aac' | 'libopus';
export type ExportPreset = 'ultrafast' | 'veryfast' | 'fast' | 'medium' | 'slow';

export interface ExportSettings {
  format: ExportFormat;
  videoCodec: ExportVideoCodec;
  audioCodec: ExportAudioCodec;
  width: number;
  height: number;
  fps: number;
  crf: number;
  preset: ExportPreset;
  audioBitrateKbps: number;
  outputPath?: string;
}

export interface TimlineDocument {
  version: 1;
  name: string;
  createdAt: string;
  updatedAt: string;
  sequence: SequenceSettings;
  exportSettings: ExportSettings;
  assets: MediaAsset[];
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  markers: TimelineMarker[];
}

export interface CreateDocumentInit {
  name?: string;
  sequence?: Partial<SequenceSettings>;
  exportSettings?: Partial<ExportSettings>;
  assets?: MediaAsset[];
  tracks?: TimelineTrack[];
  clips?: TimelineClip[];
  markers?: TimelineMarker[];
  /** Если false, заполняет стартовые демо-клипы при пустом clips (по умолчанию холст пустой). */
  empty?: boolean;
}

export const DEFAULT_CLIP_TRANSFORM: Readonly<ClipTransform> = Object.freeze({
  x: 0,
  y: 0,
  scale: 1,
  rotationDeg: 0,
  opacity: 1,
});

export const DEFAULT_SEQUENCE_SETTINGS: Readonly<SequenceSettings> = Object.freeze({
  width: 1920,
  height: 1080,
  fps: 30,
  sampleRate: 48000,
  backgroundColor: '#09090b',
});

export const DEFAULT_EXPORT_SETTINGS: Readonly<ExportSettings> = Object.freeze({
  format: 'mp4',
  videoCodec: 'libx264',
  audioCodec: 'aac',
  width: 1920,
  height: 1080,
  fps: 30,
  crf: 20,
  preset: 'fast',
  audioBitrateKbps: 192,
});

let idCounter = 0;

export function createEntityId(prefix = 'id'): string {
  idCounter += 1;
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now().toString(36)}_${idCounter}_${rand}`;
}

export function createDefaultTransform(patch?: Partial<ClipTransform>): ClipTransform {
  return {
    x: patch?.x !== undefined && Number.isFinite(patch.x) ? patch.x : 0,
    y: patch?.y !== undefined && Number.isFinite(patch.y) ? patch.y : 0,
    scale:
      patch?.scale !== undefined && Number.isFinite(patch.scale)
        ? Math.max(0.05, Math.min(8, patch.scale))
        : 1,
    rotationDeg:
      patch?.rotationDeg !== undefined && Number.isFinite(patch.rotationDeg)
        ? Math.max(-360, Math.min(360, patch.rotationDeg))
        : 0,
    opacity:
      patch?.opacity !== undefined && Number.isFinite(patch.opacity)
        ? Math.max(0, Math.min(1, patch.opacity))
        : 1,
  };
}

export function createDefaultTracks(): TimelineTrack[] {
  return [
    {
      id: 'track_v2',
      name: 'V2 · Титры',
      kind: 'overlay',
      muted: false,
      locked: false,
      hidden: false,
      solo: false,
      volume: 1,
      heightPx: 48,
    },
    {
      id: 'track_v1',
      name: 'V1 · Видео',
      kind: 'video',
      muted: false,
      locked: false,
      hidden: false,
      solo: false,
      volume: 1,
      heightPx: 54,
    },
    {
      id: 'track_a1',
      name: 'A1 · Аудио',
      kind: 'audio',
      muted: false,
      locked: false,
      hidden: false,
      solo: false,
      volume: 1,
      heightPx: 44,
    },
  ];
}

export function createDefaultDocument(init?: CreateDocumentInit): TimlineDocument {
  const now = new Date().toISOString();
  const sequence: SequenceSettings = {
    ...DEFAULT_SEQUENCE_SETTINGS,
    ...(init?.sequence ?? {}),
  };
  const exportSettings: ExportSettings = {
    ...DEFAULT_EXPORT_SETTINGS,
    width: sequence.width,
    height: sequence.height,
    fps: sequence.fps,
    ...(init?.exportSettings ?? {}),
  };

  const tracks = init?.tracks
    ? init.tracks.map((t) => ({ ...t }))
    : createDefaultTracks();

  const assets = init?.assets ? init.assets.map((a) => ({ ...a })) : [];

  const includeDemo = init?.empty === false;

  const clips: TimelineClip[] = init?.clips
    ? init.clips.map((c) => ({ ...c, transform: { ...c.transform } }))
    : includeDemo
      ? [
          {
            id: createEntityId('clip'),
            trackId: tracks.find((t) => t.kind === 'video')?.id ?? tracks[0]?.id ?? 'track_v1',
            assetId: null,
            kind: 'color',
            name: 'Фон заставки',
            startSec: 0,
            durationSec: 8,
            sourceInSec: 0,
            speed: 1,
            volume: 1,
            muted: false,
            disabled: false,
            color: '#1e293b',
            transform: createDefaultTransform(),
            notes: 'Стартовый цветовой фон для проверки рендера',
          },
          {
            id: createEntityId('clip'),
            trackId:
              tracks.find((t) => t.kind === 'overlay')?.id ??
              tracks.find((t) => t.kind === 'video')?.id ??
              tracks[0]?.id ??
              'track_v2',
            assetId: null,
            kind: 'title',
            name: 'Титр Timline',
            startSec: 1,
            durationSec: 5.5,
            sourceInSec: 0,
            speed: 1,
            volume: 1,
            muted: false,
            disabled: false,
            color: '#3b82f6',
            text: 'Timline · 1080p',
            transform: createDefaultTransform(),
          },
        ]
      : [];

  const markers: TimelineMarker[] = init?.markers
    ? init.markers.map((m) => ({ ...m }))
    : includeDemo
      ? [
          {
            id: createEntityId('mrk'),
            timeSec: 1,
            label: 'Появление титра',
            color: '#f59e0b',
          },
        ]
      : [];

  return {
    version: 1,
    name: init?.name?.trim() || 'Новый монтаж',
    createdAt: now,
    updatedAt: now,
    sequence,
    exportSettings,
    assets,
    tracks,
    clips,
    markers,
  };
}
