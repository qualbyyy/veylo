import { APP_CONFIG } from '../core/appConfig';
import { runCommandBatch, undoCommand } from '../core/commands';
import { useSettingsStore } from '../core/settings';
import {
  pauseHistory,
  resetHistoryPause,
  resumeHistory,
  useDocumentStore,
} from '../core/store';
import type { TimlineDocument } from '../core/types';
import type { AiHostAdapter, AiHostTool, AiHostTransaction, AiTaskHost } from './host';
import { TIMELINE_TOOLS } from './tools/timelineTools';
import { ToolError } from './tools/validation';
import type { ToolDefinition, ToolExecutionResult } from './types';

export const REGISTERED_TOOLS: Record<string, AiHostTool> = {
  ...TIMELINE_TOOLS,
};

export const TOOL_DEFINITIONS: ToolDefinition[] = Object.values(REGISTERED_TOOLS).map(
  (tool) => tool.definition
);

export const TOOL_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(REGISTERED_TOOLS).map(([name, tool]) => [name, tool.label])
);

export function executeTool(
  name: string,
  args: Record<string, unknown> = {}
): ToolExecutionResult {
  const tool = REGISTERED_TOOLS[name];
  if (!tool) {
    return {
      ok: false,
      summary: `Неизвестный инструмент: ${name}`,
      error: `Неизвестный инструмент: ${name}`,
    };
  }
  try {
    const data = tool.handler(args, { runBatch: runCommandBatch });
    const summary =
      typeof data.summary === 'string' && data.summary.trim()
        ? data.summary
        : `Выполнен ${name}`;
    return { ok: true, summary, data };
  } catch (err) {
    const message =
      err instanceof ToolError
        ? err.message
        : err instanceof Error
          ? err.message
          : 'Ошибка выполнения инструмента';
    return { ok: false, summary: message, error: message };
  }
}

export function createDocumentTransaction(): AiHostTransaction {
  let startDoc: TimlineDocument | null = null;
  let startSelection: string[] = [];
  let startDirty = false;
  let captured = false;

  return {
    sessionId: () => useDocumentStore.getState().documentSessionId,
    capture: () => {
      const state = useDocumentStore.getState();
      startDoc = state.doc;
      startSelection = state.selectedClipIds;
      startDirty = state.isDirty;
      captured = true;
      pauseHistory();
    },
    changed: () => {
      if (!captured || !startDoc) return false;
      return useDocumentStore.getState().doc !== startDoc;
    },
    rollback: () => {
      if (!captured) return;
      if (startDoc) {
        useDocumentStore.setState({
          doc: startDoc,
          selectedClipIds: startSelection,
          isDirty: startDirty,
        });
      }
      resetHistoryPause();
      captured = false;
    },
    commit: () => {
      if (!captured) return;
      const after = useDocumentStore.getState();
      const finalDoc = after.doc;
      if (startDoc && finalDoc !== startDoc) {
        // Фиксируем всю серию вызовов ИИ как ровно 1 шаг Undo.
        resumeHistory();
        pauseHistory();
        useDocumentStore.setState({ doc: startDoc });
        resumeHistory();
        useDocumentStore.setState({
          doc: finalDoc,
          isDirty: true,
        });
      } else {
        resumeHistory();
      }
      captured = false;
    },
  };
}

function buildContextText(): string {
  const { doc, selectedClipIds } = useDocumentStore.getState();
  const previewClips = doc.clips.slice(0, 24).map((clip) => ({
    id: clip.id,
    trackId: clip.trackId,
    name: clip.name,
    kind: clip.kind,
    startSec: clip.startSec,
    durationSec: clip.durationSec,
    color: clip.color,
    ...(clip.text ? { text: clip.text } : {}),
  }));
  return JSON.stringify(
    {
      name: doc.name,
      sequence: doc.sequence,
      exportSettings: doc.exportSettings,
      trackCount: doc.tracks.length,
      tracks: doc.tracks.map((t) => ({ id: t.id, name: t.name, kind: t.kind })),
      clipCount: doc.clips.length,
      selectedClipIds,
      clips: previewClips,
      markers: doc.markers,
    },
    null,
    2
  );
}

const DEFAULT_SYSTEM_PROMPT = `Ты встроенный ассистент нелинейного видеоредактора ${APP_CONFIG.name}.
Помогай пользователю инспектировать и монтировать таймлайн (дорожки, клипы, титры, маркеры, настройки секвенции и экспорта) с помощью доступных инструментов.
Отвечай кратко и по делу на русском языке. Перед серией из нескольких шагов вызови report_plan.`;

export function createTimlineAiHost(): AiHostAdapter {
  return {
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    buildContextText,
    tools: Object.values(REGISTERED_TOOLS),
    createTransaction: createDocumentTransaction,
    getAiConfig: () => useSettingsStore.getState().settings.ai,
    isDisabled: () => {
      if (!APP_CONFIG.features.ai) {
        return { disabled: true, reason: 'ИИ-подсистема отключена в конфигурации' };
      }
      if (useSettingsStore.getState().settings.hideAi) {
        return { disabled: true, reason: 'Функции ИИ скрыты в настройках' };
      }
      return { disabled: false };
    },
    onToolResult: (name, result) => {
      if (name === 'report_plan' && typeof result.plannedSteps === 'number') {
        return { maxSteps: Math.max(2, Math.min(16, Math.round(result.plannedSteps) + 2)) };
      }
      return undefined;
    },
  };
}

export function createTimlineAiTaskHost(): AiTaskHost {
  const adapter = createTimlineAiHost();
  return {
    getAdapter: () => adapter,
    getSnapshotRef: () => useDocumentStore.getState().doc,
    getSessionId: () => useDocumentStore.getState().documentSessionId,
    canUndo: () => useDocumentStore.temporal.getState().pastStates.length > 0,
    revertLastRun: () => {
      undoCommand(1);
    },
    subscribeDocumentChange: (listener) => {
      let prevDoc = useDocumentStore.getState().doc;
      let prevSession = useDocumentStore.getState().documentSessionId;
      return useDocumentStore.subscribe((state) => {
        if (state.doc !== prevDoc || state.documentSessionId !== prevSession) {
          prevDoc = state.doc;
          prevSession = state.documentSessionId;
          listener();
        }
      });
    },
  };
}
