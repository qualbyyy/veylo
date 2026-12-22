import { APP_CONFIG } from '../core/appConfig';
import {
  hasActiveEffects,
  normalizeChromaKey,
  normalizeClipEffects,
  normalizeTitleStyle,
  type ChromaKeySettings,
  type ClipEffects,
} from '../core/effects';
import type { MediaAsset, TimlineDocument, TimelineClip } from '../core/types';
import { isTauri } from '../platform/io';
import { getProjectDurationSec } from './timelineMath';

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
  return text
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\n/g, ' ');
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
  if (e.vignette > 0.5) {
    const angle = (e.vignette / 100) * (Math.PI / 3);
    filters.push(`vignette=angle=${fmtNum(angle)}`);
  }
  return filters.length > 0 ? `,${filters.join(',')}` : '';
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

function buildVideoFadeChain(clip: TimelineClip): string {
  const parts: string[] = [];
  const inSec = Math.max(
    clip.fade?.inSec ?? 0,
    clip.transitionIn &&
      (clip.transitionIn.type === 'crossfade' || clip.transitionIn.type === 'dipBlack')
      ? clip.transitionIn.durationSec
      : 0
  );
  const outSec = clip.fade?.outSec ?? 0;
  if (inSec > 0.01) {
    parts.push(`fade=t=in:st=0:d=${fmtNum(Math.min(inSec, clip.durationSec))}:alpha=1`);
  }
  if (outSec > 0.01) {
    const clampedOut = Math.min(outSec, clip.durationSec);
    const outStart = Math.max(0, clip.durationSec - clampedOut);
    parts.push(`fade=t=out:st=${fmtNum(outStart)}:d=${fmtNum(clampedOut)}:alpha=1`);
  }
  return parts.length > 0 ? `,${parts.join(',')}` : '';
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
  const width = Math.max(160, Math.round(exp.width || seq.width));
  const height = Math.max(160, Math.round(exp.height || seq.height));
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

  // Визуальные клипы в порядке композитинга (снизу вверх: обратный порядок tracks)
  const visualClips: TimelineClip[] = [];
  for (let i = doc.tracks.length - 1; i >= 0; i -= 1) {
    const track = doc.tracks[i];
    if (track.hidden) continue;
    for (const clip of doc.clips) {
      if (clip.trackId !== track.id || clip.disabled) continue;
      if (clip.kind === 'audio') continue;
      visualClips.push(clip);
    }
  }

  const filterParts: string[] = [];
  let currentVideoLabel = '[0:v]';
  let stageIdx = 0;

  for (const clip of visualClips) {
    const start = Math.max(0, clip.startSec);
    const end = start + Math.max(0.05, clip.durationSec);
    const enableExpr = `between(t,${fmtNum(start)},${fmtNum(end)})`;
    const opacity = Math.max(0, Math.min(1, clip.transform.opacity));

    if (clip.kind === 'color') {
      const colLabel = `c_${stageIdx}`;
      const outLabel = `v_${stageIdx}`;
      stageIdx += 1;
      const col = normalizeFfmpegColor(clip.color, '0x1e293b');
      const fxChain = buildFfmpegEffectFilters(clip.effects);
      const fadeChain = buildVideoFadeChain(clip);
      const alphaExpr =
        opacity < 0.999 || fadeChain
          ? `,format=rgba${opacity < 0.999 ? `,colorchannelmixer=aa=${fmtNum(opacity)}` : ''}${fadeChain}`
          : '';
      filterParts.push(
        `color=c=${col}:s=${width}x${height}:r=${fmtNum(fps)}:d=${fmtNum(clip.durationSec)}${fxChain}${alphaExpr},setpts=PTS+${fmtNum(start)}/TB[${colLabel}]`
      );
      filterParts.push(
        `${currentVideoLabel}[${colLabel}]overlay=0:0:enable='${enableExpr}':eof_action=pass[${outLabel}]`
      );
      currentVideoLabel = `[${outLabel}]`;
      continue;
    }

    if (clip.kind === 'title') {
      const outLabel = `v_${stageIdx}`;
      stageIdx += 1;
      const style = normalizeTitleStyle(clip.titleStyle);
      const text = escapeDrawtext((clip.text ?? clip.name).trim() || 'Title');
      const fontSize = Math.max(18, Math.round(height * (style.fontSizePct / 100) * clip.transform.scale));
      const xExpr = `(w-text_w)/2+${Math.round(clip.transform.x)}`;
      const yExpr = `(h-text_h)/2+${Math.round(clip.transform.y)}`;
      const fontColor = `${normalizeFfmpegColor(style.color, '0xf8fafc')}@${fmtNum(opacity)}`;
      const boxParts =
        style.backgroundOpacity > 0.01
          ? `:box=1:boxcolor=${normalizeFfmpegColor(style.backgroundColor, '0x09090b')}@${fmtNum(style.backgroundOpacity * opacity)}:boxborderw=${Math.round(fontSize * 0.3)}`
          : ':box=0';
      const outlineParts =
        style.outlineWidth > 0.1
          ? `:borderw=${fmtNum(style.outlineWidth)}:bordercolor=${normalizeFfmpegColor(style.outlineColor, '0x000000')}`
          : '';
      const shadowParts = style.shadow ? ':shadowcolor=0x000000@0.65:shadowx=0:shadowy=2' : '';
      filterParts.push(
        `${currentVideoLabel}drawtext=text='${text}':fontcolor=${fontColor}:fontsize=${fontSize}${boxParts}${outlineParts}${shadowParts}:x=${xExpr}:y=${yExpr}:enable='${enableExpr}'[${outLabel}]`
      );
      currentVideoLabel = `[${outLabel}]`;
      continue;
    }

    const asset = clip.assetId ? assetsById.get(clip.assetId) : undefined;
    if (!asset) continue;
    const inputIdx = ensureMediaInput(asset);
    if (inputIdx === null) continue;

    const clipLabel = `m_${stageIdx}`;
    const outLabel = `v_${stageIdx}`;
    stageIdx += 1;

    const scaledW = Math.max(2, Math.round(width * clip.transform.scale));
    const scaledH = Math.max(2, Math.round(height * clip.transform.scale));
    const srcStart = Math.max(0, clip.sourceInSec);
    const srcEnd = srcStart + clip.durationSec * clip.speed;
    const speedFactor = 1 / Math.max(0.25, Math.min(4, clip.speed));
    const fxChain = buildFfmpegEffectFilters(clip.effects);
    const ckChain = buildFfmpegChromaKeyFilter(clip.chromaKey);
    const flipChain = `${clip.flipX ? ',hflip' : ''}${clip.flipY ? ',vflip' : ''}`;
    const rotChain =
      Math.abs(clip.transform.rotationDeg) > 0.01
        ? `,rotate=${fmtNum((clip.transform.rotationDeg * Math.PI) / 180)}:c=none:ow=rotw(iw):oh=roth(ih)`
        : '';
    const alphaChain = opacity < 0.999 ? `,colorchannelmixer=aa=${fmtNum(opacity)}` : '';
    const fadeChain = buildVideoFadeChain(clip);
    const xPos = Math.round((width - scaledW) / 2 + clip.transform.x);
    const yPos = Math.round((height - scaledH) / 2 + clip.transform.y);

    if (clip.blurFill && !clip.chromaKey?.enabled) {
      const bgLabel = `bf_${stageIdx}`;
      const fgOut = `bfo_${stageIdx}`;
      if (asset.kind === 'image') {
        filterParts.push(
          `[${inputIdx}:v]trim=duration=${fmtNum(clip.durationSec)},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=22,setpts=PTS+${fmtNum(start)}/TB[${bgLabel}]`
        );
      } else {
        filterParts.push(
          `[${inputIdx}:v]trim=start=${fmtNum(srcStart)}:end=${fmtNum(srcEnd)},setpts=(PTS-STARTPTS)*${fmtNum(speedFactor)},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=22,setpts=PTS+${fmtNum(start)}/TB[${bgLabel}]`
        );
      }
      filterParts.push(
        `${currentVideoLabel}[${bgLabel}]overlay=0:0:enable='${enableExpr}':eof_action=pass[${fgOut}]`
      );
      currentVideoLabel = `[${fgOut}]`;
    }

    if (asset.kind === 'image') {
      filterParts.push(
        `[${inputIdx}:v]trim=duration=${fmtNum(clip.durationSec)},scale=${scaledW}:${scaledH}:force_original_aspect_ratio=decrease${flipChain}${fxChain},format=rgba${ckChain}${rotChain}${alphaChain}${fadeChain},setpts=PTS+${fmtNum(start)}/TB[${clipLabel}]`
      );
    } else {
      filterParts.push(
        `[${inputIdx}:v]trim=start=${fmtNum(srcStart)}:end=${fmtNum(srcEnd)},setpts=(PTS-STARTPTS)*${fmtNum(speedFactor)},scale=${scaledW}:${scaledH}:force_original_aspect_ratio=decrease${flipChain}${fxChain},format=rgba${ckChain}${rotChain}${alphaChain}${fadeChain},setpts=PTS+${fmtNum(start)}/TB[${clipLabel}]`
      );
    }

    filterParts.push(
      `${currentVideoLabel}[${clipLabel}]overlay=${xPos}:${yPos}:enable='${enableExpr}':eof_action=pass[${outLabel}]`
    );
    currentVideoLabel = `[${outLabel}]`;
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
    const audioFadeParts: string[] = [];
    const fadeIn = Math.max(
      clip.fade?.inSec ?? 0,
      clip.transitionIn &&
        (clip.transitionIn.type === 'crossfade' || clip.transitionIn.type === 'dipBlack')
        ? clip.transitionIn.durationSec
        : 0
    );
    const fadeOut = clip.fade?.outSec ?? 0;
    if (fadeIn > 0.01) {
      audioFadeParts.push(`afade=t=in:st=0:d=${fmtNum(Math.min(fadeIn, clip.durationSec))}`);
    }
    if (fadeOut > 0.01) {
      const clampedOut = Math.min(fadeOut, clip.durationSec);
      audioFadeParts.push(
        `afade=t=out:st=${fmtNum(Math.max(0, clip.durationSec - clampedOut))}:d=${fmtNum(clampedOut)}`
      );
    }
    const audioFadeChain = audioFadeParts.length > 0 ? `,${audioFadeParts.join(',')}` : '';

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
