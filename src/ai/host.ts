import type { AIConfig, ToolDefinition } from './types';

export interface AiHostToolContext {
  runBatch: <T>(fn: () => T) => T;
}

export interface AiHostTool {
  label: string;
  definition: ToolDefinition;
  handler: (
    args: Record<string, unknown>,
    ctx: AiHostToolContext
  ) => Record<string, unknown>;
}

export interface AiHostTransaction {
  sessionId: () => string | number;
  capture: () => void;
  changed: () => boolean;
  rollback: () => void;
  commit: () => void;
}

export interface AiHostAdapter {
  systemPrompt: string;
  buildContextText: () => string;
  tools: AiHostTool[];
  createTransaction: () => AiHostTransaction;
  getAiConfig: () => AIConfig;
  isDisabled: () => { disabled: boolean; reason?: string };
  onToolResult?: (
    name: string,
    result: Record<string, unknown>
  ) => { maxSteps?: number } | void;
}

export interface AiTaskHost {
  getAdapter: () => AiHostAdapter;
  getSnapshotRef: () => unknown;
  getSessionId: () => string | number;
  canUndo: () => boolean;
  revertLastRun: () => void;
  subscribeDocumentChange: (listener: () => void) => () => void;
}
