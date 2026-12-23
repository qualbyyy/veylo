import { APP_CONFIG } from '../core/appConfig';
import {
  getClipFadeTimings,
  getClipMaskGeometry,
  hasActiveEffects,
  normalizeChromaKey,
  normalizeClipAnimations,
  normalizeClipEffects,
  normalizeClipMask,
  normalizeTitleStyle,
  type BlendMode,
  type ChromaKeySettings,
  type ClipEffects,
  type ClipMaskSettings,
} from '../core/effects';
import { buildFfmpegKeyframeExpr, normalizeClipKeyframes } from '../core/keyframes';
import type { MediaAsset, SequenceSettings, TimlineDocument, TimelineClip } from '../core/types';
import { isTauri } from '../platform/io';
import { getProjectDurationSec, getVisualRenderTracks } from './timelineMath';

export interface MediaToolchainInfo {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  ffmpegVersion: string | null;
  ffprobeVersion: string | null;
}

export interface MediaProbeResult {
  path: string;
  name: string;
  kind: 'video' | 'audio' | 'image';
  durationSec: number;
  width: number | null;
  height: number | null;
  fps: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  sampleRate: number | null;
  channels: number | null;
  fileSizeBytes: number | null;
}

export interface ExportRenderPlan {
  outputPath: string;
  durationSec: number;
  ffmpegArgs: string[];
}

export interface ExportProgressEvent {
  jobId: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  outTimeSec: number;
  error: string | null;
}

function fmtNum(n: number): string {
  return Number(n.toFixed(4)).toString();
}

function escapeDrawtext(text: string): string {
  // Escape once for drawtext's options and once for the filtergraph.
  const option = text.replace(/[\r\n]+/g, ' ').replace(/[\\':]/g, '\\$&');
  return `'${option.replace(/'/g, "'\\''")}'`;
}

function normalizeFfmpegColor(hex: string, fallback = '0x09090b'): string {
  if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return `0x${hex.slice(1)}`;
  }
  return fallback;
}

function buildFfmpegChromaKeyFilter(chromaKey?: ChromaKeySettings | null): string {
  if (!chromaKey || !chromaKey.enabled) return '';
  const k = normalizeChromaKey(chromaKey);
  const hex = normalizeFfmpegColor(k.color, '0x00b140');
  const r = Number.parseInt(k.color.slice(1, 3), 16);
  const g = Number.parseInt(k.color.slice(3, 5), 16);
  const b = Number.parseInt(k.color.slice(5, 7), 16);
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  // Для нейтральных цветов (чёрный/белый) точнее работает colorkey, для зелёного/синего — chromakey
  const filterName = spread < 28 ? 'colorkey' : 'chromakey';
  const parts = [`${filterName}=${hex}:${fmtNum(k.similarity)}:${fmtNum(Math.max(0.01, k.blend))}`];
  if (k.spill > 0.05 && filterName === 'chromakey' && g > r && g > b) {
    parts.push(`despill=type=green:mix=${fmtNum(k.spill)}`);
  }
  return `,${parts.join(',')}`;
}

function buildFfmpegEffectFilters(effects?: ClipEffects | null): string {
  if (!effects || !hasActiveEffects(effects)) return '';
  const e = normalizeClipEffects(effects);
  const filters: string[] = [];

  if (Math.abs(e.exposure) > 0.01 || Math.abs(e.contrast) > 0.01 || Math.abs(e.saturation) > 0.01) {
    const brightness = (e.exposure / 100) * 0.45;
    const contrast = Math.max(0.1, 1 + (e.contrast / 100) * 0.85);
    const saturation = Math.max(0, 1 + e.saturation / 100);
    filters.push(
      `eq=brightness=${fmtNum(brightness)}:contrast=${fmtNum(contrast)}:saturation=${fmtNum(saturation)}`
    );
  }
  if (Math.abs(e.hueDeg) > 0.01) {
    filters.push(`hue=h=${fmtNum(e.hueDeg)}`);
  }
  if (Math.abs(e.temperature) > 0.5) {
    const t = (e.temperature / 100) * 0.35;
    filters.push(`colorbalance=rm=${fmtNum(t)}:bm=${fmtNum(-t)}`);
  }
  if (e.sepia > 0.5) {
    const k = e.sepia / 100;
    const inv = 1 - k;
    filters.push(
      `colorchannelmixer=rr=${fmtNum(inv + 0.393 * k)}:rg=${fmtNum(0.769 * k)}:rb=${fmtNum(0.189 * k)}:gr=${fmtNum(0.349 * k)}:gg=${fmtNum(inv + 0.686 * k)}:gb=${fmtNum(0.168 * k)}:br=${fmtNum(0.272 * k)}:bg=${fmtNum(0.534 * k)}:bb=${fmtNum(inv + 0.131 * k)}`
    );
  }
  if (e.blurPx > 0.1) {
    filters.push(`gblur=sigma=${fmtNum(e.blurPx)}`);
  }
  return filters.length > 0 ? `,${filters.join(',')}` : '';
}

function applyVignette(filters: string[], input: string, id: string, strength: number): string {
  if (strength <= 0.5) return input;
  const angle = fmtNum((strength / 100) * (Math.PI / 3));
  // vignette drops alpha. Keep the source mask for transparent images and titles.
  filters.push(
    `${input},split[${id}_color][${id}_alpha]`,
    `[${id}_color]vignette=angle=${angle}[${id}_shaded]`,
    `[${id}_alpha]alphaextract[${id}_mask]`,
    `[${id}_shaded][${id}_mask]alphamerge[${id}]`
  );
  return `[${id}]format=rgba`;
}

function buildFfmpegAtempoChain(speed: number): string {
  let remaining = Math.max(0.25, Math.min(4, speed));
  if (Math.abs(remaining - 1) < 0.005) return '';
  const stages: string[] = [];
  while (remaining > 2.0) {
    stages.push('atempo=2');
    remaining /= 2;
  }
  while (remaining < 0.5) {
    stages.push('atempo=0.5');
    remaining /= 0.5;
  }
  if (Math.abs(remaining - 1) >= 0.005) {
    stages.push(`atempo=${fmtNum(remaining)}`);
  }
  return stages.length > 0 ? `,${stages.join(',')}` : '';
}

function buildFadeChain(clip: TimelineClip, kind: 'video' | 'audio'): string {
  const parts: string[] = [];
  const { inSec, outSec, dipSec } = getClipFadeTimings(clip.durationSec, clip.fade, clip.transitionIn);
  const filter = kind === 'audio' ? 'afade' : 'fade';
  const alpha = kind === 'audio' ? '' : ':alpha=1';
  for (const duration of [inSec, dipSec]) {
    if (duration > 0.001) parts.push(`${filter}=t=in:st=0:d=${fmtNum(duration)}${alpha}`);
  }
  if (outSec > 0.001) {
    parts.push(`${filter}=t=out:st=${fmtNum(clip.durationSec - outSec)}:d=${fmtNum(outSec)}${alpha}`);
  }
  return parts.length > 0 ? `,${parts.join(',')}` : '';
}

const FFMPEG_BLEND_MODES = {
  normal: null,
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  'soft-light': 'softlight',
  darken: 'darken',
  lighten: 'lighten',
} satisfies Record<BlendMode, string | null>;

function buildVideoMotion(clip: TimelineClip, start: number, width: number, height: number) {
  const anim = normalizeClipAnimations(clip.animations);
  const inProgress = `clip(t/${fmtNum(anim.inSec)},0,1)`;
  const outProgress = `clip((${fmtNum(clip.durationSec)}-t)/${fmtNum(anim.outSec)},0,1)`;
  const inRemaining = `(1-${inProgress})^3`;
  const outRemaining = `(1-${outProgress})^3`;
  const x: string[] = [];
  const y: string[] = [];
  const scale: string[] = [];
  const rotation: string[] = [];
  const alpha: string[] = [];
  const blur: { sigma: number; duration: number }[] = [];
  const inSlides = {
    slideUp: [0, 0.28], slideDown: [0, -0.28], slideLeft: [-0.32, 0], slideRight: [0.32, 0],
  };
  const outSlides = {
    slideUpOut: [0, -0.28], slideDownOut: [0, 0.28], slideLeftOut: [-0.32, 0], slideRightOut: [0.32, 0],
  };
  const addSlide = ([dx, dy]: number[], remaining: string) => {
    if (dx) x.push(`${fmtNum(dx * width)}*${remaining}`);
    if (dy) y.push(`${fmtNum(dy * height)}*${remaining}`);
  };

  switch (anim.inType) {
    case 'fadeIn':
      alpha.push(`(1-${inRemaining})`);
      break;
    case 'popZoom':
      scale.push(`max(0.05,1+2.70158*(${inProgress}-1)^3+1.70158*(${inProgress}-1)^2)`);
      alpha.push(`min(1,${inProgress}*2.4)`);
      break;
    case 'blurIn':
      scale.push(`(1+0.08*${inRemaining})`);
      alpha.push(`(1-${inRemaining})`);
      blur.push({ sigma: 14, duration: anim.inSec });
      break;
    case 'slideUp':
    case 'slideDown':
    case 'slideLeft':
    case 'slideRight':
      addSlide(inSlides[anim.inType], inRemaining);
      alpha.push(`min(1,${inProgress}*1.8)`);
      break;
  }

  if (anim.outType !== 'none') alpha.push(`(1-${outRemaining})`);
  switch (anim.outType) {
    case 'shrinkOut':
      scale.push(`max(0.05,1-${outRemaining})`);
      break;
    case 'slideUpOut':
    case 'slideDownOut':
    case 'slideLeftOut':
    case 'slideRightOut':
      addSlide(outSlides[anim.outType], outRemaining);
      break;
  }

  if (clip.durationSec > 0.05) {
    const progress = `clip(t/${fmtNum(clip.durationSec)},0,1)`;
    switch (anim.loopType) {
      case 'kenBurnsIn':
        scale.push(`(1+0.14*${progress})`);
        break;
      case 'kenBurnsOut':
        scale.push(`(1.14-0.14*${progress})`);
        break;
      case 'breathe':
        scale.push('(1+sin(t*2.2)*0.035)');
        break;
      case 'handheld':
        x.push(`${width}*(sin(t*2.7)*0.008+sin(t*5.1)*0.0035)`);
        y.push(`${height}*cos(t*2.3)*0.007`);
        rotation.push('sin(t*1.9)*0.9');
        break;
    }
  }

  let wipe: { mask: string; durationSec: number } | null = null;
  let flashDurationSec = 0;
  const transition = clip.transitionIn;
  if (transition && transition.durationSec > 0.001) {
    const progress = `clip(t/${fmtNum(transition.durationSec)},0,1)`;
    const remaining = `(1-${progress})^3`;
    switch (transition.type) {
      case 'dipWhite':
        flashDurationSec = Math.min(clip.durationSec, transition.durationSec);
        break;
      case 'wipeLeft':
        wipe = { mask: `gte(X,W*(1-${progress}))`, durationSec: transition.durationSec };
        break;
      case 'wipeRight':
        wipe = { mask: `lt(X,W*${progress})`, durationSec: transition.durationSec };
        break;
      case 'wipeUp':
        wipe = { mask: `gte(Y,H*(1-${progress}))`, durationSec: transition.durationSec };
        break;
      case 'wipeDown':
        wipe = { mask: `lt(Y,H*${progress})`, durationSec: transition.durationSec };
        break;
      case 'iris':
        wipe = {
          mask: `lte(hypot(X-W/2,Y-H/2),hypot(W,H)/2*${progress})`,
          durationSec: transition.durationSec,
        };
        break;
      case 'slideLeft':
        x.push(`${width}*${remaining}`);
        break;
      case 'slideRight':
        x.push(`(-${width})*${remaining}`);
        break;
      case 'slideUp':
        y.push(`${height}*${remaining}`);
        break;
      case 'slideDown':
        y.push(`(-${height})*${remaining}`);
        break;
      case 'zoomIn':
        scale.push(`(1+0.35*${remaining})`);
        break;
      case 'zoomOut':
        scale.push(`(1-0.35*${remaining})`);
        break;
      case 'spin':
        rotation.push(`(-180)*${remaining}`);
        scale.push(`max(0.15,1-0.6*${remaining})`);
        break;
      case 'blur':
        blur.push({ sigma: 18, duration: transition.durationSec });
        break;
    }
  }

  const time = `(t+${fmtNum(start)})`;
  switch (clip.effects?.motionEffect) {
    case 'shake':
      x.push(`${width}*sin(${time}*36)*0.012`);
      y.push(`${height}*cos(${time}*29)*0.01`);
      rotation.push(`sin(${time}*22)*1.4`);
      break;
    case 'glitch':
      x.push(`${width}*max(0,sin(${time}*19.7)*sin(${time}*41.3)-0.45)*0.04`);
      break;
  }
  return { x, y, scale, rotation, alpha, blur, wipe, flashDurationSec };
}

function filterAlpha(expr: string): string {
  // geq uses T, while the time expressions in scale, rotate and overlay use t.
  return `format=gbrap,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${expr.replace(/\bt\b/g, 'T')})':i=nearest`;
}

function buildClipMaskAlpha(mask: ClipMaskSettings, sequence: SequenceSettings): string {
  const { width, height } = sequence;
  const { x, y, radiusX, radiusY, directionX, directionY, halfBand } = getClipMaskGeometry(mask, width, height);
  // Sample at pixel centers, mapped back to preview coordinates for exports at any aspect ratio.
  const dx = `((X+0.5)*${width}/W-${x})`;
  const dy = `((Y+0.5)*${height}/H-${y})`;
  const edge = (distance: string) =>
    mask.feather === 0 ? `lte(${distance},1)` : `clip((1-${distance})/${mask.feather},0,1)`;

  let alpha: string;
  if (mask.shape === 'linear') {
    const projection = `(${dx}*(${directionX})+${dy}*(${directionY}))`;
    alpha = halfBand ? `clip(0.5-${projection}/${2 * halfBand},0,1)` : `lte(${projection},0)`;
  } else if (mask.shape === 'circle') {
    alpha = edge(`hypot(${dx}/${radiusX},${dy}/${radiusY})`);
  } else {
    alpha = `${edge(`abs(${dx})/${radiusX}`)}*${edge(`abs(${dy})/${radiusY}`)}`;
  }
  return mask.invert ? `1-(${alpha})` : alpha;
}

function buildDrawtext(clip: TimelineClip, height: number, scale: number, x = 0, y = 0): string {
  const style = normalizeTitleStyle(clip.titleStyle);
  const text = escapeDrawtext((clip.text ?? clip.name).trim() || 'Титр');
  const fontSize = Math.max(18, Math.round(height * (style.fontSizePct / 100) * scale));
  const fontColor = normalizeFfmpegColor(style.color, '0xf8fafc');
  const box = style.backgroundOpacity > 0.01
    ? `:box=1:boxcolor=${normalizeFfmpegColor(style.backgroundColor)}@${fmtNum(style.backgroundOpacity)}:boxborderw=${Math.round(fontSize * 0.3)}`
    : '';
  const outline = style.outlineWidth > 0.1
    ? `:borderw=${Math.round(style.outlineWidth)}:bordercolor=${normalizeFfmpegColor(style.outlineColor, '0x000000')}`
    : '';
  const shadow = style.shadow ? ':shadowcolor=0x000000@0.65:shadowx=0:shadowy=2' : '';
  // Fontconfig supplies a fallback if the app's bundled webfonts aren't installed.
  return `drawtext=font='${style.fontFamily}':text=${text}:expansion=none:fontcolor=${fontColor}:fontsize=${fontSize}${box}${outline}${shadow}:x=(w-text_w)/2+(${fmtNum(x)}):y=(h-text_h)/2+(${fmtNum(y)})`;
}

function compositeBlend(
  filters: string[], base: string, layer: string, out: string, mode: string, enable: string
): void {
  const original = `${out}_base`;
  const backdrop = `${out}_backdrop`;
  const foreground = `${out}_foreground`;
  const mask = `${out}_mask`;
  const blended = `${out}_blend`;
  const keyed = `${out}_keyed`;
  // Blend in RGB with the backdrop first (overlay and soft light aren't commutative).
  // Reapply the layer's own alpha before compositing the blended colors over the backdrop.
  filters.push(
    `${base}format=gbrp,split[${original}][${backdrop}]`,
    `${layer}format=gbrap,split[${foreground}][${mask}_rgba]`,
    `[${mask}_rgba]alphaextract[${mask}]`,
    `[${backdrop}][${foreground}]blend=all_mode=${mode}:enable='${enable}':eof_action=pass[${blended}]`,
    `[${blended}][${mask}]alphamerge=shortest=0:eof_action=pass[${keyed}]`,
    `[${original}][${keyed}]overlay=0:0:format=rgb:enable='${enable}':eof_action=pass[${out}]`
  );
}

function finishVideoLayer(
  filters: string[], layer: string, id: string, width: number,
  motion: ReturnType<typeof buildVideoMotion>, effect: ClipEffects['motionEffect'],
  maskAlpha: string | null
): string {
  if (motion.blur.length) {
    const blurred = `${id}_blur`;
    const commands = motion.blur.map(({ sigma, duration }, index) => {
      const target = `gblur@${id}_${index}`;
      const end = fmtNum(duration);
      const value = `${sigma}*(1-TI)^3`;
      return `sendcmd=c='0-${end} [expr] ${target} sigma ${value},[expr] ${target} sigmaV ${value}',${target}=sigma=${sigma}:enable='lt(t,${end})'`;
    });
    filters.push(`${layer}format=gbrap,premultiply=inplace=1,${commands.join(',')},unpremultiply=inplace=1[${blurred}]`);
    layer = `[${blurred}]`;
  }
  if (effect === 'glow') {
    const glow = `${id}_glow`;
    filters.push(
      `${layer}split[${glow}_original][${glow}_source]`,
      `[${glow}_source]format=gbrap,premultiply=inplace=1,gblur=sigma=12,unpremultiply=inplace=1,format=rgba,colorchannelmixer=aa=0.45[${glow}_halo]`,
      `[${glow}_halo][${glow}_original]overlay=0:0:format=rgb[${glow}]`
    );
    layer = `[${glow}]`;
  }
  if (effect === 'rgbShift' || effect === 'glitch') {
    const shift = Math.round(effect === 'glitch' ? Math.max(4, width * 0.008) : Math.max(2, width * 0.004));
    const shifted = `${id}_shift`;
    filters.push(`${layer}format=gbrap,rgbashift=rh=-${shift}:bh=${shift}[${shifted}]`);
    layer = `[${shifted}]`;
  }
  if (motion.wipe) {
    const wiped = `${id}_wipe`;
    // The mask is in canvas coordinates, independent of the clip's size and position.
    filters.push(`${layer}${filterAlpha(motion.wipe.mask)}:enable='lt(t,${fmtNum(motion.wipe.durationSec)})'[${wiped}]`);
    layer = `[${wiped}]`;
  }
  if (maskAlpha) {
    const masked = `${id}_masked`;
    filters.push(`${layer}${filterAlpha(maskAlpha)}[${masked}]`);
    layer = `[${masked}]`;
  }
  return layer;
}

/**
 * Чистый детерминированный построитель аргументов FFmpeg для декларативного проекта Timline.
 * Передаёт только пути к исходным файлам (`asset.sourcePath`), никогда не использует байты/Vec<u8>.
 */
export function buildFfmpegRenderPlan(
  doc: TimlineDocument,
  outputPath: string
): ExportRenderPlan {
  const exp = doc.exportSettings;
  const seq = doc.sequence;
  const durationSec = getProjectDurationSec(doc);
  const width = Math.max(160, 2 * Math.floor(Math.round(exp.width || seq.width) / 2));
  const height = Math.max(160, 2 * Math.floor(Math.round(exp.height || seq.height) / 2));
  const fps = Math.max(1, exp.fps || seq.fps);
  const sampleRate = Math.max(8000, seq.sampleRate || 48000);
  const bg = normalizeFfmpegColor(seq.backgroundColor);

  const assetsById = new Map<string, MediaAsset>();
  for (const a of doc.assets) {
    assetsById.set(a.id, a);
  }

  const tracksById = new Map(doc.tracks.map((t) => [t.id, t]));
  const anySolo = doc.tracks.some((t) => t.solo);

  // Собираем уникальные локальные медиа-входы
  const inputIndexByPath = new Map<string, number>();
  const args: string[] = [
    // Input 0: базовый холст секвенции
    '-f',
    'lavfi',
    '-i',
    `color=c=${bg}:s=${width}x${height}:r=${fmtNum(fps)}:d=${fmtNum(durationSec)}`,
    // Input 1: базовая тишина
    '-f',
    'lavfi',
    '-i',
    `anullsrc=r=${sampleRate}:cl=stereo`,
  ];
  let nextInputIdx = 2;

  const ensureMediaInput = (asset: MediaAsset): number | null => {
    const p = asset.sourcePath.trim();
    if (!p || p.startsWith('blob:') || p.startsWith('data:')) return null;
    const existing = inputIndexByPath.get(p);
    if (existing !== undefined) return existing;
    const idx = nextInputIdx;
    nextInputIdx += 1;
    inputIndexByPath.set(p, idx);
    if (asset.kind === 'image') {
      args.push('-loop', '1', '-i', p);
    } else {
      args.push('-i', p);
    }
    return idx;
  };

  const visualTracks = getVisualRenderTracks(doc);
  const visualClips = [...doc.tracks].reverse()
    .flatMap((track) => track.hidden ? [] : visualTracks.get(track.id) ?? []);

  const filterParts: string[] = [];
  let currentVideoLabel = '[0:v]';
  let stageIdx = 0;

  for (const { clip, tailSec } of visualClips) {
    const start = Math.max(0, clip.startSec);
    const displayDuration = Math.max(0.05, clip.durationSec) + tailSec;
    const end = start + displayDuration;
    const eof = tailSec > 0 ? 'repeat' : 'pass';
    const enable = `between(t,${fmtNum(start)},${fmtNum(end)})`;
    const kfs = clip.keyframes?.length ? normalizeClipKeyframes(clip.keyframes, clip.durationSec) : [];
    const hasKfs = kfs.length > 0;
    const opacity = hasKfs ? 1 : Math.max(0, Math.min(1, clip.transform.opacity));
    const id = `v_${stageIdx++}`;
    const source = `${id}_source`;
    const motion = buildVideoMotion(clip, start, width, height);
    const baseScale = hasKfs && clip.kind === 'title' ? 1 : Math.max(0.05, clip.transform.scale);
    if (hasKfs) {
      const kfOpacity = buildFfmpegKeyframeExpr(kfs, 'opacity');
      if (kfOpacity !== '1') motion.alpha.push(kfOpacity);
      const kfRot = buildFfmpegKeyframeExpr(kfs, 'rotationDeg');
      if (kfRot !== '0') motion.rotation.unshift(kfRot);
      const kfScale = buildFfmpegKeyframeExpr(kfs, 'scale');
      if (kfScale !== fmtNum(baseScale)) {
        motion.scale.unshift(baseScale === 1 ? `(${kfScale})` : `((${kfScale})/${fmtNum(baseScale)})`);
      }
    }
    const effect = normalizeClipEffects(clip.effects);
    const blendMode = FFMPEG_BLEND_MODES[effect.blendMode];
    const mask = clip.mask?.enabled === true ? normalizeClipMask(clip.mask) : null;
    const maskAlpha = mask ? buildClipMaskAlpha(mask, seq) : null;
    const needsCanvas = mask || blendMode || motion.wipe || motion.blur.length
      || effect.motionEffect === 'glow' || effect.motionEffect === 'rgbShift' || effect.motionEffect === 'glitch';
    const animated = hasKfs || motion.x.length || motion.y.length || motion.scale.length
      || motion.rotation.length || motion.alpha.length || motion.blur.length || motion.wipe;
    const fxChain = buildFfmpegEffectFilters(clip.effects);
    const fadeChain = buildFadeChain(clip, 'video');
    const { x, y, scale, rotationDeg } = clip.transform;

    if (clip.kind === 'title' && !hasKfs && !needsCanvas && !animated && !fxChain && !fadeChain && effect.vignette <= 0.5
      && opacity >= 0.999 && Math.abs(rotationDeg) <= 0.01 && !clip.flipX && !clip.flipY) {
      filterParts.push(`${currentVideoLabel}${buildDrawtext(clip, height, scale, x, y)}:enable='${enable}'[${id}]`);
      currentVideoLabel = `[${id}]`;
      continue;
    }

    const scaledW = Math.max(2, Math.round(width * baseScale));
    const scaledH = Math.max(2, Math.round(height * baseScale));
    const canvas = `s=${width}x${height}:r=${fmtNum(fps)}:d=${fmtNum(displayDuration)}`;
    let sourceChain: string;
    let ckChain = '';
    let maskedBackdrop: string | null = null;
    if (clip.kind === 'color') {
      sourceChain = `color=c=${normalizeFfmpegColor(clip.color, '0x1e293b')}:${canvas}`;
      if (scaledW !== width || scaledH !== height) sourceChain += `,scale=${scaledW}:${scaledH}`;
    } else if (clip.kind === 'title') {
      sourceChain = `color=c=black@0:${canvas},format=rgba,${buildDrawtext(clip, height, baseScale)}`;
    } else {
      const asset = clip.assetId ? assetsById.get(clip.assetId) : undefined;
      if (!asset) continue;
      const inputIdx = ensureMediaInput(asset);
      if (inputIdx === null) continue;

      const srcStart = Math.max(0, clip.sourceInSec);
      const srcEnd = srcStart + displayDuration * clip.speed;
      const speedFactor = 1 / Math.max(0.25, Math.min(4, clip.speed));
      const trim = asset.kind === 'image'
        ? `trim=duration=${fmtNum(displayDuration)},setpts=PTS-STARTPTS`
        : `trim=start=${fmtNum(srcStart)}:end=${fmtNum(srcEnd)},setpts=(PTS-STARTPTS)*${fmtNum(speedFactor)}`;
      const rate = animated ? `,fps=${fmtNum(fps)}` : '';
      if (clip.blurFill && !clip.chromaKey?.enabled) {
        const bgLabel = `${id}_bg`;
        const backdrop = `${id}_backdrop`;
        if (mask) {
          const coverWidth = Math.ceil(width * 1.08 / 2) * 2;
          const coverHeight = Math.ceil(height * 1.08 / 2) * 2;
          filterParts.push(
            `[${inputIdx}:v]${trim},fps=${fmtNum(fps)},scale=${coverWidth}:${coverHeight}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=22,format=rgba,lutrgb=r='val*0.68':g='val*0.68':b='val*0.68'[${bgLabel}]`
          );
          maskedBackdrop = `[${bgLabel}]`;
        } else {
          filterParts.push(
            `[${inputIdx}:v]${trim},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=22,settb=AVTB,setpts=PTS+${fmtNum(start)}/TB[${bgLabel}]`,
            `${currentVideoLabel}[${bgLabel}]overlay=0:0:enable='${enable}':eof_action=${eof}[${backdrop}]`
          );
          currentVideoLabel = `[${backdrop}]`;
        }
      }
      sourceChain = `[${inputIdx}:v]${trim}${rate},scale=${scaledW}:${scaledH}:force_original_aspect_ratio=decrease`;
      ckChain = buildFfmpegChromaKeyFilter(clip.chromaKey);
    }

    const flip = `${clip.flipX ? ',hflip' : ''}${clip.flipY ? ',vflip' : ''}`;
    const angle = fmtNum((rotationDeg * Math.PI) / 180);
    const rotSum = hasKfs ? motion.rotation.join('+') : [fmtNum(rotationDeg), ...motion.rotation].join('+');
    const dynamicRotation = motion.rotation.length
      ? `,rotate='(${rotSum})*PI/180':c=none:ow='ceil(hypot(iw,ih))':oh='ceil(hypot(iw,ih))'`
      : '';
    const staticRotation = !hasKfs && Math.abs(rotationDeg) > 0.01
      ? `,rotate=${angle}:c=none:ow='ceil(rotw(${angle}))':oh='ceil(roth(${angle}))'`
      : '';
    const zoom = motion.scale.length
      ? `,scale=w='max(2,round(iw*${motion.scale.join('*')}))':h='max(2,round(ih*${motion.scale.join('*')}))':eval=frame`
      : '';
    const alpha = opacity < 0.999 ? `,colorchannelmixer=aa=${fmtNum(opacity)}` : '';
    const animAlpha = motion.alpha.length ? `,${filterAlpha(motion.alpha.join('*'))}` : '';
    const opacityChain = `${alpha}${fadeChain}${animAlpha}`;
    const sourceOpacity = maskedBackdrop ? '' : opacityChain;
    const graded = applyVignette(filterParts, `${sourceChain}${flip}${fxChain},format=rgba`, `${id}_vignette`, effect.vignette);
    const rotAndScale = motion.rotation.length > 0 && motion.scale.length > 0;
    let chain: string;
    if (rotAndScale) {
      // Scale onto a fixed-size transparent canvas sized for the max effective scale before rotate to avoid FFmpeg's rotate -> scale=eval=frame ghosting and clipping.
      const maxKfScale = hasKfs ? Math.max(...kfs.map((k) => k.scale)) : baseScale;
      const maxEffScale = Math.max(baseScale, maxKfScale);
      const maxW = Math.max(2, Math.round(width * maxEffScale));
      const maxH = Math.max(2, Math.round(height * maxEffScale));
      const diag = Math.ceil(Math.hypot(maxW, maxH) * 1.25);
      const evenDiag = diag % 2 === 0 ? diag : diag + 1;
      const rotExpr = `(${rotSum})*PI/180`;
      filterParts.push(
        `${graded}${ckChain}${sourceOpacity}${zoom}[${id}_scaled]`,
        `color=c=black@0:s=${evenDiag}x${evenDiag}:r=${fmtNum(fps)}:d=${fmtNum(displayDuration)},format=rgba[${id}_rotbg]`
      );
      chain = `[${id}_rotbg][${id}_scaled]overlay=x='(W-w)/2':y='(H-h)/2':format=rgb,rotate='${rotExpr}':c=none,setsar=1`;
    } else {
      chain = `${graded}${ckChain}${sourceOpacity}${dynamicRotation || staticRotation}${zoom},setsar=1`;
    }
    const kfOffsetX = hasKfs ? buildFfmpegKeyframeExpr(kfs, 'x') : fmtNum(x);
    const kfOffsetY = hasKfs ? buildFfmpegKeyframeExpr(kfs, 'y') : fmtNum(y);
    const position = (center: string, offsetExpr: string, movement: string[]) => {
      const time = needsCanvas ? 't' : `(t-${fmtNum(start)})`;
      return [center, offsetExpr, ...movement].join('+').replace(/\bt\b/g, time);
    };
    const xy = `x='${position('(W-w)/2', kfOffsetX, motion.x)}':y='${position('(H-h)/2', kfOffsetY, motion.y)}'`;

    if (needsCanvas) {
      const placed = `${id}_placed`;
      filterParts.push(`${chain}[${source}]`);
      if (!maskedBackdrop) filterParts.push(`color=c=black@0:${canvas},format=rgba[${id}_canvas]`);
      const base = maskedBackdrop ?? `[${id}_canvas]`;
      const placedOpacity = maskedBackdrop ? opacityChain : '';
      filterParts.push(
        `${base}[${source}]overlay=${xy}:format=rgb:eof_action=${eof}${placedOpacity}[${placed}]`
      );
      const layer = finishVideoLayer(filterParts, `[${placed}]`, id, width, motion, effect.motionEffect, maskAlpha);
      const timed = `${id}_timed`;
      filterParts.push(`${layer}settb=AVTB,setpts=PTS+${fmtNum(start)}/TB[${timed}]`);
      if (blendMode) {
        compositeBlend(filterParts, currentVideoLabel, `[${timed}]`, id, blendMode, enable);
      } else {
        filterParts.push(`${currentVideoLabel}[${timed}]overlay=0:0:format=rgb:enable='${enable}':eof_action=pass[${id}]`);
      }
    } else {
      filterParts.push(
        `${chain},settb=AVTB,setpts=PTS+${fmtNum(start)}/TB[${source}]`,
        `${currentVideoLabel}[${source}]overlay=${xy}:enable='${enable}':eof_action=${eof}[${id}]`
      );
    }
    currentVideoLabel = `[${id}]`;

    if (motion.flashDurationSec > 0.001) {
      const flashLabel = `${id}_flash`;
      const flashedOut = `${id}_flashed`;
      const flashD = fmtNum(motion.flashDurationSec);
      const flashEnd = fmtNum(start + motion.flashDurationSec);
      filterParts.push(
        `color=c=white:s=${width}x${height}:r=${fmtNum(fps)}:d=${flashD},format=rgba,fade=t=out:st=0:d=${flashD}:alpha=1,settb=AVTB,setpts=PTS+${fmtNum(start)}/TB[${flashLabel}]`,
        `${currentVideoLabel}[${flashLabel}]overlay=0:0:enable='between(t,${fmtNum(start)},${flashEnd})':eof_action=pass[${flashedOut}]`
      );
      currentVideoLabel = `[${flashedOut}]`;
    }
  }

  // Финальный формат видео
  filterParts.push(`${currentVideoLabel}trim=duration=${fmtNum(durationSec)},format=yuv420p[vout]`);

  // Аудио-микс
  const audioLabels: string[] = ['[a_base]'];
  filterParts.push(`[1:a]atrim=duration=${fmtNum(durationSec)},asetpts=PTS-STARTPTS[a_base]`);

  let audioIdx = 0;
  for (const clip of doc.clips) {
    if (clip.disabled || clip.muted) continue;
    const track = tracksById.get(clip.trackId);
    if (!track || track.muted || (anySolo && !track.solo)) continue;
    const asset = clip.assetId ? assetsById.get(clip.assetId) : undefined;
    if (!asset || !asset.hasAudio) continue;
    if (clip.kind !== 'audio' && clip.kind !== 'video') continue;

    const inputIdx = ensureMediaInput(asset);
    if (inputIdx === null) continue;

    const gain = Math.max(0, Math.min(2, track.volume * clip.volume));
    if (gain <= 0) continue;

    const srcStart = Math.max(0, clip.sourceInSec);
    const srcEnd = srcStart + clip.durationSec * clip.speed;
    const delayMs = Math.max(0, Math.round(clip.startSec * 1000));
    const label = `a_${audioIdx}`;
    audioIdx += 1;

    const atempoChain = buildFfmpegAtempoChain(clip.speed);
    const audioFadeChain = buildFadeChain(clip, 'audio');

    filterParts.push(
      `[${inputIdx}:a]atrim=start=${fmtNum(srcStart)}:end=${fmtNum(srcEnd)},asetpts=PTS-STARTPTS${atempoChain},volume=${fmtNum(gain)}${audioFadeChain},adelay=${delayMs}|${delayMs}[${label}]`
    );
    audioLabels.push(`[${label}]`);
  }

  if (audioLabels.length === 1) {
    filterParts.push(`[a_base]anull[aout]`);
  } else {
    filterParts.push(
      `${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=first:dropout_transition=0:normalize=0[aout]`
    );
  }

  args.push('-filter_complex', filterParts.join(';'));
  args.push('-map', '[vout]', '-map', '[aout]');
  args.push('-t', fmtNum(durationSec));
  args.push('-r', fmtNum(fps));
  args.push('-c:v', exp.videoCodec);
  args.push('-crf', String(Math.round(exp.crf)));

  if (exp.videoCodec === 'libx264' || exp.videoCodec === 'libx265') {
    args.push('-preset', exp.preset);
  } else if (exp.videoCodec === 'libvpx-vp9') {
    args.push('-b:v', '0');
  }

  args.push('-pix_fmt', 'yuv420p');
  args.push('-c:a', exp.audioCodec);
  args.push('-b:a', `${Math.round(exp.audioBitrateKbps)}k`);

  if (exp.format === 'mp4' || exp.format === 'mov') {
    args.push('-movflags', '+faststart');
  }

  return {
    outputPath,
    durationSec,
    ffmpegArgs: args,
  };
}

export async function checkMediaToolchain(): Promise<MediaToolchainInfo> {
  if (!isTauri()) {
    return {
      ffmpegAvailable: false,
      ffprobeAvailable: false,
      ffmpegVersion: null,
      ffprobeVersion: null,
    };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<MediaToolchainInfo>('check_media_toolchain');
}

export async function probeMediaFile(path: string): Promise<MediaProbeResult> {
  if (!isTauri()) {
    throw new Error(`ffprobe доступен только в десктопном приложении ${APP_CONFIG.name}`);
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<MediaProbeResult>('probe_media_file', { path });
}

export async function startExportRender(
  doc: TimlineDocument,
  outputPath: string
): Promise<string> {
  if (!isTauri()) {
    throw new Error(`Экспорт через FFmpeg доступен только в десктопном приложении ${APP_CONFIG.name}`);
  }
  const plan = buildFfmpegRenderPlan(doc, outputPath);
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('export_timeline', { plan });
}

export async function cancelExportRender(jobId: string): Promise<boolean> {
  if (!isTauri()) return false;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<boolean>('cancel_export', { jobId });
}

export async function subscribeExportProgress(
  listener: (event: ExportProgressEvent) => void
): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<ExportProgressEvent>(APP_CONFIG.exportProgressEvent, (ev) => {
    listener(ev.payload);
  });
  return unlisten;
}
