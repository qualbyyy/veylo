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
import { useSettingsStore } from '../../core/settings';
import { pauseHistory, resumeHistory, useDocumentStore } from '../../core/store';
import {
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
import { formatTimecode } from '../../engine/timelineMath';
import { HintTooltip } from '../HintTooltip';
import { WavySeekbar } from '../controls/WavySeekbar';

export interface ViewportHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom100: () => void;
  fitToView: () => void;
}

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
    compositorRef.current = compositor;

    const updateMeter = (timeSec: number) => {
      const state = useDocumentStore.getState();
      const playing = playbackEngine.getTransport().playing;
      const meter = playing
        ? estimatePlaybackAudioLevel(
            state.doc,
            timeSec,
            (asset) => getAssetPreview(asset)?.waveformPeaks ?? null
          )
        : { level: 0, clipping: false };
      const fill = meterFillRef.current;
      if (fill) {
        fill.style.transform = `scaleX(${meter.level.toFixed(3)})`;
      }
      const clipDot = meterClipRef.current;
      if (clipDot) {
        clipDot.style.opacity = meter.clipping ? '1' : '0';
      }
    };

    const renderNow = (timeSec: number) => {
      const state = useDocumentStore.getState();
      const tr = playbackEngine.getTransport();
      mediaPool.syncPlayback(state.doc, timeSec, tr.playing, tr.playbackRate);
      compositor.render(state.doc, timeSec, state.selectedClipIds);
      if (timecodeRef.current) {
        timecodeRef.current.textContent = formatTimecode(timeSec, state.doc.sequence.fps);
      }
      updateMeter(timeSec);
    };

    const unsubTime = playbackEngine.subscribeTime(renderNow, true);
    const unsubTransport = playbackEngine.subscribeTransport((snap) => {
      setTransport(snap);
      if (!snap.playing) {
        mediaPool.pauseAll();
      }
      renderNow(playbackEngine.getTimeSec());
    });
    const unsubDoc = useDocumentStore.subscribe(() => {
      renderNow(playbackEngine.getTimeSec());
    });
    const unsubPreviews = subscribeAssetPreviews(() => {
      updateMeter(playbackEngine.getTimeSec());
    });

    return () => {
      unsubTime();
      unsubTransport();
      unsubDoc();
      unsubPreviews();
      compositor.dispose();
      compositorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const unsubPipette = subscribePipetteMode(setPipetteClipId);
    registerFrameCapture(() => {
      try {
        return canvasRef.current?.toDataURL('image/png') ?? null;
      } catch {
        return null;
      }
    });
    return () => {
      unsubPipette();
      registerFrameCapture(null);
    };
  }, []);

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
      canvasX: ((clientX - rect.left) / rect.width) * canvas.width,
      canvasY: ((clientY - rect.top) / rect.height) * canvas.height,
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

  const getHandleHitRadius = (rect: DOMRect, canvas: HTMLCanvasElement): number => {
    const cssToCanvas = canvas.width / Math.max(1, rect.width);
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
      getHandleHitRadius(point.rect, canvas)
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
      getHandleHitRadius(point.rect, canvas)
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
      className={`relative flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden bg-transparent ${className}`}
    >
      {/* Область кадра предпросмотра (тональный островок M3E) */}
      <div
        onPointerDown={handleStagePointerDown}
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[22px] bg-[var(--bg-panel)] p-4 ${stageCursor}`}
      >
        <div
          onClick={(e) => {
            if (activeTool !== 'zoom' && activeTool !== 'hand') {
              e.stopPropagation();
            }
          }}
          style={{
            aspectRatio,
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
            className="block h-full w-full object-contain"
          />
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
        className="flex h-[46px] shrink-0 items-center gap-2.5 rounded-full bg-[var(--bg-panel)] pl-1.5 pr-2.5"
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
              className="ui-press ui-focus-ring hidden h-7 w-7 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink sm:flex"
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
              className="ui-press ui-focus-ring hidden h-7 w-7 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink sm:flex"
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

        <WavySeekbar durationSec={transport.durationSec} playing={transport.playing} />

        <div className="flex shrink-0 items-center gap-1">
          <HintTooltip
            title="Уровень звука (пик)"
            description="Расчётный пик воспроизведения по декодированным волнам"
            side="top"
          >
            <div
              aria-label="Уровень звука (пик)"
              className="hidden h-7 items-center gap-1 rounded-full px-1.5 xl:flex"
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
                const canvas = canvasRef.current;
                if (!canvas) return;
                const url = canvas.toDataURL('image/png');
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
