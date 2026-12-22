import {
  applyChromaKeyToImageData,
  blendModeToCanvasComposite,
  buildCanvasFilterString,
  computeAnimationTransform,
  computeEnvelopeAlpha,
  hasActiveEffects,
  normalizeChromaKey,
  normalizeClipAnimations,
  normalizeClipEffects,
  normalizeTitleStyle,
} from '../core/effects';
import { hexToRgb } from '../core/themes';
import type { TimlineDocument } from '../core/types';
import { mediaPool, type MediaPool } from './mediaPool';
import { formatTimecode, getActiveVisualClips, type ActiveClipLayer } from './timelineMath';

export interface FrameRenderer {
  render(doc: TimlineDocument, timeSec: number, selectedClipIds?: readonly string[]): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

const MAX_PREVIEW_WIDTH = 1280;
const MAX_PREVIEW_HEIGHT = 720;

export type ResizeCorner = 'nw' | 'ne' | 'se' | 'sw';

export interface LayerHitBox {
  clipId: string;
  /** Центр бокса в пикселях canvas предпросмотра. */
  centerX: number;
  centerY: number;
  /** Размеры бокса до применения transform.scale. */
  boxW: number;
  boxH: number;
  scale: number;
  rotationDeg: number;
}

export function getLayerCornerPoints(box: LayerHitBox): Record<ResizeCorner, { x: number; y: number }> {
  const rad = (box.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = (box.boxW * box.scale) / 2;
  const hh = (box.boxH * box.scale) / 2;
  const project = (lx: number, ly: number) => ({
    x: box.centerX + lx * cos - ly * sin,
    y: box.centerY + lx * sin + ly * cos,
  });
  return {
    nw: project(-hw, -hh),
    ne: project(hw, -hh),
    se: project(hw, hh),
    sw: project(-hw, hh),
  };
}

export function hitTestResizeHandle(
  canvasX: number,
  canvasY: number,
  box: LayerHitBox,
  hitRadius = 18
): ResizeCorner | null {
  const corners = getLayerCornerPoints(box);
  let best: ResizeCorner | null = null;
  let bestDist = hitRadius;
  for (const key of ['nw', 'ne', 'se', 'sw'] as const) {
    const pt = corners[key];
    const dist = Math.hypot(canvasX - pt.x, canvasY - pt.y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = key;
    }
  }
  return best;
}

export function hitTestClipBox(
  canvasX: number,
  canvasY: number,
  box: LayerHitBox
): boolean {
  const dx = canvasX - box.centerX;
  const dy = canvasY - box.centerY;
  const rad = (box.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const scale = box.scale !== 0 ? box.scale : 1;
  const localX = (dx * cos + dy * sin) / scale;
  const localY = (-dx * sin + dy * cos) / scale;
  return Math.abs(localX) <= box.boxW / 2 && Math.abs(localY) <= box.boxH / 2;
}

function fitPreviewDimensions(seqW: number, seqH: number): { width: number; height: number } {
  const safeW = Math.max(160, Math.round(seqW || 1920));
  const safeH = Math.max(160, Math.round(seqH || 1080));
  const scale = Math.min(1, MAX_PREVIEW_WIDTH / safeW, MAX_PREVIEW_HEIGHT / safeH);
  return {
    width: Math.max(160, Math.round(safeW * scale)),
    height: Math.max(90, Math.round(safeH * scale)),
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function hexToRgba(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(9, 9, 11, ${alpha})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export class CanvasCompositor implements FrameRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private scratchCanvas: HTMLCanvasElement | null = null;
  private scratchCtx: CanvasRenderingContext2D | null = null;
  private keyCanvas: HTMLCanvasElement | null = null;
  private keyCtx: CanvasRenderingContext2D | null = null;
  private pool: MediaPool;
  private showSafeGuides = false;
  private lastLayerBoxes: LayerHitBox[] = [];
  private lastRenderW = 0;
  private lastRenderH = 0;

  constructor(canvas: HTMLCanvasElement, pool: MediaPool = mediaPool) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.pool = pool;
  }

  private ensureScratch(width: number, height: number): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.scratchCanvas) {
      this.scratchCanvas = document.createElement('canvas');
      this.scratchCtx = this.scratchCanvas.getContext('2d');
    }
    if (this.scratchCanvas.width !== width || this.scratchCanvas.height !== height) {
      this.scratchCanvas.width = width;
      this.scratchCanvas.height = height;
    }
    return this.scratchCtx;
  }

  private ensureKeyScratch(width: number, height: number): CanvasRenderingContext2D | null {
    if (typeof document === 'undefined') return null;
    if (!this.keyCanvas) {
      this.keyCanvas = document.createElement('canvas');
      this.keyCtx = this.keyCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (this.keyCanvas.width !== width || this.keyCanvas.height !== height) {
      this.keyCanvas.width = width;
      this.keyCanvas.height = height;
    }
    return this.keyCtx;
  }

  sampleCanvasHex(canvasX: number, canvasY: number): string | null {
    if (!this.ctx) return null;
    const x = Math.max(0, Math.min(this.canvas.width - 1, Math.round(canvasX)));
    const y = Math.max(0, Math.min(this.canvas.height - 1, Math.round(canvasY)));
    try {
      const px = this.ctx.getImageData(x, y, 1, 1).data;
      const hex = (n: number) => n.toString(16).padStart(2, '0');
      return `#${hex(px[0])}${hex(px[1])}${hex(px[2])}`;
    } catch {
      return null;
    }
  }

  setShowSafeGuides(enabled: boolean): void {
    this.showSafeGuides = enabled;
  }

  resize(width: number, height: number): void {
    const w = Math.max(160, Math.round(width));
    const h = Math.max(90, Math.round(height));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(
    doc: TimlineDocument,
    timeSec: number,
    selectedClipIds: readonly string[] = []
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const seqW = Math.max(160, doc.sequence.width);
    const seqH = Math.max(90, doc.sequence.height);
    const preview = fitPreviewDimensions(seqW, seqH);
    this.resize(preview.width, preview.height);

    const renderW = this.canvas.width;
    const renderH = this.canvas.height;
    const coordScale = renderW / seqW;
    this.lastLayerBoxes = [];
    this.lastRenderW = renderW;
    this.lastRenderH = renderH;

    // 1. Фон секвенции
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = doc.sequence.backgroundColor || '#09090b';
    ctx.fillRect(0, 0, renderW, renderH);

    // 2. Визуальные клипы снизу вверх
    const layers = getActiveVisualClips(doc, timeSec);
    const selectedSet = selectedClipIds.length > 0 ? new Set(selectedClipIds) : null;

    for (const layer of layers) {
      this.drawLayer(
        ctx,
        layer,
        doc,
        timeSec,
        renderW,
        renderH,
        coordScale,
        selectedSet?.has(layer.clip.id) ?? false
      );
    }

    // 3. Безопасные поля кадра (Title/Action Safe)
    if (this.showSafeGuides) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(renderW * 0.05, renderH * 0.05, renderW * 0.9, renderH * 0.9);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.strokeRect(renderW * 0.1, renderH * 0.1, renderW * 0.8, renderH * 0.8);
      ctx.restore();
    }

    ctx.restore();
  }

  hitTestCanvasPoint(canvasX: number, canvasY: number): string | null {
    if (canvasX < 0 || canvasY < 0 || canvasX > this.lastRenderW || canvasY > this.lastRenderH) {
      return null;
    }
    for (let i = this.lastLayerBoxes.length - 1; i >= 0; i -= 1) {
      const box = this.lastLayerBoxes[i];
      if (hitTestClipBox(canvasX, canvasY, box)) return box.clipId;
    }
    return null;
  }

  getLayerBox(clipId: string): LayerHitBox | null {
    for (let i = this.lastLayerBoxes.length - 1; i >= 0; i -= 1) {
      const box = this.lastLayerBoxes[i];
      if (box.clipId === clipId) return box;
    }
    return null;
  }

  hitTestSelectedHandle(
    canvasX: number,
    canvasY: number,
    selectedClipIds: readonly string[],
    hitRadiusPx = 18
  ): { clipId: string; corner: ResizeCorner; box: LayerHitBox } | null {
    if (selectedClipIds.length !== 1) return null;
    const box = this.getLayerBox(selectedClipIds[0]);
    if (!box) return null;
    const corner = hitTestResizeHandle(canvasX, canvasY, box, hitRadiusPx);
    if (!corner) return null;
    return { clipId: box.clipId, corner, box };
  }

  private recordLayerBox(
    clipId: string,
    tr: ActiveClipLayer['clip']['transform'],
    renderW: number,
    renderH: number,
    coordScale: number,
    bounds: { boxW: number; boxH: number }
  ): void {
    this.lastLayerBoxes.push({
      clipId,
      centerX: renderW / 2 + tr.x * coordScale,
      centerY: renderH / 2 + tr.y * coordScale,
      boxW: bounds.boxW,
      boxH: bounds.boxH,
      scale: tr.scale,
      rotationDeg: tr.rotationDeg,
    });
  }

  private drawLayer(
    ctx: CanvasRenderingContext2D,
    layer: ActiveClipLayer,
    doc: TimlineDocument,
    timelineSec: number,
    renderW: number,
    renderH: number,
    coordScale: number,
    isSelected: boolean
  ): void {
    const { clip } = layer;
    const tr = clip.transform;
    const clipLocalSec = Math.max(0, timelineSec - clip.startSec);
    const envAlpha = computeEnvelopeAlpha(
      clipLocalSec,
      clip.durationSec,
      clip.fade,
      clip.transitionIn
    );
    const anim = clip.animations ? normalizeClipAnimations(clip.animations) : null;
    const animTr = computeAnimationTransform(clipLocalSec, clip.durationSec, anim);
    const finalAlpha = Math.max(0, Math.min(1, tr.opacity * envAlpha * animTr.alphaMul));
    if (finalAlpha <= 0.001) return;

    const effects = clip.effects ? normalizeClipEffects(clip.effects) : null;
    const motionEffect = effects?.motionEffect ?? 'none';
    const chromaKey = clip.chromaKey?.enabled ? normalizeChromaKey(clip.chromaKey) : null;

    // Переходы: шторки, слайд, зум, размытие
    let trDx = (animTr.dxPct / 100) * renderW;
    let trDy = (animTr.dyPct / 100) * renderH;
    let trScaleMul = animTr.scaleMul;
    let trRotDelta = animTr.rotDeg;
    let trExtraBlur = animTr.blurPx;
    let wipeTransition: { type: 'wipeLeft' | 'wipeRight'; progress: number } | null = null;

    if (
      clip.transitionIn &&
      clip.transitionIn.type !== 'none' &&
      clip.transitionIn.durationSec > 0.001 &&
      clipLocalSec < clip.transitionIn.durationSec
    ) {
      const p = Math.max(0, Math.min(1, clipLocalSec / clip.transitionIn.durationSec));
      const e = 1 - (1 - p) ** 3;
      if (clip.transitionIn.type === 'wipeLeft' || clip.transitionIn.type === 'wipeRight') {
        wipeTransition = { type: clip.transitionIn.type, progress: p };
      } else if (clip.transitionIn.type === 'zoomIn') {
        trScaleMul *= 1.35 - 0.35 * e;
      } else if (clip.transitionIn.type === 'slideLeft') {
        trDx += (1 - e) * renderW;
      } else if (clip.transitionIn.type === 'slideRight') {
        trDx -= (1 - e) * renderW;
      } else if (clip.transitionIn.type === 'blur') {
        trExtraBlur += (1 - e) * 18;
      }
    }

    // Эффекты движения (shake / glitch / glow)
    if (motionEffect === 'shake') {
      trDx += Math.sin(timelineSec * 36) * renderW * 0.012;
      trDy += Math.cos(timelineSec * 29) * renderH * 0.01;
      trRotDelta += Math.sin(timelineSec * 22) * 1.4;
    } else if (motionEffect === 'glitch') {
      const pulse = Math.sin(timelineSec * 19.7) * Math.sin(timelineSec * 41.3);
      if (pulse > 0.45) {
        trDx += (pulse - 0.45) * renderW * 0.04;
      }
    }

    const effectiveTr: ActiveClipLayer['clip']['transform'] = {
      ...tr,
      x: tr.x + trDx / Math.max(0.01, coordScale),
      y: tr.y + trDy / Math.max(0.01, coordScale),
      scale: tr.scale * trScaleMul,
      rotationDeg: tr.rotationDeg + trRotDelta,
    };

    const useEffects =
      (effects !== null && hasActiveEffects(effects)) ||
      trExtraBlur > 0.1 ||
      chromaKey !== null;

    ctx.save();

    // Размытый фон под другой формат кадра (9:16 <-> 16:9), как в InShot/CapCut
    if (clip.blurFill && !chromaKey && (clip.kind === 'video' || clip.kind === 'image')) {
      this.drawBlurFillBackdrop(ctx, layer, renderW, renderH);
    }

    // Шторка-переход (wipe) через clip-rect
    if (wipeTransition) {
      ctx.beginPath();
      if (wipeTransition.type === 'wipeLeft') {
        const w = renderW * wipeTransition.progress;
        ctx.rect(renderW - w, 0, w, renderH);
      } else {
        ctx.rect(0, 0, renderW * wipeTransition.progress, renderH);
      }
      ctx.clip();
    }

    if (useEffects) {
      const sctx = this.ensureScratch(renderW, renderH);
      if (sctx && this.scratchCanvas) {
        sctx.save();
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.clearRect(0, 0, renderW, renderH);
        sctx.globalAlpha = 1;
        sctx.globalCompositeOperation = 'source-over';

        const baseFilter = effects ? buildCanvasFilterString(effects) : 'none';
        const combinedFilter =
          trExtraBlur > 0.1
            ? `${baseFilter === 'none' ? '' : `${baseFilter} `}blur(${trExtraBlur.toFixed(1)}px)`
            : baseFilter;
        if ('filter' in sctx) {
          sctx.filter = combinedFilter;
        }

        const bounds = this.drawClipContent(
          sctx,
          layer,
          doc,
          renderW,
          renderH,
          coordScale,
          effectiveTr,
          chromaKey
        );
        this.recordLayerBox(clip.id, effectiveTr, renderW, renderH, coordScale, bounds);
        if ('filter' in sctx) {
          sctx.filter = 'none';
        }

        // Цветовая температура (тёплый / холодный тинт)
        if (effects && Math.abs(effects.temperature) > 0.5) {
          sctx.save();
          sctx.globalCompositeOperation = 'source-atop';
          const strength = (Math.abs(effects.temperature) / 100) * 0.24;
          sctx.fillStyle =
            effects.temperature > 0
              ? `rgba(255, 148, 48, ${strength.toFixed(3)})`
              : `rgba(56, 168, 255, ${strength.toFixed(3)})`;
          sctx.fillRect(0, 0, renderW, renderH);
          sctx.restore();
        }

        // Виньетка
        if (effects && effects.vignette > 0.5) {
          sctx.save();
          sctx.globalCompositeOperation = 'source-atop';
          const strength = (effects.vignette / 100) * 0.82;
          const vGrad = sctx.createRadialGradient(
            renderW / 2,
            renderH / 2,
            Math.min(renderW, renderH) * 0.28,
            renderW / 2,
            renderH / 2,
            Math.max(renderW, renderH) * 0.72
          );
          vGrad.addColorStop(0, 'rgba(0,0,0,0)');
          vGrad.addColorStop(1, `rgba(0,0,0,${strength.toFixed(3)})`);
          sctx.fillStyle = vGrad;
          sctx.fillRect(0, 0, renderW, renderH);
          sctx.restore();
        }

        sctx.restore();

        ctx.globalAlpha = finalAlpha;
        ctx.globalCompositeOperation = effects
          ? blendModeToCanvasComposite(effects.blendMode)
          : 'source-over';

        if (motionEffect === 'glow') {
          ctx.save();
          if ('filter' in ctx) ctx.filter = 'blur(12px) saturate(1.4)';
          ctx.globalAlpha = finalAlpha * 0.45;
          ctx.drawImage(this.scratchCanvas, 0, 0);
          ctx.restore();
        }

        if (motionEffect === 'rgbShift' || motionEffect === 'glitch') {
          const offset = motionEffect === 'glitch' ? Math.max(4, renderW * 0.008) : Math.max(2, renderW * 0.004);
          ctx.save();
          ctx.globalAlpha = finalAlpha * 0.28;
          ctx.globalCompositeOperation = 'screen';
          ctx.drawImage(this.scratchCanvas, -offset, 0);
          ctx.drawImage(this.scratchCanvas, offset, 0);
          ctx.restore();
        }

        ctx.drawImage(this.scratchCanvas, 0, 0);

        if (isSelected) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          this.drawSelectionOutline(ctx, effectiveTr, renderW, renderH, coordScale, bounds.boxW, bounds.boxH);
        }

        ctx.restore();
        return;
      }
    }

    ctx.globalAlpha = finalAlpha;
    if (effects && effects.blendMode !== 'normal') {
      ctx.globalCompositeOperation = blendModeToCanvasComposite(effects.blendMode);
    }
    const bounds = this.drawClipContent(
      ctx,
      layer,
      doc,
      renderW,
      renderH,
      coordScale,
      effectiveTr,
      chromaKey
    );
    this.recordLayerBox(clip.id, effectiveTr, renderW, renderH, coordScale, bounds);
    if (isSelected) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      this.drawSelectionOutline(ctx, effectiveTr, renderW, renderH, coordScale, bounds.boxW, bounds.boxH);
    }
    ctx.restore();
  }

  private drawBlurFillBackdrop(
    ctx: CanvasRenderingContext2D,
    layer: ActiveClipLayer,
    renderW: number,
    renderH: number
  ): void {
    const asset = layer.asset;
    if (!asset) return;
    const entry = this.pool.ensureAsset(asset);
    const source =
      layer.clip.kind === 'image' && entry?.kind === 'image'
        ? (entry.element as HTMLImageElement)
        : layer.clip.kind === 'video' && entry?.kind === 'video'
          ? (entry.element as HTMLVideoElement)
          : null;
    if (!source) return;
    const sw =
      source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
    const sh =
      source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
    if (sw <= 0 || sh <= 0) return;

    const cover = Math.max(renderW / sw, renderH / sh) * 1.08;
    const dw = sw * cover;
    const dh = sh * cover;
    ctx.save();
    if ('filter' in ctx) ctx.filter = 'blur(22px) brightness(0.68)';
    ctx.drawImage(source, (renderW - dw) / 2, (renderH - dh) / 2, dw, dh);
    ctx.restore();
  }

  private drawSelectionOutline(
    ctx: CanvasRenderingContext2D,
    tr: ActiveClipLayer['clip']['transform'],
    renderW: number,
    renderH: number,
    coordScale: number,
    boxW: number,
    boxH: number
  ): void {
    const centerX = renderW / 2 + tr.x * coordScale;
    const centerY = renderH / 2 + tr.y * coordScale;
    const corners = getLayerCornerPoints({
      clipId: '',
      centerX,
      centerY,
      boxW,
      boxH,
      scale: tr.scale,
      rotationDeg: tr.rotationDeg,
    });
    const order = [corners.nw, corners.ne, corners.se, corners.sw];

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(order[0].x, order[0].y);
    ctx.lineTo(order[1].x, order[1].y);
    ctx.lineTo(order[2].x, order[2].y);
    ctx.lineTo(order[3].x, order[3].y);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(166, 200, 255, 0.96)';
    ctx.lineWidth = Math.max(1.8, 2.2 * coordScale);
    ctx.stroke();

    // Постоянный экранный размер угловых ручек масштабирования (не раздуваются/не исчезают от scale)
    const handleRadius = Math.max(6, Math.min(9.5, renderW * 0.0085));
    for (const pt of order) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, handleRadius + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(14, 16, 19, 0.94)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, handleRadius - 0.5, 0, Math.PI * 2);
      ctx.fillStyle = '#A6C8FF';
      ctx.fill();
    }
    ctx.restore();
  }

  private drawKeyedMedia(
    ctx: CanvasRenderingContext2D,
    source: HTMLImageElement | HTMLVideoElement,
    boxW: number,
    boxH: number,
    chromaKey: ReturnType<typeof normalizeChromaKey>
  ): void {
    // На 3.6 ГБ ОЗУ считаем маску хромакея в лёгком буфере до 480px по ширине
    const maxKeyW = 480;
    const scale = Math.min(1, maxKeyW / Math.max(1, boxW));
    const kw = Math.max(16, Math.round(boxW * scale));
    const kh = Math.max(16, Math.round(boxH * scale));
    const kctx = this.ensureKeyScratch(kw, kh);
    if (!kctx || !this.keyCanvas) {
      ctx.drawImage(source, -boxW / 2, -boxH / 2, boxW, boxH);
      return;
    }
    kctx.clearRect(0, 0, kw, kh);
    kctx.drawImage(source, 0, 0, kw, kh);
    try {
      const imgData = kctx.getImageData(0, 0, kw, kh);
      applyChromaKeyToImageData(imgData.data, chromaKey);
      kctx.putImageData(imgData, 0, 0);
      ctx.drawImage(this.keyCanvas, -boxW / 2, -boxH / 2, boxW, boxH);
    } catch {
      // Если cross-origin canvas tainted — рисуем без падения
      ctx.drawImage(source, -boxW / 2, -boxH / 2, boxW, boxH);
    }
  }

  private drawClipContent(
    ctx: CanvasRenderingContext2D,
    layer: ActiveClipLayer,
    doc: TimlineDocument,
    renderW: number,
    renderH: number,
    coordScale: number,
    trOverride?: ActiveClipLayer['clip']['transform'],
    chromaKey?: ReturnType<typeof normalizeChromaKey> | null
  ): { boxW: number; boxH: number } {
    const { clip, asset } = layer;
    const tr = trOverride ?? clip.transform;

    ctx.save();
    ctx.translate(renderW / 2 + tr.x * coordScale, renderH / 2 + tr.y * coordScale);
    if (tr.rotationDeg !== 0) {
      ctx.rotate((tr.rotationDeg * Math.PI) / 180);
    }
    const sx = tr.scale * (clip.flipX ? -1 : 1);
    const sy = tr.scale * (clip.flipY ? -1 : 1);
    if (sx !== 1 || sy !== 1) {
      ctx.scale(sx, sy);
    }

    let boxW = renderW;
    let boxH = renderH;

    if (clip.kind === 'color') {
      ctx.fillStyle = clip.color || '#1e293b';
      ctx.fillRect(-renderW / 2, -renderH / 2, renderW, renderH);

      const grad = ctx.createRadialGradient(0, 0, renderW * 0.1, 0, 0, renderW * 0.72);
      grad.addColorStop(0, 'rgba(255,255,255,0.06)');
      grad.addColorStop(1, 'rgba(0,0,0,0.34)');
      ctx.fillStyle = grad;
      ctx.fillRect(-renderW / 2, -renderH / 2, renderW, renderH);
    } else if (clip.kind === 'title') {
      const style = normalizeTitleStyle(clip.titleStyle);
      const text = (clip.text ?? clip.name).trim() || 'Титр';
      const fontSize = Math.max(18, Math.round(renderH * (style.fontSizePct / 100)));
      const fontStack =
        style.fontFamily === 'JetBrains Mono'
          ? '"JetBrains Mono", monospace'
          : `"${style.fontFamily}", Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.font = `${style.fontWeight} ${fontSize}px ${fontStack}`;
      ctx.textAlign = style.align;
      ctx.textBaseline = 'middle';

      const metrics = ctx.measureText(text);
      const padX = Math.round(fontSize * 0.6);
      const padY = Math.round(fontSize * 0.34);
      const hasAccent = style.accentBar && style.backgroundOpacity > 0.01;
      const accentW = hasAccent ? Math.max(4, Math.round(fontSize * 0.09)) : 0;
      const accentPad = hasAccent
        ? accentW * 2 + Math.round(fontSize * 0.14)
        : 0;
      boxW = Math.min(renderW * 0.92, metrics.width + padX + padX + accentPad);
      boxH = fontSize + padY * 2;

      if (style.backgroundOpacity > 0.01) {
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, Math.round(fontSize * 0.22));
        ctx.fillStyle = hexToRgba(style.backgroundColor, style.backgroundOpacity);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = Math.max(1, coordScale * 1.5);
        ctx.stroke();

        if (hasAccent) {
          const accentX = -boxW / 2 + accentW;
          drawRoundedRect(
            ctx,
            accentX,
            -boxH / 2 + padY * 0.55,
            accentW,
            boxH - padY * 1.1,
            accentW / 2
          );
          ctx.fillStyle = clip.color || '#3b82f6';
          ctx.fill();
        }
      }

      const textX =
        style.align === 'left'
          ? -boxW / 2 + padX + accentPad
          : style.align === 'right'
            ? boxW / 2 - padX
            : 0;

      if (style.shadow) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = Math.max(4, fontSize * 0.18);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.max(1, fontSize * 0.05);
      }

      if (style.outlineWidth > 0.1) {
        ctx.strokeStyle = style.outlineColor;
        ctx.lineWidth = Math.max(1, style.outlineWidth * coordScale * 1.5);
        ctx.lineJoin = 'round';
        ctx.strokeText(text, textX, 1, renderW * 0.88);
      }

      ctx.fillStyle = style.color;
      ctx.fillText(text, textX, 1, renderW * 0.88);
      ctx.shadowColor = 'transparent';
    } else if (clip.kind === 'image' && asset) {
      const entry = this.pool.ensureAsset(asset);
      const img = entry?.kind === 'image' ? (entry.element as HTMLImageElement) : null;
      if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const fit = Math.min(renderW / img.naturalWidth, renderH / img.naturalHeight);
        boxW = img.naturalWidth * fit;
        boxH = img.naturalHeight * fit;
        if (chromaKey) {
          this.drawKeyedMedia(ctx, img, boxW, boxH, chromaKey);
        } else {
          ctx.drawImage(img, -boxW / 2, -boxH / 2, boxW, boxH);
        }
      } else {
        this.drawMediaPlaceholder(
          ctx,
          renderW,
          renderH,
          clip.name,
          clip.color,
          entry?.error ?? 'Загрузка изображения…'
        );
      }
    } else if (clip.kind === 'video' && asset) {
      const entry = this.pool.ensureAsset(asset);
      const video = entry?.kind === 'video' ? (entry.element as HTMLVideoElement) : null;
      if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        const fit = Math.min(renderW / video.videoWidth, renderH / video.videoHeight);
        boxW = video.videoWidth * fit;
        boxH = video.videoHeight * fit;
        if (chromaKey) {
          this.drawKeyedMedia(ctx, video, boxW, boxH, chromaKey);
        } else {
          ctx.drawImage(video, -boxW / 2, -boxH / 2, boxW, boxH);
        }
      } else {
        const resLabel =
          asset.width && asset.height ? `${asset.width}×${asset.height}` : 'Видео';
        const tc = formatTimecode(layer.localTimeSec, doc.sequence.fps);
        this.drawMediaPlaceholder(
          ctx,
          renderW,
          renderH,
          clip.name,
          clip.color,
          entry?.error ?? `${resLabel} · ${tc}`
        );
      }
    } else {
      this.drawMediaPlaceholder(ctx, renderW, renderH, clip.name, clip.color, clip.kind.toUpperCase());
    }

    ctx.restore();
    return { boxW, boxH };
  }

  private drawMediaPlaceholder(
    ctx: CanvasRenderingContext2D,
    renderW: number,
    renderH: number,
    title: string,
    _accent: string,
    subtitle: string
  ): void {
    const cardW = Math.min(renderW * 0.62, 460);
    const cardH = Math.min(renderH * 0.32, 152);
    drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 24);
    ctx.fillStyle = 'rgba(23, 26, 31, 0.94)';
    ctx.fill();

    // Кольцевой индикатор Material You вместо старой рамки
    const spinR = 14;
    const angle = (performance.now() / 320) % (Math.PI * 2);
    ctx.beginPath();
    ctx.arc(0, -28, spinR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(32, 58, 94, 0.85)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, -28, spinR, angle, angle + Math.PI * 0.9);
    ctx.strokeStyle = '#A6C8FF';
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#E8ECF2';
    ctx.font = '600 18px "Google Sans Variable", Inter, sans-serif';
    ctx.fillText(title, 0, 10, cardW - 44);

    ctx.fillStyle = '#929AA6';
    ctx.font = '500 12.5px "Google Sans Variable", Inter, sans-serif';
    ctx.fillText(subtitle, 0, 36, cardW - 44);
  }

  dispose(): void {
    this.ctx = null;
    this.scratchCtx = null;
    this.scratchCanvas = null;
    this.keyCtx = null;
    this.keyCanvas = null;
  }
}
