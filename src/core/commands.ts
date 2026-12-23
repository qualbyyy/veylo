import {
  clearHistory,
  pauseHistory,
  resetHistoryPause,
  resumeHistory,
  useDocumentStore,
} from './store';
import {
  DEFAULT_CLIP_EFFECTS,
  EFFECT_PRESETS,
  normalizeChromaKey,
  normalizeClipAnimations,
  normalizeClipEffects,
  normalizeClipFade,
  normalizeClipMask,
  normalizeClipTransition,
  normalizeTitleStyle,
  type ChromaKeySettings,
  type ClipAnimations,
  type ClipEffects,
  type ClipFade,
  type ClipMaskSettings,
  type ClipTransition,
  type TitleStyle,
} from './effects';
import {
  normalizeClipKeyframes,
  shiftKeyframesForSplit,
  upsertKeyframe,
  type ClipKeyframe,
  type KeyframeEasing,
} from './keyframes';
import {
  createDefaultDocument,
  createDefaultTransform,
  createEntityId,
  type ClipKind,
  type ClipTransform,
  type CreateDocumentInit,
  type ExportSettings,
  type MediaAsset,
  type MediaAssetKind,
  type SequenceSettings,
  type TimelineClip,
  type TimelineMarker,
  type TimelineTrack,
  type TimlineDocument,
  type TrackKind,
} from './types';

const MIN_CLIP_DURATION_SEC = 0.05;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function roundTime(sec: number): number {
  return Math.round(sec * 1000) / 1000;
}

function touch(doc: TimlineDocument): TimlineDocument {
  return { ...doc, updatedAt: new Date().toISOString() };
}

function pruneSelection(
  doc: TimlineDocument,
  selectedClipIds: string[],
  selectedTrackId: string | null
): { selectedClipIds: string[]; selectedTrackId: string | null } {
  const validClips = new Set(doc.clips.map((c) => c.id));
  const nextClips =
    selectedClipIds.length === 0
      ? selectedClipIds
      : selectedClipIds.filter((id) => validClips.has(id));
  const nextTrack =
    selectedTrackId && doc.tracks.some((t) => t.id === selectedTrackId)
      ? selectedTrackId
      : null;
  return {
    selectedClipIds: nextClips.length === selectedClipIds.length ? selectedClipIds : nextClips,
    selectedTrackId: nextTrack,
  };
}

export function commitDocument(
  recipe: (doc: TimlineDocument) => TimlineDocument
): TimlineDocument {
  const state = useDocumentStore.getState();
  const candidate = recipe(state.doc);
  if (candidate === state.doc) {
    return state.doc;
  }
  const next = touch(candidate);
  const pruned = pruneSelection(next, state.selectedClipIds, state.selectedTrackId);
  useDocumentStore.setState({
    doc: next,
    isDirty: true,
    selectedClipIds: pruned.selectedClipIds,
    selectedTrackId: pruned.selectedTrackId,
  });
  return next;
}

let batchDepth = 0;

/**
 * Выполняет серию мутаций как ровно 1 шаг Undo.
 * При исключении откатывает документ к исходной ссылке без засорения истории.
 */
export function runCommandBatch<T>(fn: () => T): T {
  if (batchDepth > 0) {
    batchDepth += 1;
    try {
      return fn();
    } finally {
      batchDepth -= 1;
    }
  }

  const initialState = useDocumentStore.getState();
  const initialDoc = initialState.doc;
  const initialClipSelection = initialState.selectedClipIds;
  const initialTrackSelection = initialState.selectedTrackId;
  const initialDirty = initialState.isDirty;

  batchDepth = 1;
  pauseHistory();
  try {
    const result = fn();
    const after = useDocumentStore.getState();
    const finalDoc = after.doc;
    resumeHistory();
    if (finalDoc !== initialDoc) {
      pauseHistory();
      useDocumentStore.setState({ doc: initialDoc });
      resumeHistory();
      const pruned = pruneSelection(finalDoc, after.selectedClipIds, after.selectedTrackId);
      useDocumentStore.setState({
        doc: finalDoc,
        isDirty: true,
        selectedClipIds: pruned.selectedClipIds,
        selectedTrackId: pruned.selectedTrackId,
      });
    }
    return result;
  } catch (err) {
    useDocumentStore.setState({
      doc: initialDoc,
      selectedClipIds: initialClipSelection,
      selectedTrackId: initialTrackSelection,
      isDirty: initialDirty,
    });
    resetHistoryPause();
    throw err;
  } finally {
    batchDepth = 0;
  }
}

export function undoCommand(steps = 1): number {
  const count = Math.max(1, Math.min(50, Math.round(steps)));
  const temporal = useDocumentStore.temporal.getState();
  const available = Math.min(count, temporal.pastStates.length);
  if (available <= 0) return 0;
  temporal.undo(available);
  const state = useDocumentStore.getState();
  const pruned = pruneSelection(state.doc, state.selectedClipIds, state.selectedTrackId);
  useDocumentStore.setState({
    isDirty: true,
    selectedClipIds: pruned.selectedClipIds,
    selectedTrackId: pruned.selectedTrackId,
  });
  return available;
}

export function redoCommand(steps = 1): number {
  const count = Math.max(1, Math.min(50, Math.round(steps)));
  const temporal = useDocumentStore.temporal.getState();
  const available = Math.min(count, temporal.futureStates.length);
  if (available <= 0) return 0;
  temporal.redo(available);
  const state = useDocumentStore.getState();
  const pruned = pruneSelection(state.doc, state.selectedClipIds, state.selectedTrackId);
  useDocumentStore.setState({
    isDirty: true,
    selectedClipIds: pruned.selectedClipIds,
    selectedTrackId: pruned.selectedTrackId,
  });
  return available;
}

export function resetDocument(init?: CreateDocumentInit): TimlineDocument {
  resetHistoryPause();
  const doc = createDefaultDocument(init);
  useDocumentStore.setState((state) => ({
    doc,
    documentSessionId: state.documentSessionId + 1,
    selectedClipIds: [],
    selectedTrackId: null,
    zoomPercent: 100,
    isDirty: false,
    currentFilePath: null,
  }));
  clearHistory();
  return doc;
}

export function loadDocument(doc: TimlineDocument, filePath: string | null = null): TimlineDocument {
  resetHistoryPause();
  useDocumentStore.setState((state) => ({
    doc,
    documentSessionId: state.documentSessionId + 1,
    selectedClipIds: [],
    selectedTrackId: null,
    zoomPercent: 100,
    isDirty: false,
    currentFilePath: filePath,
  }));
  clearHistory();
  return doc;
}

export function renameDocument(name: string): TimlineDocument {
  const clean = name.trim() || 'Новый монтаж';
  return commitDocument((doc) => ({
    ...doc,
    name: clean,
  }));
}

export function updateSequenceSettings(patch: Partial<SequenceSettings>): TimlineDocument {
  return commitDocument((doc) => {
    const nextSeq: SequenceSettings = {
      width:
        patch.width !== undefined
          ? Math.round(clampNumber(patch.width, 160, 7680, doc.sequence.width))
          : doc.sequence.width,
      height:
        patch.height !== undefined
          ? Math.round(clampNumber(patch.height, 160, 4320, doc.sequence.height))
          : doc.sequence.height,
      fps:
        patch.fps !== undefined
          ? clampNumber(patch.fps, 1, 240, doc.sequence.fps)
          : doc.sequence.fps,
      sampleRate:
        patch.sampleRate !== undefined
          ? Math.round(clampNumber(patch.sampleRate, 8000, 192000, doc.sequence.sampleRate))
          : doc.sequence.sampleRate,
      backgroundColor:
        patch.backgroundColor && HEX_COLOR_RE.test(patch.backgroundColor)
          ? patch.backgroundColor
          : doc.sequence.backgroundColor,
    };
    return { ...doc, sequence: nextSeq };
  });
}

export function updateExportSettings(patch: Partial<ExportSettings>): TimlineDocument {
  return commitDocument((doc) => {
    const cur = doc.exportSettings;
    const next: ExportSettings = {
      ...cur,
      ...patch,
      width:
        patch.width !== undefined
          ? Math.round(clampNumber(patch.width, 160, 7680, cur.width))
          : cur.width,
      height:
        patch.height !== undefined
          ? Math.round(clampNumber(patch.height, 160, 4320, cur.height))
          : cur.height,
      fps:
        patch.fps !== undefined ? clampNumber(patch.fps, 1, 240, cur.fps) : cur.fps,
      crf:
        patch.crf !== undefined ? Math.round(clampNumber(patch.crf, 0, 51, cur.crf)) : cur.crf,
      audioBitrateKbps:
        patch.audioBitrateKbps !== undefined
          ? Math.round(clampNumber(patch.audioBitrateKbps, 64, 512, cur.audioBitrateKbps))
          : cur.audioBitrateKbps,
    };
    return { ...doc, exportSettings: next };
  });
}

export interface AddAssetInput {
  id?: string;
  name: string;
  kind: MediaAssetKind;
  sourcePath: string;
  durationSec: number;
  width?: number;
  height?: number;
  fps?: number;
  hasVideo?: boolean;
  hasAudio?: boolean;
  videoCodec?: string;
  audioCodec?: string;
  sampleRate?: number;
  channels?: number;
  fileSizeBytes?: number;
}

export function addAsset(input: AddAssetInput): MediaAsset {
  const asset: MediaAsset = {
    id: input.id?.trim() || createEntityId('asset'),
    name: input.name.trim() || 'Медиафайл',
    kind: input.kind,
    sourcePath: input.sourcePath.trim(),
    durationSec: roundTime(Math.max(MIN_CLIP_DURATION_SEC, Number.isFinite(input.durationSec) ? input.durationSec : 5)),
    hasVideo: input.hasVideo ?? input.kind !== 'audio',
    hasAudio: input.hasAudio ?? input.kind !== 'image',
    ...(input.width !== undefined ? { width: Math.round(input.width) } : {}),
    ...(input.height !== undefined ? { height: Math.round(input.height) } : {}),
    ...(input.fps !== undefined ? { fps: input.fps } : {}),
    ...(input.videoCodec ? { videoCodec: input.videoCodec } : {}),
    ...(input.audioCodec ? { audioCodec: input.audioCodec } : {}),
    ...(input.sampleRate !== undefined ? { sampleRate: input.sampleRate } : {}),
    ...(input.channels !== undefined ? { channels: input.channels } : {}),
    ...(input.fileSizeBytes !== undefined ? { fileSizeBytes: input.fileSizeBytes } : {}),
  };

  commitDocument((doc) => ({
    ...doc,
    assets: [...doc.assets, asset],
  }));
  return asset;
}

export function removeAssets(assetIds: string[]): number {
  if (assetIds.length === 0) return 0;
  const target = new Set(assetIds);
  let removed = 0;
  commitDocument((doc) => {
    const assets = doc.assets.filter((asset) => {
      if (target.has(asset.id)) {
        removed += 1;
        return false;
      }
      return true;
    });
    if (removed === 0) return doc;
    const clips = doc.clips.filter((clip) => !clip.assetId || !target.has(clip.assetId));
    return { ...doc, assets, clips };
  });
  return removed;
}

export interface AddTrackInput {
  id?: string;
  name?: string;
  kind?: TrackKind;
  heightPx?: number;
}

export function addTrack(input: AddTrackInput = {}): TimelineTrack {
  const kind: TrackKind = input.kind ?? 'video';
  const doc = useDocumentStore.getState().doc;
  const sameKindCount = doc.tracks.filter((t) => t.kind === kind).length;
  const prefix = kind === 'audio' ? 'A' : 'V';
  const defaultName =
    kind === 'audio'
      ? `${prefix}${sameKindCount + 1} · Аудио`
      : kind === 'overlay'
        ? `V${doc.tracks.filter((t) => t.kind !== 'audio').length + 1} · Оверлей`
        : `V${doc.tracks.filter((t) => t.kind !== 'audio').length + 1} · Видео`;

  const track: TimelineTrack = {
    id: input.id?.trim() || createEntityId('track'),
    name: input.name?.trim() || defaultName,
    kind,
    muted: false,
    locked: false,
    hidden: false,
    solo: false,
    volume: 1,
    heightPx: Math.round(clampNumber(input.heightPx ?? (kind === 'audio' ? 44 : 54), 36, 120, 52)),
  };

  commitDocument((current) => {
    if (kind === 'audio') {
      return { ...current, tracks: [...current.tracks, track] };
    }
    // Видео/оверлей дорожки добавляем сверху стека (выше всех визуальных дорожек).
    return { ...current, tracks: [track, ...current.tracks] };
  });
  useDocumentStore.getState().setSelectedTrackId(track.id);
  return track;
}

export function updateTrack(
  id: string,
  patch: Partial<Omit<TimelineTrack, 'id'>>
): TimelineTrack | null {
  let updated: TimelineTrack | null = null;
  commitDocument((doc) => {
    let changed = false;
    const tracks = doc.tracks.map((track) => {
      if (track.id !== id) return track;
      changed = true;
      const next: TimelineTrack = {
        ...track,
        ...patch,
        volume:
          patch.volume !== undefined
            ? clampNumber(patch.volume, 0, 2, track.volume)
            : track.volume,
        heightPx:
          patch.heightPx !== undefined
            ? Math.round(clampNumber(patch.heightPx, 36, 120, track.heightPx))
            : track.heightPx,
      };
      updated = next;
      return next;
    });
    return changed ? { ...doc, tracks } : doc;
  });
  return updated;
}

export function removeTrack(id: string): boolean {
  let removed = false;
  commitDocument((doc) => {
    if (doc.tracks.length <= 1) return doc;
    const tracks = doc.tracks.filter((t) => {
      if (t.id === id) {
        removed = true;
        return false;
      }
      return true;
    });
    if (!removed) return doc;
    const clips = doc.clips.filter((c) => c.trackId !== id);
    return { ...doc, tracks, clips };
  });
  return removed;
}

export interface AddClipInput {
  id?: string;
  trackId?: string;
  assetId?: string | null;
  kind?: ClipKind;
  name?: string;
  startSec?: number;
  durationSec?: number;
  sourceInSec?: number;
  speed?: number;
  volume?: number;
  muted?: boolean;
  disabled?: boolean;
  color?: string;
  text?: string;
  titleStyle?: Partial<TitleStyle>;
  effects?: Partial<ClipEffects>;
  fade?: Partial<ClipFade>;
  mask?: Partial<ClipMaskSettings>;
  keyframes?: ClipKeyframe[];
  transitionIn?: Partial<ClipTransition>;
  transform?: Partial<ClipTransform>;
  notes?: string;
}

function defaultClipColor(kind: ClipKind): string {
  switch (kind) {
    case 'video':
      return '#2563eb';
    case 'audio':
      return '#10b981';
    case 'image':
      return '#8b5cf6';
    case 'title':
      return '#3b82f6';
    case 'color':
      return '#1e293b';
  }
}

export function resolveDefaultTrackId(doc: TimlineDocument, kind: ClipKind): string {
  if (kind === 'audio') {
    return doc.tracks.find((t) => t.kind === 'audio')?.id ?? doc.tracks[doc.tracks.length - 1]?.id ?? 'track_a1';
  }
  if (kind === 'title') {
    return (
      doc.tracks.find((t) => t.kind === 'overlay')?.id ??
      doc.tracks.find((t) => t.kind === 'video')?.id ??
      doc.tracks[0]?.id ??
      'track_v1'
    );
  }
  return (
    doc.tracks.find((t) => t.kind === 'video')?.id ??
    doc.tracks[0]?.id ??
    'track_v1'
  );
}

export function addClip(input: AddClipInput = {}): TimelineClip {
  const state = useDocumentStore.getState();
  const doc = state.doc;
  const asset = input.assetId ? doc.assets.find((a) => a.id === input.assetId) : undefined;
  const kind: ClipKind = input.kind ?? asset?.kind ?? 'color';

  const explicitTrack = input.trackId
    ? doc.tracks.find((t) => t.id === input.trackId)
    : undefined;
  const trackId = explicitTrack?.id ?? resolveDefaultTrackId(doc, kind);

  const defaultDur = asset ? asset.durationSec : 4;
  const clip: TimelineClip = {
    id: input.id?.trim() || createEntityId('clip'),
    trackId,
    assetId: asset ? asset.id : (input.assetId ?? null),
    kind,
    name:
      input.name?.trim() ||
      asset?.name ||
      (kind === 'title'
        ? `Титр ${doc.clips.length + 1}`
        : kind === 'color'
          ? `Фон ${doc.clips.length + 1}`
          : `Клип ${doc.clips.length + 1}`),
    startSec: roundTime(clampNumber(input.startSec ?? 0, 0, 86400, 0)),
    durationSec: roundTime(
      clampNumber(input.durationSec ?? defaultDur, MIN_CLIP_DURATION_SEC, 86400, defaultDur)
    ),
    sourceInSec: roundTime(clampNumber(input.sourceInSec ?? 0, 0, 86400, 0)),
    speed: clampNumber(input.speed ?? 1, 0.25, 4, 1),
    volume: clampNumber(input.volume ?? 1, 0, 2, 1),
    muted: input.muted ?? false,
    disabled: input.disabled ?? false,
    color: input.color && HEX_COLOR_RE.test(input.color) ? input.color : defaultClipColor(kind),
    ...(kind === 'title' || typeof input.text === 'string'
      ? { text: typeof input.text === 'string' ? input.text : 'Новый титр' }
      : {}),
    ...(input.titleStyle ? { titleStyle: normalizeTitleStyle(input.titleStyle) } : {}),
    ...(input.effects ? { effects: normalizeClipEffects(input.effects) } : {}),
    ...(input.fade ? { fade: normalizeClipFade(input.fade) } : {}),
    ...(input.mask ? { mask: normalizeClipMask(input.mask) } : {}),
    ...(input.keyframes?.length
      ? {
          keyframes: normalizeClipKeyframes(
            input.keyframes,
            roundTime(clampNumber(input.durationSec ?? defaultDur, MIN_CLIP_DURATION_SEC, 86400, defaultDur))
          ),
        }
      : {}),
    ...(input.transitionIn ? { transitionIn: normalizeClipTransition(input.transitionIn) } : {}),
    transform: createDefaultTransform(input.transform),
    ...(typeof input.notes === 'string' ? { notes: input.notes } : {}),
  };

  commitDocument((current) => ({
    ...current,
    clips: [...current.clips, clip],
  }));
  useDocumentStore.getState().setSelectedClipIds([clip.id]);
  return clip;
}

export interface UpdateClipPatch
  extends Partial<
    Omit<
      TimelineClip,
      'id' | 'transform' | 'effects' | 'fade' | 'transitionIn' | 'titleStyle' | 'chromaKey' | 'animations' | 'mask' | 'keyframes'
    >
  > {
  transform?: Partial<ClipTransform>;
  effects?: Partial<ClipEffects>;
  fade?: Partial<ClipFade>;
  mask?: Partial<ClipMaskSettings>;
  keyframes?: ClipKeyframe[];
  transitionIn?: Partial<ClipTransition>;
  titleStyle?: Partial<TitleStyle>;
  chromaKey?: Partial<ChromaKeySettings>;
  animations?: Partial<ClipAnimations>;
}

export function updateClip(id: string, patch: UpdateClipPatch): TimelineClip | null {
  let updated: TimelineClip | null = null;
  commitDocument((doc) => {
    let changed = false;
    const clips = doc.clips.map((clip) => {
      if (clip.id !== id) return clip;
      const targetTrackId =
        patch.trackId && doc.tracks.some((t) => t.id === patch.trackId)
          ? patch.trackId
          : clip.trackId;
      const track = doc.tracks.find((t) => t.id === clip.trackId);
      if (track?.locked) return clip;

      changed = true;
      const {
        effects: patchEffects,
        fade: patchFade,
        transitionIn: patchTransitionIn,
        titleStyle: patchTitleStyle,
        chromaKey: patchChromaKey,
        mask: patchMask,
        keyframes: patchKeyframes,
        animations: patchAnimations,
        transform: patchTransform,
        ...restPatch
      } = patch;
      const speed = restPatch.speed === undefined
        ? clip.speed
        : clampNumber(restPatch.speed, 0.25, 4, clip.speed);
      const sourceInSec = restPatch.sourceInSec === undefined
        ? clip.sourceInSec
        : roundTime(clampNumber(restPatch.sourceInSec, 0, 86400, clip.sourceInSec));
      let durationSec = restPatch.durationSec ?? clip.durationSec;
      if (speed !== clip.speed && (clip.kind === 'video' || clip.kind === 'audio')) {
        const asset = doc.assets.find((item) => item.id === clip.assetId);
        // Изменение скорости сохраняет выбранный фрагмент исходника.
        durationSec = restPatch.durationSec ?? (clip.durationSec * clip.speed / speed);
        if (asset && asset.durationSec > sourceInSec) {
          durationSec = Math.min(durationSec, (asset.durationSec - sourceInSec) / speed);
        }
      }
      const next: TimelineClip = {
        ...clip,
        ...restPatch,
        trackId: targetTrackId,
        startSec:
          restPatch.startSec !== undefined
            ? roundTime(clampNumber(restPatch.startSec, 0, 86400, clip.startSec))
            : clip.startSec,
        durationSec: durationSec === clip.durationSec
          ? clip.durationSec
          : roundTime(clampNumber(durationSec, MIN_CLIP_DURATION_SEC, 86400, clip.durationSec)),
        sourceInSec,
        speed,
        volume:
          restPatch.volume !== undefined
            ? clampNumber(restPatch.volume, 0, 2, clip.volume)
            : clip.volume,
        color:
          restPatch.color && HEX_COLOR_RE.test(restPatch.color) ? restPatch.color : clip.color,
        transform: patchTransform
          ? createDefaultTransform({ ...clip.transform, ...patchTransform })
          : clip.transform,
        ...(patchEffects !== undefined
          ? { effects: normalizeClipEffects({ ...clip.effects, ...patchEffects }) }
          : {}),
        ...(patchFade !== undefined
          ? { fade: normalizeClipFade({ ...clip.fade, ...patchFade }) }
          : {}),
        ...(patchTransitionIn !== undefined
          ? { transitionIn: normalizeClipTransition({ ...clip.transitionIn, ...patchTransitionIn }) }
          : {}),
        ...(patchTitleStyle !== undefined
          ? { titleStyle: normalizeTitleStyle({ ...clip.titleStyle, ...patchTitleStyle }) }
          : {}),
        ...(patchChromaKey !== undefined
          ? { chromaKey: normalizeChromaKey({ ...clip.chromaKey, ...patchChromaKey }) }
          : {}),
        ...(patchMask !== undefined ? { mask: normalizeClipMask({ ...clip.mask, ...patchMask }) } : {}),
        ...(patchKeyframes !== undefined
          ? {
              keyframes: normalizeClipKeyframes(
                patchKeyframes,
                durationSec === clip.durationSec ? clip.durationSec : roundTime(clampNumber(durationSec, MIN_CLIP_DURATION_SEC, 86400, clip.durationSec))
              ),
            }
          : durationSec !== clip.durationSec && clip.keyframes?.length
            ? {
                keyframes: normalizeClipKeyframes(
                  clip.keyframes,
                  roundTime(clampNumber(durationSec, MIN_CLIP_DURATION_SEC, 86400, clip.durationSec))
                ),
              }
            : {}),
        ...(patchAnimations !== undefined
          ? { animations: normalizeClipAnimations({ ...clip.animations, ...patchAnimations }) }
          : {}),
      };
      updated = next;
      return next;
    });
    return changed ? { ...doc, clips } : doc;
  });
  return updated;
}

export function moveClip(
  id: string,
  startSec: number,
  trackId?: string
): TimelineClip | null {
  return updateClip(id, {
    startSec: roundTime(Math.max(0, startSec)),
    ...(trackId ? { trackId } : {}),
  });
}

export interface TrimClipOptions {
  /** Ripple-тримминг: сдвигает последующие клипы на той же дорожке, закрывая зазор. */
  ripple?: boolean;
}

export interface ClipSnapshot {
  id: string;
  startSec: number;
  durationSec: number;
  sourceInSec: number;
  trackId: string;
}

/** Восстанавливает геометрию клипов из снимка (используется для отката drag/trim без обхода commands). */
export function replaceClipSnapshots(snapshots: ReadonlyArray<ClipSnapshot>): void {
  if (snapshots.length === 0) return;
  const byId = new Map(snapshots.map((s) => [s.id, s]));
  commitDocument((doc) => {
    let changed = false;
    const clips = doc.clips.map((clip) => {
      const snap = byId.get(clip.id);
      if (!snap) return clip;
      if (
        clip.startSec === snap.startSec &&
        clip.durationSec === snap.durationSec &&
        clip.sourceInSec === snap.sourceInSec &&
        clip.trackId === snap.trackId
      ) {
        return clip;
      }
      changed = true;
      return {
        ...clip,
        startSec: snap.startSec,
        durationSec: snap.durationSec,
        sourceInSec: snap.sourceInSec,
        trackId: snap.trackId,
      };
    });
    return changed ? { ...doc, clips } : doc;
  });
}

export function trimClip(
  id: string,
  edge: 'left' | 'right',
  nextTimeSec: number,
  options?: TrimClipOptions
): TimelineClip | null {
  const doc = useDocumentStore.getState().doc;
  const clip = doc.clips.find((c) => c.id === id);
  if (!clip) return null;
  const track = doc.tracks.find((t) => t.id === clip.trackId);
  if (track?.locked) return null;

  const asset = clip.assetId ? doc.assets.find((a) => a.id === clip.assetId) : undefined;
  const endSec = clip.startSec + clip.durationSec;
  const ripple = options?.ripple === true;

  if (edge === 'left') {
    const minStart = Math.max(0, clip.startSec - clip.sourceInSec / clip.speed);
    const maxStart = endSec - MIN_CLIP_DURATION_SEC;
    const clampedStart = roundTime(clampNumber(nextTimeSec, minStart, maxStart, clip.startSec));
    const delta = roundTime(clampedStart - clip.startSec);

    if (ripple) {
      if (delta === 0) return clip;
      const nextDuration = roundTime(Math.max(MIN_CLIP_DURATION_SEC, clip.durationSec - delta));
      const nextSourceIn = roundTime(Math.max(0, clip.sourceInSec + delta * clip.speed));
      let updatedClip: TimelineClip | null = null;
      commitDocument((current) => {
        const clips = current.clips.map((c) => {
          if (c.id === id) {
            updatedClip = {
              ...c,
              startSec: clip.startSec,
              durationSec: nextDuration,
              sourceInSec: nextSourceIn,
            };
            return updatedClip;
          }
          if (c.trackId === clip.trackId && c.startSec >= endSec - 0.001) {
            return { ...c, startSec: roundTime(Math.max(0, c.startSec - delta)) };
          }
          return c;
        });
        return { ...current, clips };
      });
      return updatedClip;
    }

    const nextDuration = roundTime(Math.max(MIN_CLIP_DURATION_SEC, clip.durationSec - delta));
    const nextSourceIn = roundTime(Math.max(0, clip.sourceInSec + delta * clip.speed));
    return updateClip(id, {
      startSec: clampedStart,
      durationSec: nextDuration,
      sourceInSec: nextSourceIn,
    });
  }

  const maxAssetDur =
    asset && (clip.kind === 'video' || clip.kind === 'audio')
      ? Math.max(MIN_CLIP_DURATION_SEC, (asset.durationSec - clip.sourceInSec) / clip.speed)
      : 86400;
  const nextDuration = roundTime(
    clampNumber(nextTimeSec - clip.startSec, MIN_CLIP_DURATION_SEC, maxAssetDur, clip.durationSec)
  );
  if (!ripple) {
    return updateClip(id, { durationSec: nextDuration });
  }
  const delta = roundTime(nextDuration - clip.durationSec);
  if (delta === 0) return clip;
  let updatedClip: TimelineClip | null = null;
  commitDocument((current) => {
    const clips = current.clips.map((c) => {
      if (c.id === id) {
        updatedClip = { ...c, durationSec: nextDuration };
        return updatedClip;
      }
      if (c.trackId === clip.trackId && c.startSec >= endSec - 0.001) {
        return { ...c, startSec: roundTime(Math.max(0, c.startSec + delta)) };
      }
      return c;
    });
    return { ...current, clips };
  });
  return updatedClip;
}

/**
 * Разрезает клип на две части в указанной точке времени на таймлайне (инструмент Razor / Ctrl+B).
 */
export function splitClipAtTime(
  id: string,
  splitTimeSec: number
): { left: TimelineClip; right: TimelineClip } | null {
  let result: { left: TimelineClip; right: TimelineClip } | null = null;
  commitDocument((doc) => {
    const idx = doc.clips.findIndex((c) => c.id === id);
    if (idx === -1) return doc;
    const clip = doc.clips[idx];
    const track = doc.tracks.find((t) => t.id === clip.trackId);
    if (track?.locked) return doc;

    const offset = roundTime(splitTimeSec - clip.startSec);
    if (offset < MIN_CLIP_DURATION_SEC || clip.durationSec - offset < MIN_CLIP_DURATION_SEC) {
      return doc;
    }

    const splitKfs = shiftKeyframesForSplit(clip.keyframes, offset, roundTime(clip.durationSec - offset));
    const left: TimelineClip = {
      ...clip,
      durationSec: offset,
      transform: { ...clip.transform },
      ...(clip.effects ? { effects: { ...clip.effects } } : {}),
      ...(clip.fade ? { fade: { inSec: clip.fade.inSec, outSec: 0 } } : {}),
      ...(clip.transitionIn ? { transitionIn: { ...clip.transitionIn } } : {}),
      ...(clip.titleStyle ? { titleStyle: { ...clip.titleStyle } } : {}),
      ...(clip.mask ? { mask: { ...clip.mask } } : {}),
      ...(splitKfs.left ? { keyframes: splitKfs.left } : { keyframes: undefined }),
    };
    const right: TimelineClip = {
      ...clip,
      id: createEntityId('clip'),
      startSec: roundTime(clip.startSec + offset),
      durationSec: roundTime(clip.durationSec - offset),
      sourceInSec: roundTime(clip.sourceInSec + offset * clip.speed),
      transform: { ...clip.transform },
      ...(clip.effects ? { effects: { ...clip.effects } } : {}),
      ...(clip.fade ? { fade: { inSec: 0, outSec: clip.fade.outSec } } : {}),
      ...(clip.titleStyle ? { titleStyle: { ...clip.titleStyle } } : {}),
      ...(clip.mask ? { mask: { ...clip.mask } } : {}),
      ...(splitKfs.right ? { keyframes: splitKfs.right } : { keyframes: undefined }),
    };
    result = { left, right };

    const clips = [...doc.clips];
    clips.splice(idx, 1, left, right);
    return { ...doc, clips };
  });

  if (result) {
    useDocumentStore.getState().setSelectedClipIds([(result as { right: TimelineClip }).right.id]);
  }
  return result;
}

/**
 * Разрезает на playhead все выбранные клипы, пересекающие его; если среди выбранных
 * подходящих нет — верхний незаблокированный клип под playhead. Ровно 1 шаг Undo.
 */
export function splitClipsAtPlayhead(
  timeSec: number
): Array<{ left: TimelineClip; right: TimelineClip }> {
  const state = useDocumentStore.getState();
  const t = timeSec;
  const lockedTracks = new Set(state.doc.tracks.filter((tr) => tr.locked).map((tr) => tr.id));
  const spansPlayhead = (clip: TimelineClip) =>
    clip.startSec + MIN_CLIP_DURATION_SEC < t &&
    t < clip.startSec + clip.durationSec - MIN_CLIP_DURATION_SEC;

  const selectedIds = new Set(state.selectedClipIds);
  let targets = state.doc.clips.filter(
    (c) => selectedIds.has(c.id) && !lockedTracks.has(c.trackId) && spansPlayhead(c)
  );
  if (targets.length === 0) {
    const trackOrder = new Map(state.doc.tracks.map((tr, idx) => [tr.id, idx]));
    const candidates = state.doc.clips
      .filter((c) => !lockedTracks.has(c.trackId) && spansPlayhead(c))
      .sort((a, b) => (trackOrder.get(a.trackId) ?? 0) - (trackOrder.get(b.trackId) ?? 0));
    targets = candidates.length > 0 ? [candidates[0]] : [];
  }
  if (targets.length === 0) return [];

  const results: Array<{ left: TimelineClip; right: TimelineClip }> = [];
  runCommandBatch(() => {
    for (const clip of targets) {
      const split = splitClipAtTime(clip.id, t);
      if (split) results.push(split);
    }
  });
  return results;
}

export function duplicateClips(ids: string[]): TimelineClip[] {
  if (ids.length === 0) return [];
  const created: TimelineClip[] = [];
  commitDocument((doc) => {
    const idSet = new Set(ids);
    const copies: TimelineClip[] = [];
    for (const clip of doc.clips) {
      if (!idSet.has(clip.id)) continue;
      const copy: TimelineClip = {
        ...clip,
        id: createEntityId('clip'),
        name: `${clip.name} (копия)`,
        startSec: roundTime(clip.startSec + clip.durationSec),
        transform: { ...clip.transform },
        ...(clip.effects ? { effects: { ...clip.effects } } : {}),
        ...(clip.fade ? { fade: { ...clip.fade } } : {}),
        ...(clip.transitionIn ? { transitionIn: { ...clip.transitionIn } } : {}),
        ...(clip.titleStyle ? { titleStyle: { ...clip.titleStyle } } : {}),
        ...(clip.mask ? { mask: { ...clip.mask } } : {}),
        ...(clip.keyframes?.length ? { keyframes: clip.keyframes.map((k) => ({ ...k, id: createEntityId('kf') })) } : {}),
      };
      copies.push(copy);
      created.push(copy);
    }
    if (copies.length === 0) return doc;
    return { ...doc, clips: [...doc.clips, ...copies] };
  });
  if (created.length > 0) {
    useDocumentStore.getState().setSelectedClipIds(created.map((c) => c.id));
  }
  return created;
}

export function removeClips(ids: string[]): number {
  if (ids.length === 0) return 0;
  const target = new Set(ids);
  let removed = 0;
  commitDocument((doc) => {
    const lockedTracks = new Set(doc.tracks.filter((t) => t.locked).map((t) => t.id));
    const clips = doc.clips.filter((clip) => {
      if (target.has(clip.id) && !lockedTracks.has(clip.trackId)) {
        removed += 1;
        return false;
      }
      return true;
    });
    return removed > 0 ? { ...doc, clips } : doc;
  });
  return removed;
}

export interface AddMarkerInput {
  id?: string;
  timeSec: number;
  label?: string;
  color?: string;
}

export function addMarker(input: AddMarkerInput): TimelineMarker {
  const marker: TimelineMarker = {
    id: input.id?.trim() || createEntityId('mrk'),
    timeSec: roundTime(clampNumber(input.timeSec, 0, 86400, 0)),
    label: input.label?.trim() || 'Маркер',
    color: input.color && HEX_COLOR_RE.test(input.color) ? input.color : '#f59e0b',
  };
  commitDocument((doc) => ({
    ...doc,
    markers: [...doc.markers, marker].sort((a, b) => a.timeSec - b.timeSec),
  }));
  return marker;
}

export function removeMarker(id: string): boolean {
  let removed = false;
  commitDocument((doc) => {
    const markers = doc.markers.filter((m) => {
      if (m.id === id) {
        removed = true;
        return false;
      }
      return true;
    });
    return removed ? { ...doc, markers } : doc;
  });
  return removed;
}

export function applyEffectPreset(clipIds: string[], presetId: string): number {
  const preset = EFFECT_PRESETS.find((p) => p.id === presetId);
  if (!preset || clipIds.length === 0) return 0;
  let updatedCount = 0;
  commitDocument((doc) => {
    const idSet = new Set(clipIds);
    const lockedTracks = new Set(doc.tracks.filter((t) => t.locked).map((t) => t.id));
    const clips = doc.clips.map((clip) => {
      if (!idSet.has(clip.id) || lockedTracks.has(clip.trackId)) return clip;
      updatedCount += 1;
      return {
        ...clip,
        effects: normalizeClipEffects({
          ...DEFAULT_CLIP_EFFECTS,
          ...preset.effects,
          blendMode: clip.effects?.blendMode ?? 'normal',
          presetId: preset.id,
        }),
      };
    });
    return updatedCount > 0 ? { ...doc, clips } : doc;
  });
  return updatedCount;
}

export function resetClipEffects(clipIds: string[]): number {
  if (clipIds.length === 0) return 0;
  let updatedCount = 0;
  commitDocument((doc) => {
    const idSet = new Set(clipIds);
    const lockedTracks = new Set(doc.tracks.filter((t) => t.locked).map((t) => t.id));
    const clips = doc.clips.map((clip) => {
      if (!idSet.has(clip.id) || lockedTracks.has(clip.trackId)) return clip;
      updatedCount += 1;
      return {
        ...clip,
        effects: { ...DEFAULT_CLIP_EFFECTS },
      };
    });
    return updatedCount > 0 ? { ...doc, clips } : doc;
  });
  return updatedCount;
}

export function moveClipsBatch(
  moves: ReadonlyArray<{ id: string; startSec: number; trackId?: string }>
): number {
  if (moves.length === 0) return 0;
  const moveMap = new Map(moves.map((m) => [m.id, m]));
  let moved = 0;
  commitDocument((doc) => {
    const validTracks = new Set(doc.tracks.map((t) => t.id));
    const lockedTracks = new Set(doc.tracks.filter((t) => t.locked).map((t) => t.id));
    const clips = doc.clips.map((clip) => {
      const m = moveMap.get(clip.id);
      if (!m || lockedTracks.has(clip.trackId)) return clip;
      const nextTrackId =
        m.trackId && validTracks.has(m.trackId) && !lockedTracks.has(m.trackId)
          ? m.trackId
          : clip.trackId;
      const nextStart = roundTime(clampNumber(m.startSec, 0, 86400, clip.startSec));
      if (nextStart === clip.startSec && nextTrackId === clip.trackId) return clip;
      moved += 1;
      return {
        ...clip,
        startSec: nextStart,
        trackId: nextTrackId,
      };
    });
    return moved > 0 ? { ...doc, clips } : doc;
  });
  return moved;
}

/**
 * Удаляет клипы со сдвигом (Ripple Delete): последующие клипы на тех же дорожках
 * сдвигаются влево на длительность удалённого фрагмента.
 */
export function rippleDeleteClips(ids: string[]): number {
  if (ids.length === 0) return 0;
  const target = new Set(ids);
  let removed = 0;
  commitDocument((doc) => {
    const lockedTracks = new Set(doc.tracks.filter((t) => t.locked).map((t) => t.id));
    const removedByTrack = new Map<string, Array<{ startSec: number; durationSec: number }>>();
    const remaining: TimelineClip[] = [];

    for (const clip of doc.clips) {
      if (target.has(clip.id) && !lockedTracks.has(clip.trackId)) {
        removed += 1;
        const list = removedByTrack.get(clip.trackId) ?? [];
        list.push({ startSec: clip.startSec, durationSec: clip.durationSec });
        removedByTrack.set(clip.trackId, list);
      } else {
        remaining.push(clip);
      }
    }

    if (removed === 0) return doc;

    const shifted = remaining.map((clip) => {
      const gaps = removedByTrack.get(clip.trackId);
      if (!gaps || gaps.length === 0) return clip;
      let shift = 0;
      for (const gap of gaps) {
        if (clip.startSec >= gap.startSec + gap.durationSec - 0.001) {
          shift += gap.durationSec;
        }
      }
      if (shift <= 0) return clip;
      return {
        ...clip,
        startSec: roundTime(Math.max(0, clip.startSec - shift)),
      };
    });

    return { ...doc, clips: shifted };
  });
  return removed;
}

let clipClipboard: TimelineClip[] = [];

export function hasClipboardClips(): boolean {
  return clipClipboard.length > 0;
}

export function copyClips(ids: string[]): number {
  if (ids.length === 0) return 0;
  const doc = useDocumentStore.getState().doc;
  const idSet = new Set(ids);
  const selected = doc.clips.filter((c) => idSet.has(c.id));
  if (selected.length === 0) return 0;
  clipClipboard = selected.map((c) => ({
    ...c,
    transform: { ...c.transform },
    ...(c.effects ? { effects: { ...c.effects } } : {}),
    ...(c.fade ? { fade: { ...c.fade } } : {}),
    ...(c.transitionIn ? { transitionIn: { ...c.transitionIn } } : {}),
    ...(c.titleStyle ? { titleStyle: { ...c.titleStyle } } : {}),
    ...(c.mask ? { mask: { ...c.mask } } : {}),
    ...(c.keyframes?.length ? { keyframes: c.keyframes.map((k) => ({ ...k })) } : {}),
    ...(c.chromaKey ? { chromaKey: { ...c.chromaKey } } : {}),
    ...(c.animations ? { animations: { ...c.animations } } : {}),
  }));
  return clipClipboard.length;
}

export function cutClips(ids: string[]): number {
  const copied = copyClips(ids);
  if (copied === 0) return 0;
  return removeClips(ids);
}

export function pasteClipsAtTime(atSec: number): TimelineClip[] {
  if (clipClipboard.length === 0) return [];
  const minStart = Math.min(...clipClipboard.map((c) => c.startSec));
  const created: TimelineClip[] = [];
  commitDocument((doc) => {
    const validTracks = new Set(doc.tracks.map((t) => t.id));
    const pasted: TimelineClip[] = clipClipboard.map((src) => {
      const trackId = validTracks.has(src.trackId)
        ? src.trackId
        : resolveDefaultTrackId(doc, src.kind);
      const copy: TimelineClip = {
        ...src,
        id: createEntityId('clip'),
        trackId,
        startSec: roundTime(Math.max(0, atSec + (src.startSec - minStart))),
        transform: { ...src.transform },
        ...(src.effects ? { effects: { ...src.effects } } : {}),
        ...(src.fade ? { fade: { ...src.fade } } : {}),
        ...(src.transitionIn ? { transitionIn: { ...src.transitionIn } } : {}),
        ...(src.titleStyle ? { titleStyle: { ...src.titleStyle } } : {}),
        ...(src.mask ? { mask: { ...src.mask } } : {}),
        ...(src.keyframes?.length ? { keyframes: src.keyframes.map((k) => ({ ...k, id: createEntityId('kf') })) } : {}),
        ...(src.chromaKey ? { chromaKey: { ...src.chromaKey } } : {}),
        ...(src.animations ? { animations: { ...src.animations } } : {}),
      };
      created.push(copy);
      return copy;
    });
    return { ...doc, clips: [...doc.clips, ...pasted] };
  });
  if (created.length > 0) {
    useDocumentStore.getState().setSelectedClipIds(created.map((c) => c.id));
  }
  return created;
}

// Буфер стиля (цвет, эффекты, хромакей, анимации) для переноса в 1 клик
let styleClipboard: {
  effects?: ClipEffects;
  chromaKey?: ChromaKeySettings;
  mask?: ClipMaskSettings;
  animations?: ClipAnimations;
  fade?: ClipFade;
  blurFill?: boolean;
} | null = null;

export function hasCopiedClipStyle(): boolean {
  return styleClipboard !== null;
}

export function copyClipStyle(clipId: string): boolean {
  const clip = useDocumentStore.getState().doc.clips.find((c) => c.id === clipId);
  if (!clip) return false;
  styleClipboard = {
    ...(clip.effects ? { effects: { ...clip.effects } } : {}),
    ...(clip.chromaKey ? { chromaKey: { ...clip.chromaKey } } : {}),
    ...(clip.mask ? { mask: { ...clip.mask } } : {}),
    ...(clip.animations ? { animations: { ...clip.animations } } : {}),
    ...(clip.fade ? { fade: { ...clip.fade } } : {}),
    ...(clip.blurFill !== undefined ? { blurFill: clip.blurFill } : {}),
  };
  return true;
}

export function pasteClipStyle(clipIds: readonly string[]): number {
  if (!styleClipboard || clipIds.length === 0) return 0;
  const saved = styleClipboard;
  const idSet = new Set(clipIds);
  let count = 0;
  commitDocument((doc) => {
    const clips = doc.clips.map((c) => {
      if (!idSet.has(c.id)) return c;
      count += 1;
      return {
        ...c,
        ...(saved.effects ? { effects: normalizeClipEffects(saved.effects) } : {}),
        ...(saved.mask ? { mask: normalizeClipMask(saved.mask) } : {}),
        ...(saved.chromaKey ? { chromaKey: normalizeChromaKey(saved.chromaKey) } : {}),
        ...(saved.animations ? { animations: normalizeClipAnimations(saved.animations) } : {}),
        ...(saved.fade ? { fade: normalizeClipFade(saved.fade) } : {}),
        ...(saved.blurFill !== undefined ? { blurFill: saved.blurFill } : {}),
      };
    });
    return count > 0 ? { ...doc, clips } : doc;
  });
  return count;
}

/**
 * Добавляет или обновляет ключевой кадр трансформации клипа в заданной локальной точке.
 */
export function setClipKeyframe(
  clipId: string,
  localSec: number,
  easing: KeyframeEasing = 'easeInOut',
  transformOverride?: ClipTransform
): ClipKeyframe[] | null {
  const clip = useDocumentStore.getState().doc.clips.find((c) => c.id === clipId);
  if (!clip) return null;
  const next = upsertKeyframe(
    clip.keyframes,
    localSec,
    clip.durationSec,
    transformOverride ?? clip.transform,
    easing
  );
  updateClip(clipId, { keyframes: next });
  return next;
}

export function updateClipKeyframeEasing(
  clipId: string,
  keyframeId: string,
  easing: KeyframeEasing
): boolean {
  const clip = useDocumentStore.getState().doc.clips.find((c) => c.id === clipId);
  if (!clip || !clip.keyframes?.length) return false;
  let changed = false;
  const next = clip.keyframes.map((k) => {
    if (k.id !== keyframeId || k.easing === easing) return k;
    changed = true;
    return { ...k, easing };
  });
  if (!changed) return false;
  updateClip(clipId, { keyframes: next });
  return true;
}

export function deleteClipKeyframe(clipId: string, keyframeId: string): boolean {
  const clip = useDocumentStore.getState().doc.clips.find((c) => c.id === clipId);
  if (!clip || !clip.keyframes?.length) return false;
  const next = clip.keyframes.filter((k) => k.id !== keyframeId);
  if (next.length === clip.keyframes.length) return false;
  updateClip(clipId, { keyframes: next });
  return true;
}

export function clearClipKeyframes(clipId: string): boolean {
  const clip = useDocumentStore.getState().doc.clips.find((c) => c.id === clipId);
  if (!clip || !clip.keyframes?.length) return false;
  updateClip(clipId, { keyframes: [] });
  return true;
}

/**
 * Закрывает пустоты (дыры) между клипами на выбранной дорожке или на всех видеодорожках.
 */
export function closeTrackGaps(trackId?: string): number {
  let moved = 0;
  commitDocument((doc) => {
    const targetTracks = doc.tracks.filter(
      (t) => !t.locked && (trackId ? t.id === trackId : t.kind === 'video')
    );
    const targetIds = new Set(targetTracks.map((t) => t.id));
    if (targetIds.size === 0) return doc;

    const updatedById = new Map<string, number>();
    for (const tid of targetIds) {
      const sorted = doc.clips
        .filter((c) => c.trackId === tid)
        .sort((a, b) => a.startSec - b.startSec);
      let cursor = 0;
      for (const c of sorted) {
        if (Math.abs(c.startSec - cursor) > 0.02) {
          updatedById.set(c.id, roundTime(cursor));
          moved += 1;
        }
        cursor += c.durationSec;
      }
    }
    if (moved === 0) return doc;
    return {
      ...doc,
      clips: doc.clips.map((c) => {
        const nextStart = updatedById.get(c.id);
        return nextStart !== undefined ? { ...c, startSec: nextStart } : c;
      }),
    };
  });
  return moved;
}

/**
 * Вытаскивает звук из видеоклипа на нижнюю аудиодорожку и глушит оригинал у видео.
 */
export function extractAudioFromClip(clipId: string): TimelineClip | null {
  let created: TimelineClip | null = null;
  commitDocument((doc) => {
    const src = doc.clips.find((c) => c.id === clipId);
    if (!src || src.kind !== 'video' || !src.assetId) return doc;
    const asset = doc.assets.find((a) => a.id === src.assetId);
    if (!asset || !asset.hasAudio) return doc;

    const audioTrack =
      doc.tracks.find((t) => t.kind === 'audio' && !t.locked) ?? doc.tracks.find((t) => t.kind === 'audio');
    if (!audioTrack) return doc;

    const audioClip: TimelineClip = {
      id: createEntityId('clip'),
      trackId: audioTrack.id,
      assetId: src.assetId,
      kind: 'audio',
      name: `${src.name} (звук)`,
      startSec: src.startSec,
      durationSec: src.durationSec,
      sourceInSec: src.sourceInSec,
      speed: src.speed,
      volume: src.volume,
      muted: false,
      disabled: false,
      color: '#1F3B36',
      ...(src.fade ? { fade: { ...src.fade } } : {}),
      transform: createDefaultTransform(),
    };
    created = audioClip;

    const clips = doc.clips.map((c) => (c.id === clipId ? { ...c, muted: true } : c));
    return { ...doc, clips: [...clips, audioClip] };
  });
  if (created) {
    useDocumentStore.getState().setSelectedClipIds([(created as TimelineClip).id]);
  }
  return created;
}

/**
 * Применяет переход ко всем стыкам на видеодорожках (или на указанной дорожке).
 */
export function applyTransitionToAllCuts(transition: ClipTransition, trackId?: string): number {
  let count = 0;
  const normalized = normalizeClipTransition(transition);
  commitDocument((doc) => {
    const trackIds = new Set(
      doc.tracks
        .filter((t) => !t.locked && (trackId ? t.id === trackId : t.kind === 'video'))
        .map((t) => t.id)
    );
    const affectedIds = new Set<string>();
    for (const tid of trackIds) {
      const sorted = doc.clips
        .filter((c) => c.trackId === tid && c.kind !== 'audio')
        .sort((a, b) => a.startSec - b.startSec);
      for (let i = 1; i < sorted.length; i += 1) {
        affectedIds.add(sorted[i].id);
      }
    }
    if (affectedIds.size === 0) return doc;
    return {
      ...doc,
      clips: doc.clips.map((c) => {
        if (!affectedIds.has(c.id)) return c;
        count += 1;
        return { ...c, transitionIn: { ...normalized } };
      }),
    };
  });
  return count;
}

/**
 * Создаёт стоп-кадр (PNG dataURL из видеоэлемента) в текущей точке и вставляет его на таймлайн на durationSec.
 */
export function insertFreezeFrame(opts: {
  sourceClipId: string;
  atSec: number;
  imageDataUrl: string;
  durationSec?: number;
}): TimelineClip | null {
  const freezeDur = roundTime(clampNumber(opts.durationSec ?? 2.5, 0.3, 15, 2.5));
  let createdClip: TimelineClip | null = null;
  runCommandBatch(() => {
    const state = useDocumentStore.getState();
    const src = state.doc.clips.find((c) => c.id === opts.sourceClipId);
    if (!src) return;
    const clampedAt = clampNumber(opts.atSec, src.startSec, src.startSec + src.durationSec, src.startSec);
    const localOffset = clampedAt - src.startSec;

    const asset = addAsset({
      name: `Стоп-кадр · ${src.name}`,
      kind: 'image',
      sourcePath: opts.imageDataUrl,
      durationSec: freezeDur,
      hasVideo: true,
      hasAudio: false,
    });

    if (localOffset > 0.1 && src.durationSec - localOffset > 0.1) {
      splitClipAtTime(src.id, clampedAt);
    }

    // Сдвигаем клипы после точки вставки на той же дорожке
    commitDocument((doc) => ({
      ...doc,
      clips: doc.clips.map((c) => {
        if (c.trackId === src.trackId && c.startSec >= clampedAt - 0.02) {
          return { ...c, startSec: roundTime(c.startSec + freezeDur) };
        }
        return c;
      }),
    }));

    createdClip = addClip({
      trackId: src.trackId,
      assetId: asset.id,
      kind: 'image',
      name: `Стоп-кадр`,
      startSec: roundTime(clampedAt),
      durationSec: freezeDur,
      color: '#243C5A',
    });
  });
  return createdClip;
}
