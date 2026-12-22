import { useEffect, useState } from 'react';
import { Cookie, RotateCcw, Trash2 } from 'lucide-react';
import { APP_CONFIG } from '../../core/appConfig';
import { loadDocument } from '../../core/commands';
import {
  clearDocumentDraft,
  loadDocumentDraft,
  useSettingsStore,
  type SavedDocumentDraft,
} from '../../core/settings';
import { setUndoLimit } from '../../core/store';
import { isTauri, pickCookiesFile } from '../../platform/io';
import {
  SettingsNumberRow,
  SettingsRow,
  SettingsSection,
  SettingsToggleRow,
} from './SettingsPrimitives';

export function TechTab({ onCloseModal }: { onCloseModal?: () => void }) {
  const undoLimit = useSettingsStore((s) => s.settings.undoLimit);
  const wheelZoomSpeed = useSettingsStore((s) => s.settings.wheelZoomSpeed);
  const autosaveEnabled = useSettingsStore((s) => s.settings.autosaveEnabled);
  const autosaveIntervalSec = useSettingsStore((s) => s.settings.autosaveIntervalSec);
  const hideAi = useSettingsStore((s) => s.settings.hideAi);
  const ytdlpCookiesPath = useSettingsStore((s) => s.settings.ytdlpCookiesPath);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const resetSettings = useSettingsStore((s) => s.resetSettings);

  const [draft, setDraft] = useState<SavedDocumentDraft | null>(null);

  useEffect(() => {
    let active = true;
    void loadDocumentDraft().then((found) => {
      if (active) setDraft(found);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleRestoreDraft = () => {
    if (!draft) return;
    loadDocument(draft.doc, draft.filePath);
    onCloseModal?.();
  };

  const handleClearDraft = () => {
    void clearDocumentDraft().then(() => setDraft(null));
  };

  return (
    <div className="space-y-5">
      <SettingsSection title="История и навигация">
        <SettingsNumberRow
          label="Лимит шагов Undo"
          hint="Количество снимков документа в памяти"
          value={undoLimit}
          min={10}
          max={500}
          step={10}
          onChange={(val) => {
            updateSettings({ undoLimit: val });
            setUndoLimit(val);
          }}
        />
        <SettingsNumberRow
          label="Скорость зума колёсиком"
          value={wheelZoomSpeed}
          min={0.4}
          max={2.5}
          step={0.1}
          decimals={1}
          unit="×"
          onChange={(val) => updateSettings({ wheelZoomSpeed: val })}
        />
        {APP_CONFIG.features.ai && (
          <SettingsToggleRow
            label="Скрыть функции ИИ"
            hint="Отключает кнопку ИИ, командную строку и живой MCP-мост"
            checked={hideAi}
            onChange={(checked) => updateSettings({ hideAi: checked })}
          />
        )}
      </SettingsSection>

      <SettingsSection title="Автосохранение черновика">
        <SettingsToggleRow
          label="Включить автосохранение"
          hint="Сохраняет черновик в AppConfig/localStorage"
          checked={autosaveEnabled}
          onChange={(checked) => updateSettings({ autosaveEnabled: checked })}
        />
        <SettingsNumberRow
          label="Интервал автосохранения"
          value={autosaveIntervalSec}
          min={10}
          max={300}
          step={5}
          unit="с"
          onChange={(val) => updateSettings({ autosaveIntervalSec: val })}
        />
        {draft && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-[18px] bg-[var(--bg-shell)] px-4 py-3">
            <div className="min-w-0">
              <div className="truncate text-[12px] font-medium text-paper-ink">
                Черновик: {draft.doc.name} ({draft.doc.clips.length} клип.)
              </div>
              <div className="text-[10.5px] text-paper-muted">
                {new Date(draft.savedAt).toLocaleString()}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={handleRestoreDraft}
                className="ui-cta rounded-full px-3.5 py-1.5 text-[11px] font-semibold"
              >
                Восстановить
              </button>
              <button
                type="button"
                onClick={handleClearDraft}
                aria-label="Удалить черновик"
                className="ui-press flex h-8 w-8 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-danger/20 hover:text-paper-danger"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.85} />
              </button>
            </div>
          </div>
        )}
      </SettingsSection>

      {isTauri() && (
        <SettingsSection title="Поиск и загрузка с YouTube">
          <SettingsRow
            label="Cookies для YouTube (yt-dlp)"
            hint={
              ytdlpCookiesPath
                ? ytdlpCookiesPath.split(/[\\/]/).pop() || ytdlpCookiesPath
                : 'Netscape cookies.txt — помогает обходить ограничения входа'
            }
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  const picked = await pickCookiesFile();
                  if (picked) updateSettings({ ytdlpCookiesPath: picked });
                }}
                className="ui-press ui-focus-ring flex h-8 items-center gap-1.5 rounded-full bg-ui-control px-3.5 text-[11.5px] font-medium text-paper-ink hover:bg-paper-hover"
              >
                <Cookie className="h-3.5 w-3.5 text-[var(--m-primary)]" strokeWidth={1.9} />
                <span>{ytdlpCookiesPath ? 'Заменить' : 'Выбрать файл'}</span>
              </button>
              {ytdlpCookiesPath && (
                <button
                  type="button"
                  aria-label="Убрать cookies"
                  onClick={() => updateSettings({ ytdlpCookiesPath: null })}
                  className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-danger/20 hover:text-paper-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
              )}
            </div>
          </SettingsRow>
        </SettingsSection>
      )}

      <SettingsSection title="Сброс">
        <SettingsRow
          label="Сбросить все настройки"
          hint="Вернуть тему, раскладку, сетку и хоткеи к значениям по умолчанию"
        >
          <button
            type="button"
            onClick={resetSettings}
            className="ui-press flex items-center gap-1.5 rounded-full bg-paper-danger/15 px-3.5 py-1.5 text-[11.5px] font-semibold text-paper-danger hover:bg-paper-danger/25"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.9} />
            Сбросить
          </button>
        </SettingsRow>
      </SettingsSection>
    </div>
  );
}
