import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlignHorizontalSpaceBetween,
  AudioLines,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Flag,
  Lock,
  Magnet,
  Maximize2,
  Minus,
  Plus,
  Scissors,
  Snowflake,
  Sparkles,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import {
  addClip,
  addMarker,
  addTrack,
  applyEffectPreset,
  closeTrackGaps,
  copyClips,
  cutClips,
  duplicateClips,
  extractAudioFromClip,
  hasClipboardClips,
  insertFreezeFrame,
  moveClipsBatch,
  pasteClipsAtTime,
  removeClips,
  removeTrack,
  replaceClipSnapshots,
  resetClipEffects,
  rippleDeleteClips,
  splitClipAtTime,
  splitClipsAtPlayhead,
  trimClip,
  updateClip,
  updateTrack,
  type ClipSnapshot,
} from '../../core/commands';
import { captureViewportFrameDataUrl } from '../../core/uiActions';
import { importMediaItems } from '../../engine/mediaImport';
import { pickMediaFiles } from '../../platform/io';
import {
  buildClipContextMenu,
  buildTimelineLaneContextMenu,
  buildTrackContextMenu,
  type ContextMenuModel,
} from '../../core/contextMenu';
import { getContrastTextColor, hasActiveEffects, type TitleStyle } from '../../core/effects';
import { pauseHistory, resumeHistory, useDocumentStore } from '../../core/store';
import {
  createDefaultTransform,
  type ClipTransform,
  type MediaAsset,
  type TimelineClip,
  type TimelineMarker,
  type TimelineTrack,
} from '../../core/types';
import {
  DRAG_ASSET_MIME,
  DRAG_EFFECT_PRESET_MIME,
  DRAG_GENERATOR_MIME,
  getActiveDragPreview,
  setActiveDragPreview,
} from '../../engine/mediaImport';
import {
  getAssetPreview,
  requestAssetPreview,
  subscribeAssetPreviews,
} from '../../engine/mediaThumbnails';
import { playbackEngine } from '../../engine/playbackEngine';
import {
  getProjectDurationSec,
  snapRangeSec,
  snapTimeSecDetailed,
} from '../../engine/timelineMath';
import { Slider } from '../controls/Slider';
import { HintTooltip } from '../HintTooltip';

const EMPTY_ASSETS: readonly MediaAsset[] = [];
const EMPTY_TRACKS: readonly TimelineTrack[] = [];
const EMPTY_CLIPS: readonly TimelineClip[] = [];
const EMPTY_MARKERS: readonly TimelineMarker[] = [];
const TRACK_HEADER_WIDTH = 176;
const RULER_HEIGHT = 24;
const TIMELINE_START_INSET = 12;

function formatRulerTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const TITLE_FONTS: readonly TitleStyle['fontFamily'][] = [
  'Inter',
  'Lytkin',
  'Unbounded',
  'JetBrains Mono',
];
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function readTitleStyle(raw: Record<string, unknown>): Partial<TitleStyle> | undefined {
  const style: Partial<TitleStyle> = {};
  if (
    typeof raw.fontFamily === 'string' &&
    TITLE_FONTS.includes(raw.fontFamily as TitleStyle['fontFamily'])
  ) {
    style.fontFamily = raw.fontFamily as TitleStyle['fontFamily'];
  }
  if (typeof raw.fontSizePct === 'number' && Number.isFinite(raw.fontSizePct)) {
    style.fontSizePct = Math.max(2, Math.min(14, raw.fontSizePct));
  }
  if (
    raw.fontWeight === 400 ||
    raw.fontWeight === 500 ||
    raw.fontWeight === 600 ||
    raw.fontWeight === 700
  ) {
    style.fontWeight = raw.fontWeight;
  }
  if (typeof raw.color === 'string' && HEX_COLOR_RE.test(raw.color)) {
    style.color = raw.color;
  }
  if (raw.align === 'left' || raw.align === 'center' || raw.align === 'right') {
    style.align = raw.align;
  }
  if (typeof raw.backgroundColor === 'string' && HEX_COLOR_RE.test(raw.backgroundColor)) {
    style.backgroundColor = raw.backgroundColor;
  }
  if (typeof raw.backgroundOpacity === 'number' && Number.isFinite(raw.backgroundOpacity)) {
    style.backgroundOpacity = Math.max(0, Math.min(1, raw.backgroundOpacity));
  }
  if (typeof raw.outlineColor === 'string' && HEX_COLOR_RE.test(raw.outlineColor)) {
    style.outlineColor = raw.outlineColor;
  }
  if (typeof raw.outlineWidth === 'number' && Number.isFinite(raw.outlineWidth)) {
    style.outlineWidth = Math.max(0, Math.min(12, raw.outlineWidth));
  }
  if (typeof raw.shadow === 'boolean') style.shadow = raw.shadow;
  if (typeof raw.accentBar === 'boolean') style.accentBar = raw.accentBar;
  return Object.keys(style).length > 0 ? style : undefined;
}

function readTransform(raw: Record<string, unknown>): Partial<ClipTransform> | undefined {
  const tr: Partial<ClipTransform> = {};
  if (typeof raw.x === 'number' && Number.isFinite(raw.x)) {
    tr.x = Math.max(-100000, Math.min(100000, raw.x));
  }
  if (typeof raw.y === 'number' && Number.isFinite(raw.y)) {
    tr.y = Math.max(-100000, Math.min(100000, raw.y));
  }
  if (typeof raw.scale === 'number' && Number.isFinite(raw.scale)) {
    tr.scale = Math.max(0.05, Math.min(8, raw.scale));
  }
  if (typeof raw.rotationDeg === 'number' && Number.isFinite(raw.rotationDeg)) {
    tr.rotationDeg = Math.max(-360, Math.min(360, raw.rotationDeg));
  }
  if (typeof raw.opacity === 'number' && Number.isFinite(raw.opacity)) {
    tr.opacity = Math.max(0, Math.min(1, raw.opacity));
  }
  return Object.keys(tr).length > 0 ? tr : undefined;
}

export function BottomPanelSlot({
  collapsed,
  height,
  onToggleCollapse,
  onResizePointerDown,
  onResetHeight,
  onOpenContextMenu,
  zoomToFitSignal = 0,
  className = '',
}: {
  collapsed: boolean;
  height: number;
  onToggleCollapse: () => void;
  onResizePointerDown: (e: React.PointerEvent) => void;
  onResetHeight: () => void;
  onOpenContextMenu?: (menu: ContextMenuModel) => void;
  zoomToFitSignal?: number;
  className?: string;
}) {
  const assets = useDocumentStore((s) => s.doc.assets) ?? EMPTY_ASSETS;
  const tracks = useDocumentStore((s) => s.doc.tracks) ?? EMPTY_TRACKS;
  const clips = useDocumentStore((s) => s.doc.clips) ?? EMPTY_CLIPS;
  const markers = useDocumentStore((s) => s.doc.markers) ?? EMPTY_MARKERS;
  const selectedClipIds = useDocumentStore((s) => s.selectedClipIds);
  const activeTool = useDocumentStore((s) => s.activeTool);
  const pxPerSec = useDocumentStore((s) => s.timelinePxPerSec);
  const snapEnabled = useDocumentStore((s) => s.snapEnabled);
  const setTimelinePxPerSec = useDocumentStore((s) => s.setTimelinePxPerSec);
  const setSnapEnabled = useDocumentStore((s) => s.setSnapEnabled);
  const setSelectedClipIds = useDocumentStore((s) => s.setSelectedClipIds);
  const toggleSelectedClipId = useDocumentStore((s) => s.toggleSelectedClipId);

  const playheadRef = useRef<HTMLDivElement | null>(null);
  const lanesRef = useRef<HTMLDivElement | null>(null);
  const trackHeadersRef = useRef<HTMLDivElement | null>(null);
  const tracksContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingZoomAnchorRef = useRef<{ anchorTime: number; cursorX: number } | null>(null);
  const pxPerSecRef = useRef(pxPerSec);
  pxPerSecRef.current = pxPerSec;

  const [dropGhost, setDropGhost] = useState<{
    trackId: string;
    startSec: number;
    durationSec: number;
    label: string;
  } | null>(null);
  const [effectDropClipId, setEffectDropClipId] = useState<string | null>(null);
  const [snapGuideSec, setSnapGuideSec] = useState<number | null>(null);
  const [previewTick, setPreviewTick] = useState(0);

  const assetsById = useMemo(() => {
    const map = new Map<string, MediaAsset>();
    for (const a of assets) map.set(a.id, a);
    return map;
  }, [assets]);

  useEffect(() => {
    const unsub = subscribeAssetPreviews(() => setPreviewTick((t) => t + 1));
    return unsub;
  }, []);

  useEffect(() => {
    for (const asset of assets) {
      requestAssetPreview(asset);
    }
  }, [assets]);

  const timelineDurationSec = useMemo(() => {
    let maxEnd = 0;
    for (const clip of clips) {
      if (clip.disabled) continue;
      maxEnd = Math.max(maxEnd, clip.startSec + Math.max(0, clip.durationSec));
    }
    for (const marker of markers) {
      maxEnd = Math.max(maxEnd, marker.timeSec);
    }
    return Math.max(20, Math.ceil(Math.max(4, maxEnd) + 8));
  }, [clips, markers]);

  const timelineWidthPx = Math.max(720, Math.round(timelineDurationSec * pxPerSec));

  // 60 fps playhead + auto-scroll follow — прямая мутация DOM через translate3d БЕЗ React ре-рендеров!
  useEffect(() => {
    const updatePlayhead = (timeSec: number) => {
      const el = playheadRef.current;
      if (!el) return;
      const x = Math.max(0, timeSec * pxPerSecRef.current);
      el.style.transform = `translate3d(${x}px, 0, 0)`;

      const scroller = lanesRef.current;
      if (scroller && playbackEngine.getTransport().playing) {
        const viewLeft = scroller.scrollLeft;
        const viewRight = viewLeft + scroller.clientWidth;
        const scrollX = x + TIMELINE_START_INSET;
        if (scrollX > viewRight - 48 || scrollX < viewLeft) {
          scroller.scrollLeft = Math.max(0, scrollX - scroller.clientWidth * 0.25);
        }
      }
    };
    const unsub = playbackEngine.subscribeTime(updatePlayhead, true);
    return unsub;
  }, [collapsed]);

  useEffect(() => {
    const el = playheadRef.current;
    if (!el) return;
    el.style.transform = `translate3d(${playbackEngine.getTimeSec() * pxPerSec}px, 0, 0)`;
  }, [pxPerSec, collapsed]);

  useLayoutEffect(() => {
    const pending = pendingZoomAnchorRef.current;
    if (!pending) return;
    pendingZoomAnchorRef.current = null;
    const scroller = lanesRef.current;
    if (!scroller) return;
    scroller.scrollLeft = Math.max(0, TIMELINE_START_INSET + pending.anchorTime * pxPerSec - pending.cursorX);
  }, [pxPerSec]);

  const rulerStepSec = pxPerSec >= 100 ? 1 : pxPerSec >= 45 ? 2 : 5;
  const rulerTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let s = 0; s <= timelineDurationSec; s += rulerStepSec) {
      ticks.push(s);
    }
    return ticks;
  }, [timelineDurationSec, rulerStepSec]);

  const clientXToTimeSec = (clientX: number): number => {
    const lanes = lanesRef.current;
    if (!lanes) return 0;
    const rect = lanes.getBoundingClientRect();
    const x = clientX - rect.left + lanes.scrollLeft - TIMELINE_START_INSET;
    return Math.max(0, x / pxPerSecRef.current);
  };

  const clientYToTrackId = (clientY: number): string | null => {
    const container = tracksContainerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    const relY = clientY - rect.top;
    let acc = 0;
    const currentTracks = useDocumentStore.getState().doc.tracks;
    for (const track of currentTracks) {
      if (relY >= acc && relY < acc + track.heightPx) {
        return track.id;
      }
      acc += track.heightPx;
    }
    return currentTracks[currentTracks.length - 1]?.id ?? null;
  };

  const seekFromClientX = (clientX: number) => {
    playbackEngine.seek(clientXToTimeSec(clientX));
  };

  const handleZoomToFit = () => {
    const lanes = lanesRef.current;
    const doc = useDocumentStore.getState().doc;
    const dur = Math.max(4, getProjectDurationSec(doc));
    const availW = lanes ? Math.max(320, lanes.clientWidth - 48) : 640;
    const fitted = Math.max(16, Math.min(200, Math.round(availW / dur)));
    pendingZoomAnchorRef.current = null;
    setTimelinePxPerSec(fitted);
    if (lanes) lanes.scrollLeft = 0;
  };

  useEffect(() => {
    if (zoomToFitSignal > 0) {
      handleZoomToFit();
    }
  }, [zoomToFitSignal]);

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    seekFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => seekFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleTimelinePanStart = (e: React.PointerEvent) => {
    const lanes = lanesRef.current;
    if (!lanes) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startScrollLeft = lanes.scrollLeft;
    const startScrollTop = lanes.scrollTop;
    const onMove = (ev: PointerEvent) => {
      lanes.scrollLeft = Math.max(0, startScrollLeft - (ev.clientX - startX));
      lanes.scrollTop = Math.max(0, startScrollTop - (ev.clientY - startY));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleClipDragStart = (e: React.PointerEvent, clip: TimelineClip) => {
    if (e.button === 1 || (e.button === 0 && activeTool === 'hand')) {
      handleTimelinePanStart(e);
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();

    if (activeTool === 'zoom') {
      const step = e.altKey ? -20 : 20;
      setTimelinePxPerSec(Math.max(16, Math.min(200, pxPerSec + step)));
      return;
    }

    if (activeTool === 'razor') {
      splitClipAtTime(clip.id, clientXToTimeSec(e.clientX));
      return;
    }

    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const currentSel = useDocumentStore.getState().selectedClipIds;
    if (!currentSel.includes(clip.id) || additive) {
      toggleSelectedClipId(clip.id, additive);
    }

    const dragIds = useDocumentStore.getState().selectedClipIds.includes(clip.id)
      ? [...useDocumentStore.getState().selectedClipIds]
      : [clip.id];
    const initialMap = new Map<string, { startSec: number; trackId: string }>();
    for (const c of useDocumentStore.getState().doc.clips) {
      if (dragIds.includes(c.id)) {
        initialMap.set(c.id, { startSec: c.startSec, trackId: c.trackId });
      }
    }

    const startClientX = e.clientX;
    const originStart = clip.startSec;
    const originTrackId = clip.trackId;
    let moved = false;
    let lastMoves: Array<{ id: string; startSec: number; trackId?: string }> = [];

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX;
      const hoverTrack = clientYToTrackId(ev.clientY);
      const trackChanged = dragIds.length === 1 && hoverTrack && hoverTrack !== originTrackId;
      if (!moved && Math.abs(dx) < 3 && !trackChanged) return;
      if (!moved) {
        moved = true;
        pauseHistory();
      }
      const state = useDocumentStore.getState();
      const rawNext = Math.max(0, originStart + dx / pxPerSecRef.current);
      const snap = snapRangeSec(state.doc, rawNext, clip.durationSec, {
        playheadSec: playbackEngine.getTimeSec(),
        excludeClipIds: dragIds,
        thresholdSec: 8 / pxPerSecRef.current,
        enabled: state.snapEnabled && !ev.altKey,
      });
      setSnapGuideSec(snap.guideSec);
      const snapped = snap.startSec;
      const deltaSec = snapped - originStart;

      lastMoves = dragIds.map((id) => {
        const init = initialMap.get(id);
        return {
          id,
          startSec: Math.max(0, (init?.startSec ?? originStart) + deltaSec),
          ...(dragIds.length === 1 && hoverTrack ? { trackId: hoverTrack } : {}),
        };
      });
      moveClipsBatch(lastMoves);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setSnapGuideSec(null);
      if (moved && lastMoves.length > 0) {
        resumeHistory();
        const revertMoves = dragIds.map((id) => {
          const init = initialMap.get(id)!;
          return { id, startSec: init.startSec, trackId: init.trackId };
        });
        pauseHistory();
        moveClipsBatch(revertMoves);
        resumeHistory();
        moveClipsBatch(lastMoves);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleTrimStart = (
    e: React.PointerEvent,
    clip: TimelineClip,
    edge: 'left' | 'right'
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const ripple = activeTool === 'trim';
    const startClientX = e.clientX;
    const origStart = clip.startSec;
    const origDur = clip.durationSec;
    const trackClipsSnapshot: ClipSnapshot[] = useDocumentStore
      .getState()
      .doc.clips.filter((c) => c.trackId === clip.trackId)
      .map((c) => ({
        id: c.id,
        startSec: c.startSec,
        durationSec: c.durationSec,
        sourceInSec: c.sourceInSec,
        trackId: c.trackId,
      }));
    let dragged = false;
    let lastSnapped = edge === 'left' ? origStart : origStart + origDur;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX;
      if (!dragged && Math.abs(dx) < 2) return;
      if (!dragged) {
        dragged = true;
        pauseHistory();
      }
      replaceClipSnapshots(trackClipsSnapshot);
      const state = useDocumentStore.getState();
      const baseTime = edge === 'left' ? origStart : origStart + origDur;
      const rawEdge = Math.max(0, baseTime + dx / pxPerSecRef.current);
      const snap = snapTimeSecDetailed(state.doc, rawEdge, {
        playheadSec: playbackEngine.getTimeSec(),
        excludeClipIds: [clip.id],
        thresholdSec: 8 / pxPerSecRef.current,
        enabled: state.snapEnabled && !ev.altKey,
      });
      setSnapGuideSec(snap.guideSec);
      lastSnapped = snap.timeSec;
      trimClip(clip.id, edge, lastSnapped, { ripple });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setSnapGuideSec(null);
      if (!dragged) return;
      const currentClips = useDocumentStore.getState().doc.clips;
      const changed = trackClipsSnapshot.some((snap) => {
        const c = currentClips.find((item) => item.id === snap.id);
        return (
          !c ||
          c.startSec !== snap.startSec ||
          c.durationSec !== snap.durationSec ||
          c.sourceInSec !== snap.sourceInSec ||
          c.trackId !== snap.trackId
        );
      });
      replaceClipSnapshots(trackClipsSnapshot);
      resumeHistory();
      if (changed) {
        trimClip(clip.id, edge, lastSnapped, { ripple });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleSplitAtPlayhead = () => {
    splitClipsAtPlayhead(playbackEngine.getTimeSec());
  };

  const handleLaneDragOver = (e: React.DragEvent, track: TimelineTrack) => {
    const types = e.dataTransfer.types;
    if (!types.includes(DRAG_ASSET_MIME) && !types.includes(DRAG_GENERATOR_MIME)) return;
    if (track.locked) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';

    const rawSec = clientXToTimeSec(e.clientX);
    const state = useDocumentStore.getState();
    const snap = snapTimeSecDetailed(state.doc, rawSec, {
      playheadSec: playbackEngine.getTimeSec(),
      thresholdSec: 8 / pxPerSecRef.current,
      enabled: state.snapEnabled,
    });
    setSnapGuideSec(snap.guideSec);
    const preview = getActiveDragPreview();
    setDropGhost({
      trackId: track.id,
      startSec: snap.timeSec,
      durationSec: preview?.durationSec ?? 4,
      label: preview?.label ?? (types.includes(DRAG_ASSET_MIME) ? 'Медиафайл' : 'Новый клип'),
    });
  };

  const handleLaneDrop = (e: React.DragEvent, track: TimelineTrack) => {
    setDropGhost(null);
    setActiveDragPreview(null);
    setSnapGuideSec(null);
    if (track.locked) return;

    const rawSec = clientXToTimeSec(e.clientX);
    const state = useDocumentStore.getState();
    const snapped = snapTimeSecDetailed(state.doc, rawSec, {
      playheadSec: playbackEngine.getTimeSec(),
      thresholdSec: 8 / pxPerSecRef.current,
      enabled: state.snapEnabled,
    }).timeSec;

    const assetId = e.dataTransfer.getData(DRAG_ASSET_MIME);
    if (assetId) {
      e.preventDefault();
      const asset = state.doc.assets.find((a) => a.id === assetId);
      if (asset) {
        addClip({
          assetId: asset.id,
          trackId: track.id,
          kind: asset.kind,
          name: asset.name,
          startSec: snapped,
          durationSec: asset.durationSec,
        });
      }
      return;
    }

    const genRaw = e.dataTransfer.getData(DRAG_GENERATOR_MIME);
    if (genRaw) {
      e.preventDefault();
      try {
        const payload = JSON.parse(genRaw) as {
          kind: 'title' | 'color';
          name?: string;
          text?: string;
          color?: string;
          durationSec?: number;
          titleStyle?: unknown;
          transform?: unknown;
        };
        const titleStyle =
          payload.titleStyle && typeof payload.titleStyle === 'object'
            ? readTitleStyle(payload.titleStyle as Record<string, unknown>)
            : undefined;
        const transform =
          payload.transform && typeof payload.transform === 'object'
            ? readTransform(payload.transform as Record<string, unknown>)
            : undefined;
        addClip({
          trackId: track.id,
          kind: payload.kind,
          name: payload.name,
          text: payload.text,
          color: payload.color,
          startSec: snapped,
          durationSec: payload.durationSec ?? 4,
          ...(titleStyle ? { titleStyle } : {}),
          ...(transform ? { transform } : {}),
        });
      } catch {
        // Ignore malformed drag data
      }
    }
  };

  void previewTick;

  const laneCursor =
    activeTool === 'hand'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'zoom'
        ? 'cursor-zoom-in'
        : activeTool === 'razor'
          ? 'cursor-crosshair'
          : 'cursor-default';

  return (
    <section
      aria-label="Таймлайн"
      style={{ height }}
      className={`relative flex shrink-0 flex-col overflow-hidden rounded-[22px] bg-[var(--bg-panel)] ${className}`}
    >
      {!collapsed && (
        <div
          role="separator"
          aria-orientation="horizontal"
          onPointerDown={onResizePointerDown}
          onDoubleClick={onResetHeight}
          className="absolute inset-x-4 top-0 z-20 h-1.5 cursor-ns-resize rounded-full hover:bg-[var(--m-primary)]/35"
        />
      )}

      <header
        role="toolbar"
        aria-label="Панель инструментов"
        className="flex h-11 shrink-0 items-center justify-between gap-2 px-3"
      >
        <div className="flex items-center gap-1.5">
          <HintTooltip title="Разрезать в позиции курсора" shortcut="Ctrl+B" side="top">
            <button
              type="button"
              aria-label="Разрезать клип"
              onClick={handleSplitAtPlayhead}
              className="ui-press ui-focus-ring flex h-7 items-center gap-1.5 rounded-full bg-ui-control px-3 text-[11.5px] font-medium text-paper-ink hover:bg-paper-hover"
            >
              <Scissors className="h-3.5 w-3.5 text-[var(--m-primary)]" strokeWidth={1.9} />
              <span className="hidden sm:inline">Разрезать</span>
            </button>
          </HintTooltip>
          <HintTooltip title="Удалить выбранные клипы" shortcut="Del" side="top">
            <button
              type="button"
              disabled={selectedClipIds.length === 0}
              aria-label="Удалить выбранные клипы"
              onClick={() => removeClips(selectedClipIds)}
              className="ui-press ui-focus-ring flex h-7 w-7 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-danger/20 hover:text-paper-danger disabled:opacity-35 disabled:hover:bg-ui-control disabled:hover:text-paper-muted"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
          </HintTooltip>

          <span className="mx-0.5 h-4 w-px bg-ui-control" />

          <HintTooltip title="Добавить видеодорожку" side="top">
            <button
              type="button"
              onClick={() => addTrack({ kind: 'video' })}
              className="ui-press ui-focus-ring flex h-7 items-center gap-1 rounded-full bg-ui-control px-2.5 text-[11px] font-medium text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <Plus className="h-3 w-3" />
              <span>Видео</span>
            </button>
          </HintTooltip>
          <HintTooltip title="Добавить аудиодорожку" side="top">
            <button
              type="button"
              onClick={() => addTrack({ kind: 'audio' })}
              className="ui-press ui-focus-ring flex h-7 items-center gap-1 rounded-full bg-ui-control px-2.5 text-[11px] font-medium text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <Plus className="h-3 w-3" />
              <span>Аудио</span>
            </button>
          </HintTooltip>
          <HintTooltip title="Добавить титр в позиции курсора" side="top">
            <button
              type="button"
              onClick={() =>
                addClip({
                  kind: 'title',
                  name: 'Титр',
                  text: 'Новый титр',
                  startSec: playbackEngine.getTimeSec(),
                  durationSec: 3.5,
                })
              }
              className="ui-press ui-focus-ring flex h-7 items-center gap-1 rounded-full bg-ui-control px-2.5 text-[11px] font-medium text-paper-ink hover:bg-paper-hover"
            >
              <Type className="h-3 w-3" />
              <span className="hidden lg:inline">Титр</span>
            </button>
          </HintTooltip>
          <HintTooltip title="Стоп-кадр на 2.5 с в позиции курсора" side="top">
            <button
              type="button"
              aria-label="Стоп-кадр"
              disabled={selectedClipIds.length !== 1}
              onClick={() => {
                const cid = selectedClipIds[0];
                const clip = clips.find((c) => c.id === cid);
                if (!clip || clip.kind !== 'video') return;
                const dataUrl = captureViewportFrameDataUrl();
                if (!dataUrl) return;
                insertFreezeFrame({
                  sourceClipId: clip.id,
                  atSec: playbackEngine.getTimeSec(),
                  imageDataUrl: dataUrl,
                  durationSec: 2.5,
                });
              }}
              className="ui-press ui-focus-ring flex h-7 items-center gap-1 rounded-full bg-ui-control px-2.5 text-[11px] font-medium text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-35"
            >
              <Snowflake className="h-3 w-3" />
              <span className="hidden xl:inline">Стоп-кадр</span>
            </button>
          </HintTooltip>
          <HintTooltip title="Вытащить звук из выбранного видео" side="top">
            <button
              type="button"
              aria-label="Вытащить звук"
              disabled={selectedClipIds.length !== 1}
              onClick={() => {
                const cid = selectedClipIds[0];
                if (cid) extractAudioFromClip(cid);
              }}
              className="ui-press ui-focus-ring flex h-7 items-center gap-1 rounded-full bg-ui-control px-2.5 text-[11px] font-medium text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-35"
            >
              <AudioLines className="h-3 w-3" />
              <span className="hidden xl:inline">Звук</span>
            </button>
          </HintTooltip>
          <HintTooltip title="Закрыть пустоты между видеоклипами" side="top">
            <button
              type="button"
              aria-label="Закрыть дыры"
              onClick={() => closeTrackGaps()}
              className="ui-press ui-focus-ring flex h-7 w-7 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <AlignHorizontalSpaceBetween className="h-3.5 w-3.5" />
            </button>
          </HintTooltip>
          <HintTooltip title="Поставить маркер" shortcut="M" side="top">
            <button
              type="button"
              aria-label="Поставить маркер"
              onClick={() => addMarker({ timeSec: playbackEngine.getTimeSec() })}
              className="ui-press ui-focus-ring flex h-7 w-7 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <Flag className="h-3 w-3" strokeWidth={1.85} />
            </button>
          </HintTooltip>
          <HintTooltip title="Магнитная привязка" description="Удерживайте Alt для временного отключения" side="top">
            <button
              type="button"
              aria-label="Магнитная привязка"
              aria-pressed={snapEnabled}
              onClick={() => setSnapEnabled(!snapEnabled)}
              className={`ui-press ui-focus-ring flex h-7 w-7 items-center justify-center rounded-full ${
                snapEnabled
                  ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                  : 'bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
              }`}
            >
              <Magnet className="h-3 w-3" strokeWidth={1.9} />
            </button>
          </HintTooltip>
        </div>

        <div className="flex items-center gap-1.5">
          {!collapsed && (
            <div className="flex items-center gap-1.5">
              <HintTooltip title="Вписать весь монтаж" shortcut="Shift+Z" side="top">
                <button
                  type="button"
                  aria-label="Вписать весь монтаж"
                  onClick={handleZoomToFit}
                  className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </HintTooltip>
              <button
                type="button"
                aria-label="Уменьшить масштаб таймлайна"
                onClick={() => setTimelinePxPerSec(Math.max(16, pxPerSec - 16))}
                className="ui-focus-ring flex h-5 w-5 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
              >
                <Minus className="h-3 w-3" />
              </button>
              <div className="w-24">
                <Slider
                  ariaLabel="Масштаб таймлайна"
                  min={16}
                  max={200}
                  step={4}
                  value={pxPerSec}
                  onChange={setTimelinePxPerSec}
                  formatValue={(v) => `${Math.round(v)} px/с`}
                />
              </div>
              <button
                type="button"
                aria-label="Увеличить масштаб таймлайна"
                onClick={() => setTimelinePxPerSec(Math.min(200, pxPerSec + 16))}
                className="ui-focus-ring flex h-5 w-5 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          )}
          <HintTooltip title={collapsed ? 'Развернуть таймлайн' : 'Свернуть таймлайн'} side="top">
            <button
              type="button"
              aria-label={collapsed ? 'Развернуть таймлайн' : 'Свернуть таймлайн'}
              onClick={onToggleCollapse}
              className="ui-press ui-focus-ring flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              {collapsed ? (
                <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>
          </HintTooltip>
        </div>
      </header>

      {!collapsed && (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Левая колонка заголовков дорожек */}
          <div
            style={{ width: TRACK_HEADER_WIDTH }}
            className="flex shrink-0 flex-col border-r border-ui-border-soft bg-paper-bg/50"
          >
            <div
              style={{ height: RULER_HEIGHT }}
              className="flex shrink-0 items-center justify-between border-b border-ui-border-soft px-2.5 font-mono text-[10px] tabular-nums text-paper-muted"
            >
              <span>{tracks.length} дор.</span>
              <span>{clips.length} клип.</span>
            </div>
            <div
              ref={trackHeadersRef}
              onWheel={(e) => {
                const lanes = lanesRef.current;
                if (!lanes) return;
                lanes.scrollTop = Math.max(0, lanes.scrollTop + e.deltaY);
              }}
              className="min-h-0 flex-1 overflow-hidden"
            >
              {tracks.map((track) => (
                <div
                  key={track.id}
                  style={{ height: track.heightPx }}
                  onContextMenu={(e) => {
                    if (!onOpenContextMenu) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onOpenContextMenu(
                      buildTrackContextMenu(e.clientX, e.clientY, {
                        trackName: track.name,
                        muted: track.muted,
                        solo: track.solo,
                        hidden: track.hidden,
                        locked: track.locked,
                        canDelete: tracks.length > 1,
                        isAudio: track.kind === 'audio',
                        onAddVideoTrack: () => addTrack({ kind: 'video' }),
                        onAddOverlayTrack: () => addTrack({ kind: 'overlay' }),
                        onAddAudioTrack: () => addTrack({ kind: 'audio' }),
                        onToggleMute: () => updateTrack(track.id, { muted: !track.muted }),
                        onToggleSolo: () => updateTrack(track.id, { solo: !track.solo }),
                        onToggleHidden: () => updateTrack(track.id, { hidden: !track.hidden }),
                        onToggleLocked: () => updateTrack(track.id, { locked: !track.locked }),
                        onDeleteTrack: () => removeTrack(track.id),
                      })
                    );
                  }}
                  className="group flex items-center justify-between gap-1 border-b border-ui-border-soft/70 px-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-medium text-paper-ink">
                      {track.name}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <HintTooltip title="Заглушить дорожку" side="top">
                      <button
                        type="button"
                        aria-label={`Заглушить ${track.name}`}
                        aria-pressed={track.muted}
                        onClick={() => updateTrack(track.id, { muted: !track.muted })}
                        className={`ui-focus-ring flex h-5 w-5 items-center justify-center rounded font-mono text-[9px] font-bold transition-colors ${
                          track.muted
                            ? 'bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
                            : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                        }`}
                      >
                        M
                      </button>
                    </HintTooltip>
                    <HintTooltip title="Соло дорожки" side="top">
                      <button
                        type="button"
                        aria-label={`Соло ${track.name}`}
                        aria-pressed={track.solo}
                        onClick={() => updateTrack(track.id, { solo: !track.solo })}
                        className={`ui-focus-ring flex h-5 w-5 items-center justify-center rounded font-mono text-[9px] font-bold transition-colors ${
                          track.solo
                            ? 'bg-ui-control text-paper-ink ring-1 ring-inset ring-paper-ink/80'
                            : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                        }`}
                      >
                        S
                      </button>
                    </HintTooltip>
                    {track.kind !== 'audio' && (
                      <HintTooltip
                        title={track.hidden ? 'Показать дорожку' : 'Скрыть дорожку'}
                        side="top"
                      >
                        <button
                          type="button"
                          aria-label={track.hidden ? 'Показать дорожку' : 'Скрыть дорожку'}
                          aria-pressed={track.hidden}
                          onClick={() => updateTrack(track.id, { hidden: !track.hidden })}
                          className={`ui-focus-ring flex h-5 w-5 items-center justify-center rounded transition-colors ${
                            track.hidden
                              ? 'bg-ui-control text-paper-ink'
                              : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                          }`}
                        >
                          {track.hidden ? (
                            <EyeOff className="h-3 w-3" />
                          ) : (
                            <Eye className="h-3 w-3" />
                          )}
                        </button>
                      </HintTooltip>
                    )}
                    <HintTooltip
                      title={track.locked ? 'Разблокировать' : 'Заблокировать'}
                      side="top"
                    >
                      <button
                        type="button"
                        aria-label={track.locked ? 'Разблокировать дорожку' : 'Заблокировать дорожку'}
                        aria-pressed={track.locked}
                        onClick={() => updateTrack(track.id, { locked: !track.locked })}
                        className={`ui-focus-ring flex h-5 w-5 items-center justify-center rounded transition-colors ${
                          track.locked
                            ? 'bg-ui-control text-paper-ink'
                            : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                        }`}
                      >
                        {track.locked ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Unlock className="h-3 w-3" />
                        )}
                      </button>
                    </HintTooltip>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Правая прокручиваемая область таймлайна + playhead */}
          <div
            ref={lanesRef}
            onScroll={(e) => {
              const headers = trackHeadersRef.current;
              if (headers) headers.scrollTop = e.currentTarget.scrollTop;
            }}
            onWheel={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const scroller = lanesRef.current;
                const dir = e.deltaY < 0 ? 1 : -1;
                const nextPxPerSec = Math.max(16, Math.min(200, pxPerSec + dir * 12));
                if (scroller && nextPxPerSec !== pxPerSec) {
                  const rect = scroller.getBoundingClientRect();
                  const cursorX = e.clientX - rect.left;
                  const anchorTime = Math.max(0, (scroller.scrollLeft + cursorX - TIMELINE_START_INSET) / pxPerSec);
                  pendingZoomAnchorRef.current = { anchorTime, cursorX };
                }
                setTimelinePxPerSec(nextPxPerSec);
              }
            }}
            onDragLeave={(e) => {
              if (!lanesRef.current?.contains(e.relatedTarget as Node)) {
                setDropGhost(null);
                setEffectDropClipId(null);
                setSnapGuideSec(null);
              }
            }}
            className={`timeline-scroll relative min-h-0 flex-1 overflow-auto select-none ${laneCursor}`}
          >
            <div style={{ width: timelineWidthPx, marginLeft: TIMELINE_START_INSET }} className="relative min-h-full">
              {/* Линейка времени */}
              <div
                style={{ height: RULER_HEIGHT }}
                onPointerDown={handleRulerPointerDown}
                className="sticky top-0 z-10 cursor-ew-resize border-b border-ui-border-soft bg-paper-panel/95 backdrop-blur"
              >
                {rulerTicks.map((sec) => (
                  <div
                    key={sec}
                    style={{ left: sec * pxPerSec }}
                    className="pointer-events-none absolute inset-y-0 flex flex-col justify-between border-l border-ui-border-soft/80 pl-1"
                  >
                    <span className="font-mono text-[9.5px] tabular-nums text-paper-muted">
                      {formatRulerTime(sec)}
                    </span>
                  </div>
                ))}
                {markers.map((marker) => (
                  <HintTooltip
                    key={marker.id}
                    title={marker.label}
                    description={formatRulerTime(marker.timeSec)}
                    side="top"
                  >
                    <button
                      type="button"
                      aria-label={`Маркер ${marker.label}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        playbackEngine.seek(marker.timeSec);
                      }}
                      style={{
                        left: marker.timeSec * pxPerSec - 4,
                        backgroundColor: marker.color,
                      }}
                      className="absolute bottom-0.5 h-2 w-2 rotate-45 rounded-[1px] ring-1 ring-black/50"
                    />
                  </HintTooltip>
                ))}
              </div>

              {/* Дорожки и клипы */}
              <div ref={tracksContainerRef}>
                {tracks.map((track) => {
                  const trackClips = clips.filter((c) => c.trackId === track.id);
                  const isDropTarget = dropGhost?.trackId === track.id;
                  return (
                    <div
                      key={track.id}
                      style={{ height: track.heightPx }}
                      onDragOver={(e) => handleLaneDragOver(e, track)}
                      onDrop={(e) => handleLaneDrop(e, track)}
                      onPointerDown={(e) => {
                        if (e.button === 1 || (e.button === 0 && activeTool === 'hand')) {
                          handleTimelinePanStart(e);
                          return;
                        }
                        if (e.button === 0 && activeTool === 'zoom') {
                          const step = e.altKey ? -20 : 20;
                          setTimelinePxPerSec(Math.max(16, Math.min(200, pxPerSec + step)));
                          return;
                        }
                        if (
                          e.target === e.currentTarget &&
                          e.button === 0 &&
                          activeTool !== 'razor' &&
                          activeTool !== 'hand' &&
                          activeTool !== 'zoom'
                        ) {
                          seekFromClientX(e.clientX);
                        }
                      }}
                      onContextMenu={(e) => {
                        if (!onOpenContextMenu) return;
                        e.preventDefault();
                        e.stopPropagation();
                        const clickSec = clientXToTimeSec(e.clientX);
                        onOpenContextMenu(
                          buildTimelineLaneContextMenu(e.clientX, e.clientY, {
                            canPaste: hasClipboardClips(),
                            onPasteHere: () => pasteClipsAtTime(clickSec),
                            onAddTitleHere: () =>
                              addClip({
                                trackId: track.id,
                                kind: 'title',
                                startSec: clickSec,
                                durationSec: 4,
                                text: 'Новый титр',
                              }),
                            onAddColorHere: () =>
                              addClip({
                                trackId: track.id,
                                kind: 'color',
                                startSec: clickSec,
                                durationSec: 5,
                                color: '#1e293b',
                              }),
                            onAddMarkerHere: () => addMarker({ timeSec: clickSec }),
                            onZoomToFit: handleZoomToFit,
                          })
                        );
                      }}
                      className={`relative border-b border-ui-border-soft/60 ${
                        track.hidden || track.muted ? 'opacity-50' : ''
                      } ${
                        track.kind === 'audio'
                          ? 'bg-ui-control/30'
                          : 'bg-ui-control/20'
                      }`}
                    >
                      {isDropTarget && dropGhost && (
                        <div
                          style={{
                            left: dropGhost.startSec * pxPerSec,
                            width: Math.max(40, dropGhost.durationSec * pxPerSec),
                          }}
                          className="pointer-events-none absolute inset-y-1 z-10 flex items-center rounded-md border border-dashed border-paper-ink/60 bg-ui-control/90 px-2 text-[10px] font-medium text-paper-ink"
                        >
                          <span className="truncate">{dropGhost.label}</span>
                        </div>
                      )}

                      {trackClips.map((clip) => {
                        const leftPx = clip.startSec * pxPerSec;
                        const widthPx = Math.max(16, clip.durationSec * pxPerSec);
                        const selected = selectedClipIds.includes(clip.id);
                        const asset = clip.assetId ? assetsById.get(clip.assetId) : undefined;
                        const preview = asset ? getAssetPreview(asset) : null;
                        const clipEffectsActive = hasActiveEffects(clip.effects);
                        const isEffectHover = effectDropClipId === clip.id;
                        const textColor = preview?.thumbnailUrl
                          ? '#f8fafc'
                          : getContrastTextColor(clip.color);

                        const fadeInPx = Math.min(
                          widthPx * 0.45,
                          Math.max(
                            clip.fade?.inSec ?? 0,
                            clip.transitionIn && clip.transitionIn.type !== 'none'
                              ? clip.transitionIn.durationSec
                              : 0
                          ) * pxPerSec
                        );
                        const fadeOutPx = Math.min(
                          widthPx * 0.45,
                          (clip.fade?.outSec ?? 0) * pxPerSec
                        );

                        return (
                          <div
                            key={clip.id}
                            role="button"
                            tabIndex={0}
                            aria-label={`${clip.name}, ${clip.durationSec.toFixed(1)} сек`}
                            aria-selected={selected}
                            onPointerDown={(e) => handleClipDragStart(e, clip)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedClipIds([clip.id]);
                              } else if (e.key === 'Delete' || e.key === 'Backspace') {
                                e.preventDefault();
                                removeClips([clip.id]);
                              }
                            }}
                            onDragOver={(e) => {
                              if (e.dataTransfer.types.includes(DRAG_EFFECT_PRESET_MIME)) {
                                e.preventDefault();
                                e.stopPropagation();
                                e.dataTransfer.dropEffect = 'copy';
                                setEffectDropClipId(clip.id);
                              }
                            }}
                            onDragLeave={() => {
                              if (effectDropClipId === clip.id) setEffectDropClipId(null);
                            }}
                            onDrop={(e) => {
                              const presetId = e.dataTransfer.getData(DRAG_EFFECT_PRESET_MIME);
                              if (presetId) {
                                e.preventDefault();
                                e.stopPropagation();
                                setEffectDropClipId(null);
                                applyEffectPreset([clip.id], presetId);
                              }
                            }}
                            onContextMenu={(e) => {
                              if (!onOpenContextMenu) return;
                              e.preventDefault();
                              e.stopPropagation();
                              const sel = selectedClipIds.includes(clip.id)
                                ? selectedClipIds
                                : [clip.id];
                              if (!selectedClipIds.includes(clip.id)) {
                                setSelectedClipIds([clip.id]);
                              }
                              const playhead = playbackEngine.getTimeSec();
                              const canSplit =
                                playhead > clip.startSec + 0.05 &&
                                playhead < clip.startSec + clip.durationSec - 0.05;
                              onOpenContextMenu(
                                buildClipContextMenu(e.clientX, e.clientY, {
                                  clipName: clip.name,
                                  count: sel.length,
                                  muted: clip.muted,
                                  disabled: clip.disabled,
                                  hasEffects: clipEffectsActive,
                                  canSplit,
                                  onSplit: () => splitClipAtTime(clip.id, playhead),
                                  onDuplicate: () => duplicateClips(sel),
                                  onCopy: () => copyClips(sel),
                                  onCut: () => cutClips(sel),
                                  onToggleMute: () => {
                                    for (const id of sel) updateClip(id, { muted: !clip.muted });
                                  },
                                  onToggleDisable: () => {
                                    for (const id of sel)
                                      updateClip(id, { disabled: !clip.disabled });
                                  },
                                  onResetEffects: () => resetClipEffects(sel),
                                  onResetTransform: () => {
                                    for (const id of sel)
                                      updateClip(id, { transform: createDefaultTransform() });
                                  },
                                  onRippleDelete: () => rippleDeleteClips(sel),
                                  onDelete: () => removeClips(sel),
                                })
                              );
                            }}
                            style={{
                              left: leftPx,
                              width: widthPx,
                              backgroundColor: clip.color,
                              color: textColor,
                            }}
                            className={`ui-focus-ring group/clip absolute inset-y-1 flex items-center overflow-hidden rounded-[10px] px-2.5 text-[10.5px] font-medium ${
                              activeTool === 'razor'
                                ? 'cursor-crosshair'
                                : activeTool === 'hand'
                                  ? 'cursor-grab'
                                  : activeTool === 'zoom'
                                    ? 'cursor-zoom-in'
                                    : 'cursor-grab active:cursor-grabbing'
                            } ${
                              isEffectHover
                                ? 'ring-2 ring-[var(--m-primary)]'
                                : selected
                                  ? 'ring-2 ring-[var(--m-primary)]'
                                  : 'opacity-92 hover:opacity-100'
                            } ${clip.disabled ? 'opacity-35 line-through' : ''}`}
                          >
                            {/* Миниатюра видео / изображения */}
                            {preview?.thumbnailUrl && (
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 opacity-55"
                                style={{
                                  backgroundImage: `url(${preview.thumbnailUrl})`,
                                  backgroundSize: 'auto 100%',
                                  backgroundRepeat: 'repeat-x',
                                }}
                              />
                            )}
                            {preview?.thumbnailUrl && (
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/55 via-black/25 to-black/45"
                              />
                            )}

                            {/* Волна аудио */}
                            {clip.kind === 'audio' && preview?.waveformPeaks && (
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 flex items-center gap-[2px] px-1 opacity-35"
                              >
                                {preview.waveformPeaks.map((peak, idx) => (
                                  <span
                                    key={idx}
                                    className="flex-1 rounded-full bg-current"
                                    style={{ height: `${Math.round(peak * 82)}%` }}
                                  />
                                ))}
                              </div>
                            )}
                            {/* Тонкая полоса волны аудиодорожки видео */}
                            {clip.kind === 'video' &&
                              asset?.hasAudio &&
                              preview?.waveformPeaks && (
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[22%] items-end gap-[1px] px-1 opacity-30"
                                >
                                  {preview.waveformPeaks.map((peak, idx) => (
                                    <span
                                      key={idx}
                                      className="min-w-0 flex-1 rounded-t-[1px] bg-current"
                                      style={{ height: `${Math.round(peak * 100)}%` }}
                                    />
                                  ))}
                                </div>
                              )}

                            {/* Визуальные индикаторы фейдов */}
                            {fadeInPx > 2 && (
                              <div
                                aria-hidden="true"
                                style={{ width: fadeInPx }}
                                className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-black/45 to-transparent"
                              />
                            )}
                            {fadeOutPx > 2 && (
                              <div
                                aria-hidden="true"
                                style={{ width: fadeOutPx }}
                                className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-black/45 to-transparent"
                              />
                            )}

                            {/* Левый handle тримминга */}
                            <div
                              onPointerDown={(e) => handleTrimStart(e, clip, 'left')}
                              className={`absolute inset-y-0 left-0 z-10 transition-colors ${
                                activeTool === 'trim'
                                  ? 'w-2.5 cursor-col-resize border-r border-black/25 bg-white/30 hover:bg-white/60'
                                  : 'w-2 cursor-ew-resize bg-white/0 hover:bg-white/40'
                              }`}
                            />

                            <span className="pointer-events-none relative z-[1] flex min-w-0 items-center gap-1 truncate drop-shadow-sm">
                              {clipEffectsActive && (
                                <Sparkles className="h-2.5 w-2.5 shrink-0 opacity-90" strokeWidth={2.2} />
                              )}
                              <span className="truncate">{clip.name}</span>
                            </span>

                            {/* Уголки фейда прямо на клипе (потяни к центру) */}
                            <div
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                const startX = e.clientX;
                                const initIn = clip.fade?.inSec ?? 0;
                                pauseHistory();
                                const onMove = (ev: PointerEvent) => {
                                  const deltaSec = (ev.clientX - startX) / Math.max(8, pxPerSec);
                                  const nextIn = Math.max(
                                    0,
                                    Math.min(clip.durationSec * 0.5, Number((initIn + deltaSec).toFixed(2)))
                                  );
                                  updateClip(clip.id, { fade: { inSec: nextIn } });
                                };
                                const onUp = () => {
                                  resumeHistory();
                                  window.removeEventListener('pointermove', onMove);
                                  window.removeEventListener('pointerup', onUp);
                                };
                                window.addEventListener('pointermove', onMove);
                                window.addEventListener('pointerup', onUp);
                              }}
                              aria-label="Плавное появление"
                              className="absolute top-1 z-20 h-2.5 w-2.5 cursor-ew-resize rounded-full bg-white/85 opacity-0 transition-opacity hover:scale-125 group-hover/clip:opacity-100"
                              style={{ left: Math.max(4, fadeInPx - 4) }}
                            />
                            <div
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                const startX = e.clientX;
                                const initOut = clip.fade?.outSec ?? 0;
                                pauseHistory();
                                const onMove = (ev: PointerEvent) => {
                                  const deltaSec = (startX - ev.clientX) / Math.max(8, pxPerSec);
                                  const nextOut = Math.max(
                                    0,
                                    Math.min(clip.durationSec * 0.5, Number((initOut + deltaSec).toFixed(2)))
                                  );
                                  updateClip(clip.id, { fade: { outSec: nextOut } });
                                };
                                const onUp = () => {
                                  resumeHistory();
                                  window.removeEventListener('pointermove', onMove);
                                  window.removeEventListener('pointerup', onUp);
                                };
                                window.addEventListener('pointermove', onMove);
                                window.addEventListener('pointerup', onUp);
                              }}
                              aria-label="Плавное затухание"
                              className="absolute top-1 z-20 h-2.5 w-2.5 cursor-ew-resize rounded-full bg-white/85 opacity-0 transition-opacity hover:scale-125 group-hover/clip:opacity-100"
                              style={{ right: Math.max(4, fadeOutPx - 4) }}
                            />

                            {/* Правый handle тримминга */}
                            <div
                              onPointerDown={(e) => handleTrimStart(e, clip, 'right')}
                              className={`absolute inset-y-0 right-0 z-10 transition-colors ${
                                activeTool === 'trim'
                                  ? 'w-2.5 cursor-col-resize border-l border-black/25 bg-white/30 hover:bg-white/60'
                                  : 'w-2 cursor-ew-resize bg-white/0 hover:bg-white/40'
                              }`}
                            />
                          </div>
                        );
                      })}
                      {track.kind === 'video' && (
                        <button
                          type="button"
                          aria-label="Добавить файл в конец дорожки"
                          onClick={() => {
                            void pickMediaFiles().then(async (picked) => {
                              if (picked.length === 0) return;
                              const assets = await importMediaItems(picked);
                              let cursor = trackClips.reduce(
                                (max, c) => Math.max(max, c.startSec + c.durationSec),
                                0
                              );
                              for (const asset of assets) {
                                addClip({
                                  trackId: track.id,
                                  assetId: asset.id,
                                  kind: asset.kind,
                                  name: asset.name,
                                  startSec: cursor,
                                  durationSec: asset.durationSec,
                                });
                                cursor += asset.durationSec;
                              }
                            });
                          }}
                          style={{
                            left:
                              trackClips.reduce(
                                (max, c) => Math.max(max, c.startSec + c.durationSec),
                                0
                              ) *
                                pxPerSec +
                              8,
                          }}
                          className="ui-press ui-focus-ring absolute top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-[var(--m-primary-container)] hover:text-[var(--m-on-primary-container)]"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {snapGuideSec !== null && (
                <div
                  aria-hidden="true"
                  style={{ left: snapGuideSec * pxPerSec }}
                  className="pointer-events-none absolute inset-y-0 z-[15] w-px -translate-x-1/2 bg-paper-ink/80"
                />
              )}

              {/* 60 fps Playhead — двигается напрямую через DOM transform */}
              <div
                ref={playheadRef}
                style={{ transform: 'translate3d(0px, 0, 0)' }}
                className="pointer-events-none absolute inset-y-0 left-0 z-20 will-change-transform"
              >
                <div className="h-3 w-2.5 -translate-x-1/2 rounded-b-sm bg-paper-ink ring-1 ring-[var(--bg-panel)]" />
                <div className="h-full w-px -translate-x-1/2 bg-paper-ink/90 shadow-[0_0_0_1px_var(--bg-panel)]" />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
