import { useDocumentStore } from '../core/store';
import type { ToolId } from '../core/types';

const TOOL_HINTS: Record<ToolId, string> = {
  select: 'Выделение · перетаскивайте клипы и края',
  razor: 'Лезвие · кликните по клипу для разреза',
  trim: 'Обрезка со сдвигом · тяните края клипа',
  hand: 'Рука · перетаскивайте таймлайн или кадр',
  zoom: 'Масштаб · клик — приблизить, Alt+клик — отдалить',
};

export function StatusBar() {
  const activeTool = useDocumentStore((s) => s.activeTool);
  const trackCount = useDocumentStore((s) => s.doc.tracks.length);
  const clipCount = useDocumentStore((s) => s.doc.clips.length);
  const selectedCount = useDocumentStore((s) => s.selectedClipIds.length);
  const seqWidth = useDocumentStore((s) => s.doc.sequence.width);
  const seqHeight = useDocumentStore((s) => s.doc.sequence.height);
  const seqFps = useDocumentStore((s) => s.doc.sequence.fps);

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-3 text-[11px] text-paper-muted">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="truncate text-paper-muted">{TOOL_HINTS[activeTool]}</span>
        {selectedCount > 0 && (
          <>
            <span className="h-3 w-px bg-[var(--border-subtle)]" />
            <span className="font-medium text-paper-ink">Выбрано: {selectedCount}</span>
          </>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2.5 font-mono tabular-nums">
        <span className="hidden sm:inline">
          Дорожек: {trackCount} · Клипов: {clipCount}
        </span>
        <span className="h-3 w-px bg-[var(--border-subtle)]" />
        <span>
          {seqWidth}×{seqHeight} · {seqFps} fps
        </span>
      </div>
    </footer>
  );
}
