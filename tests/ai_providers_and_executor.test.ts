import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runAiCommand } from '../src/ai/executor';
import { fetchProviderModels, normalizeOllamaBaseUrl } from '../src/ai/models';
import { useAiModelsStore } from '../src/ai/modelsStore';
import { createOpenAISend } from '../src/ai/providers/openai';
import { useAiTaskStore } from '../src/ai/taskStore';
import type { AiSendChat } from '../src/ai/types';
import { addClip, resetDocument } from '../src/core/commands';
import { DEFAULT_AI_CONFIG, useSettingsStore } from '../src/core/settings';
import { useDocumentStore } from '../src/core/store';

function sseResponse(events: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const ev of events) {
        controller.enqueue(encoder.encode(`data: ${ev}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('AI providers, models, executor & taskStore', () => {
  beforeEach(() => {
    resetDocument({ name: 'AI Edit Test', empty: true });
    useAiTaskStore.getState().reset();
    useSettingsStore.setState((s) => ({
      settings: { ...s.settings, hideAi: false, ai: { ...DEFAULT_AI_CONFIG } },
    }));
  });

  it('normalizes Ollama URL and fetches models with injected fetch', async () => {
    expect(normalizeOllamaBaseUrl('http://localhost:11434/v1/')).toBe('http://localhost:11434');

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ models: [{ name: 'qwen3.8' }, { name: 'gemma4' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const models = await fetchProviderModels(
      { ...DEFAULT_AI_CONFIG, provider: 'ollama' },
      undefined,
      mockFetch as unknown as typeof fetch
    );
    expect(models).toEqual(['qwen3.8', 'gemma4']);

    useAiModelsStore.getState().setFetchedModels('ollama', models);
    expect(useAiModelsStore.getState().fetchedModelsMap.ollama).toEqual(['qwen3.8', 'gemma4']);
  });

  it('parses OpenAI SSE streaming response', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      sseResponse([
        JSON.stringify({ choices: [{ delta: { content: 'Привет, ' } }] }),
        JSON.stringify({ choices: [{ delta: { content: 'мир!' }, finish_reason: 'stop' }] }),
      ])
    );

    const send = createOpenAISend(
      {
        ...DEFAULT_AI_CONFIG,
        provider: 'openai',
        openaiApiKey: 'test-key',
      },
      mockFetch as unknown as typeof fetch
    );

    const tokens: string[] = [];
    const reply = await send({
      system: 'sys',
      messages: [{ role: 'user', text: 'hi' }],
      tools: [],
      onToken: (d: string) => tokens.push(d),
    });

    expect(reply.text).toBe('Привет, мир!');
    expect(tokens.join('')).toBe('Привет, мир!');
  });

  it('runAiCommand executes report_plan + 2x add_clip as exactly 1 Undo step', async () => {
    let callNum = 0;
    const fakeSend: AiSendChat = async () => {
      callNum += 1;
      if (callNum === 1) {
        return {
          text: '',
          toolCalls: [
            { id: 'c1', name: 'report_plan', args: { steps: 3, summary: 'Создам фон и титр' } },
          ],
        };
      }
      if (callNum === 2) {
        return {
          text: '',
          toolCalls: [
            { id: 'c2', name: 'add_clip', args: { name: 'Фон', kind: 'color', startSec: 0 } },
            {
              id: 'c3',
              name: 'add_clip',
              args: { name: 'Титр', kind: 'title', startSec: 1, text: 'Timline' },
            },
          ],
        };
      }
      return { text: 'Готово!', toolCalls: [] };
    };

    const res = await runAiCommand({
      prompt: 'Добавь фон и титр',
      sendChat: fakeSend,
    });

    expect(res.ok).toBe(true);
    expect(res.changed).toBe(true);
    expect(res.answer).toBe('Готово!');
    expect(useDocumentStore.getState().doc.clips).toHaveLength(2);
    expect(useDocumentStore.temporal.getState().pastStates).toHaveLength(1);
  });

  it('useAiTaskStore supports revertLastRun and clears canUndo after manual edit', async () => {
    let step = 0;
    const fakeSend: AiSendChat = async () => {
      step += 1;
      if (step === 1) {
        return {
          text: '',
          toolCalls: [{ id: 't1', name: 'add_clip', args: { name: 'AI Clip', kind: 'title' } }],
        };
      }
      return { text: 'Добавлено', toolCalls: [] };
    };

    await useAiTaskStore.getState().start('add one', { sendChat: fakeSend });
    expect(useAiTaskStore.getState().canUndo).toBe(true);
    expect(useDocumentStore.getState().doc.clips).toHaveLength(1);

    useAiTaskStore.getState().revertLastRun();
    expect(useAiTaskStore.getState().canUndo).toBe(false);
    expect(useDocumentStore.getState().doc.clips).toHaveLength(0);

    step = 0;
    await useAiTaskStore.getState().start('add again', { sendChat: fakeSend });
    expect(useAiTaskStore.getState().canUndo).toBe(true);
    addClip({ name: 'Manual Edit', kind: 'color' });
    expect(useAiTaskStore.getState().canUndo).toBe(false);
  });
});
