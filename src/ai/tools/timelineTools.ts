import {
  addClip,
  addMarker,
  addTrack,
  removeClips,
  splitClipAtTime,
  updateClip,
  updateExportSettings,
  updateSequenceSettings,
} from '../../core/commands';
import { useDocumentStore } from '../../core/store';
import type {
  ClipKind,
  ExportAudioCodec,
  ExportFormat,
  ExportPreset,
  ExportVideoCodec,
  TrackKind,
} from '../../core/types';
import type { AiHostTool } from '../host';
import {
  normalizeHexColor,
  optionalBoolean,
  optionalEnum,
  optionalNumber,
  optionalString,
  requiredNumber,
  requiredString,
  ToolError,
} from './validation';

const TRACK_KINDS: readonly TrackKind[] = ['video', 'audio', 'overlay'];
const CLIP_KINDS: readonly ClipKind[] = ['video', 'audio', 'image', 'color', 'title'];
const EXPORT_FORMATS: readonly ExportFormat[] = ['mp4', 'webm', 'mov'];
const VIDEO_CODECS: readonly ExportVideoCodec[] = ['libx264', 'libx265', 'libvpx-vp9'];
const AUDIO_CODECS: readonly ExportAudioCodec[] = ['aac', 'libopus'];
const EXPORT_PRESETS: readonly ExportPreset[] = [
  'ultrafast',
  'veryfast',
  'fast',
  'medium',
  'slow',
];

function computeDuration(clips: Array<{ startSec: number; durationSec: number }>): number {
  let maxEnd = 0;
  for (const c of clips) {
    const end = c.startSec + c.durationSec;
    if (end > maxEnd) maxEnd = end;
  }
  return Math.round(maxEnd * 1000) / 1000;
}

export const TIMELINE_TOOLS: Record<string, AiHostTool> = {
  report_plan: {
    label: 'План действий',
    definition: {
      name: 'report_plan',
      description: 'Сообщить краткий план перед выполнением серии шагов (1..12).',
      parameters: {
        type: 'object',
        properties: {
          steps: {
            type: 'integer',
            description: 'Ожидаемое количество шагов от 1 до 12.',
          },
          summary: {
            type: 'string',
            description: 'Краткое описание плана действий.',
          },
        },
        required: ['steps', 'summary'],
      },
    },
    handler: (args) => {
      const steps = Math.round(requiredNumber(args, 'steps', { min: 1, max: 12 }));
      const summary = requiredString(args, 'summary');
      return {
        plannedSteps: steps,
        summary,
      };
    },
  },

  get_project_info: {
    label: 'Чтение проекта',
    definition: {
      name: 'get_project_info',
      description:
        'Получить сводку видеопроекта: параметры секвенции, дорожки, клипы, медиабиблиотеку, маркеры и настройки экспорта.',
      parameters: {
        type: 'object',
        properties: {
          includeClips: {
            type: 'boolean',
            description: 'Включить полный массив clips (по умолчанию true).',
          },
        },
      },
    },
    handler: (args) => {
      const includeClips = optionalBoolean(args, 'includeClips') ?? true;
      const state = useDocumentStore.getState();
      const { doc, selectedClipIds, isDirty } = state;
      const durationSec = computeDuration(doc.clips);
      return {
        name: doc.name,
        version: doc.version,
        durationSec,
        sequence: { ...doc.sequence },
        exportSettings: { ...doc.exportSettings },
        trackCount: doc.tracks.length,
        clipCount: doc.clips.length,
        assetCount: doc.assets.length,
        markerCount: doc.markers.length,
        selectedClipIds: [...selectedClipIds],
        isDirty,
        tracks: doc.tracks.map((t) => ({ ...t })),
        assets: doc.assets.map((a) => ({ ...a })),
        markers: doc.markers.map((m) => ({ ...m })),
        ...(includeClips ? { clips: doc.clips.map((c) => ({ ...c, transform: { ...c.transform } })) } : {}),
        summary: `Проект «${doc.name}»: ${doc.tracks.length} дор., ${doc.clips.length} клип., ${durationSec.toFixed(1)}s`,
      };
    },
  },

  add_track: {
    label: 'Добавление дорожки',
    definition: {
      name: 'add_track',
      description: 'Добавить новую дорожку (video, audio или overlay) на таймлайн.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Название дорожки.' },
          kind: {
            type: 'string',
            enum: ['video', 'audio', 'overlay'],
            description: 'Тип дорожки.',
          },
          heightPx: {
            type: 'number',
            description: 'Высота дорожки в пикселях (36..120).',
          },
        },
      },
    },
    handler: (args, ctx) => {
      const name = optionalString(args, 'name');
      const kind = optionalEnum(args, 'kind', TRACK_KINDS) ?? 'video';
      const heightPx = optionalNumber(args, 'heightPx', { min: 36, max: 120 });
      const track = ctx.runBatch(() => addTrack({ name, kind, heightPx }));
      return {
        id: track.id,
        track,
        summary: `Добавлена дорожка «${track.name}» (${track.kind})`,
      };
    },
  },

  add_clip: {
    label: 'Добавление клипа',
    definition: {
      name: 'add_clip',
      description:
        'Добавить новый клип (color, title, video, audio или image) на дорожку таймлайна.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Название клипа.' },
          kind: {
            type: 'string',
            enum: ['video', 'audio', 'image', 'color', 'title'],
            description: 'Тип клипа (по умолчанию color или тип assetId).',
          },
          trackId: { type: 'string', description: 'ID целевой дорожки (опционально).' },
          assetId: { type: 'string', description: 'ID медиафайла из assets (опционально).' },
          startSec: { type: 'number', description: 'Начало на таймлайне в секундах (>= 0).' },
          durationSec: { type: 'number', description: 'Длительность в секундах (>= 0.05).' },
          sourceInSec: { type: 'number', description: 'Смещение входа в исходнике в секундах.' },
          color: { type: 'string', description: 'Цвет #rrggbb.' },
          text: { type: 'string', description: 'Текст титра (для kind = title).' },
          notes: { type: 'string', description: 'Необязательная заметка.' },
        },
        required: ['name'],
      },
    },
    handler: (args, ctx) => {
      const name = requiredString(args, 'name');
      const kind = optionalEnum(args, 'kind', CLIP_KINDS);
      const trackId = optionalString(args, 'trackId');
      const assetId = optionalString(args, 'assetId');
      const startSec = optionalNumber(args, 'startSec', { min: 0 }) ?? 0;
      const durationSec = optionalNumber(args, 'durationSec', { min: 0.05 });
      const sourceInSec = optionalNumber(args, 'sourceInSec', { min: 0 }) ?? 0;
      const rawColor = optionalString(args, 'color');
      const color = rawColor ? normalizeHexColor(rawColor) : undefined;
      const text = optionalString(args, 'text');
      const notes = optionalString(args, 'notes');

      const clip = ctx.runBatch(() =>
        addClip({
          name,
          kind,
          trackId,
          assetId: assetId ?? null,
          startSec,
          durationSec,
          sourceInSec,
          color,
          text,
          notes,
        })
      );
      return {
        id: clip.id,
        clip,
        summary: `Добавлен клип «${clip.name}» (${clip.kind}, ${clip.startSec}s..${(clip.startSec + clip.durationSec).toFixed(2)}s)`,
      };
    },
  },

  update_clip: {
    label: 'Изменение клипа',
    definition: {
      name: 'update_clip',
      description: 'Обновить параметры существующего клипа (позицию, длительность, громкость, трансформацию, текст, цвет).',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'ID клипа.' },
          name: { type: 'string', description: 'Новое название.' },
          trackId: { type: 'string', description: 'Новый ID дорожки.' },
          startSec: { type: 'number', description: 'Новое начало (сек).' },
          durationSec: { type: 'number', description: 'Новая длительность (сек).' },
          sourceInSec: { type: 'number', description: 'Новая точка входа (сек).' },
          speed: { type: 'number', description: 'Скорость (0.25..4).' },
          volume: { type: 'number', description: 'Громкость (0..2).' },
          muted: { type: 'boolean', description: 'Выключить звук клипа.' },
          disabled: { type: 'boolean', description: 'Отключить клип.' },
          color: { type: 'string', description: 'Цвет #rrggbb.' },
          text: { type: 'string', description: 'Текст титра.' },
          opacity: { type: 'number', description: 'Непрозрачность 0..1.' },
          scale: { type: 'number', description: 'Масштаб 0.05..8.' },
          rotationDeg: { type: 'number', description: 'Поворот -360..360.' },
          x: { type: 'number', description: 'Смещение X (px).' },
          y: { type: 'number', description: 'Смещение Y (px).' },
          notes: { type: 'string', description: 'Заметка.' },
        },
        required: ['id'],
      },
    },
    handler: (args, ctx) => {
      const id = requiredString(args, 'id');
      const rawColor = optionalString(args, 'color');
      const color = rawColor ? normalizeHexColor(rawColor) : undefined;
      const opacity = optionalNumber(args, 'opacity', { min: 0, max: 1 });
      const scale = optionalNumber(args, 'scale', { min: 0.05, max: 8 });
      const rotationDeg = optionalNumber(args, 'rotationDeg', { min: -360, max: 360 });
      const x = optionalNumber(args, 'x');
      const y = optionalNumber(args, 'y');

      const hasTransform =
        opacity !== undefined ||
        scale !== undefined ||
        rotationDeg !== undefined ||
        x !== undefined ||
        y !== undefined;

      const updated = ctx.runBatch(() =>
        updateClip(id, {
          name: optionalString(args, 'name'),
          trackId: optionalString(args, 'trackId'),
          startSec: optionalNumber(args, 'startSec', { min: 0 }),
          durationSec: optionalNumber(args, 'durationSec', { min: 0.05 }),
          sourceInSec: optionalNumber(args, 'sourceInSec', { min: 0 }),
          speed: optionalNumber(args, 'speed', { min: 0.25, max: 4 }),
          volume: optionalNumber(args, 'volume', { min: 0, max: 2 }),
          muted: optionalBoolean(args, 'muted'),
          disabled: optionalBoolean(args, 'disabled'),
          color,
          text: optionalString(args, 'text'),
          notes: optionalString(args, 'notes'),
          ...(hasTransform
            ? {
                transform: {
                  ...(opacity !== undefined ? { opacity } : {}),
                  ...(scale !== undefined ? { scale } : {}),
                  ...(rotationDeg !== undefined ? { rotationDeg } : {}),
                  ...(x !== undefined ? { x } : {}),
                  ...(y !== undefined ? { y } : {}),
                },
              }
            : {}),
        })
      );

      if (!updated) {
        throw new ToolError(`Клип с id «${id}» не найден или его дорожка заблокирована`);
      }

      return {
        id: updated.id,
        clip: updated,
        summary: `Обновлён клип «${updated.name}»`,
      };
    },
  },

  split_clip: {
    label: 'Разрезание клипа',
    definition: {
      name: 'split_clip',
      description: 'Разрезать клип на две части в указанной точке времени на таймлайне.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'ID клипа.' },
          timeSec: { type: 'number', description: 'Точка разреза на таймлайне в секундах.' },
        },
        required: ['id', 'timeSec'],
      },
    },
    handler: (args, ctx) => {
      const id = requiredString(args, 'id');
      const timeSec = requiredNumber(args, 'timeSec', { min: 0 });
      const res = ctx.runBatch(() => splitClipAtTime(id, timeSec));
      if (!res) {
        throw new ToolError(`Не удалось разрезать клип «${id}» в точке ${timeSec}s`);
      }
      return {
        left: res.left,
        right: res.right,
        summary: `Клип разрезан в ${timeSec.toFixed(2)}s`,
      };
    },
  },

  remove_clips: {
    label: 'Удаление клипов',
    definition: {
      name: 'remove_clips',
      description: 'Удалить один или несколько клипов по массиву ID.',
      parameters: {
        type: 'object',
        properties: {
          ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'Массив ID клипов.',
          },
        },
        required: ['ids'],
      },
    },
    handler: (args, ctx) => {
      const rawIds = args.ids;
      if (!Array.isArray(rawIds) || rawIds.length === 0) {
        throw new ToolError('Поле ids должно быть непустым массивом строк');
      }
      const ids = rawIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
      const removed = ctx.runBatch(() => removeClips(ids));
      return {
        removed,
        summary: `Удалено клипов: ${removed}`,
      };
    },
  },

  add_marker: {
    label: 'Добавление маркера',
    definition: {
      name: 'add_marker',
      description: 'Поставить маркер на таймлайне в указанной точке времени.',
      parameters: {
        type: 'object',
        properties: {
          timeSec: { type: 'number', description: 'Время маркера в секундах (>= 0).' },
          label: { type: 'string', description: 'Подпись маркера.' },
          color: { type: 'string', description: 'Цвет #rrggbb.' },
        },
        required: ['timeSec'],
      },
    },
    handler: (args, ctx) => {
      const timeSec = requiredNumber(args, 'timeSec', { min: 0 });
      const label = optionalString(args, 'label');
      const rawColor = optionalString(args, 'color');
      const color = rawColor ? normalizeHexColor(rawColor) : undefined;
      const marker = ctx.runBatch(() => addMarker({ timeSec, label, color }));
      return {
        id: marker.id,
        marker,
        summary: `Маркер «${marker.label}» на ${marker.timeSec.toFixed(2)}s`,
      };
    },
  },

  set_sequence_settings: {
    label: 'Настройки секвенции',
    definition: {
      name: 'set_sequence_settings',
      description: 'Изменить разрешение, частоту кадров (fps) или цвет фона секвенции.',
      parameters: {
        type: 'object',
        properties: {
          width: { type: 'integer', description: 'Ширина кадра (160..7680).' },
          height: { type: 'integer', description: 'Высота кадра (160..4320).' },
          fps: { type: 'number', description: 'Частота кадров (1..240).' },
          backgroundColor: { type: 'string', description: 'Цвет фона #rrggbb.' },
        },
      },
    },
    handler: (args, ctx) => {
      const rawBg = optionalString(args, 'backgroundColor');
      const backgroundColor = rawBg ? normalizeHexColor(rawBg) : undefined;
      const doc = ctx.runBatch(() =>
        updateSequenceSettings({
          width: optionalNumber(args, 'width', { min: 160, max: 7680 }),
          height: optionalNumber(args, 'height', { min: 160, max: 4320 }),
          fps: optionalNumber(args, 'fps', { min: 1, max: 240 }),
          backgroundColor,
        })
      );
      return {
        sequence: doc.sequence,
        summary: `Секвенция: ${doc.sequence.width}x${doc.sequence.height} @ ${doc.sequence.fps} fps`,
      };
    },
  },

  set_export_settings: {
    label: 'Настройки экспорта',
    definition: {
      name: 'set_export_settings',
      description: 'Обновить параметры экспорта FFmpeg (формат, кодек, CRF, пресет, разрешение, fps).',
      parameters: {
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['mp4', 'webm', 'mov'] },
          videoCodec: { type: 'string', enum: ['libx264', 'libx265', 'libvpx-vp9'] },
          audioCodec: { type: 'string', enum: ['aac', 'libopus'] },
          preset: { type: 'string', enum: ['ultrafast', 'veryfast', 'fast', 'medium', 'slow'] },
          crf: { type: 'integer', description: 'Качество CRF (0..51, меньше — выше).' },
          width: { type: 'integer' },
          height: { type: 'integer' },
          fps: { type: 'number' },
          audioBitrateKbps: { type: 'integer' },
        },
      },
    },
    handler: (args, ctx) => {
      const doc = ctx.runBatch(() =>
        updateExportSettings({
          format: optionalEnum(args, 'format', EXPORT_FORMATS),
          videoCodec: optionalEnum(args, 'videoCodec', VIDEO_CODECS),
          audioCodec: optionalEnum(args, 'audioCodec', AUDIO_CODECS),
          preset: optionalEnum(args, 'preset', EXPORT_PRESETS),
          crf: optionalNumber(args, 'crf', { min: 0, max: 51 }),
          width: optionalNumber(args, 'width', { min: 160, max: 7680 }),
          height: optionalNumber(args, 'height', { min: 160, max: 4320 }),
          fps: optionalNumber(args, 'fps', { min: 1, max: 240 }),
          audioBitrateKbps: optionalNumber(args, 'audioBitrateKbps', { min: 64, max: 512 }),
        })
      );
      return {
        exportSettings: doc.exportSettings,
        summary: `Экспорт: ${doc.exportSettings.format.toUpperCase()} (${doc.exportSettings.videoCodec}, CRF ${doc.exportSettings.crf})`,
      };
    },
  },
};
