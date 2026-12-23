import { useEffect, useState } from 'react';
import {
  Film,
  Flag,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Music,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  addClip,
  applyEffectPreset,
  removeAssets,
  removeMarker,
} from '../../core/commands';
import { buildMediaAssetContextMenu, type ContextMenuModel } from '../../core/contextMenu';
import { EFFECT_PRESETS, TITLE_STYLE_PRESETS, type TitleStyle } from '../../core/effects';
import { useDocumentStore } from '../../core/store';
import type {
  ClipTransform,
  MediaAsset,
  MediaAssetKind,
  TimelineClip,
  TimelineMarker,
  TimelineTrack,
} from '../../core/types';
import {
  DRAG_ASSET_MIME,
  DRAG_EFFECT_PRESET_MIME,
  DRAG_GENERATOR_MIME,
  importMediaItems,
  setActiveDragPreview,
} from '../../engine/mediaImport';
import {
  getAssetPreview,
  requestAssetPreview,
  sampleWaveformPeaks,
  subscribeAssetPreviews,
} from '../../engine/mediaThumbnails';
import { playbackEngine } from '../../engine/playbackEngine';
import { formatTimecode } from '../../engine/timelineMath';
import { pickMediaFiles } from '../../platform/io';
import { HintTooltip } from '../HintTooltip';
import { M3LoadingIndicator } from '../controls/M3LoadingIndicator';
import { YtdlpSearchPanel } from './YtdlpSearchPanel';

const EMPTY_ASSETS: readonly MediaAsset[] = [];
const EMPTY_TRACKS: readonly TimelineTrack[] = [];
const EMPTY_CLIPS: readonly TimelineClip[] = [];
const EMPTY_MARKERS: readonly TimelineMarker[] = [];

function formatListTime(sec: number, fps: number): string {
  const timecode = formatTimecode(sec, fps);
  return timecode.slice(0, timecode.lastIndexOf(':')).replace(/^00:/, '');
}

type LeftTab = 'media' | 'search' | 'effects' | 'tracks';

type TitlePreset = {
  id: string;
  label: string;
  text: string;
  durationSec: number;
  titleStyle: Partial<TitleStyle>;
  transform: (seqW: number, seqH: number) => Partial<ClipTransform>;
};

const TITLE_PRESETS: readonly TitlePreset[] = [
  {
    id: 'heading',
    label: 'Заголовок',
    text: 'Главный заголовок',
    durationSec: 4,
    titleStyle: {
      fontFamily: 'Unbounded',
      fontSizePct: 7.5,
      fontWeight: 700,
      align: 'center',
      backgroundOpacity: 0,
      outlineWidth: 0,
      shadow: true,
      accentBar: false,
    },
    transform: () => ({ x: 0, y: 0 }),
  },
  {
    id: 'subtitle',
    label: 'Субтитр',
    text: 'Текст субтитра',
    durationSec: 3.5,
    titleStyle: {
      fontFamily: 'Inter',
      fontSizePct: 3.6,
      fontWeight: 500,
      align: 'center',
      backgroundColor: '#09090b',
      backgroundOpacity: 0.72,
      outlineWidth: 0,
      shadow: false,
      accentBar: false,
    },
    transform: (_seqW, seqH) => ({ x: 0, y: Math.round(seqH * 0.34) }),
  },
  {
    id: 'lower_third',
    label: 'Нижняя плашка',
    text: 'Имя · Должность',
    durationSec: 4,
    titleStyle: {
      fontFamily: 'Lytkin',
      fontSizePct: 4.0,
      fontWeight: 600,
      align: 'left',
      backgroundColor: '#111114',
      backgroundOpacity: 0.86,
      outlineWidth: 0,
      shadow: true,
      accentBar: true,
    },
    transform: (seqW, seqH) => ({
      x: -Math.round(seqW * 0.24),
      y: Math.round(seqH * 0.28),
    }),
  },
];

const BACKDROP_PRESETS = [
  { id: 'midnight', label: 'Тёмный графит', color: '#18181b' },
  { id: 'slate', label: 'Глубокий синий', color: '#1e293b' },
  { id: 'emerald', label: 'Изумрудный', color: '#064e3b' },
  { id: 'crimson', label: 'Бордовый', color: '#4c0519' },
  { id: 'amber', label: 'Тёплый янтарь', color: '#451a03' },
  { id: 'snow', label: 'Светлый фон', color: '#f4f4f6' },
];

function AssetBadgeIcon({ kind }: { kind: MediaAssetKind }) {
  if (kind === 'audio') {
    return <Music className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />;
  }
  if (kind === 'image') {
    return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />;
  }
  return <Film className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />;
}

export function LeftPanelSlot({
  onOpenContextMenu,
  className = '',
}: {
  onOpenContextMenu?: (menu: ContextMenuModel) => void;
  className?: string;
}) {
  const [tab, setTab] = useState<LeftTab>('media');
  const [importing, setImporting] = useState(false);
  const [previewTick, setPreviewTick] = useState(0);

  const assets = useDocumentStore((s) => s.doc.assets) ?? EMPTY_ASSETS;
  const tracks = useDocumentStore((s) => s.doc.tracks) ?? EMPTY_TRACKS;
  const clips = useDocumentStore((s) => s.doc.clips) ?? EMPTY_CLIPS;
  const markers = useDocumentStore((s) => s.doc.markers) ?? EMPTY_MARKERS;
  const selectedClipIds = useDocumentStore((s) => s.selectedClipIds);
  const fps = useDocumentStore((s) => s.doc.sequence.fps);
  const setSelectedClipIds = useDocumentStore((s) => s.setSelectedClipIds);

  useEffect(() => {
    const unsub = subscribeAssetPreviews(() => setPreviewTick((t) => t + 1));
    return unsub;
  }, []);

  useEffect(() => {
    for (const asset of assets) {
      requestAssetPreview(asset);
    }
  }, [assets]);

  const handleImportMedia = async () => {
    setImporting(true);
    try {
      const picked = await pickMediaFiles();
      if (picked.length > 0) {
        await importMediaItems(picked);
      }
    } finally {
      setImporting(false);
    }
  };

  const handleAddAssetAtPlayhead = (asset: MediaAsset) => {
    addClip({
      assetId: asset.id,
      kind: asset.kind,
      name: asset.name,
      startSec: playbackEngine.getTimeSec(),
      durationSec: asset.durationSec,
    });
  };

  // previewTick используется для перерисовки после генерации миниатюр
  void previewTick;

  return (
    <aside
      aria-label="Медиатека и эффекты"
      className={`flex h-full min-h-0 flex-col overflow-hidden rounded-[22px] bg-[var(--bg-panel)] ${className}`}
    >
      <div className="flex items-center gap-1 px-2.5 pb-1.5 pt-2.5">
        <div className="ui-seg-track grid flex-1 grid-cols-4 gap-0.5 rounded-full p-1 text-[10.5px]">
          <button
            type="button"
            onClick={() => setTab('media')}
            className={`ui-focus-ring rounded-full px-1.5 py-1 font-medium transition-colors ${
              tab === 'media' ? 'ui-seg-active font-semibold' : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            Медиа
          </button>
          <button
            type="button"
            onClick={() => setTab('search')}
            className={`ui-focus-ring rounded-full px-1.5 py-1 font-medium transition-colors ${
              tab === 'search' ? 'ui-seg-active font-semibold' : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            Поиск
          </button>
          <button
            type="button"
            onClick={() => setTab('effects')}
            className={`ui-focus-ring rounded-full px-1.5 py-1 font-medium transition-colors ${
              tab === 'effects' ? 'ui-seg-active font-semibold' : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            Эффекты
          </button>
          <button
            type="button"
            onClick={() => setTab('tracks')}
            className={`ui-focus-ring rounded-full px-1.5 py-1 font-medium transition-colors ${
              tab === 'tracks' ? 'ui-seg-active font-semibold' : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            Слои
          </button>
        </div>
      </div>

      {tab === 'search' && <YtdlpSearchPanel />}

      {tab === 'media' && (
        <div className="panel-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5">
          <button
            type="button"
            disabled={importing}
            onClick={() => void handleImportMedia()}
            className="ui-cta ui-focus-ring flex h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-[12px] font-semibold disabled:opacity-50"
          >
            {importing ? (
              <M3LoadingIndicator size={16} strokeWidth={2.6} label="Импорт" />
            ) : (
              <Upload className="h-3.5 w-3.5" strokeWidth={2} />
            )}
            <span>{importing ? 'Импорт…' : 'Импорт медиафайлов'}</span>
          </button>

          {assets.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-3xl bg-[var(--bg-shell)] px-4 py-8 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ui-control text-paper-muted">
                <FolderPlus className="h-5 w-5" strokeWidth={1.6} />
              </div>
              <div className="text-[12px] font-medium text-paper-ink">Медиатека пуста</div>
              <p className="max-w-[210px] text-[11px] leading-relaxed text-paper-muted">
                Перетащите видео, фото или аудио прямо в окно или нажмите «Импорт медиафайлов».
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex items-center justify-between px-1 text-[10px] text-paper-muted">
                <span>Файлы ({assets.length})</span>
                <span>Перетащите на таймлайн</span>
              </div>
              {assets.map((asset) => {
                const preview = getAssetPreview(asset);
                return (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_ASSET_MIME, asset.id);
                      e.dataTransfer.effectAllowed = 'copy';
                      setActiveDragPreview({
                        label: asset.name,
                        durationSec: asset.durationSec,
                        kind: 'asset',
                      });
                    }}
                    onDragEnd={() => setActiveDragPreview(null)}
                    onDoubleClick={() => handleAddAssetAtPlayhead(asset)}
                    onContextMenu={(e) => {
                      if (!onOpenContextMenu) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onOpenContextMenu(
                        buildMediaAssetContextMenu(e.clientX, e.clientY, {
                          assetName: asset.name,
                          onAddToTimeline: () => handleAddAssetAtPlayhead(asset),
                          onDelete: () => removeAssets([asset.id]),
                        })
                      );
                    }}
                    className="group flex cursor-grab items-center gap-2.5 rounded-2xl px-1.5 py-1.5 transition-colors hover:bg-paper-hover active:cursor-grabbing"
                  >
                    {/* Визуальное превью файла */}
                    <div className="relative h-10 w-16 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-seg-track)]">
                      {preview?.thumbnailUrl ? (
                        <img
                          src={preview.thumbnailUrl}
                          alt={asset.name}
                          draggable={false}
                          loading="eager"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      ) : preview?.status === 'loading' ? (
                        <div className="flex h-full w-full items-center justify-center">
                          <M3LoadingIndicator size={16} strokeWidth={2.5} label="Загрузка превью" />
                        </div>
                      ) : asset.kind === 'audio' && preview?.waveformPeaks ? (
                        <div className="flex h-full w-full items-center justify-center gap-[1.5px] px-1.5">
                          {sampleWaveformPeaks(preview.waveformPeaks, 18).map((peak, i) => (
                            <span
                              key={i}
                              className="w-[2px] rounded-full bg-[var(--m-primary)]/75"
                              style={{ height: `${Math.round(peak * 78)}%` }}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <AssetBadgeIcon kind={asset.kind} />
                        </div>
                      )}
                      <span className="absolute bottom-0.5 right-0.5 rounded-full bg-black/75 px-1.5 py-[1px] text-[8.5px] font-semibold tabular-nums text-white">
                        {formatListTime(asset.durationSec, fps)}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-medium text-paper-ink">
                        {asset.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-paper-muted">
                        <AssetBadgeIcon kind={asset.kind} />
                        <span className="font-mono tabular-nums">
                          {asset.width && asset.height
                            ? `${asset.width}×${asset.height}`
                            : asset.kind === 'audio'
                              ? 'Аудио'
                              : 'Медиа'}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      <HintTooltip title="Добавить на таймлайн" side="top">
                        <button
                          type="button"
                          aria-label={`Добавить ${asset.name} на таймлайн`}
                          onClick={() => handleAddAssetAtPlayhead(asset)}
                          className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-ink"
                        >
                          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                        </button>
                      </HintTooltip>
                      <HintTooltip title="Удалить из медиатеки" side="top">
                        <button
                          type="button"
                          aria-label={`Удалить ${asset.name}`}
                          onClick={() => removeAssets([asset.id])}
                          className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-paper-danger/15 hover:text-paper-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </HintTooltip>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'effects' && (
        <div className="panel-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-2.5">
          <div>
            <div className="mb-1.5 flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                <Sparkles className="h-3 w-3" strokeWidth={1.8} />
                <span>Цветовые эффекты</span>
              </div>
              <span className="text-[10px] text-paper-muted">
                {selectedClipIds.length > 0 ? 'Клик — применить' : 'Перетащите на клип'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {EFFECT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_EFFECT_PRESET_MIME, preset.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => {
                    if (selectedClipIds.length > 0) {
                      applyEffectPreset(selectedClipIds, preset.id);
                    }
                  }}
                  className="ui-focus-ring group flex flex-col gap-1.5 rounded-2xl bg-[var(--bg-shell)] p-1.5 text-left transition-colors hover:bg-paper-hover"
                >
                  <div
                    className="h-7 w-full rounded-xl"
                    style={{
                      background: `linear-gradient(135deg, ${preset.swatch[0]} 0%, ${preset.swatch[1]} 100%)`,
                    }}
                  />
                  <span className="truncate px-0.5 text-[11px] font-medium text-paper-ink">
                    {preset.name}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-ui-border-soft pt-3">
            <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
              <Type className="h-3 w-3" strokeWidth={1.8} />
              <span>Титры</span>
            </div>
            <div className="mb-1.5 flex flex-wrap gap-1">
              {TITLE_STYLE_PRESETS.map((tp) => (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() =>
                    addClip({
                      kind: 'title',
                      name: tp.label,
                      text: tp.text,
                      startSec: playbackEngine.getTimeSec(),
                      durationSec: 3.5,
                      titleStyle: { ...tp.style },
                    })
                  }
                  className="ui-press ui-focus-ring rounded-full bg-ui-control px-2.5 py-1 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover"
                >
                  {tp.label}
                </button>
              ))}
            </div>
            <div className="space-y-0.5">
              {TITLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    const { width: seqW, height: seqH } =
                      useDocumentStore.getState().doc.sequence;
                    e.dataTransfer.setData(
                      DRAG_GENERATOR_MIME,
                      JSON.stringify({
                        kind: 'title',
                        name: preset.label,
                        text: preset.text,
                        durationSec: preset.durationSec,
                        titleStyle: preset.titleStyle,
                        transform: preset.transform(seqW, seqH),
                      })
                    );
                    e.dataTransfer.effectAllowed = 'copy';
                    setActiveDragPreview({
                      label: preset.label,
                      durationSec: preset.durationSec,
                      kind: 'title',
                    });
                  }}
                  onDragEnd={() => setActiveDragPreview(null)}
                  onClick={() => {
                    const { width: seqW, height: seqH } =
                      useDocumentStore.getState().doc.sequence;
                    addClip({
                      kind: 'title',
                      name: preset.label,
                      text: preset.text,
                      startSec: playbackEngine.getTimeSec(),
                      durationSec: preset.durationSec,
                      titleStyle: preset.titleStyle,
                      transform: preset.transform(seqW, seqH),
                    });
                  }}
                  className="ui-focus-ring flex h-8 w-full items-center justify-between rounded-lg px-2 text-left text-[11.5px] text-paper-ink transition-colors hover:bg-paper-hover"
                >
                  <span className="truncate">{preset.label}</span>
                  <Plus className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-ui-border-soft pt-3">
            <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
              <Square className="h-3 w-3" strokeWidth={1.8} />
              <span>Цветовые фоны</span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {BACKDROP_PRESETS.map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(
                      DRAG_GENERATOR_MIME,
                      JSON.stringify({
                        kind: 'color',
                        name: bg.label,
                        color: bg.color,
                        durationSec: 5,
                      })
                    );
                    e.dataTransfer.effectAllowed = 'copy';
                    setActiveDragPreview({
                      label: bg.label,
                      durationSec: 5,
                      kind: 'color',
                    });
                  }}
                  onDragEnd={() => setActiveDragPreview(null)}
                  onClick={() =>
                    addClip({
                      kind: 'color',
                      name: bg.label,
                      color: bg.color,
                      startSec: playbackEngine.getTimeSec(),
                      durationSec: 5,
                    })
                  }
                  className="ui-focus-ring flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-paper-ink transition-colors hover:bg-paper-hover"
                >
                  <span
                    className="h-3.5 w-3.5 shrink-0 rounded border border-paper-border"
                    style={{ backgroundColor: bg.color }}
                  />
                  <span className="truncate">{bg.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'tracks' && (
        <div className="panel-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2.5">
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
              <Layers className="h-3 w-3" strokeWidth={1.8} />
              <span>Дорожки ({tracks.length})</span>
            </div>
            <div className="space-y-2">
              {tracks.map((track) => {
                const trackClips = clips
                  .filter((c) => c.trackId === track.id)
                  .sort((a, b) => a.startSec - b.startSec);
                return (
                  <div key={track.id} className="space-y-0.5">
                    <div className="flex items-center justify-between px-1.5 py-0.5 text-[11px] font-medium text-paper-muted">
                      <span className="truncate">{track.name}</span>
                      <span className="font-mono text-[10px] tabular-nums">{trackClips.length}</span>
                    </div>
                    {trackClips.length === 0 ? (
                      <div className="px-2 py-0.5 text-[10.5px] text-paper-muted/60">Пусто</div>
                    ) : (
                      trackClips.map((clip) => (
                        <button
                          key={clip.id}
                          type="button"
                          onClick={() => {
                            setSelectedClipIds([clip.id]);
                            playbackEngine.seek(clip.startSec);
                          }}
                          className={`ui-focus-ring flex w-full items-center justify-between gap-2 rounded-full px-2.5 py-1 text-left text-[11px] transition-colors ${
                            selectedClipIds.includes(clip.id)
                              ? 'bg-[var(--m-primary-container)] font-semibold text-[var(--m-on-primary-container)]'
                              : 'text-paper-ink hover:bg-paper-hover'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: clip.color }}
                            />
                            <span className="truncate">{clip.name}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-paper-muted">
                            {formatListTime(clip.startSec, fps)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-ui-border-soft pt-2.5">
            <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
              <Flag className="h-3 w-3" strokeWidth={1.8} />
              <span>Маркеры ({markers.length})</span>
            </div>
            {markers.length === 0 ? (
              <div className="px-1.5 text-[11px] text-paper-muted">
                Нажмите M, чтобы поставить маркер на таймлайне.
              </div>
            ) : (
              <div className="space-y-0.5">
                {markers.map((marker) => (
                  <div
                    key={marker.id}
                    className="group flex items-center justify-between gap-1 rounded-md px-2 py-1 hover:bg-paper-hover"
                  >
                    <button
                      type="button"
                      onClick={() => playbackEngine.seek(marker.timeSec)}
                      className="ui-focus-ring flex min-w-0 flex-1 items-center gap-2 text-left text-[11px] text-paper-ink"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: marker.color }}
                      />
                      <span className="truncate">{marker.label}</span>
                      <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-paper-muted">
                        {formatListTime(marker.timeSec, fps)}
                      </span>
                    </button>
                    <HintTooltip title="Удалить маркер" side="top">
                      <button
                        type="button"
                        aria-label={`Удалить маркер ${marker.label}`}
                        onClick={() => removeMarker(marker.id)}
                        className="ui-focus-ring flex h-5 w-5 items-center justify-center rounded text-paper-muted opacity-0 hover:text-paper-danger group-hover:opacity-100 group-focus-within:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </HintTooltip>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
