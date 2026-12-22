import { create } from 'zustand';
import { runAiCommand } from './executor';
import type { AiTaskHost } from './host';
import { createTimlineAiTaskHost } from './registry';
import type { AiImageAttachment, AiRunEvent, AiSendChat } from './types';

export type AiTaskStatus = 'idle' | 'running' | 'done' | 'error';

export interface AiTaskLogEntry {
  id: string;
  name: string;
  ok: boolean;
  summary: string;
  error?: string;
}

export interface AiTaskState {
  status: AiTaskStatus;
  prompt: string;
  log: AiTaskLogEntry[];
  answer: string;
  streamText: string;
  error: string | null;
  errorRetryable: boolean;
  promptHistory: string[];
  step: { current: number; max: number } | null;
  minimized: boolean;
  canUndo: boolean;
  attachments: AiImageAttachment[];

  addAttachment: (attachment: AiImageAttachment) => void;
  removeAttachment: (id: string) => void;
  clearAttachments: () => void;
  start: (prompt: string, opts?: { sendChat?: AiSendChat }) => Promise<void>;
  retry: (opts?: { sendChat?: AiSendChat }) => Promise<void>;
  stop: () => void;
  clearResult: () => void;
  revertLastRun: () => void;
  minimize: () => void;
  restore: () => void;
  reset: () => void;
}

const MAX_HISTORY = 12;

export function createAiTaskStore(host: AiTaskHost) {
  let controller: AbortController | null = null;
  let unsubscribeDoc: (() => void) | null = null;
  let runSeq = 0;
  let lastSnapshotAfterRun: unknown = null;
  let lastSessionAfterRun: string | number | null = null;

  const stopWatchingDoc = () => {
    if (unsubscribeDoc) {
      unsubscribeDoc();
      unsubscribeDoc = null;
    }
  };

  return create<AiTaskState>((set, get) => ({
    status: 'idle',
    prompt: '',
    log: [],
    answer: '',
    streamText: '',
    error: null,
    errorRetryable: false,
    promptHistory: [],
    step: null,
    minimized: false,
    canUndo: false,
    attachments: [],

    addAttachment: (attachment) =>
      set((s) => ({
        attachments: [...s.attachments.slice(-3), attachment],
      })),

    removeAttachment: (id) =>
      set((s) => ({
        attachments: s.attachments.filter((a) => a.id !== id),
      })),

    clearAttachments: () => set({ attachments: [] }),

    start: async (rawPrompt, opts) => {
      const prompt = rawPrompt.trim();
      if (!prompt) return;

      if (controller) {
        controller.abort();
      }
      stopWatchingDoc();

      const localController = new AbortController();
      controller = localController;
      runSeq += 1;
      const mySeq = runSeq;
      const attachments = get().attachments;

      set((s) => ({
        status: 'running',
        prompt,
        log: [],
        answer: '',
        streamText: '',
        error: null,
        errorRetryable: false,
        step: { current: 1, max: 10 },
        canUndo: false,
        promptHistory: [prompt, ...s.promptHistory.filter((p) => p !== prompt)].slice(
          0,
          MAX_HISTORY
        ),
      }));

      let logIdx = 0;
      const onEvent = (event: AiRunEvent) => {
        if (mySeq !== runSeq) return;
        if (event.type === 'step') {
          set({ step: { current: event.step, max: event.maxSteps } });
        } else if (event.type === 'assistant-delta') {
          set((s) => ({ streamText: s.streamText + event.text }));
        } else if (event.type === 'assistant') {
          set({ answer: event.text, streamText: '' });
        } else if (event.type === 'tool') {
          logIdx += 1;
          set((s) => ({
            log: [
              ...s.log,
              {
                id: `${mySeq}_${logIdx}`,
                name: event.name,
                ok: event.ok,
                summary: event.summary,
                ...(event.error ? { error: event.error } : {}),
              },
            ],
          }));
        }
      };

      const result = await runAiCommand({
        prompt,
        images: attachments,
        signal: localController.signal,
        sendChat: opts?.sendChat,
        onEvent,
        host: host.getAdapter(),
      });

      if (mySeq !== runSeq) return;
      controller = null;

      if (result.ok) {
        const canUndo = result.changed && host.canUndo();
        if (canUndo) {
          lastSnapshotAfterRun = host.getSnapshotRef();
          lastSessionAfterRun = host.getSessionId();
          unsubscribeDoc = host.subscribeDocumentChange(() => {
            if (
              host.getSnapshotRef() !== lastSnapshotAfterRun ||
              host.getSessionId() !== lastSessionAfterRun
            ) {
              stopWatchingDoc();
              set({ canUndo: false });
            }
          });
        }
        set({
          status: 'done',
          answer: result.answer || get().answer,
          streamText: '',
          error: null,
          errorRetryable: false,
          step: null,
          canUndo,
        });
      } else {
        set({
          status: 'error',
          answer: result.answer || get().answer,
          streamText: '',
          error: result.error ?? 'Ошибка выполнения запроса ИИ',
          errorRetryable: !localController.signal.aborted,
          step: null,
          canUndo: false,
        });
      }
    },

    retry: async (opts) => {
      const prompt = get().prompt;
      if (!prompt) return;
      await get().start(prompt, opts);
    },

    stop: () => {
      if (controller) {
        controller.abort();
        controller = null;
      }
    },

    clearResult: () => {
      stopWatchingDoc();
      set({
        status: 'idle',
        log: [],
        answer: '',
        streamText: '',
        error: null,
        errorRetryable: false,
        step: null,
        canUndo: false,
      });
    },

    revertLastRun: () => {
      if (!get().canUndo) return;
      stopWatchingDoc();
      host.revertLastRun();
      set({ canUndo: false });
    },

    minimize: () => set({ minimized: true }),
    restore: () => set({ minimized: false }),

    reset: () => {
      if (controller) {
        controller.abort();
        controller = null;
      }
      stopWatchingDoc();
      runSeq += 1;
      set({
        status: 'idle',
        prompt: '',
        log: [],
        answer: '',
        streamText: '',
        error: null,
        errorRetryable: false,
        step: null,
        minimized: false,
        canUndo: false,
        attachments: [],
      });
    },
  }));
}

export const useAiTaskStore = createAiTaskStore(createTimlineAiTaskHost());
