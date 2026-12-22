import { useEffect, useRef } from 'react';
import { FileWarning, X } from 'lucide-react';

export function UnsavedChangesModal({
  open,
  documentName,
  actionLabel = 'закрыть документ',
  onSave,
  onDiscard,
  onCancel,
}: {
  open: boolean;
  documentName: string;
  actionLabel?: string;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancelRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="animate-fade-in fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4 ui-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Несохранённые изменения"
      onClick={onCancel}
    >
      <div
        className="animate-modal-in w-full max-w-[420px] rounded-[28px] bg-[var(--bg-modal)] p-6 text-paper-ink ui-surface-shadow"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]">
              <FileWarning className="h-4 w-4" strokeWidth={1.9} />
            </div>
            <div>
              <h2 className="text-[14.5px] font-semibold">Несохранённые изменения</h2>
              <p className="mt-1 text-[12px] leading-relaxed text-paper-muted">
                В проекте «{documentName}» есть изменения. Сохранить перед тем как {actionLabel}?
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Закрыть"
            className="ui-press flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.85} />
          </button>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="ui-press rounded-full bg-ui-control px-4 py-2 text-[12px] font-medium text-paper-ink hover:bg-paper-hover"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={onDiscard}
            className="ui-press rounded-full px-4 py-2 text-[12px] font-medium text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
          >
            Не сохранять
          </button>
          <button
            type="button"
            onClick={onSave}
            className="ui-cta rounded-full px-5 py-2 text-[12px] font-semibold"
          >
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}
