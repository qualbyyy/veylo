import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ImagePlus,
  Minimize2,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Square,
  Undo2,
  X,
  XCircle,
} from 'lucide-react';
import { PROVIDER_QUICK_MODELS } from '../ai/models';
import { useAiModelsStore } from '../ai/modelsStore';
import { getAiModelLabel, getAiProviderIssue, PROVIDER_LABELS } from '../ai/providers';
import { useAiTaskStore } from '../ai/taskStore';
import type { AiImageAttachment } from '../ai/types';
import { useSettingsStore } from '../core/settings';
import { Select } from './controls';
import { M3LoadingIndicator } from './controls/M3LoadingIndicator';
import { HintTooltip } from './HintTooltip';
import { useRotatingStatusWord } from './useRotatingStatusWord';

const EMPTY_MODELS: string[] = [];
const QUICK_PROMPTS = [
  'Что сейчас на таймлайне?',
  'Добавь титр-заголовок в начало монтажа',
  'Сделай киношную цветокоррекцию выбранного клипа',
];

function readFileAsAttachment(file: File): Promise<AiImageAttachment | null> {
  if (!file.type.startsWith('image/')) return Promise.resolve(null);
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const comma = dataUrl.indexOf(',');
      if (comma < 0) {
        resolve(null);
        return;
      }
      resolve({
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type,
        dataUrl,
        dataBase64: dataUrl.slice(comma + 1),
      });
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export function CommandBar({
  open,
  onClose,
  onOpenAiSettings,
}: {
  open: boolean;
  onClose: () => void;
  onOpenAiSettings: () => void;
}) {
  const ai = useSettingsStore((s) => s.settings.ai);
  const updateAiSettings = useSettingsStore((s) => s.updateAiSettings);
  const fetchedModelsMap = useAiModelsStore((s) => s.fetchedModelsMap);

  const status = useAiTaskStore((s) => s.status);
  const log = useAiTaskStore((s) => s.log);
  const answer = useAiTaskStore((s) => s.answer);
  const streamText = useAiTaskStore((s) => s.streamText);
  const error = useAiTaskStore((s) => s.error);
  const errorRetryable = useAiTaskStore((s) => s.errorRetryable);
  const step = useAiTaskStore((s) => s.step);
  const canUndo = useAiTaskStore((s) => s.canUndo);
  const attachments = useAiTaskStore((s) => s.attachments);
  const addAttachment = useAiTaskStore((s) => s.addAttachment);
  const removeAttachment = useAiTaskStore((s) => s.removeAttachment);
  const start = useAiTaskStore((s) => s.start);
  const retry = useAiTaskStore((s) => s.retry);
  const stop = useAiTaskStore((s) => s.stop);
  const clearResult = useAiTaskStore((s) => s.clearResult);
  const revertLastRun = useAiTaskStore((s) => s.revertLastRun);
  const minimize = useAiTaskStore((s) => s.minimize);

  const [prompt, setPrompt] = useState('');
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isRunning = status === 'running';
  const statusWord = useRotatingStatusWord(isRunning);
  const providerIssue = getAiProviderIssue(ai);

  const modelChoices = useMemo(() => {
    const fetched = fetchedModelsMap[ai.provider] ?? EMPTY_MODELS;
    const quick = PROVIDER_QUICK_MODELS[ai.provider];
    return [...new Set([...quick, ...fetched])];
  }, [fetchedModelsMap, ai.provider]);

  const currentModel =
    ai.provider === 'gemini'
      ? ai.geminiModel
      : ai.provider === 'anthropic'
        ? ai.anthropicModel
        : ai.provider === 'ollama'
          ? ai.ollamaModel
          : ai.openaiModel;

  const setModel = (model: string) => {
    if (ai.provider === 'gemini') updateAiSettings({ geminiModel: model });
    else if (ai.provider === 'anthropic') updateAiSettings({ anthropicModel: model });
    else if (ai.provider === 'ollama') updateAiSettings({ ollamaModel: model });
    else updateAiSettings({ openaiModel: model });
  };

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (isRunning) {
          minimize();
        }
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, isRunning, minimize]);

  if (!open) return null;

  const submitPrompt = (text = prompt) => {
    const clean = text.trim();
    if (!clean || isRunning) return;
    setPrompt('');
    void start(clean);
  };

  const handleAttach = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files).slice(0, 4)) {
      const att = await readFileAsAttachment(file);
      if (att) addAttachment(att);
    }
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-[75] flex items-start justify-center bg-black/45 px-4 pt-[12vh] ui-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Командная строка ИИ"
      onClick={() => {
        if (isRunning) minimize();
        onClose();
      }}
    >
      <div
        className="animate-modal-in flex max-h-[72vh] w-full max-w-[600px] flex-col overflow-hidden rounded-[28px] bg-[var(--bg-modal)] text-paper-ink ui-surface-shadow"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--m-primary)]" strokeWidth={1.9} />
            <span className="text-[12.5px] font-semibold text-paper-ink">
              {PROVIDER_LABELS[ai.provider]}
            </span>
            <div className="w-[180px]">
              <Select
                ariaLabel="Выбор модели ИИ"
                value={currentModel}
                options={
                  modelChoices.includes(currentModel)
                    ? modelChoices.map((m) => ({ value: m, label: m }))
                    : [
                        ...modelChoices.map((m) => ({ value: m, label: m })),
                        { value: currentModel, label: getAiModelLabel(ai) },
                      ]
                }
                onChange={setModel}
              />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {isRunning && (
              <HintTooltip title="Свернуть" side="bottom">
                <button
                  type="button"
                  aria-label="Свернуть"
                  onClick={() => {
                    minimize();
                    onClose();
                  }}
                  className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
              </HintTooltip>
            )}
            <HintTooltip title="Настройки ИИ" side="bottom">
              <button
                type="button"
                aria-label="Настройки ИИ"
                onClick={() => {
                  onClose();
                  onOpenAiSettings();
                }}
                className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
              >
                <Settings className="h-3.5 w-3.5" strokeWidth={1.85} />
              </button>
            </HintTooltip>
            <HintTooltip title="Закрыть" shortcut="Esc" side="bottom">
              <button
                type="button"
                aria-label="Закрыть"
                onClick={onClose}
                className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.85} />
              </button>
            </HintTooltip>
          </div>
        </header>

        {providerIssue && (
          <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-2xl bg-[var(--m-primary-container)]/45 px-3.5 py-2 text-[11.5px] text-paper-ink">
            <span className="truncate">{providerIssue}</span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAiSettings();
              }}
              className="ui-focus-ring shrink-0 rounded-full bg-ui-control px-3 py-1 text-[11px] font-semibold text-paper-ink hover:bg-paper-hover"
            >
              Настроить
            </button>
          </div>
        )}

        <div className="px-4 pb-4 pt-1">
          <div className="ui-field flex flex-col gap-2 rounded-[22px] p-3">
            <textarea
              ref={inputRef}
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitPrompt();
                }
              }}
              placeholder="Опишите действие над документом…"
              className="w-full resize-none bg-transparent text-[12.5px] text-paper-ink outline-none placeholder:text-paper-muted"
            />
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-1.5 rounded-full bg-[var(--bg-panel)] py-0.5 pl-1 pr-2 text-[10.5px]"
                  >
                    <img
                      src={att.dataUrl}
                      alt={att.name}
                      className="h-4 w-4 rounded-full object-cover"
                    />
                    <span className="max-w-[100px] truncate">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => removeAttachment(att.id)}
                      className="text-paper-muted hover:text-paper-danger"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    void handleAttach(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Прикрепить изображение"
                  className="ui-press flex h-8 w-8 items-center justify-center rounded-full text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  <ImagePlus className="h-4 w-4" strokeWidth={1.85} />
                </button>
              </div>
              {isRunning ? (
                <button
                  type="button"
                  onClick={stop}
                  className="ui-press inline-flex h-8 items-center gap-1.5 rounded-full bg-paper-danger/15 px-3.5 text-[11.5px] font-semibold text-paper-danger hover:bg-paper-danger/25"
                >
                  <Square className="h-3 w-3" strokeWidth={2.2} />
                  <span>Стоп</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!prompt.trim()}
                  onClick={() => submitPrompt()}
                  className="ui-cta inline-flex h-8 items-center gap-1.5 rounded-full px-4 text-[11.5px] font-semibold disabled:opacity-40"
                >
                  <Send className="h-3 w-3" strokeWidth={2.2} />
                  <span>Выполнить</span>
                </button>
              )}
            </div>
          </div>

          {status === 'idle' && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => submitPrompt(chip)}
                  className="ui-press ui-focus-ring rounded-full bg-ui-control px-3 py-1.5 text-[11px] font-medium text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}
        </div>

        {(status !== 'idle' || log.length > 0 || answer || streamText || error) && (
          <div className="panel-scroll min-h-0 flex-1 space-y-2.5 bg-[var(--bg-shell)]/65 px-4 py-3 text-[11.5px]">
            {isRunning && (
              <div className="flex items-center gap-2.5 text-paper-muted">
                <M3LoadingIndicator size={18} strokeWidth={2.8} label={statusWord} />
                <span>
                  {statusWord}…{step ? ` (шаг ${step.current}/${step.max})` : ''}
                </span>
              </div>
            )}

            {log.length > 0 && (
              <div className="space-y-1.5">
                {log.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2 rounded-2xl bg-[var(--bg-panel)] px-3 py-2"
                  >
                    {entry.ok ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--m-primary)]" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-paper-danger" />
                    )}
                    <div className="min-w-0">
                      <span className="font-mono text-[10px] text-paper-muted">
                        {entry.name}
                      </span>
                      <div className="text-paper-ink">{entry.summary}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(streamText || answer) && (
              <div className="whitespace-pre-wrap rounded-2xl bg-[var(--bg-panel)] px-3.5 py-2.5 leading-relaxed text-paper-ink">
                {answer || streamText}
                {isRunning && !answer && <span className="ai-caret" />}
              </div>
            )}

            {error && (
              <div className="rounded-2xl bg-paper-danger/12 px-3.5 py-2.5 text-paper-danger">
                {error}
              </div>
            )}

            {!isRunning && (
              <div className="flex items-center justify-end gap-2 pt-1">
                {canUndo && (
                  <button
                    type="button"
                    onClick={revertLastRun}
                    className="ui-press inline-flex items-center gap-1 rounded-full bg-ui-control px-3 py-1 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover"
                  >
                    <Undo2 className="h-3 w-3" />
                    Откатить
                  </button>
                )}
                {status === 'error' && errorRetryable && (
                  <button
                    type="button"
                    onClick={() => void retry()}
                    className="ui-press inline-flex items-center gap-1 rounded-full bg-ui-control px-3 py-1 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Повторить
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearResult}
                  className="ui-press rounded-full px-3 py-1 text-[10.5px] font-medium text-paper-muted hover:bg-ui-control hover:text-paper-ink"
                >
                  Очистить
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
