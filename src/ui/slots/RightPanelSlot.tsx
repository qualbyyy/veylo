import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Diamond,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  Pipette,
  RotateCcw,
  RotateCw,
  Square as StopIcon,
  Trash2,
} from 'lucide-react';
import {
  applyEffectPreset,
  applyTransitionToAllCuts,
  clearClipKeyframes,
  copyClipStyle,
  deleteClipKeyframe,
  hasCopiedClipStyle,
  pasteClipStyle,
  renameDocument,
  resetClipEffects,
  setClipKeyframe,
  updateClip,
  updateClipKeyframeEasing,
  updateExportSettings,
  updateSequenceSettings,
} from '../../core/commands';
import {
  KEYFRAME_EASING_OPTIONS,
  evaluateClipKeyframes,
  findKeyframeAtTime,
  type KeyframeEasing,
} from '../../core/keyframes';
import { playbackEngine } from '../../engine/playbackEngine';
import {
  ANIM_IN_OPTIONS,
  ANIM_LOOP_OPTIONS,
  ANIM_OUT_OPTIONS,
  BLEND_MODE_OPTIONS,
  CHROMA_KEY_SWATCHES,
  DEFAULT_CLIP_MASK,
  EFFECT_PRESETS,
  MASK_SHAPE_OPTIONS,
  MOTION_EFFECT_OPTIONS,
  TITLE_STYLE_PRESETS,
  TRANSITION_OPTIONS,
  hasActiveEffects,
  normalizeChromaKey,
  normalizeClipAnimations,
  normalizeClipEffects,
  normalizeClipFade,
  normalizeClipMask,
  normalizeClipTransition,
  normalizeTitleStyle,
  type BlendMode,
  type ClipAnimIn,
  type ClipAnimLoop,
  type ClipAnimOut,
  type ClipMaskSettings,
  type MaskShape,
  type MotionEffect,
  type TitleStyle,
  type TransitionType,
} from '../../core/effects';
import { pauseHistory, resumeHistory, useDocumentStore } from '../../core/store';
import {
  getActivePipetteClipId,
  setActivePipetteClipId,
  subscribePipetteMode,
} from '../../core/uiActions';
import type {
  ClipKind,
  ExportAudioCodec,
  ExportFormat,
  ExportPreset,
  ExportVideoCodec,
  TimelineClip,
  TimelineTrack,
} from '../../core/types';
import {
  cancelExportRender,
  checkMediaToolchain,
  startExportRender,
  subscribeExportProgress,
  type ExportProgressEvent,
  type MediaToolchainInfo,
} from '../../engine/ffmpegBridge';
import { isTauri, pickExportOutputPath } from '../../platform/io';
import {
  Checkbox,
  CollapsibleSection,
  HexColorRow,
  ScrubPill,
  Select,
} from '../controls';
import { HintTooltip } from '../HintTooltip';

const EMPTY_CLIPS: readonly TimelineClip[] = [];
const EMPTY_TRACKS: readonly TimelineTrack[] = [];
const EMPTY_IDS: readonly string[] = [];

type SelectOption<T extends string = string> = { value: T; label: string };

const RESOLUTION_PRESETS: SelectOption<string>[] = [
  { value: '1920x1080', label: '1080p Full HD (16:9)' },
  { value: '1280x720', label: '720p HD (16:9)' },
  { value: '1080x1920', label: 'Shorts / Reels (9:16)' },
  { value: '1080x1080', label: 'Квадрат (1:1)' },
  { value: '3840x2160', label: '4K UHD (16:9)' },
];

const FORMAT_OPTIONS: SelectOption<ExportFormat>[] = [
  { value: 'mp4', label: 'MP4' },
  { value: 'mov', label: 'MOV' },
  { value: 'webm', label: 'WebM' },
];

const VIDEO_CODEC_OPTIONS: SelectOption<ExportVideoCodec>[] = [
  { value: 'libx264', label: 'H.264' },
  { value: 'libx265', label: 'H.265' },
  { value: 'libvpx-vp9', label: 'VP9' },
];

const AUDIO_CODEC_OPTIONS: SelectOption<ExportAudioCodec>[] = [
  { value: 'aac', label: 'AAC' },
  { value: 'libopus', label: 'Opus' },
];

const PRESET_OPTIONS: SelectOption<ExportPreset>[] = [
  { value: 'ultrafast', label: 'Очень быстро' },
  { value: 'veryfast', label: 'Быстро' },
  { value: 'fast', label: 'Сбалансированно' },
  { value: 'medium', label: 'Средне' },
  { value: 'slow', label: 'Макс. сжатие' },
];

const FONT_FAMILY_OPTIONS: SelectOption<TitleStyle['fontFamily']>[] = [
  { value: 'Google Sans Variable', label: 'Google Sans' },
  { value: 'Inter', label: 'Inter' },
  { value: 'Lytkin', label: 'Lytkin' },
  { value: 'Unbounded', label: 'Unbounded' },
  { value: 'JetBrains Mono', label: 'JetBrains Mono' },
];

const SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

const SMART_EXPORT_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  sub: string;
  patch: {
    format: ExportFormat;
    videoCodec: ExportVideoCodec;
    audioCodec: ExportAudioCodec;
    width: number;
    height: number;
    fps: number;
    crf: number;
    preset: ExportPreset;
    audioBitrateKbps: number;
  };
}> = [
  {
    id: 'yt',
    label: 'YouTube 1080p',
    sub: '16:9 · H.264',
    patch: {
      format: 'mp4',
      videoCodec: 'libx264',
      audioCodec: 'aac',
      width: 1920,
      height: 1080,
      fps: 30,
      crf: 20,
      preset: 'fast',
      audioBitrateKbps: 192,
    },
  },
  {
    id: 'shorts',
    label: 'Shorts / Reels',
    sub: '9:16 · 1080×1920',
    patch: {
      format: 'mp4',
      videoCodec: 'libx264',
      audioCodec: 'aac',
      width: 1080,
      height: 1920,
      fps: 30,
      crf: 21,
      preset: 'fast',
      audioBitrateKbps: 192,
    },
  },
  {
    id: 'tg',
    label: 'Telegram',
    sub: 'Меньше вес',
    patch: {
      format: 'mp4',
      videoCodec: 'libx264',
      audioCodec: 'aac',
      width: 1280,
      height: 720,
      fps: 30,
      crf: 27,
      preset: 'veryfast',
      audioBitrateKbps: 128,
    },
  },
  {
    id: 'max',
    label: 'Макс. качество',
    sub: 'CRF 16 · Slow',
    patch: {
      format: 'mp4',
      videoCodec: 'libx264',
      audioCodec: 'aac',
      width: 1920,
      height: 1080,
      fps: 60,
      crf: 16,
      preset: 'medium',
      audioBitrateKbps: 256,
    },
  },
];

const FONT_WEIGHT_OPTIONS: SelectOption<string>[] = [
  { value: '400', label: 'Обычный' },
  { value: '500', label: 'Средний' },
  { value: '600', label: 'Полужирный' },
  { value: '700', label: 'Жирный' },
];

const CLIP_KIND_LABELS: Record<ClipKind, string> = {
  video: 'Видео',
  audio: 'Аудио',
  image: 'Фото',
  title: 'Титр',
  color: 'Фон',
};

type InspectorTab = 'clip' | 'project' | 'export';

function ClipKeyframesSection({ clip }: { clip: TimelineClip }) {
  const [playheadSec, setPlayheadSec] = useState(() => playbackEngine.getTimeSec());
  useEffect(() => playbackEngine.subscribeTime((t) => setPlayheadSec(t)), []);

  const keyframes = clip.keyframes ?? [];
  const rawLocal = playheadSec - clip.startSec;
  const localSec = Math.max(0, Math.min(clip.durationSec, rawLocal));
  const atKey = findKeyframeAtTime(keyframes, localSec);

  return (
    <CollapsibleSection title="Ключевые кадры" defaultOpen={false}>
      <div className="space-y-2">
        <p className="text-[11px] leading-snug text-paper-muted">
          Поставьте плейхед, настройте позицию, масштаб, поворот или прозрачность и сохраните ключ.
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const currentTr = evaluateClipKeyframes(clip.keyframes, localSec, clip.transform);
              setClipKeyframe(clip.id, localSec, atKey?.easing ?? 'easeInOut', currentTr);
            }}
            className="ui-press ui-focus-ring flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full bg-ui-accent text-[11px] font-medium text-ui-accent-ink hover:opacity-90"
          >
            <Diamond className="h-3.5 w-3.5" />
            <span>{atKey ? 'Обновить ключ' : 'Добавить ключ'}</span>
          </button>
          {keyframes.length > 0 && (
            <button
              type="button"
              aria-label="Удалить все ключи"
              onClick={() => clearClipKeyframes(clip.id)}
              className="ui-press ui-focus-ring flex h-8 items-center justify-center rounded-full bg-ui-control px-3 text-[11px] font-medium text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              Сброс
            </button>
          )}
        </div>
        {keyframes.length > 0 && (
          <div className="space-y-1.5 pt-0.5">
            {keyframes.map((kf) => {
              const isCurrent = Math.abs(kf.timeSec - localSec) <= 0.03;
              return (
                <div
                  key={kf.id}
                  className={`flex items-center gap-1.5 rounded-xl px-2 py-1.5 ${
                    isCurrent ? 'bg-ui-accent-soft' : 'bg-ui-control'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => playbackEngine.seek(clip.startSec + kf.timeSec)}
                    className="ui-focus-ring flex min-w-[50px] items-center gap-1 text-left text-[11px] font-medium tabular-nums text-paper-ink hover:text-ui-accent"
                  >
                    <Diamond className="h-3 w-3 shrink-0 text-ui-accent" />
                    <span>{kf.timeSec.toFixed(2)}с</span>
                  </button>
                  <div className="min-w-0 flex-1">
                    <Select
                      ariaLabel="Плавность перехода"
                      value={kf.easing}
                      options={[...KEYFRAME_EASING_OPTIONS]}
                      onChange={(easing) =>
                        updateClipKeyframeEasing(clip.id, kf.id, easing as KeyframeEasing)
                      }
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Удалить ключ"
                    onClick={() => deleteClipKeyframe(clip.id, kf.id)}
                    className="ui-press ui-focus-ring flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </CollapsibleSection>
  );
}

function ClipMaskSection({ clip }: { clip: TimelineClip }) {
  const mask = normalizeClipMask(clip.mask);
  const drag = useRef<'idle' | 'pending' | 'paused'>('idle');

  const changeField = (patch: Partial<ClipMaskSettings>) => {
    const updated = updateClip(clip.id, { mask: patch });
    // The first change records the original document, then the rest of the drag stays in that Undo step.
    if (updated && drag.current === 'pending') {
      pauseHistory();
      drag.current = 'paused';
    }
  };

  const endDrag = () => {
    if (drag.current === 'paused') resumeHistory();
    drag.current = 'idle';
  };
  const shapeFields = mask.shape === 'linear'
    ? ([['angleDeg', 'Угол', -180, 180, '°']] as const)
    : ([
      ['width', 'Ширина', 5, 150, '%'],
      ['height', 'Высота', 5, 150, '%'],
    ] as const);
  const fields = [
    ['centerX', 'Центр X', -50, 50, '%'],
    ['centerY', 'Центр Y', -50, 50, '%'],
    ...shapeFields,
    ['feather', 'Мягкость', 0, 100, '%'],
  ] as const;

  return (
    <CollapsibleSection title="Маска" defaultOpen={false}>
      <div className="space-y-2">
        <Checkbox
          checked={mask.enabled}
          label="Включить маску"
          onChange={(enabled) => updateClip(clip.id, { mask: { enabled } })}
        />
        {mask.enabled && (
          <>
            <Select
              ariaLabel="Форма маски"
              value={mask.shape}
              options={MASK_SHAPE_OPTIONS}
              onChange={(shape) => updateClip(clip.id, { mask: { shape: shape as MaskShape } })}
            />
            <Checkbox
              checked={mask.invert}
              label="Инвертировать"
              onChange={(invert) => updateClip(clip.id, { mask: { invert } })}
            />
            {fields.map(([field, label, min, max, unit]) => {
              const factor = field === 'angleDeg' ? 1 : 100;
              return (
                <ScrubPill
                  key={field}
                  label={label}
                  value={Math.round(mask[field] * factor)}
                  min={min}
                  max={max}
                  unit={unit}
                  defaultValue={Math.round(DEFAULT_CLIP_MASK[field] * factor)}
                  onChangeStart={() => { drag.current = 'pending'; }}
                  onChange={(value) => changeField({ [field]: value / factor })}
                  onChangeEnd={endDrag}
                />
              );
            })}
          </>
        )}
      </div>
    </CollapsibleSection>
  );
}

export function RightPanelSlot({
  className = '',
  exportFocusSignal = 0,
}: {
  className?: string;
  exportFocusSignal?: number;
}) {
  const docName = useDocumentStore((s) => s.doc.name);
  const sequence = useDocumentStore((s) => s.doc.sequence);
  const exportSettings = useDocumentStore((s) => s.doc.exportSettings);
  const clips = useDocumentStore((s) => s.doc.clips) ?? EMPTY_CLIPS;
  const tracks = useDocumentStore((s) => s.doc.tracks) ?? EMPTY_TRACKS;
  const selectedClipIds = useDocumentStore((s) => s.selectedClipIds) ?? EMPTY_IDS;

  const [tab, setTab] = useState<InspectorTab>('project');
  const [toolchain, setToolchain] = useState<MediaToolchainInfo | null>(null);
  const [exportJobId, setExportJobId] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<ExportProgressEvent | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [pipetteClipId, setPipetteClipId] = useState<string | null>(() =>
    getActivePipetteClipId()
  );
  const [hasStyleCopy, setHasStyleCopy] = useState(() => hasCopiedClipStyle());

  useEffect(() => {
    return subscribePipetteMode(setPipetteClipId);
  }, []);

  const selectedClip = useMemo(() => {
    if (selectedClipIds.length !== 1) return null;
    return clips.find((c) => c.id === selectedClipIds[0]) ?? null;
  }, [clips, selectedClipIds]);

  const trackOptions = useMemo<SelectOption<string>[]>(
    () => tracks.map((t) => ({ value: t.id, label: t.name })),
    [tracks]
  );

  // Автоматически переключаемся на вкладку «Клип» при выборе клипа
  useEffect(() => {
    if (selectedClip) {
      setTab('clip');
    } else if (tab === 'clip') {
      setTab('project');
    }
  }, [selectedClip?.id]);

  useEffect(() => {
    if (exportFocusSignal > 0) {
      setTab('export');
    }
  }, [exportFocusSignal]);

  useEffect(() => {
    let active = true;
    void checkMediaToolchain().then((info) => {
      if (active) setToolchain(info);
    });
    let unsub: (() => void) | undefined;
    void subscribeExportProgress((ev) => {
      if (!active) return;
      setExportProgress(ev);
      if (ev.status !== 'running') {
        setExportJobId(null);
        if (ev.status === 'failed') {
          setExportError(ev.error || 'Ошибка экспорта FFmpeg');
        }
      }
    }).then((fn) => {
      unsub = fn;
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  const handleStartExport = async () => {
    setExportError(null);
    try {
      const state = useDocumentStore.getState();
      const outPath = await pickExportOutputPath(
        state.doc.name.replace(/\s+/g, '_') || 'export',
        state.doc.exportSettings.format
      );
      if (!outPath) return;
      const jobId = await startExportRender(state.doc, outPath);
      setExportJobId(jobId);
      setExportProgress({
        jobId,
        status: 'running',
        progress: 0,
        outTimeSec: 0,
        error: null,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Не удалось запустить экспорт');
    }
  };

  const handleCancelExport = async () => {
    if (!exportJobId) return;
    await cancelExportRender(exportJobId).catch(() => {});
  };

  const clipEffects = selectedClip ? normalizeClipEffects(selectedClip.effects) : null;
  const clipChromaKey = selectedClip ? normalizeChromaKey(selectedClip.chromaKey) : null;
  const clipAnim = selectedClip ? normalizeClipAnimations(selectedClip.animations) : null;
  const clipFade = selectedClip ? normalizeClipFade(selectedClip.fade) : null;
  const clipTransition = selectedClip ? normalizeClipTransition(selectedClip.transitionIn) : null;
  const titleStyle =
    selectedClip && selectedClip.kind === 'title'
      ? normalizeTitleStyle(selectedClip.titleStyle)
      : null;

  const activeTab: InspectorTab = tab === 'clip' && !selectedClip ? 'project' : tab;

  return (
    <aside
      aria-label="Инспектор свойств"
      className={`flex h-full min-h-0 flex-col overflow-hidden rounded-[22px] bg-[var(--bg-panel)] ${className}`}
    >
      <div className="flex items-center gap-1 px-2.5 pb-1.5 pt-2.5">
        <div className="ui-seg-track grid flex-1 grid-cols-3 gap-0.5 rounded-full p-1 text-[11px]">
          <button
            type="button"
            disabled={!selectedClip}
            onClick={() => setTab('clip')}
            className={`ui-focus-ring rounded-full px-2 py-1 font-medium transition-colors disabled:opacity-40 ${
              activeTab === 'clip' ? 'ui-seg-active font-semibold' : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            Клип
          </button>
          <button
            type="button"
            onClick={() => setTab('project')}
            className={`ui-focus-ring rounded-full px-2 py-1 font-medium transition-colors ${
              activeTab === 'project' ? 'ui-seg-active font-semibold' : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            Проект
          </button>
          <button
            type="button"
            onClick={() => setTab('export')}
            className={`ui-focus-ring rounded-full px-2 py-1 font-medium transition-colors ${
              activeTab === 'export' ? 'ui-seg-active font-semibold' : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            Экспорт
          </button>
        </div>
      </div>

      <div className="panel-scroll min-h-0 flex-1 overflow-y-auto">
        {activeTab === 'clip' && selectedClip && clipEffects && clipFade && clipTransition ? (
          <>
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="truncate text-[12px] font-semibold text-paper-ink">
                {selectedClip.name}
              </span>
              <span className="shrink-0 rounded-full bg-ui-control px-2 py-0.5 text-[10px] font-semibold text-paper-muted">
                {CLIP_KIND_LABELS[selectedClip.kind]}
              </span>
            </div>

            {selectedClip.kind !== 'audio' && (
              <div className="flex items-center gap-1 px-3 pb-2">
                <button
                  type="button"
                  onClick={() => {
                    if (copyClipStyle(selectedClip.id)) setHasStyleCopy(true);
                  }}
                  className="ui-press ui-focus-ring flex h-7 flex-1 items-center justify-center gap-1 rounded-full bg-ui-control text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover"
                >
                  <Copy className="h-3 w-3" />
                  <span>Копировать стиль</span>
                </button>
                <button
                  type="button"
                  disabled={!hasStyleCopy}
                  onClick={() => pasteClipStyle([selectedClip.id])}
                  className="ui-press ui-focus-ring flex h-7 flex-1 items-center justify-center rounded-full bg-ui-control text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-35"
                >
                  Вставить стиль
                </button>
              </div>
            )}

            <CollapsibleSection title="Основное">
              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-paper-muted">Название</span>
                  <input
                    type="text"
                    value={selectedClip.name}
                    onChange={(e) => updateClip(selectedClip.id, { name: e.target.value })}
                    className="ui-field h-7 w-full rounded-lg px-2 text-[11.5px] text-paper-ink outline-none"
                  />
                </label>

                {selectedClip.kind === 'title' && (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-paper-muted">Текст титра</span>
                    <input
                      type="text"
                      value={selectedClip.text ?? ''}
                      onChange={(e) => updateClip(selectedClip.id, { text: e.target.value })}
                      className="ui-field h-7 w-full rounded-lg px-2 text-[11.5px] text-paper-ink outline-none"
                    />
                  </label>
                )}

                <div className="space-y-1">
                  <span className="block text-[11px] text-paper-muted">Дорожка</span>
                  <Select
                    ariaLabel="Дорожка клипа"
                    value={selectedClip.trackId}
                    options={trackOptions}
                    onChange={(trackId) => updateClip(selectedClip.id, { trackId })}
                  />
                </div>

                <div className="pt-0.5">
                  <Checkbox
                    label="Скрыть клип"
                    checked={selectedClip.disabled}
                    onChange={(checked) => updateClip(selectedClip.id, { disabled: checked })}
                  />
                </div>
              </div>
            </CollapsibleSection>

            {selectedClip.kind === 'title' && titleStyle && (
              <CollapsibleSection title="Стиль титра">
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {TITLE_STYLE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          updateClip(selectedClip.id, {
                            titleStyle: { ...preset.style },
                          })
                        }
                        className="ui-press ui-focus-ring rounded-full bg-ui-control px-2.5 py-1 text-[10px] font-medium text-paper-ink hover:bg-paper-hover"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="space-y-1">
                      <span className="block text-[11px] text-paper-muted">Шрифт</span>
                      <Select
                        ariaLabel="Шрифт титра"
                        value={titleStyle.fontFamily}
                        options={FONT_FAMILY_OPTIONS}
                        onChange={(fontFamily) =>
                          updateClip(selectedClip.id, {
                            titleStyle: { fontFamily: fontFamily as TitleStyle['fontFamily'] },
                          })
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="block text-[11px] text-paper-muted">Начертание</span>
                      <Select
                        ariaLabel="Начертание шрифта"
                        value={String(titleStyle.fontWeight)}
                        options={FONT_WEIGHT_OPTIONS}
                        onChange={(w) =>
                          updateClip(selectedClip.id, {
                            titleStyle: {
                              fontWeight: Number(w) as TitleStyle['fontWeight'],
                            },
                          })
                        }
                      />
                    </div>
                  </div>

                  <ScrubPill
                    label="Размер"
                    value={titleStyle.fontSizePct}
                    min={2}
                    max={14}
                    step={0.2}
                    decimals={1}
                    unit="%"
                    onChangeStart={() => pauseHistory()}
                    onChange={(fontSizePct) =>
                      updateClip(selectedClip.id, { titleStyle: { fontSizePct } })
                    }
                    onChangeEnd={() => resumeHistory()}
                  />

                  <HexColorRow
                    label="Цвет текста"
                    value={titleStyle.color}
                    onChange={(color) => updateClip(selectedClip.id, { titleStyle: { color } })}
                  />

                  <HexColorRow
                    label="Подложка"
                    value={titleStyle.backgroundColor}
                    onChange={(backgroundColor) =>
                      updateClip(selectedClip.id, { titleStyle: { backgroundColor } })
                    }
                  />

                  <ScrubPill
                    label="Фон подложки"
                    value={Math.round(titleStyle.backgroundOpacity * 100)}
                    min={0}
                    max={100}
                    step={2}
                    decimals={0}
                    unit="%"
                    onChangeStart={() => pauseHistory()}
                    onChange={(val) =>
                      updateClip(selectedClip.id, {
                        titleStyle: { backgroundOpacity: val / 100 },
                      })
                    }
                    onChangeEnd={() => resumeHistory()}
                  />

                  <ScrubPill
                    label="Обводка"
                    value={titleStyle.outlineWidth}
                    min={0}
                    max={10}
                    step={0.5}
                    decimals={1}
                    unit="px"
                    onChangeStart={() => pauseHistory()}
                    onChange={(outlineWidth) =>
                      updateClip(selectedClip.id, { titleStyle: { outlineWidth } })
                    }
                    onChangeEnd={() => resumeHistory()}
                  />

                  <div className="flex flex-wrap gap-3 pt-0.5">
                    <Checkbox
                      label="Тень"
                      checked={titleStyle.shadow}
                      onChange={(shadow) => updateClip(selectedClip.id, { titleStyle: { shadow } })}
                    />
                    <Checkbox
                      label="Акцентная полоса"
                      checked={titleStyle.accentBar}
                      onChange={(accentBar) =>
                        updateClip(selectedClip.id, { titleStyle: { accentBar } })
                      }
                    />
                  </div>
                </div>
              </CollapsibleSection>
            )}

            {(selectedClip.kind === 'video' || selectedClip.kind === 'image') && clipChromaKey && (
              <CollapsibleSection title="Хромакей и фон">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateClip(selectedClip.id, {
                          chromaKey: { enabled: !clipChromaKey.enabled },
                        })
                      }
                      className={`ui-press ui-focus-ring flex h-8 flex-1 items-center justify-center rounded-full text-[11px] font-semibold transition-colors ${
                        clipChromaKey.enabled
                          ? 'bg-[var(--m-primary)] text-[var(--m-on-primary)]'
                          : 'bg-ui-control text-paper-ink hover:bg-paper-hover'
                      }`}
                    >
                      {clipChromaKey.enabled ? 'Хромакей вкл' : 'Убрать цвет фона'}
                    </button>
                    <HintTooltip title="Пипетка: выбрать цвет прямо на кадре" side="top">
                      <button
                        type="button"
                        aria-label="Пипетка по кадру"
                        aria-pressed={pipetteClipId === selectedClip.id}
                        onClick={() =>
                          setActivePipetteClipId(
                            pipetteClipId === selectedClip.id ? null : selectedClip.id
                          )
                        }
                        className={`ui-press ui-focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                          pipetteClipId === selectedClip.id
                            ? 'bg-[var(--m-primary)] text-[var(--m-on-primary)]'
                            : 'bg-ui-control text-paper-ink hover:bg-paper-hover'
                        }`}
                      >
                        <Pipette className="h-3.5 w-3.5" />
                      </button>
                    </HintTooltip>
                  </div>

                  <div className="flex items-center gap-1">
                    {CHROMA_KEY_SWATCHES.map((sw) => {
                      const active =
                        clipChromaKey.color.toLowerCase() === sw.color.toLowerCase();
                      return (
                        <button
                          key={sw.color}
                          type="button"
                          onClick={() =>
                            updateClip(selectedClip.id, {
                              chromaKey: { enabled: true, color: sw.color },
                            })
                          }
                          className={`ui-press ui-focus-ring flex h-7 flex-1 items-center justify-center gap-1 rounded-full text-[10px] font-medium transition-colors ${
                            active
                              ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                              : 'bg-ui-control text-paper-muted hover:text-paper-ink'
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full ring-1 ring-white/20"
                            style={{ backgroundColor: sw.color }}
                          />
                          <span className="truncate">{sw.label.slice(0, 3)}</span>
                        </button>
                      );
                    })}
                  </div>

                  {clipChromaKey.enabled && (
                    <>
                      <HexColorRow
                        label="Цвет"
                        value={clipChromaKey.color}
                        onChange={(color) =>
                          updateClip(selectedClip.id, { chromaKey: { color } })
                        }
                      />
                      <ScrubPill
                        label="Допуск"
                        value={Math.round(clipChromaKey.similarity * 100)}
                        min={5}
                        max={75}
                        step={1}
                        decimals={0}
                        unit="%"
                        onChangeStart={() => pauseHistory()}
                        onChange={(val) =>
                          updateClip(selectedClip.id, {
                            chromaKey: { similarity: val / 100 },
                          })
                        }
                        onChangeEnd={() => resumeHistory()}
                      />
                      <ScrubPill
                        label="Мягкость"
                        value={Math.round(clipChromaKey.blend * 100)}
                        min={0}
                        max={40}
                        step={1}
                        decimals={0}
                        unit="%"
                        onChangeStart={() => pauseHistory()}
                        onChange={(val) =>
                          updateClip(selectedClip.id, {
                            chromaKey: { blend: val / 100 },
                          })
                        }
                        onChangeEnd={() => resumeHistory()}
                      />
                      <ScrubPill
                        label="Без отсвета"
                        value={Math.round(clipChromaKey.spill * 100)}
                        min={0}
                        max={100}
                        step={1}
                        decimals={0}
                        unit="%"
                        onChangeStart={() => pauseHistory()}
                        onChange={(val) =>
                          updateClip(selectedClip.id, {
                            chromaKey: { spill: val / 100 },
                          })
                        }
                        onChangeEnd={() => resumeHistory()}
                      />
                    </>
                  )}

                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateClip(selectedClip.id, {
                          effects: {
                            blendMode:
                              clipEffects.blendMode === 'screen' ? 'normal' : 'screen',
                          },
                        })
                      }
                      className={`ui-press ui-focus-ring flex h-7 flex-1 items-center justify-center rounded-full text-[10.5px] font-medium transition-colors ${
                        clipEffects.blendMode === 'screen'
                          ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                          : 'bg-ui-control text-paper-muted hover:text-paper-ink'
                      }`}
                    >
                      Убрать чёрный (Экран)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateClip(selectedClip.id, { blurFill: !selectedClip.blurFill })
                      }
                      className={`ui-press ui-focus-ring flex h-7 flex-1 items-center justify-center rounded-full text-[10.5px] font-medium transition-colors ${
                        selectedClip.blurFill
                          ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                          : 'bg-ui-control text-paper-muted hover:text-paper-ink'
                      }`}
                    >
                      Размытый фон
                    </button>
                  </div>
                </div>
              </CollapsibleSection>
            )}

            {selectedClip.kind !== 'audio' && <ClipKeyframesSection key={`kf-${selectedClip.id}`} clip={selectedClip} />}
            {selectedClip.kind !== 'audio' && <ClipMaskSection key={selectedClip.id} clip={selectedClip} />}

            {selectedClip.kind !== 'audio' && clipAnim && (
              <CollapsibleSection title="Анимация" defaultOpen={false}>
                <div className="space-y-2">
                  <div className="space-y-1">
                    <span className="block text-[11px] text-paper-muted">Вход</span>
                    <Select
                      ariaLabel="Анимация входа"
                      value={clipAnim.inType}
                      options={[...ANIM_IN_OPTIONS]}
                      onChange={(inType) =>
                        updateClip(selectedClip.id, {
                          animations: { inType: inType as ClipAnimIn },
                        })
                      }
                    />
                  </div>
                  {clipAnim.inType !== 'none' && (
                    <ScrubPill
                      label="Длительность входа"
                      value={clipAnim.inSec}
                      min={0.15}
                      max={2.5}
                      step={0.05}
                      decimals={2}
                      unit="с"
                      onChangeStart={() => pauseHistory()}
                      onChange={(inSec) =>
                        updateClip(selectedClip.id, { animations: { inSec } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                  )}
                  <div className="space-y-1">
                    <span className="block text-[11px] text-paper-muted">Выход</span>
                    <Select
                      ariaLabel="Анимация выхода"
                      value={clipAnim.outType}
                      options={[...ANIM_OUT_OPTIONS]}
                      onChange={(outType) =>
                        updateClip(selectedClip.id, {
                          animations: { outType: outType as ClipAnimOut },
                        })
                      }
                    />
                  </div>
                  {clipAnim.outType !== 'none' && (
                    <ScrubPill
                      label="Длительность выхода"
                      value={clipAnim.outSec}
                      min={0.15}
                      max={2.5}
                      step={0.05}
                      decimals={2}
                      unit="с"
                      onChangeStart={() => pauseHistory()}
                      onChange={(outSec) =>
                        updateClip(selectedClip.id, { animations: { outSec } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                  )}
                  <div className="space-y-1">
                    <span className="block text-[11px] text-paper-muted">Движение</span>
                    <Select
                      ariaLabel="Анимация движения"
                      value={clipAnim.loopType}
                      options={[...ANIM_LOOP_OPTIONS]}
                      onChange={(loopType) =>
                        updateClip(selectedClip.id, {
                          animations: { loopType: loopType as ClipAnimLoop },
                        })
                      }
                    />
                  </div>
                </div>
              </CollapsibleSection>
            )}

            {selectedClip.kind !== 'audio' && (
              <CollapsibleSection title="Эффекты и цвет">
                <div className="space-y-2.5">
                  <div className="space-y-1">
                    <span className="block text-[11px] text-paper-muted">Эффект движения</span>
                    <Select
                      ariaLabel="Эффект движения"
                      value={clipEffects.motionEffect ?? 'none'}
                      options={[...MOTION_EFFECT_OPTIONS]}
                      onChange={(motionEffect) =>
                        updateClip(selectedClip.id, {
                          effects: { motionEffect: motionEffect as MotionEffect },
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-paper-muted">Фильтры</span>
                    {hasActiveEffects(clipEffects) && (
                      <HintTooltip title="Сбросить все эффекты клипа" side="top">
                        <button
                          type="button"
                          onClick={() => resetClipEffects([selectedClip.id])}
                          className="ui-focus-ring flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Сброс</span>
                        </button>
                      </HintTooltip>
                    )}
                  </div>

                  <div className="grid grid-cols-4 gap-1">
                    {EFFECT_PRESETS.map((preset) => {
                      const active = clipEffects.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyEffectPreset([selectedClip.id], preset.id)}
                          className={`ui-focus-ring flex flex-col items-center gap-1 rounded-lg border p-1 transition-colors ${
                            active
                              ? 'border-paper-ink/70 bg-ui-control'
                              : 'border-ui-border-soft bg-ui-control/40 hover:bg-paper-hover'
                          }`}
                        >
                          <span
                            className="h-4 w-full rounded"
                            style={{
                              background: `linear-gradient(135deg, ${preset.swatch[0]}, ${preset.swatch[1]})`,
                            }}
                          />
                          <span className="w-full truncate text-center text-[9.5px] text-paper-ink">
                            {preset.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5 pt-0.5">
                    <ScrubPill
                      label="Экспозиция"
                      value={clipEffects.exposure}
                      min={-100}
                      max={100}
                      step={1}
                      decimals={0}
                      onChangeStart={() => pauseHistory()}
                      onChange={(exposure) =>
                        updateClip(selectedClip.id, { effects: { exposure, presetId: null } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                    <ScrubPill
                      label="Контраст"
                      value={clipEffects.contrast}
                      min={-100}
                      max={100}
                      step={1}
                      decimals={0}
                      onChangeStart={() => pauseHistory()}
                      onChange={(contrast) =>
                        updateClip(selectedClip.id, { effects: { contrast, presetId: null } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                    <ScrubPill
                      label="Насыщенность"
                      value={clipEffects.saturation}
                      min={-100}
                      max={100}
                      step={1}
                      decimals={0}
                      onChangeStart={() => pauseHistory()}
                      onChange={(saturation) =>
                        updateClip(selectedClip.id, { effects: { saturation, presetId: null } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                    <ScrubPill
                      label="Температура"
                      value={clipEffects.temperature}
                      min={-100}
                      max={100}
                      step={1}
                      decimals={0}
                      onChangeStart={() => pauseHistory()}
                      onChange={(temperature) =>
                        updateClip(selectedClip.id, { effects: { temperature, presetId: null } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                    <ScrubPill
                      label="Оттенок"
                      value={clipEffects.hueDeg}
                      min={-180}
                      max={180}
                      step={1}
                      decimals={0}
                      unit="°"
                      onChangeStart={() => pauseHistory()}
                      onChange={(hueDeg) =>
                        updateClip(selectedClip.id, { effects: { hueDeg, presetId: null } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                    <ScrubPill
                      label="Размытие"
                      value={clipEffects.blurPx}
                      min={0}
                      max={24}
                      step={0.5}
                      decimals={1}
                      unit="px"
                      onChangeStart={() => pauseHistory()}
                      onChange={(blurPx) =>
                        updateClip(selectedClip.id, { effects: { blurPx, presetId: null } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                    <ScrubPill
                      label="Виньетка"
                      value={clipEffects.vignette}
                      min={0}
                      max={100}
                      step={1}
                      decimals={0}
                      unit="%"
                      onChangeStart={() => pauseHistory()}
                      onChange={(vignette) =>
                        updateClip(selectedClip.id, { effects: { vignette, presetId: null } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                    <ScrubPill
                      label="Сепия"
                      value={clipEffects.sepia}
                      min={0}
                      max={100}
                      step={1}
                      decimals={0}
                      unit="%"
                      onChangeStart={() => pauseHistory()}
                      onChange={(sepia) =>
                        updateClip(selectedClip.id, { effects: { sepia, presetId: null } })
                      }
                      onChangeEnd={() => resumeHistory()}
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[11px] text-paper-muted">Режим наложения</span>
                    <Select
                      ariaLabel="Режим наложения"
                      value={clipEffects.blendMode}
                      options={[...BLEND_MODE_OPTIONS]}
                      onChange={(blendMode) =>
                        updateClip(selectedClip.id, {
                          effects: { blendMode: blendMode as BlendMode },
                        })
                      }
                    />
                  </div>
                </div>
              </CollapsibleSection>
            )}

            <CollapsibleSection title="Фейды и переход" defaultOpen={false}>
              <div className="space-y-2">
                <ScrubPill
                  label="Появление"
                  value={clipFade.inSec}
                  min={0}
                  max={10}
                  step={0.1}
                  decimals={1}
                  unit="с"
                  onChangeStart={() => pauseHistory()}
                  onChange={(inSec) => updateClip(selectedClip.id, { fade: { inSec } })}
                  onChangeEnd={() => resumeHistory()}
                />
                <ScrubPill
                  label="Затухание"
                  value={clipFade.outSec}
                  min={0}
                  max={10}
                  step={0.1}
                  decimals={1}
                  unit="с"
                  onChangeStart={() => pauseHistory()}
                  onChange={(outSec) => updateClip(selectedClip.id, { fade: { outSec } })}
                  onChangeEnd={() => resumeHistory()}
                />
                {selectedClip.kind !== 'audio' && (
                  <>
                    <div className="space-y-1">
                      <span className="block text-[11px] text-paper-muted">Входной переход</span>
                      <Select
                        ariaLabel="Входной переход"
                        value={clipTransition.type}
                        options={[...TRANSITION_OPTIONS]}
                        onChange={(type) =>
                          updateClip(selectedClip.id, {
                            transitionIn: { type: type as TransitionType },
                          })
                        }
                      />
                    </div>
                    {clipTransition.type !== 'none' && (
                      <>
                        <ScrubPill
                          label="Длительность"
                          value={clipTransition.durationSec}
                          min={0.1}
                          max={5}
                          step={0.1}
                          decimals={1}
                          unit="с"
                          onChangeStart={() => pauseHistory()}
                          onChange={(durationSec) =>
                            updateClip(selectedClip.id, { transitionIn: { durationSec } })
                          }
                          onChangeEnd={() => resumeHistory()}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            applyTransitionToAllCuts(clipTransition, selectedClip.trackId)
                          }
                          className="ui-press ui-focus-ring flex h-7 w-full items-center justify-center rounded-full bg-ui-control text-[11px] font-medium text-paper-ink hover:bg-paper-hover"
                        >
                          Применить ко всем стыкам
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </CollapsibleSection>

            {selectedClip.kind !== 'audio' && (
              <CollapsibleSection title="Положение и размер">
                <div className="space-y-2">
                  <div className="flex items-center gap-1">
                    <HintTooltip title="Повернуть на 90°" side="top">
                      <button
                        type="button"
                        aria-label="Повернуть на 90°"
                        onClick={() =>
                          updateClip(selectedClip.id, {
                            transform: {
                              rotationDeg:
                                ((Math.round(selectedClip.transform.rotationDeg / 90) * 90 + 90) %
                                  360),
                            },
                          })
                        }
                        className="ui-press ui-focus-ring flex h-7 flex-1 items-center justify-center gap-1 rounded-full bg-ui-control text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover"
                      >
                        <RotateCw className="h-3 w-3" />
                        <span>90°</span>
                      </button>
                    </HintTooltip>
                    <HintTooltip title="Отзеркалить по горизонтали" side="top">
                      <button
                        type="button"
                        aria-label="Отзеркалить по горизонтали"
                        aria-pressed={Boolean(selectedClip.flipX)}
                        onClick={() =>
                          updateClip(selectedClip.id, { flipX: !selectedClip.flipX })
                        }
                        className={`ui-press ui-focus-ring flex h-7 w-9 items-center justify-center rounded-full transition-colors ${
                          selectedClip.flipX
                            ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                            : 'bg-ui-control text-paper-ink hover:bg-paper-hover'
                        }`}
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                      </button>
                    </HintTooltip>
                    <HintTooltip title="Отзеркалить по вертикали" side="top">
                      <button
                        type="button"
                        aria-label="Отзеркалить по вертикали"
                        aria-pressed={Boolean(selectedClip.flipY)}
                        onClick={() =>
                          updateClip(selectedClip.id, { flipY: !selectedClip.flipY })
                        }
                        className={`ui-press ui-focus-ring flex h-7 w-9 items-center justify-center rounded-full transition-colors ${
                          selectedClip.flipY
                            ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                            : 'bg-ui-control text-paper-ink hover:bg-paper-hover'
                        }`}
                      >
                        <FlipVertical2 className="h-3.5 w-3.5" />
                      </button>
                    </HintTooltip>
                  </div>
                  <ScrubPill
                    label="Масштаб"
                    value={Math.round(selectedClip.transform.scale * 100)}
                    min={5}
                    max={400}
                    step={1}
                    decimals={0}
                    unit="%"
                    onChangeStart={() => pauseHistory()}
                    onChange={(val) =>
                      updateClip(selectedClip.id, { transform: { scale: val / 100 } })
                    }
                    onChangeEnd={() => resumeHistory()}
                  />
                  <ScrubPill
                    label="Позиция X"
                    value={selectedClip.transform.x}
                    min={-1920}
                    max={1920}
                    step={2}
                    decimals={0}
                    unit="px"
                    onChangeStart={() => pauseHistory()}
                    onChange={(val) =>
                      updateClip(selectedClip.id, { transform: { x: val } })
                    }
                    onChangeEnd={() => resumeHistory()}
                  />
                  <ScrubPill
                    label="Позиция Y"
                    value={selectedClip.transform.y}
                    min={-1080}
                    max={1080}
                    step={2}
                    decimals={0}
                    unit="px"
                    onChangeStart={() => pauseHistory()}
                    onChange={(val) =>
                      updateClip(selectedClip.id, { transform: { y: val } })
                    }
                    onChangeEnd={() => resumeHistory()}
                  />
                  <ScrubPill
                    label="Поворот"
                    value={selectedClip.transform.rotationDeg}
                    min={-180}
                    max={180}
                    step={1}
                    decimals={0}
                    unit="°"
                    onChangeStart={() => pauseHistory()}
                    onChange={(val) =>
                      updateClip(selectedClip.id, { transform: { rotationDeg: val } })
                    }
                    onChangeEnd={() => resumeHistory()}
                  />
                  <ScrubPill
                    label="Прозрачность"
                    value={Math.round(selectedClip.transform.opacity * 100)}
                    min={0}
                    max={100}
                    step={1}
                    decimals={0}
                    unit="%"
                    onChangeStart={() => pauseHistory()}
                    onChange={(val) =>
                      updateClip(selectedClip.id, { transform: { opacity: val / 100 } })
                    }
                    onChangeEnd={() => resumeHistory()}
                  />
                </div>
              </CollapsibleSection>
            )}

            <CollapsibleSection title="Время и скорость" defaultOpen={false}>
              <div className="space-y-2">
                <div className="grid grid-cols-6 gap-1">
                  {SPEED_PRESETS.map((sp) => {
                    const active = Math.abs(selectedClip.speed - sp) < 0.01;
                    return (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => updateClip(selectedClip.id, { speed: sp })}
                        className={`ui-press ui-focus-ring h-6 rounded-full text-[10px] font-semibold tabular-nums transition-colors ${
                          active
                            ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                            : 'bg-ui-control text-paper-muted hover:text-paper-ink'
                        }`}
                      >
                        {sp}×
                      </button>
                    );
                  })}
                </div>
                <ScrubPill
                  label="Скорость"
                  value={selectedClip.speed}
                  min={0.25}
                  max={4}
                  step={0.05}
                  decimals={2}
                  unit="x"
                  onChangeStart={() => pauseHistory()}
                  onChange={(val) => updateClip(selectedClip.id, { speed: val })}
                  onChangeEnd={() => resumeHistory()}
                />
                <ScrubPill
                  label="Начало"
                  value={selectedClip.startSec}
                  min={0}
                  max={3600}
                  step={0.1}
                  decimals={2}
                  unit="с"
                  onChangeStart={() => pauseHistory()}
                  onChange={(val) => updateClip(selectedClip.id, { startSec: val })}
                  onChangeEnd={() => resumeHistory()}
                />
                <ScrubPill
                  label="Длительность"
                  value={selectedClip.durationSec}
                  min={0.05}
                  max={3600}
                  step={0.1}
                  decimals={2}
                  unit="с"
                  onChangeStart={() => pauseHistory()}
                  onChange={(val) => updateClip(selectedClip.id, { durationSec: val })}
                  onChangeEnd={() => resumeHistory()}
                />
                <ScrubPill
                  label="Сдвиг исходника"
                  value={selectedClip.sourceInSec}
                  min={0}
                  max={3600}
                  step={0.1}
                  decimals={2}
                  unit="с"
                  onChangeStart={() => pauseHistory()}
                  onChange={(val) => updateClip(selectedClip.id, { sourceInSec: val })}
                  onChangeEnd={() => resumeHistory()}
                />
              </div>
            </CollapsibleSection>

            {(selectedClip.kind === 'audio' || selectedClip.kind === 'video') && (
              <CollapsibleSection title="Звук">
                <div className="space-y-2">
                  <ScrubPill
                    label="Громкость"
                    value={Math.round(selectedClip.volume * 100)}
                    min={0}
                    max={200}
                    step={2}
                    decimals={0}
                    unit="%"
                    onChangeStart={() => pauseHistory()}
                    onChange={(val) => updateClip(selectedClip.id, { volume: val / 100 })}
                    onChangeEnd={() => resumeHistory()}
                  />
                  <Checkbox
                    label="Выключить звук"
                    checked={selectedClip.muted}
                    onChange={(checked) => updateClip(selectedClip.id, { muted: checked })}
                  />
                </div>
              </CollapsibleSection>
            )}

            <CollapsibleSection title="Цвет и заметка" defaultOpen={false}>
              <div className="space-y-2">
                <HexColorRow
                  label="Цвет"
                  value={selectedClip.color}
                  onChange={(hex) => updateClip(selectedClip.id, { color: hex })}
                />
                <textarea
                  rows={3}
                  value={selectedClip.notes ?? ''}
                  onChange={(e) => updateClip(selectedClip.id, { notes: e.target.value })}
                  placeholder="Заметка к клипу…"
                  className="ui-field w-full resize-none rounded-lg p-2 text-[11px] text-paper-ink outline-none"
                />
              </div>
            </CollapsibleSection>
          </>
        ) : activeTab === 'project' ? (
          <div className="space-y-3 p-3">
            <label className="block space-y-1">
              <span className="text-[11px] text-paper-muted">Название проекта</span>
              <input
                type="text"
                value={docName}
                onChange={(e) => renameDocument(e.target.value)}
                className="ui-field h-8 w-full rounded-lg px-2.5 text-[12px] text-paper-ink outline-none"
              />
            </label>

            <div className="space-y-1">
              <span className="block text-[11px] text-paper-muted">Формат и разрешение</span>
              <Select
                ariaLabel="Формат и разрешение"
                value={`${sequence.width}x${sequence.height}`}
                options={RESOLUTION_PRESETS}
                onChange={(val) => {
                  const [w, h] = val.split('x').map(Number);
                  if (w && h) {
                    updateSequenceSettings({ width: w, height: h });
                    updateExportSettings({ width: w, height: h });
                  }
                }}
              />
            </div>

            <div className="space-y-1">
              <span className="text-[11px] text-paper-muted">Частота кадров (FPS)</span>
              <div className="ui-seg-track grid grid-cols-5 rounded-lg p-0.5">
                {[24, 25, 30, 50, 60].map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    onClick={() => {
                      updateSequenceSettings({ fps });
                      updateExportSettings({ fps });
                    }}
                    className={`ui-focus-ring h-7 rounded-md font-mono text-[11px] tabular-nums transition-colors ${
                      sequence.fps === fps
                        ? 'ui-seg-active font-semibold text-paper-ink'
                        : 'text-paper-muted hover:text-paper-ink'
                    }`}
                  >
                    {fps}
                  </button>
                ))}
              </div>
            </div>

            <HexColorRow
              label="Фон кадра"
              value={sequence.backgroundColor}
              onChange={(hex) => updateSequenceSettings({ backgroundColor: hex })}
            />

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setTab('export')}
                className="ui-cta ui-focus-ring flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[11.5px] font-semibold"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Перейти к экспорту</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 p-3">
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-paper-muted">
                Быстрые пресеты
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {SMART_EXPORT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      updateExportSettings(preset.patch);
                      if (preset.id === 'shorts') {
                        updateSequenceSettings({ width: 1080, height: 1920 });
                      } else if (preset.id === 'yt') {
                        updateSequenceSettings({ width: 1920, height: 1080 });
                      }
                    }}
                    className="ui-press ui-focus-ring flex flex-col items-start rounded-2xl bg-ui-control px-3 py-2 text-left transition-colors hover:bg-paper-hover"
                  >
                    <span className="text-[11px] font-semibold text-paper-ink">
                      {preset.label}
                    </span>
                    <span className="text-[9.5px] text-paper-muted">{preset.sub}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <span className="block text-[11px] text-paper-muted">Формат</span>
                <Select
                  ariaLabel="Формат файла"
                  value={exportSettings.format}
                  options={FORMAT_OPTIONS}
                  onChange={(format) =>
                    updateExportSettings({ format: format as ExportFormat })
                  }
                />
              </div>
              <div className="space-y-1">
                <span className="block text-[11px] text-paper-muted">Видеокодек</span>
                <Select
                  ariaLabel="Видеокодек"
                  value={exportSettings.videoCodec}
                  options={VIDEO_CODEC_OPTIONS}
                  onChange={(videoCodec) =>
                    updateExportSettings({ videoCodec: videoCodec as ExportVideoCodec })
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <span className="block text-[11px] text-paper-muted">Аудиокодек</span>
                <Select
                  ariaLabel="Аудиокодек"
                  value={exportSettings.audioCodec}
                  options={AUDIO_CODEC_OPTIONS}
                  onChange={(audioCodec) =>
                    updateExportSettings({ audioCodec: audioCodec as ExportAudioCodec })
                  }
                />
              </div>
              <div className="space-y-1">
                <span className="block text-[11px] text-paper-muted">Скорость</span>
                <Select
                  ariaLabel="Скорость рендера"
                  value={exportSettings.preset}
                  options={PRESET_OPTIONS}
                  onChange={(preset) =>
                    updateExportSettings({ preset: preset as ExportPreset })
                  }
                />
              </div>
            </div>

            <ScrubPill
              label="Качество (CRF)"
              value={exportSettings.crf}
              min={14}
              max={35}
              step={1}
              decimals={0}
              onChangeStart={() => pauseHistory()}
              onChange={(crf) => updateExportSettings({ crf })}
              onChangeEnd={() => resumeHistory()}
            />

            {exportJobId ? (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-paper-muted">
                  <span>Рендер видео…</span>
                  <span>{Math.round((exportProgress?.progress ?? 0) * 100)}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-ui-control">
                  <div
                    className="h-full bg-paper-ink transition-all"
                    style={{ width: `${Math.round((exportProgress?.progress ?? 0) * 100)}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleCancelExport()}
                  className="ui-press ui-focus-ring flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-paper-border bg-ui-control text-[11.5px] font-medium text-paper-danger hover:bg-paper-hover"
                >
                  <StopIcon className="h-3 w-3" />
                  <span>Отменить экспорт</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!isTauri() || toolchain?.ffmpegAvailable === false}
                onClick={() => void handleStartExport()}
                className="ui-cta ui-focus-ring mt-1 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-[12px] font-semibold disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Сохранить видео</span>
              </button>
            )}

            {exportProgress?.status === 'completed' && !exportJobId && (
              <div className="rounded-lg border border-paper-border bg-ui-control px-2.5 py-2 text-[11px] font-medium text-paper-ink">
                Видео успешно экспортировано.
              </div>
            )}

            {exportError && (
              <div className="rounded-lg border border-paper-danger/40 bg-paper-danger/5 px-2.5 py-2 text-[11px] text-paper-danger">
                {exportError}
              </div>
            )}

            <div className="rounded-lg bg-[var(--bg-chrome)]/60 px-2.5 py-2 text-[11px] text-paper-muted">
              {!isTauri()
                ? 'Экспорт через FFmpeg работает в настольной версии Veylo.'
                : toolchain?.ffmpegAvailable
                  ? 'FFmpeg готов к экспорту.'
                  : 'Установите ffmpeg в системе (PATH), чтобы сохранять видео.'}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
