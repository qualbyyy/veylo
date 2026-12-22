import { create, useStore } from 'zustand';
import { temporal, type ZundoOptions } from 'zundo';
import { createDefaultDocument, type TimlineDocument, type ToolId } from './types';

export interface EditorState {
  /** Декларативная модель видеопроекта (SSOT). Никаких кадров, VideoFrame и playhead 60 fps. */
  doc: TimlineDocument;
  /** Инкрементируется при loadDocument/resetDocument для защиты от гонок ИИ/автосейва/пула медиа. */
  documentSessionId: number;
  selectedClipIds: string[];
  selectedTrackId: string | null;
  activeTool: ToolId;
  zoomPercent: number;
  /** Масштаб таймлайна в пикселях на секунду (12..240). */
  timelinePxPerSec: number;
  /** Магнитная привязка к краям клипов, маркерам и playhead. */
  snapEnabled: boolean;
  isDirty: boolean;
  currentFilePath: string | null;

  setActiveTool: (tool: ToolId) => void;
  setSelectedClipIds: (ids: string[]) => void;
  toggleSelectedClipId: (id: string, additive?: boolean) => void;
  setSelectedTrackId: (id: string | null) => void;
  clearSelection: () => void;
  setZoomPercent: (zoom: number) => void;
  setTimelinePxPerSec: (pxPerSec: number) => void;
  setSnapEnabled: (enabled: boolean) => void;
  setCurrentFilePath: (path: string | null) => void;
  markClean: () => void;
  markDirty: () => void;
}

type TemporalSlice = Pick<EditorState, 'doc'>;

const MIN_UNDO_LIMIT = 10;
const MAX_UNDO_LIMIT = 500;
let currentUndoLimit = 100;

const temporalOptions: ZundoOptions<EditorState, TemporalSlice> = {
  limit: currentUndoLimit,
  partialize: (state) => ({ doc: state.doc }),
  equality: (past, cur) => past.doc === cur.doc,
};

export const useDocumentStore = create<EditorState>()(
  temporal(
    (set) => ({
      doc: createDefaultDocument(),
      documentSessionId: 1,
      selectedClipIds: [],
      selectedTrackId: null,
      activeTool: 'select',
      zoomPercent: 100,
      timelinePxPerSec: 64,
      snapEnabled: true,
      isDirty: false,
      currentFilePath: null,

      setActiveTool: (tool) => set({ activeTool: tool }),
      setSelectedClipIds: (ids) => set({ selectedClipIds: [...new Set(ids)] }),
      toggleSelectedClipId: (id, additive = false) =>
        set((state) => {
          if (!additive) {
            return { selectedClipIds: [id] };
          }
          const exists = state.selectedClipIds.includes(id);
          return {
            selectedClipIds: exists
              ? state.selectedClipIds.filter((item) => item !== id)
              : [...state.selectedClipIds, id],
          };
        }),
      setSelectedTrackId: (id) => set({ selectedTrackId: id }),
      clearSelection: () => set({ selectedClipIds: [], selectedTrackId: null }),
      setZoomPercent: (zoom) => {
        const clamped = Math.max(10, Math.min(400, Math.round(zoom)));
        set({ zoomPercent: clamped });
      },
      setTimelinePxPerSec: (pxPerSec) => {
        const clamped = Math.max(12, Math.min(240, Math.round(pxPerSec)));
        set({ timelinePxPerSec: clamped });
      },
      setSnapEnabled: (enabled) => set({ snapEnabled: enabled }),
      setCurrentFilePath: (path) => set({ currentFilePath: path }),
      markClean: () => set({ isDirty: false }),
      markDirty: () => set({ isDirty: true }),
    }),
    temporalOptions
  )
);

let pauseDepth = 0;

export function pauseHistory(): boolean {
  const wasPaused = pauseDepth > 0;
  pauseDepth += 1;
  if (!wasPaused) {
    useDocumentStore.temporal.getState().pause();
  }
  return !wasPaused;
}

export function resumeHistory(): void {
  if (pauseDepth === 0) return;
  pauseDepth -= 1;
  if (pauseDepth === 0) {
    useDocumentStore.temporal.getState().resume();
  }
}

export function resetHistoryPause(): void {
  pauseDepth = 0;
  useDocumentStore.temporal.getState().resume();
}

export function withHistoryPaused<T>(fn: () => T): T {
  pauseHistory();
  try {
    return fn();
  } finally {
    resumeHistory();
  }
}

export function getUndoLimit(): number {
  return currentUndoLimit;
}

export function setUndoLimit(limit: number): void {
  const next = Math.max(MIN_UNDO_LIMIT, Math.min(MAX_UNDO_LIMIT, Math.round(limit)));
  currentUndoLimit = next;
  temporalOptions.limit = next;
  useDocumentStore.temporal.setState((state) => {
    const past =
      state.pastStates.length > next
        ? state.pastStates.slice(state.pastStates.length - next)
        : state.pastStates;
    return { pastStates: past };
  });
}

export function clearHistory(): void {
  useDocumentStore.temporal.getState().clear();
}

export function useCanUndo(): boolean {
  return useStore(useDocumentStore.temporal, (s) => s.pastStates.length > 0);
}

export function useCanRedo(): boolean {
  return useStore(useDocumentStore.temporal, (s) => s.futureStates.length > 0);
}
