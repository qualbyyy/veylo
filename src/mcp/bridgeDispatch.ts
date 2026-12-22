import { executeTool, TOOL_DEFINITIONS } from '../ai/registry';
import { APP_CONFIG } from '../core/appConfig';
import {
  redoCommand,
  resetDocument,
  runCommandBatch,
  undoCommand,
  loadDocument,
} from '../core/commands';
import { parseDocumentBytes, serializeDocument } from '../core/documentFile';
import { useDocumentStore } from '../core/store';

export type McpRpcResult = Record<string, unknown>;

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    parts.push(String.fromCharCode(...slice));
  }
  if (typeof btoa === 'function') {
    return btoa(parts.join(''));
  }
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

function getByPath(root: unknown, path: string): unknown {
  const parts = path.split('.').filter(Boolean);
  let current: unknown = root;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const idx = Number.parseInt(part, 10);
      current = Number.isFinite(idx) ? current[idx] : undefined;
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

function resolveBatchRefs(
  value: unknown,
  results: Array<Record<string, unknown>>
): unknown {
  if (typeof value === 'string') {
    const prevMatch = /^\$prev\.(.+)$/.exec(value);
    if (prevMatch && results.length > 0) {
      return getByPath(results[results.length - 1], prevMatch[1]);
    }
    const idxMatch = /^\$(\d+)\.(.+)$/.exec(value);
    if (idxMatch) {
      const idx = Number.parseInt(idxMatch[1], 10);
      if (idx >= 0 && idx < results.length) {
        return getByPath(results[idx], idxMatch[2]);
      }
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveBatchRefs(item, results));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveBatchRefs(v, results);
    }
    return out;
  }
  return value;
}

function getStatus(): McpRpcResult {
  const state = useDocumentStore.getState();
  const temporal = useDocumentStore.temporal.getState();
  return {
    app: APP_CONFIG.name,
    id: APP_CONFIG.id,
    documentName: state.doc.name,
    trackCount: state.doc.tracks.length,
    clipCount: state.doc.clips.length,
    assetCount: state.doc.assets.length,
    markerCount: state.doc.markers.length,
    selectedClipIds: [...state.selectedClipIds],
    isDirty: state.isDirty,
    currentFilePath: state.currentFilePath,
    canUndo: temporal.pastStates.length > 0,
    canRedo: temporal.futureStates.length > 0,
    undoSteps: temporal.pastStates.length,
    redoSteps: temporal.futureStates.length,
  };
}

function getDocument(): McpRpcResult {
  const state = useDocumentStore.getState();
  return {
    document: state.doc,
    selectedClipIds: [...state.selectedClipIds],
    summary: `Проект «${state.doc.name}»: ${state.doc.tracks.length} дор., ${state.doc.clips.length} клип.`,
  };
}

export async function dispatchMcpMethod(
  method: string,
  params: Record<string, unknown> = {}
): Promise<McpRpcResult> {
  switch (method) {
    case 'get_status':
      return getStatus();

    case 'get_document':
      return getDocument();

    case 'list_tools':
      return {
        tools: TOOL_DEFINITIONS.filter((t) => t.name !== 'report_plan'),
      };

    case 'execute_tool': {
      const name = typeof params.name === 'string' ? params.name.trim() : '';
      if (!name) {
        throw new Error('execute_tool: требуется строковый параметр name');
      }
      const args =
        params.args && typeof params.args === 'object' && !Array.isArray(params.args)
          ? (params.args as Record<string, unknown>)
          : {};
      const result = executeTool(name, args);
      if (!result.ok) {
        throw new Error(result.error || result.summary);
      }
      return {
        ok: true,
        name,
        summary: result.summary,
        data: result.data ?? {},
      };
    }

    case 'execute_batch': {
      const stepsRaw = params.steps;
      if (!Array.isArray(stepsRaw) || stepsRaw.length === 0) {
        throw new Error('execute_batch: steps должен быть непустым массивом');
      }
      if (stepsRaw.length > 100) {
        throw new Error('execute_batch: максимум 100 шагов за один вызов');
      }
      const stepResults: Array<Record<string, unknown>> = [];
      runCommandBatch(() => {
        for (let i = 0; i < stepsRaw.length; i += 1) {
          const step = stepsRaw[i];
          if (!step || typeof step !== 'object' || Array.isArray(step)) {
            throw new Error(`execute_batch: шаг #${i} должен быть объектом`);
          }
          const rec = step as Record<string, unknown>;
          const toolName =
            typeof rec.tool === 'string'
              ? rec.tool.trim()
              : typeof rec.name === 'string'
                ? rec.name.trim()
                : '';
          if (!toolName) {
            throw new Error(`execute_batch: у шага #${i} отсутствует поле tool`);
          }
          const rawArgs =
            rec.args && typeof rec.args === 'object' && !Array.isArray(rec.args)
              ? (rec.args as Record<string, unknown>)
              : {};
          const resolvedArgs = resolveBatchRefs(rawArgs, stepResults) as Record<
            string,
            unknown
          >;
          const res = executeTool(toolName, resolvedArgs);
          if (!res.ok) {
            throw new Error(`execute_batch шаг #${i} (${toolName}): ${res.error || res.summary}`);
          }
          stepResults.push(res.data ?? {});
        }
      });
      return {
        ok: true,
        stepsExecuted: stepResults.length,
        results: stepResults,
      };
    }

    case 'undo': {
      const steps =
        typeof params.steps === 'number' && Number.isFinite(params.steps)
          ? Math.max(1, Math.min(50, Math.round(params.steps)))
          : 1;
      const undone = undoCommand(steps);
      return { ok: true, undone, ...getStatus() };
    }

    case 'redo': {
      const steps =
        typeof params.steps === 'number' && Number.isFinite(params.steps)
          ? Math.max(1, Math.min(50, Math.round(params.steps)))
          : 1;
      const redone = redoCommand(steps);
      return { ok: true, redone, ...getStatus() };
    }

    case 'new_document': {
      const name = typeof params.name === 'string' ? params.name.trim() : undefined;
      const doc = resetDocument(name ? { name } : undefined);
      return { ok: true, document: doc };
    }

    case 'open_file_bytes': {
      const base64 = typeof params.base64 === 'string' ? params.base64 : '';
      if (!base64) {
        throw new Error('open_file_bytes: отсутствует поле base64');
      }
      const path = typeof params.path === 'string' ? params.path : null;
      const doc = parseDocumentBytes(base64ToBytes(base64));
      loadDocument(doc, path);
      return { ok: true, document: doc, path };
    }

    case 'build_document_bytes': {
      const doc = useDocumentStore.getState().doc;
      const bytes = serializeDocument(doc);
      return {
        ok: true,
        name: doc.name,
        extension: APP_CONFIG.fileExtension,
        size: bytes.byteLength,
        base64: bytesToBase64(bytes),
      };
    }

    default:
      throw new Error(`Неизвестный MCP-метод: ${method}`);
  }
}
