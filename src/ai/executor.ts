import type { AiHostAdapter } from './host';
import { createSendChat, getAiProviderIssue } from './providers';
import { TOOL_ARGS_PARSE_ERROR_KEY } from './providers/http';
import { createTimlineAiHost } from './registry';
import type {
  AiConversationMessage,
  AiImageAttachment,
  AiRunEvent,
  AiSendChat,
} from './types';

export interface RunAiCommandOptions {
  prompt: string;
  images?: AiImageAttachment[];
  maxSteps?: number;
  signal?: AbortSignal;
  sendChat?: AiSendChat;
  onEvent?: (event: AiRunEvent) => void;
  host?: AiHostAdapter;
}

export interface RunAiCommandResult {
  ok: boolean;
  answer: string;
  stepsUsed: number;
  changed: boolean;
  error?: string;
}

export async function runAiCommand(
  options: RunAiCommandOptions
): Promise<RunAiCommandResult> {
  const host = options.host ?? createTimlineAiHost();
  const disabled = host.isDisabled();
  if (disabled.disabled) {
    return {
      ok: false,
      answer: '',
      stepsUsed: 0,
      changed: false,
      error: disabled.reason || 'Функции ИИ недоступны',
    };
  }

  const aiConfig = host.getAiConfig();
  if (!options.sendChat) {
    const issue = getAiProviderIssue(aiConfig);
    if (issue) {
      return {
        ok: false,
        answer: '',
        stepsUsed: 0,
        changed: false,
        error: issue,
      };
    }
  }

  const sendChat = options.sendChat ?? createSendChat(aiConfig);
  const toolsByName = new Map(host.tools.map((t) => [t.definition.name, t]));
  const definitions = host.tools.map((t) => t.definition);
  const tx = host.createTransaction();
  const startSessionId = tx.sessionId();

  let maxSteps = Math.max(1, Math.min(20, options.maxSteps ?? 10));
  let stepsUsed = 0;
  let lastText = '';

  const contextText = host.buildContextText();
  const system = contextText
    ? `${host.systemPrompt}\n\nКонтекст текущего документа:\n${contextText}`
    : host.systemPrompt;

  const messages: AiConversationMessage[] = [
    {
      role: 'user',
      text: options.prompt,
      ...(options.images?.length ? { images: options.images } : {}),
    },
  ];

  tx.capture();
  try {
    for (let step = 1; step <= maxSteps; step += 1) {
      if (options.signal?.aborted) {
        const abortErr = new Error('Запрос отменён');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      if (tx.sessionId() !== startSessionId) {
        throw new Error('Документ был заменён во время выполнения задачи ИИ');
      }

      stepsUsed = step;
      options.onEvent?.({ type: 'step', step, maxSteps });

      const reply = await sendChat({
        system,
        messages,
        tools: definitions,
        signal: options.signal,
        onToken: (delta) => {
          if (delta) options.onEvent?.({ type: 'assistant-delta', text: delta });
        },
      });

      if (reply.text) {
        lastText = reply.text;
        options.onEvent?.({ type: 'assistant', text: reply.text });
      }

      if (!reply.toolCalls || reply.toolCalls.length === 0) {
        break;
      }

      messages.push({
        role: 'assistant',
        text: reply.text,
        toolCalls: reply.toolCalls,
        ...(reply.rawModelParts ? { rawModelParts: reply.rawModelParts } : {}),
      });

      for (const call of reply.toolCalls) {
        if (options.signal?.aborted) {
          const abortErr = new Error('Запрос отменён');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        if (tx.sessionId() !== startSessionId) {
          throw new Error('Документ был заменён во время выполнения задачи ИИ');
        }

        const parseError =
          call.args && typeof call.args[TOOL_ARGS_PARSE_ERROR_KEY] === 'string'
            ? (call.args[TOOL_ARGS_PARSE_ERROR_KEY] as string)
            : null;
        if (parseError) {
          options.onEvent?.({
            type: 'tool',
            name: call.name,
            args: call.args,
            ok: false,
            summary: parseError,
            error: parseError,
          });
          messages.push({
            role: 'tool',
            toolCallId: call.id,
            name: call.name,
            content: JSON.stringify({ ok: false, error: parseError }),
          });
          continue;
        }

        const tool = toolsByName.get(call.name);
        if (!tool) {
          const errMsg = `Неизвестный инструмент: ${call.name}`;
          options.onEvent?.({
            type: 'tool',
            name: call.name,
            args: call.args,
            ok: false,
            summary: errMsg,
            error: errMsg,
          });
          messages.push({
            role: 'tool',
            toolCallId: call.id,
            name: call.name,
            content: JSON.stringify({ ok: false, error: errMsg }),
          });
          continue;
        }

        try {
          const data = tool.handler(call.args, { runBatch: (fn) => fn() });
          const summary =
            typeof data.summary === 'string' && data.summary.trim()
              ? data.summary
              : `Выполнен ${call.name}`;
          options.onEvent?.({
            type: 'tool',
            name: call.name,
            args: call.args,
            ok: true,
            summary,
          });
          const hook = host.onToolResult?.(call.name, data);
          if (hook?.maxSteps && hook.maxSteps > step) {
            maxSteps = Math.max(step + 1, Math.min(20, hook.maxSteps));
          }
          messages.push({
            role: 'tool',
            toolCallId: call.id,
            name: call.name,
            content: JSON.stringify({ ok: true, ...data }),
          });
        } catch (toolErr) {
          const errMsg =
            toolErr instanceof Error ? toolErr.message : 'Ошибка выполнения инструмента';
          options.onEvent?.({
            type: 'tool',
            name: call.name,
            args: call.args,
            ok: false,
            summary: errMsg,
            error: errMsg,
          });
          messages.push({
            role: 'tool',
            toolCallId: call.id,
            name: call.name,
            content: JSON.stringify({ ok: false, error: errMsg }),
          });
        }
      }
    }

    const changed = tx.changed();
    tx.commit();
    return {
      ok: true,
      answer: lastText,
      stepsUsed,
      changed,
    };
  } catch (err) {
    tx.rollback();
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      answer: lastText,
      stepsUsed,
      changed: false,
      error: isAbort
        ? 'Остановлено пользователем'
        : err instanceof Error
          ? err.message
          : 'Ошибка выполнения запроса ИИ',
    };
  }
}
