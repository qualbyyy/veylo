import type { MediaAsset, TimlineDocument, TimelineClip, TimelineTrack } from '../core/types';

export interface ActiveClipLayer {
  clip: TimelineClip;
  track: TimelineTrack;
  asset: MediaAsset | null;
  localTimeSec: number;
  effectiveVolume: number;
  isAudible: boolean;
  mediaKey?: string;
  holdFrame?: boolean;
}

interface VisualRenderClip {
  clip: TimelineClip;
  tailSec: number;
  incomingCrossfade?: boolean;
  mediaKey?: string;
}

const visualTracksCache = new WeakMap<TimlineDocument, ReadonlyMap<string, readonly VisualRenderClip[]>>();

const EMPTY_PROJECT_DURATION_SEC = 5;
const DEFAULT_SNAP_THRESHOLD_SEC = 0.15;

function isVisualKind(kind: TimelineClip['kind']): boolean {
  return kind === 'video' || kind === 'image' || kind === 'color' || kind === 'title';
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0, Math.min(2, value));
}

function assetMap(doc: TimlineDocument): Map<string, MediaAsset> {
  const map = new Map<string, MediaAsset>();
  for (const asset of doc.assets) {
    map.set(asset.id, asset);
  }
  return map;
}

function trackMap(doc: TimlineDocument): Map<string, TimelineTrack> {
  const map = new Map<string, TimelineTrack>();
  for (const track of doc.tracks) {
    map.set(track.id, track);
  }
  return map;
}

function isClipActiveAt(clip: TimelineClip, timeSec: number): boolean {
  return clip.startSec <= timeSec && timeSec < clip.startSec + clip.durationSec;
}

function localTimeSecFor(clip: TimelineClip, timeSec: number): number {
  return clip.sourceInSec + (timeSec - clip.startSec) * clip.speed;
}

export function getVisualRenderTracks(doc: TimlineDocument): ReadonlyMap<string, readonly VisualRenderClip[]> {
  const cached = visualTracksCache.get(doc);
  if (cached) return cached;

  const tracks = new Map<string, VisualRenderClip[]>();
  for (const clip of doc.clips) {
    if (clip.disabled || !isVisualKind(clip.kind)) continue;
    const track = tracks.get(clip.trackId) ?? [];
    if (track.length === 0) tracks.set(clip.trackId, track);
    track.push({ clip, tailSec: 0 });
  }

  for (const track of tracks.values()) {
    const chronological = [...track].sort((a, b) => a.clip.startSec - b.clip.startSec);
    for (let i = 1; i < chronological.length; i += 1) {
      const incoming = chronological[i];
      const outgoing = chronological[i - 1];
      const start = incoming.clip.startSec;
      const transition = incoming.clip.transitionIn;
      if (transition?.type !== 'crossfade' || transition.durationSec <= 0 || outgoing.clip.startSec >= start ||
          Math.abs(outgoing.clip.startSec + outgoing.clip.durationSec - start) > 0.002) continue;

      const followingStart = chronological[i + 1]?.clip.startSec ?? Infinity;
      outgoing.tailSec = Math.max(0, Math.min(transition.durationSec, incoming.clip.durationSec, followingStart - start));
      if (!outgoing.tailSec) continue;
      incoming.incomingCrossfade = true;
      if (incoming.clip.kind === 'video' && incoming.clip.assetId === outgoing.clip.assetId && !outgoing.mediaKey) {
        incoming.mediaKey = `${incoming.clip.assetId}\u0000${incoming.clip.trackId}:crossfade`;
      }
    }
    for (let i = chronological.length - 1; i > 0; i -= 1) {
      const incoming = chronological[i];
      const outgoing = chronological[i - 1];
      if (!incoming.incomingCrossfade) continue;
      const outgoingIndex = track.indexOf(outgoing);
      const incomingIndex = track.indexOf(incoming);
      if (outgoingIndex > incomingIndex) {
        track.splice(outgoingIndex, 1);
        track.splice(incomingIndex, 0, outgoing);
      }
    }
  }
  visualTracksCache.set(doc, tracks);
  return tracks;
}

export function getUpcomingCrossfade(
  doc: TimlineDocument,
  timeSec: number,
  lookAheadSec: number
): VisualRenderClip | undefined {
  let next: VisualRenderClip | undefined;
  for (const track of doc.tracks) {
    if (track.hidden) continue;
    for (const layer of getVisualRenderTracks(doc).get(track.id) ?? []) {
      const delay = layer.clip.startSec - timeSec;
      if (layer.incomingCrossfade && layer.clip.kind === 'video' && delay > 0 && delay <= lookAheadSec &&
          (!next || layer.clip.startSec < next.clip.startSec)) next = layer;
    }
  }
  return next;
}

export function getProjectDurationSec(doc: TimlineDocument): number {
  let maxEnd = 0;
  for (const clip of doc.clips) {
    if (clip.disabled) continue;
    const end = clip.startSec + Math.max(0, clip.durationSec);
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd || EMPTY_PROJECT_DURATION_SEC;
}

export function timeToFrame(sec: number, fps: number): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  return Math.round((Number.isFinite(sec) ? sec : 0) * safeFps);
}

export function frameToTime(frame: number, fps: number): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  return (Number.isFinite(frame) ? frame : 0) / safeFps;
}

export function formatTimecode(sec: number, fps = 30): string {
  const safeFps = Number.isFinite(fps) && fps > 0 ? Math.round(fps) : 30;
  const clamped = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const totalFrames = Math.floor(clamped * safeFps + 1e-6);
  const frames = totalFrames % safeFps;
  const totalSeconds = Math.floor(totalFrames / safeFps);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const pad = (value: number, size = 2) => String(value).padStart(size, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`;
}

export function getActiveVisualClips(doc: TimlineDocument, timeSec: number): ActiveClipLayer[] {
  const tracks = trackMap(doc);
  const assets = assetMap(doc);
  const anySolo = doc.tracks.some((track) => track.solo);

  const clipsByTrack = getVisualRenderTracks(doc);

  const layers: ActiveClipLayer[] = [];
  // doc.tracks is ordered top-to-bottom (V2, V1, A1); iterate reversed for bottom-to-top compositing.
  for (let t = doc.tracks.length - 1; t >= 0; t -= 1) {
    const track = doc.tracks[t];
    if (track.hidden) continue;
    const trackClips = clipsByTrack.get(track.id);
    if (!trackClips) continue;
    for (const { clip, tailSec, mediaKey } of trackClips) {
      const active = isClipActiveAt(clip, timeSec);
      if (!active && (timeSec < clip.startSec || timeSec >= clip.startSec + clip.durationSec + tailSec)) continue;
      const asset = clip.assetId ? assets.get(clip.assetId) ?? null : null;
      const isAudible =
        active && !track.muted && (!anySolo || track.solo) && !clip.muted && clampVolume(clip.volume) > 0;
      const localTime = localTimeSecFor(clip, timeSec);
      const lastSourceFrame = asset && !active
        ? Math.max(0, asset.durationSec - 1 / (asset.fps || doc.sequence.fps))
        : Infinity;
      const holdFrame = localTime >= lastSourceFrame;
      layers.push({
        clip,
        track: tracks.get(track.id) ?? track,
        asset,
        localTimeSec: Math.min(localTime, lastSourceFrame),
        ...(holdFrame ? { holdFrame } : {}),
        ...(mediaKey ? { mediaKey } : {}),
        effectiveVolume: clampVolume(clampVolume(track.volume) * clampVolume(clip.volume)),
        isAudible,
      });
    }
  }
  return layers;
}

export function getActiveAudioClips(doc: TimlineDocument, timeSec: number): ActiveClipLayer[] {
  const assets = assetMap(doc);
  const anySolo = doc.tracks.some((track) => track.solo);

  const layers: ActiveClipLayer[] = [];
  for (const clip of doc.clips) {
    if (clip.disabled) continue;
    const track = doc.tracks.find((item) => item.id === clip.trackId);
    if (!track) continue;
    const asset = clip.assetId ? assets.get(clip.assetId) ?? null : null;
    const hasAudio =
      clip.kind === 'audio' ||
      (clip.kind === 'video' && (asset ? asset.hasAudio !== false : true));
    if (!hasAudio) continue;
    if (!isClipActiveAt(clip, timeSec)) continue;
    const trackAudible = !track.muted && (!anySolo || track.solo);
    const isAudible = trackAudible && !clip.muted;
    const effectiveVolume = clampVolume(clampVolume(track.volume) * clampVolume(clip.volume));
    layers.push({
      clip,
      track,
      asset,
      localTimeSec: localTimeSecFor(clip, timeSec),
      effectiveVolume,
      isAudible: isAudible && effectiveVolume > 0,
    });
  }
  return layers;
}

export interface SnapTimeSecOptions {
  playheadSec?: number;
  excludeClipIds?: string[];
  thresholdSec?: number;
  enabled?: boolean;
  quantizeToFrame?: boolean;
}

export interface SnapTimeSecResult {
  timeSec: number;
  snapped: boolean;
  guideSec: number | null;
}

export interface SnapRangeSecResult {
  startSec: number;
  snapped: boolean;
  guideSec: number | null;
}

function resolveSnapThreshold(thresholdSec?: number): number {
  return thresholdSec !== undefined && Number.isFinite(thresholdSec) && thresholdSec >= 0
    ? thresholdSec
    : DEFAULT_SNAP_THRESHOLD_SEC;
}

function collectSnapCandidates(doc: TimlineDocument, opts?: SnapTimeSecOptions): number[] {
  const exclude = opts?.excludeClipIds ? new Set(opts.excludeClipIds) : null;
  const candidates: number[] = [0];
  if (opts?.playheadSec !== undefined && Number.isFinite(opts.playheadSec)) {
    candidates.push(Math.max(0, opts.playheadSec));
  }
  for (const marker of doc.markers) {
    if (Number.isFinite(marker.timeSec)) candidates.push(Math.max(0, marker.timeSec));
  }
  for (const clip of doc.clips) {
    if (exclude?.has(clip.id)) continue;
    if (!Number.isFinite(clip.startSec) || !Number.isFinite(clip.durationSec)) continue;
    candidates.push(Math.max(0, clip.startSec));
    candidates.push(Math.max(0, clip.startSec + clip.durationSec));
  }
  return candidates;
}

function findNearestCandidate(
  candidates: readonly number[],
  target: number,
  threshold: number
): { candidate: number; distance: number } | null {
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const distance = Math.abs(candidate - target);
    if (distance <= threshold && distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best !== null ? { candidate: best, distance: bestDistance } : null;
}

function quantizeToFrameGrid(sec: number, fps: number): number {
  return frameToTime(timeToFrame(sec, fps), fps);
}

export function snapTimeSecDetailed(
  doc: TimlineDocument,
  targetSec: number,
  opts?: SnapTimeSecOptions
): SnapTimeSecResult {
  const rawTarget = Number.isFinite(targetSec) ? Math.max(0, targetSec) : 0;
  if (opts?.enabled === false) return { timeSec: rawTarget, snapped: false, guideSec: null };

  const threshold = resolveSnapThreshold(opts?.thresholdSec);
  const fps = doc.sequence.fps;
  const candidates = collectSnapCandidates(doc, opts);
  const hit = findNearestCandidate(candidates, rawTarget, threshold);
  if (hit) {
    const snappedSec = quantizeToFrameGrid(hit.candidate, fps);
    return { timeSec: snappedSec, snapped: true, guideSec: snappedSec };
  }
  const timeSec = opts?.quantizeToFrame ? quantizeToFrameGrid(rawTarget, fps) : rawTarget;
  return { timeSec, snapped: false, guideSec: null };
}

export function snapTimeSec(
  doc: TimlineDocument,
  targetSec: number,
  opts?: SnapTimeSecOptions
): number {
  return snapTimeSecDetailed(doc, targetSec, opts).timeSec;
}

export function snapRangeSec(
  doc: TimlineDocument,
  startSec: number,
  durationSec: number,
  opts?: SnapTimeSecOptions
): SnapRangeSecResult {
  const rawStart = Number.isFinite(startSec) ? Math.max(0, startSec) : 0;
  const duration = Number.isFinite(durationSec) ? Math.max(0, durationSec) : 0;
  if (opts?.enabled === false) return { startSec: rawStart, snapped: false, guideSec: null };

  const threshold = resolveSnapThreshold(opts?.thresholdSec);
  const fps = doc.sequence.fps;
  const candidates = collectSnapCandidates(doc, opts);

  const startHit = findNearestCandidate(candidates, rawStart, threshold);
  const endHit = findNearestCandidate(candidates, rawStart + duration, threshold);

  let chosenEdge: 'start' | 'end' | null = null;
  let chosen: { candidate: number; distance: number } | null = null;
  if (startHit && (!endHit || startHit.distance <= endHit.distance)) {
    chosenEdge = 'start';
    chosen = startHit;
  } else if (endHit) {
    chosenEdge = 'end';
    chosen = endHit;
  }

  if (!chosen || !chosenEdge) {
    const start = opts?.quantizeToFrame ? quantizeToFrameGrid(rawStart, fps) : rawStart;
    return { startSec: start, snapped: false, guideSec: null };
  }

  const guideSec = quantizeToFrameGrid(chosen.candidate, fps);
  const nextStart =
    chosenEdge === 'start' ? guideSec : Math.max(0, guideSec - duration);
  return { startSec: nextStart, snapped: true, guideSec };
}
