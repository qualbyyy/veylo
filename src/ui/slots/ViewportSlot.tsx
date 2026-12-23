import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Repeat,
  Scan,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { updateClip } from '../../core/commands';
import { useSettingsStore, type PreviewQuality } from '../../core/settings';
import { pauseHistory, resumeHistory, useDocumentStore } from '../../core/store';
import {
  captureViewportFrameDataUrl,
  getActivePipetteClipId,
  registerFrameCapture,
  setActivePipetteClipId,
  subscribePipetteMode,
} from '../../core/uiActions';
import { CanvasCompositor, type ResizeCorner } from '../../engine/compositor';
import { estimatePlaybackAudioLevel } from '../../engine/audioMeter';
import { getAssetPreview, subscribeAssetPreviews } from '../../engine/mediaThumbnails';
import { mediaPool } from '../../engine/mediaPool';
import { playbackEngine, type TransportSnapshot } from '../../engine/playbackEngine';
import { formatTimecode, getActiveVisualClips, type ActiveClipLayer } from '../../engine/timelineMath';
import { HintTooltip } from '../HintTooltip';
import { WavySeekbar } from '../controls/WavySeekbar';

export interface ViewportHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom100: () => void;
  fitToView: () => void;
}

const PREVIEW_QUALITY_OPTIONS: Record<PreviewQuality, { label: string; next: PreviewQuality }> = {
  full: { label: 'Полное', next: 'half' },
  half: { label: '1/2', next: 'quarter' },
  quarter: { label: '1/4', next: 'full' },
};

function parseTimecodeInput(raw: string, fps: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const val = Number.parseFloat(trimmed);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  const parts = trimmed.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 60 + parts[1] + parts[2] / Math.max(1, fps);
  }
  if (parts.length === 4) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2] + parts[3] / Math.max(1, fps);
  }
  return null;
}

export const ViewportSlot = forwardRef<
  ViewportHandle,
  {
    onContextMenu?: (e: React.MouseEvent) => void;
    className?: string;
  }
>(function ViewportSlot({ onContextMenu, className = '' }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadingRef = useRef<HTMLDivElement | null>(null);
  const compositorRef = useRef<CanvasCompositor | null>(null);
  const timecodeRef = useRef<HTMLButtonElement | null>(null);
  const meterFillRef = useRef<HTMLDivElement | null>(null);
  const meterClipRef = useRef<HTMLSpanElement | null>(null);
  const suppressClickClearRef = useRef(false);
  const draggingCanvasRef = useRef(false);

  const [transport, setTransport] = useState<TransportSnapshot>(() =>
    playbackEngine.getTransport()
  );
  const [showSafeGuides, setShowSafeGuides] = useState(false);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [editingTimecode, setEditingTimecode] = useState(false);
  const [timecodeDraft, setTimecodeDraft] = useState('');
  const [pipetteClipId, setPipetteClipId] = useState<string | null>(() =>
    getActivePipetteClipId()
  );
  const [snapGuides, setSnapGuides] = useState({ x: false, y: false });
  const [liveScalePct, setLiveScalePct] = useState<number | null>(null);

  const seqWidth = useDocumentStore((s) => s.doc.sequence.width);
  const seqHeight = useDocumentStore((s) => s.doc.sequence.height);
  const seqFps = useDocumentStore((s) => s.doc.sequence.fps);
  const zoomPercent = useDocumentStore((s) => s.zoomPercent);
  const activeTool = useDocumentStore((s) => s.activeTool);
  const setZoomPercent = useDocumentStore((s) => s.setZoomPercent);
  const clearSelection = useDocumentStore((s) => s.clearSelection);
  const wheelZoomSpeed = useSettingsStore((s) => s.settings.wheelZoomSpeed);
  const previewQuality = useSettingsStore((s) => s.settings.previewQuality);
  const qualityOption = PREVIEW_QUALITY_OPTIONS[previewQuality];
  const isFitView = zoomPercent === 100 && panOffset.x === 0 && panOffset.y === 0;

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => setZoomPercent(useDocumentStore.getState().zoomPercent + 15),
      zoomOut: () => setZoomPercent(useDocumentStore.getState().zoomPercent - 15),
      resetZoom100: () => {
        setZoomPercent(100);
        setPanOffset({ x: 0, y: 0 });
      },
      fitToView: () => {
        setZoomPercent(100);
        setPanOffset({ x: 0, y: 0 });
      },
    }),
    [setZoomPercent]
  );

  // Императивный рендер 60 fps вне React/Zustand: playhead -> MediaPool + CanvasCompositor + DOM timecode
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const compositor = new CanvasCompositor(canvas, mediaPool);
    compositor.setPreviewQuality(useSettingsStore.getState().settings.previewQuality);
    mediaPool.setPreviewQuality(useSettingsStore.getState().settings.previewQuality);
    compositorRef.current = compositor;
    let pausedFrameId: number | null = null;
    let visualLayers: readonly ActiveClipLayer[] = [];

    const updateMeter = (timeSec: number) => {
      const fill = meterFillRef.current;
      if (!fill) return;
      const state = useDocumentStore.getState();
      const meter = playbackEngine.playing
        ? estimatePlaybackAudioLevel(
            state.doc,
            timeSec,
            (asset) => getAssetPreview(asset)?.waveformPeaks ?? null
          )
        : { level: 0, clipping: false };
      fill.style.transform = `scaleX(${meter.level.toFixed(3)})`;
      const clipDot = meterClipRef.current;
      if (clipDot) {
        clipDot.style.opacity = meter.clipping ? '1' : '0';
      }
    };

    const renderNow = (timeSec: number) => {
      const state = useDocumentStore.getState();
      visualLayers = getActiveVisualClips(state.doc, timeSec);
      mediaPool.syncPlayback(state.doc, timeSec, playbackEngine.playing, playbackEngine.playbackRate, visualLayers);
      const pendingVideo = compositor.hasPendingVideo(visualLayers);
      playbackEngine.setBuffering(playbackEngine.playing && pendingVideo);
      if (playbackEngine.playing && pendingVideo) mediaPool.pauseAll();
      if (loadingRef.current) loadingRef.current.hidden = !pendingVideo;
      const loadingText = loadingRef.current?.querySelector('[data-loading-text]');
      if (loadingText) {
        const preparing = visualLayers.some(({ asset, mediaKey }) => asset && mediaPool.getEntry(mediaKey ?? asset.id)?.preparingProxy);
        const label = preparing ? 'Подготовка видео для предпросмотра' : 'Загрузка видео';
        if (loadingText.textContent !== label) loadingText.textContent = label;
      }
      compositor.render(state.doc, timeSec, state.selectedClipIds, visualLayers);
      const timecode = timecodeRef.current;
      if (timecode) {
        const text = formatTimecode(timeSec, state.doc.sequence.fps);
        if (timecode.textContent !== text) timecode.textContent = text;
      }
      updateMeter(timeSec);
    };

    const schedulePausedFrame = () => {
      if (playbackEngine.playing || pausedFrameId !== null) return;
      pausedFrameId = requestAnimationFrame(() => {
        pausedFrameId = null;
        if (!playbackEngine.playing) renderNow(playbackEngine.getTimeSec());
      });
    };
    const unsubTime = playbackEngine.subscribeTime((timeSec) => {
      if (playbackEngine.playing) renderNow(timeSec);
      else schedulePausedFrame();
    }, true);
    const unsubTransport = playbackEngine.subscribeTransport((snap) => {
      setTransport(snap);
      if (!snap.playing) {
        mediaPool.pauseAll();
        schedulePausedFrame();
      }
    });
    const unsubDoc = useDocumentStore.subscribe((state, prev) => {
      if (state.doc !== prev.doc || state.selectedClipIds !== prev.selectedClipIds) {
        schedulePausedFrame();
      }
    });
    const unsubMedia = mediaPool.subscribeFrameChanges((entry) => {
      if (entry.kind !== 'audio' && visualLayers.some((layer) => layer.asset?.id === entry.assetId)) {
        schedulePausedFrame();
      }
    });
    const unsubSettings = useSettingsStore.subscribe((state, prev) => {
      if (state.settings.previewQuality === prev.settings.previewQuality) return;
      compositor.setPreviewQuality(state.settings.previewQuality);
      mediaPool.setPreviewQuality(state.settings.previewQuality);
      schedulePausedFrame();
    });
    const unsubPreviews = subscribeAssetPreviews(() => {
      updateMeter(playbackEngine.getTimeSec());
    });
    registerFrameCapture(() => {
      const { doc } = useDocumentStore.getState();
      const timeSec = playbackEngine.getTimeSec();
      if (pausedFrameId !== null) {
        cancelAnimationFrame(pausedFrameId);
        pausedFrameId = null;
        renderNow(timeSec);
      }
      return compositor.captureFrame(doc, timeSec);
    });

    return () => {
      if (pausedFrameId !== null) cancelAnimationFrame(pausedFrameId);
      registerFrameCapture(null);
      unsubTime();
      unsubTransport();
      unsubDoc();
      unsubMedia();
      unsubSettings();
      unsubPreviews();
      playbackEngine.setBuffering(false);
      compositor.dispose();
      compositorRef.current = null;
    };
  }, []);

  useEffect(() => subscribePipetteMode(setPipetteClipId), []);

  useEffect(() => {
    if (!compositorRef.current) return;
    compositorRef.current.setShowSafeGuides(showSafeGuides);
    const state = useDocumentStore.getState();
    compositorRef.current.render(
      state.doc,
      playbackEngine.getTimeSec(),
      state.selectedClipIds
    );
  }, [showSafeGuides]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas && activeTool !== 'select') {
      canvas.style.cursor = '';
    }
  }, [activeTool]);

  const canvasPointFromClient = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      canvasX: ((clientX - rect.left) / rect.width) * seqWidth,
      canvasY: ((clientY - rect.top) / rect.height) * seqHeight,
      rect,
    };
  };

  const cursorForCorner = (corner: ResizeCorner, rotationDeg: number): string => {
    const baseAngle =
      corner === 'nw' || corner === 'se' ? 135 : 45;
    const total = (((baseAngle + rotationDeg) % 180) + 180) % 180;
    if (total < 22.5 || total >= 157.5) return 'ew-resize';
    if (total < 67.5) return 'nesw-resize';
    if (total < 112.5) return 'ns-resize';
    return 'nwse-resize';
  };

  const getHandleHitRadius = (rect: DOMRect): number => {
    const cssToCanvas = seqWidth / Math.max(1, rect.width);
    return Math.max(14, 16 * cssToCanvas);
  };

  const handleCanvasHover = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pipetteClipId && canvasRef.current) {
      canvasRef.current.style.cursor = 'crosshair';
      return;
    }
    if (activeTool !== 'select' || draggingCanvasRef.current) return;
    const canvas = canvasRef.current;
    const compositor = compositorRef.current;
    if (!canvas || !compositor) return;
    const point = canvasPointFromClient(e.clientX, e.clientY);
    if (!point) return;

    const state = useDocumentStore.getState();
    const handleHit = compositor.hitTestSelectedHandle(
      point.canvasX,
      point.canvasY,
      state.selectedClipIds,
      getHandleHitRadius(point.rect)
    );
    if (handleHit) {
      const clip = state.doc.clips.find((c) => c.id === handleHit.clipId);
      const track = clip ? state.doc.tracks.find((t) => t.id === clip.trackId) : undefined;
      if (!track?.locked) {
        canvas.style.cursor = cursorForCorner(handleHit.corner, handleHit.box.rotationDeg);
        return;
      }
    }

    const hit = compositor.hitTestCanvasPoint(point.canvasX, point.canvasY);
    canvas.style.cursor = hit ? 'move' : '';
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pipetteClipId && e.button === 0) {
      const compositor = compositorRef.current;
      const point = canvasPointFromClient(e.clientX, e.clientY);
      if (compositor && point) {
        const hex = compositor.sampleCanvasHex(point.canvasX, point.canvasY);
        if (hex) {
          updateClip(pipetteClipId, { chromaKey: { enabled: true, color: hex } });
        }
      }
      setActivePipetteClipId(null);
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (activeTool !== 'select' || e.button !== 0) return;
    const canvas = canvasRef.current;
    const compositor = compositorRef.current;
    if (!canvas || !compositor) return;
    const point = canvasPointFromClient(e.clientX, e.clientY);
    if (!point) return;

    const state = useDocumentStore.getState();

    // 1. Сначала проверяем захват за угловую ручку масштабирования выбранного клипа
    const handleHit = compositor.hitTestSelectedHandle(
      point.canvasX,
      point.canvasY,
      state.selectedClipIds,
      getHandleHitRadius(point.rect)
    );
    if (handleHit) {
      const clip = state.doc.clips.find((c) => c.id === handleHit.clipId);
      const track = clip ? state.doc.tracks.find((t) => t.id === clip.trackId) : undefined;
      if (clip && !track?.locked) {
        suppressClickClearRef.current = true;
        e.preventDefault();
        e.stopPropagation();

        const box = handleHit.box;
        const origScale = clip.transform.scale;
        const origDist = Math.max(
          8,
          Math.hypot(point.canvasX - box.centerX, point.canvasY - box.centerY)
        );
        let resized = false;
        let lastScale = origScale;

        canvas.style.cursor = cursorForCorner(handleHit.corner, box.rotationDeg);
        draggingCanvasRef.current = true;
        setLiveScalePct(Math.round(origScale * 100));

        const onMove = (ev: PointerEvent) => {
          const cur = canvasPointFromClient(ev.clientX, ev.clientY);
          if (!cur) return;
          const dist = Math.hypot(cur.canvasX - box.centerX, cur.canvasY - box.centerY);
          if (!resized && Math.abs(dist - origDist) < 1.5) return;
          if (!resized) {
            resized = true;
            pauseHistory();
          }
          let nextScale = origScale * (dist / origDist);
          nextScale = Math.max(0.05, Math.min(8, nextScale));
          if (Math.abs(nextScale - 1) < 0.025) nextScale = 1;
          lastScale = Number(nextScale.toFixed(3));
          setLiveScalePct(Math.round(lastScale * 100));
          updateClip(clip.id, { transform: { scale: lastScale } });
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          draggingCanvasRef.current = false;
          setLiveScalePct(null);
          if (resized) {
            resumeHistory();
            pauseHistory();
            updateClip(clip.id, { transform: { scale: origScale } });
            resumeHistory();
            updateClip(clip.id, { transform: { scale: lastScale } });
          }
          canvas.style.cursor = '';
          window.setTimeout(() => {
            suppressClickClearRef.current = false;
          }, 0);
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        return;
      }
    }

    // 2. Иначе — выбор и перетаскивание клипа по кадру
    const hitId = compositor.hitTestCanvasPoint(point.canvasX, point.canvasY);
    if (!hitId) return;

    suppressClickClearRef.current = true;
    e.preventDefault();
    e.stopPropagation();

    const clip = state.doc.clips.find((c) => c.id === hitId);
    if (!clip) return;
    state.setSelectedClipIds([hitId]);

    const track = state.doc.tracks.find((t) => t.id === clip.trackId);
    if (track?.locked) return;

    const seqW = state.doc.sequence.width;
    const seqH = state.doc.sequence.height;
    const origX = clip.transform.x;
    const origY = clip.transform.y;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let dragged = false;
    let lastX = origX;
    let lastY = origY;

    canvas.style.cursor = 'grabbing';
    draggingCanvasRef.current = true;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      if (!dragged && Math.hypot(dx, dy) < 2) return;
      if (!dragged) {
        dragged = true;
        pauseHistory();
      }
      let nextX = origX + dx * (seqW / point.rect.width);
      let nextY = origY + dy * (seqH / point.rect.height);
      const snapX = Math.abs(nextX) < Math.max(10, seqW * 0.015);
      const snapY = Math.abs(nextY) < Math.max(10, seqH * 0.015);
      if (snapX) nextX = 0;
      if (snapY) nextY = 0;
      lastX = nextX;
      lastY = nextY;
      setSnapGuides({ x: snapX, y: snapY });
      updateClip(hitId, { transform: { x: lastX, y: lastY } });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      draggingCanvasRef.current = false;
      suppressClickClearRef.current = true;
      setSnapGuides({ x: false, y: false });
      if (dragged) {
        resumeHistory();
        pauseHistory();
        updateClip(hitId, { transform: { x: origX, y: origY } });
        resumeHistory();
        updateClip(hitId, { transform: { x: lastX, y: lastY } });
      }
      canvas.style.cursor = '';
      window.setTimeout(() => {
        suppressClickClearRef.current = false;
      }, 0);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;
    if (activeTool === 'zoom') {
      e.preventDefault();
      e.stopPropagation();
      const step = e.altKey ? -25 : 25;
      setZoomPercent(useDocumentStore.getState().zoomPercent + step);
      return;
    }
    if (activeTool === 'hand' || e.button === 1) {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const initPan = panOffset;
      const onMove = (ev: PointerEvent) => {
        setPanOffset({
          x: initPan.x + (ev.clientX - startX),
          y: initPan.y + (ev.clientY - startY),
        });
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      return;
    }
  };

  const commitTimecode = () => {
    const parsed = parseTimecodeInput(timecodeDraft, seqFps);
    if (parsed !== null) {
      playbackEngine.seek(parsed);
    }
    setEditingTimecode(false);
  };

  const aspectRatio = `${seqWidth} / ${seqHeight}`;
  const stageCursor =
    activeTool === 'hand'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'zoom'
        ? 'cursor-zoom-in'
        : 'cursor-default';

  return (
    <main
      aria-label="Окно предпросмотра"
      onContextMenu={onContextMenu}
      onClick={() => {
        if (suppressClickClearRef.current) {
          suppressClickClearRef.current = false;
          return;
        }
        clearSelection();
      }}
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const dir = e.deltaY < 0 ? 1 : -1;
          const step = Math.max(4, Math.round(10 * wheelZoomSpeed));
          setZoomPercent(useDocumentStore.getState().zoomPercent + dir * step);
        }
      }}
      className={`@container/preview relative flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden bg-transparent ${className}`}
    >
      {/* Область кадра предпросмотра (тональный островок M3E) */}
      <div
        onPointerDown={handleStagePointerDown}
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[22px] bg-[var(--bg-panel)] p-4 [container-type:size] ${stageCursor}`}
      >
        <div
          onClick={(e) => {
            if (activeTool !== 'zoom' && activeTool !== 'hand') {
              e.stopPropagation();
            }
          }}
          style={{
            aspectRatio,
            width: `min(100cqw, calc(100cqh * ${seqWidth / seqHeight}))`,
            transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0) scale(${zoomPercent / 100})`,
          }}
          className="relative max-h-full max-w-full origin-center overflow-hidden rounded-[14px] bg-[#09090b] shadow-[var(--shadow-artboard)]"
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasHover}
            onPointerLeave={() => {
              if (!draggingCanvasRef.current && canvasRef.current) {
                canvasRef.current.style.cursor = '';
              }
            }}
            className="absolute inset-0 block h-full w-full"
          />
          <div ref={loadingRef} hidden className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 [\u0026[hidden]]:hidden" role="status" aria-label="Загрузка видео">
            <div className="flex items-center gap-3 rounded-[18px] bg-[var(--bg-panel)] px-5 py-4 text-[13px] font-medium text-paper-ink">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--m-secondary-container)] border-t-[var(--m-primary)]" />
              <span data-loading-text>Загрузка видео</span>
            </div>
          </div>
          {snapGuides.x && (
            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[var(--m-primary)]/90" />
          )}
          {snapGuides.y && (
            <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[var(--m-primary)]/90" />
          )}
        </div>
        {pipetteClipId && (
          <div className="animate-fade-in absolute left-3 top-3 flex items-center gap-2 rounded-full bg-[var(--m-primary)] px-3 py-1.5 text-[11px] font-semibold text-[var(--m-on-primary)]">
            <span>Кликните по цвету на кадре</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActivePipetteClipId(null);
              }}
              className="rounded-full bg-[var(--m-on-primary)]/15 px-2 py-0.5 text-[10px]"
            >
              Отмена
            </button>
          </div>
        )}
        {liveScalePct !== null && (
          <div className="pointer-events-none absolute left-3 top-3 rounded-full bg-[var(--m-primary-container)] px-3 py-1 text-[11px] font-semibold tabular-nums text-[var(--m-on-primary-container)]">
            Масштаб {liveScalePct}%
          </div>
        )}
        <div className="pointer-events-none absolute right-3 top-3 rounded-full bg-[#0E1013]/70 px-2.5 py-1 text-[10.5px] font-semibold tabular-nums text-[#D4E4FF]">
          {seqWidth}×{seqHeight} · {seqFps} fps
        </div>
      </div>

      {/* Плавающая капсула транспорта с волнистой полосой перемотки M3E */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[46px] shrink-0 items-center gap-2.5 rounded-full bg-[var(--bg-panel)] pl-1.5 pr-2.5 @max-[520px]/preview:h-auto @max-[520px]/preview:flex-wrap @max-[520px]/preview:gap-y-0 @max-[520px]/preview:rounded-[20px] @max-[520px]/preview:py-1"
      >
        <div className="flex shrink-0 items-center gap-1">
          <HintTooltip
            title={transport.playing ? 'Пауза' : 'Воспроизвести'}
            shortcut="Space"
            side="top"
          >
            <button
              type="button"
              aria-label={transport.playing ? 'Пауза' : 'Воспроизвести'}
              onClick={() => playbackEngine.togglePlay()}
              className="ui-cta ui-focus-ring flex h-9 w-11 items-center justify-center rounded-full"
            >
              {transport.playing ? (
                <Pause className="h-4 w-4" strokeWidth={2.2} />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px]" strokeWidth={2.2} />
              )}
            </button>
          </HintTooltip>
          <HintTooltip title="В начало" shortcut="Home" side="top">
            <button
              type="button"
              aria-label="В начало"
              onClick={() => playbackEngine.jumpToStart()}
              className="ui-press ui-focus-ring hidden h-7 w-7 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink @min-[610px]/preview:flex"
            >
              <SkipBack className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
          </HintTooltip>
          <HintTooltip title="Назад на 1 кадр" shortcut="←" side="top">
            <button
              type="button"
              aria-label="Назад на кадр"
              onClick={() => playbackEngine.stepFrames(-1)}
              className="ui-press ui-focus-ring flex h-7 w-7 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.85} />
            </button>
          </HintTooltip>
          <HintTooltip title="Вперёд на 1 кадр" shortcut="→" side="top">
            <button
              type="button"
              aria-label="Вперёд на кадр"
              onClick={() => playbackEngine.stepFrames(1)}
              className="ui-press ui-focus-ring flex h-7 w-7 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={1.85} />
            </button>
          </HintTooltip>
          <HintTooltip title="В конец" shortcut="End" side="top">
            <button
              type="button"
              aria-label="В конец"
              onClick={() => playbackEngine.jumpToEnd()}
              className="ui-press ui-focus-ring hidden h-7 w-7 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink @min-[610px]/preview:flex"
            >
              <SkipForward className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
          </HintTooltip>
        </div>

        <div className="flex shrink-0 items-center gap-1 text-[11.5px] font-semibold tabular-nums">
          {editingTimecode ? (
            <input
              type="text"
              autoFocus
              aria-label="Перейти к таймкоду"
              value={timecodeDraft}
              onChange={(e) => setTimecodeDraft(e.target.value)}
              onBlur={commitTimecode}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTimecode();
                else if (e.key === 'Escape') {
                  e.stopPropagation();
                  setEditingTimecode(false);
                }
              }}
              className="ui-field h-7 w-24 rounded-full px-2.5 text-[11px] font-semibold text-paper-ink outline-none"
            />
          ) : (
            <HintTooltip
              title="Перейти к таймкоду"
              description="Нажмите, чтобы ввести время (мм:сс или секунды)"
              side="top"
            >
              <button
                ref={timecodeRef}
                type="button"
                aria-label="Текущий таймкод"
                onClick={() => {
                  setTimecodeDraft(formatTimecode(playbackEngine.getTimeSec(), seqFps));
                  setEditingTimecode(true);
                }}
                className="ui-focus-ring rounded-full px-2 py-0.5 font-semibold text-paper-ink hover:bg-ui-control"
              >
                {formatTimecode(playbackEngine.getTimeSec(), seqFps)}
              </button>
            </HintTooltip>
          )}
          <span className="text-paper-muted">/</span>
          <span className="font-medium text-paper-muted">
            {formatTimecode(transport.durationSec, seqFps)}
          </span>
          {transport.playbackRate !== 1 && (
            <span className="ml-1 rounded-full bg-[var(--m-primary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--m-on-primary-container)]">
              {transport.playbackRate}×
            </span>
          )}
        </div>

        <WavySeekbar durationSec={transport.durationSec} playing={transport.playing} className="min-w-6!" />

        <div className="flex shrink-0 items-center gap-1 @max-[520px]/preview:basis-full @max-[520px]/preview:justify-end">
          <HintTooltip
            title="Уровень звука (пик)"
            description="Расчётный пик воспроизведения по декодированным волнам"
            side="top"
          >
            <div
              aria-label="Уровень звука (пик)"
              className="hidden h-7 items-center gap-1 rounded-full px-1.5 @min-[690px]/preview:flex"
            >
              <div className="relative h-1.5 w-12 overflow-hidden rounded-full bg-ui-control">
                <div
                  ref={meterFillRef}
                  className="absolute inset-y-0 left-0 w-full origin-left rounded-full bg-[var(--m-primary)]"
                  style={{ transform: 'scaleX(0)' }}
                />
              </div>
              <span
                ref={meterClipRef}
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-paper-danger opacity-0 transition-opacity duration-75"
              />
            </div>
          </HintTooltip>
          <HintTooltip title="Сохранить кадр как PNG (обложка)" side="top">
            <button
              type="button"
              aria-label="Сохранить кадр как PNG"
              onClick={() => {
                const url = captureViewportFrameDataUrl();
                if (!url) return;
                const a = document.createElement('a');
                const sec = Math.round(playbackEngine.getTimeSec());
                a.href = url;
                a.download = `timline-frame-${sec}s.png`;
                document.body.appendChild(a);
                a.click();
                a.remove();
              }}
              className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink"
            >
              <Camera className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
          </HintTooltip>
          <HintTooltip
            title="Вписать кадр в окно"
            shortcut="Ctrl+0"
            side="top"
          >
            <button
              type="button"
              aria-label="Масштаб предпросмотра"
              onClick={() => {
                setZoomPercent(100);
                setPanOffset({ x: 0, y: 0 });
              }}
              className="ui-press ui-focus-ring h-8 rounded-full px-2.5 text-[11px] font-medium tabular-nums text-paper-muted hover:bg-ui-control hover:text-paper-ink"
            >
              {isFitView ? 'Вписать' : `${zoomPercent}%`}
            </button>
          </HintTooltip>
          <HintTooltip
            title="Качество предпросмотра"
            description={`Нажмите, чтобы переключить на «${PREVIEW_QUALITY_OPTIONS[qualityOption.next].label}»`}
            side="top"
          >
            <button
              type="button"
              aria-label={`Качество предпросмотра, ${qualityOption.label}`}
              onClick={() => useSettingsStore.getState().updateSettings({ previewQuality: qualityOption.next })}
              className="ui-press ui-focus-ring h-8 w-[56px] rounded-full text-[11px] font-medium tabular-nums text-paper-muted hover:bg-ui-control hover:text-paper-ink"
            >
              {qualityOption.label}
            </button>
          </HintTooltip>
          <HintTooltip title="Зациклить воспроизведение" side="top">
            <button
              type="button"
              aria-label="Зациклить воспроизведение"
              aria-pressed={transport.loop}
              onClick={() => playbackEngine.setLoop(!transport.loop)}
              className={`ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full ${
                transport.loop
                  ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                  : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
          </HintTooltip>
          <HintTooltip title="Безопасные рамки кадра" side="top">
            <button
              type="button"
              aria-label="Безопасные рамки кадра"
              aria-pressed={showSafeGuides}
              onClick={() => setShowSafeGuides((v) => !v)}
              className={`ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full ${
                showSafeGuides
                  ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                  : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
              }`}
            >
              <Scan className="h-3.5 w-3.5" strokeWidth={1.85} />
            </button>
          </HintTooltip>
        </div>
      </div>
    </main>
  );
});
