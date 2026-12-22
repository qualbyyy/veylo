import { RotateCcw, Sparkles, Square, X } from 'lucide-react';
import { useAiTaskStore } from '../ai/taskStore';
import { M3LoadingIndicator } from './controls/M3LoadingIndicator';
import { useRotatingStatusWord } from './useRotatingStatusWord';

export function AiTaskIndicator({ onOpen }: { onOpen: () => void }) {
  const minimized = useAiTaskStore((s) => s.minimized);
  const status = useAiTaskStore((s) => s.status);
  const log = useAiTaskStore((s) => s.log);
  const answer = useAiTaskStore((s) => s.answer);
  const streamText = useAiTaskStore((s) => s.streamText);
  const error = useAiTaskStore((s) => s.error);
  const errorRetryable = useAiTaskStore((s) => s.errorRetryable);
  const step = useAiTaskStore((s) => s.step);
  const stop = useAiTaskStore((s) => s.stop);
  const retry = useAiTaskStore((s) => s.retry);
  const restore = useAiTaskStore((s) => s.restore);
  const reset = useAiTaskStore((s) => s.reset);

  const isRunning = status === 'running';
  const statusWord = useRotatingStatusWord(isRunning);
  const isVisible = minimized && status !== 'idle';
  if (!isVisible) return null;

  const lastEntry = log[log.length - 1];

  const headline = isRunning
    ? `${statusWord}…`
    : status === 'done'
      ? 'ИИ закончил'
      : 'Ошибка ИИ';

  const streamTail = streamText
    .trim()
    .split('\n')
    .filter((line) => line.trim())
    .pop();

  const detail = isRunning
    ? lastEntry
      ? lastEntry.summary
      : streamTail ?? 'Модель работает'
    : status === 'done'
      ? answer || `Выполнено действий: ${log.length}`
      : error ?? 'Нажмите, чтобы открыть командную строку';

  const progressPct = step
    ? Math.max(10, Math.min(100, Math.round((step.current / Math.max(1, step.max)) * 100)))
    : 20;

  return (
    <div className="animate-rise fixed bottom-3 right-3 z-[70] flex w-[320px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-[24px] bg-[var(--bg-modal)] text-paper-ink ui-surface-shadow">
      <div className="flex items-start gap-2.5 px-3.5 py-3">
      <button
        type="button"
        onClick={() => {
          restore();
          onOpen();
        }}
        aria-label="Открыть командную строку ИИ"
        className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
      >
        {isRunning ? (
          <M3LoadingIndicator size={18} strokeWidth={2.6} label={statusWord} className="mt-0.5" />
        ) : (
          <Sparkles
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              status === 'error' ? 'text-paper-danger' : 'text-[var(--m-primary)]'
            }`}
            strokeWidth={1.9}
          />
        )}
        <span className="min-w-0">
          <span key={headline} className="animate-fade-in block text-[12px] font-semibold">
            {headline}
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-paper-muted">
            {detail}
          </span>
        </span>
      </button>

      {isRunning ? (
        <button
          type="button"
          onClick={stop}
          aria-label="Остановить ИИ"
          className="ui-press flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-paper-danger/15 text-paper-danger hover:bg-paper-danger/25"
        >
          <Square className="h-3 w-3" strokeWidth={2.2} />
        </button>
      ) : (
        <div className="flex shrink-0 items-center gap-1">
          {status === 'error' && errorRetryable && (
            <button
              type="button"
              onClick={() => void retry()}
              aria-label="Повторить команду ИИ"
              className="ui-press flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ui-control text-[var(--m-primary)] hover:bg-paper-hover"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.9} />
            </button>
          )}
          <button
            type="button"
            onClick={reset}
            aria-label="Скрыть уведомление"
            className="ui-press flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.9} />
          </button>
        </div>
      )}
      </div>

      {isRunning && (
        <div className="h-1 w-full bg-[var(--m-primary-container)]/50">
          <div
            style={{ width: `${progressPct}%` }}
            className="animate-ai-shimmer h-full rounded-full bg-[var(--m-primary)] transition-[width] duration-300 ease-out"
          />
        </div>
      )}
    </div>
  );
}
