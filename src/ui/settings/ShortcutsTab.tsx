import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useSettingsStore } from '../../core/settings';
import {
  eventToShortcutCombo,
  findShortcutConflict,
  formatShortcutCombo,
  getEffectiveShortcut,
  SHORTCUT_CATEGORY_LABELS,
  SHORTCUT_DEFINITIONS,
  type ShortcutActionId,
  type ShortcutCategory,
} from '../../core/shortcuts';

const CATEGORY_ORDER: ShortcutCategory[] = ['file', 'edit', 'playback', 'view', 'tools'];

export function ShortcutsTab({
  onRecordingChange,
}: {
  onRecordingChange?: (recording: boolean) => void;
} = {}) {
  const customShortcuts = useSettingsStore((s) => s.settings.customShortcuts);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [conflictText, setConflictText] = useState<string | null>(null);

  useEffect(() => {
    onRecordingChange?.(recordingId !== null);
    return () => onRecordingChange?.(false);
  }, [recordingId, onRecordingChange]);

  useEffect(() => {
    if (!recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        setConflictText(null);
        return;
      }
      const combo = eventToShortcutCombo(e);
      if (!combo) return;

      const currentOverrides = useSettingsStore.getState().settings.customShortcuts;
      const conflict = findShortcutConflict(recordingId, combo, currentOverrides);
      if (conflict) {
        setConflictText(`Конфликт с «${conflict.label}» (${formatShortcutCombo(combo)})`);
        return;
      }

      const next = { ...currentOverrides, [recordingId]: combo };
      updateSettings({ customShortcuts: next });
      setConflictText(null);
      setRecordingId(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingId, updateSettings]);

  const resetOne = (id: ShortcutActionId) => {
    const next = { ...customShortcuts };
    delete next[id];
    updateSettings({ customShortcuts: next });
    setConflictText(null);
  };

  const resetAll = () => {
    updateSettings({ customShortcuts: {} });
    setConflictText(null);
    setRecordingId(null);
  };

  const hasCustom = Object.keys(customShortcuts).length > 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-paper-muted">
          Нажмите на сочетание, чтобы переназначить. Esc — отмена записи.
        </p>
        {hasCustom && (
          <button
            type="button"
            onClick={resetAll}
            className="ui-press flex items-center gap-1.5 rounded-full bg-ui-control px-3 py-1.5 text-[11px] font-medium text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.85} />
            Сбросить все
          </button>
        )}
      </div>

      {conflictText && (
        <div className="rounded-[18px] bg-paper-danger/12 px-4 py-2.5 text-[11.5px] text-paper-danger">
          {conflictText}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {CATEGORY_ORDER.map((category) => {
          const defs = SHORTCUT_DEFINITIONS.filter((d) => d.category === category);
          if (defs.length === 0) return null;
          return (
            <div key={category} className="space-y-2 rounded-[26px] bg-[var(--bg-panel)] p-5">
              <h3 className="px-1 text-[11.5px] font-semibold uppercase tracking-wider text-paper-muted">
                {SHORTCUT_CATEGORY_LABELS[category]}
              </h3>
              <div className="space-y-1">
                {defs.map((def, i) => {
                  const effective = getEffectiveShortcut(def.id, customShortcuts);
                  const isCustom = Boolean(customShortcuts[def.id]);
                  const isRecording = recordingId === def.id;
                  const isFirst = i === 0;
                  const isLast = i === defs.length - 1;
                  const radiusCls = isFirst && isLast
                    ? 'rounded-[18px]'
                    : isFirst
                      ? 'rounded-t-[18px] rounded-b-[8px]'
                      : isLast
                        ? 'rounded-t-[8px] rounded-b-[18px]'
                        : 'rounded-[8px]';
                  return (
                    <div
                      key={def.id}
                      className={`flex items-center justify-between gap-3 bg-[var(--bg-shell)] px-4 py-2.5 ${radiusCls}`}
                    >
                      <span className="truncate text-[12px] font-medium text-paper-ink">{def.label}</span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setConflictText(null);
                            setRecordingId(isRecording ? null : def.id);
                          }}
                          className={`ui-press min-w-[104px] rounded-full px-3 py-1 text-center text-[10.5px] font-semibold transition-colors ${
                            isRecording
                              ? 'bg-[var(--m-primary)] text-[var(--m-on-primary)]'
                              : isCustom
                                ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                                : 'bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                          }`}
                        >
                          {isRecording ? 'Нажмите…' : formatShortcutCombo(effective)}
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            aria-label="Вернуть по умолчанию"
                            onClick={() => resetOne(def.id)}
                            className="ui-press flex h-6 w-6 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                          >
                            <RotateCcw className="h-3 w-3" strokeWidth={1.85} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
