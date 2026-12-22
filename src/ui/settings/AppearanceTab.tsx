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
import { useDocumentStore } from '../../core/store';
import {
  THEME_PRESETS,
  UI_SCALE_DEFAULT,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
} from '../../core/themes';
import {
  COOKIE_BROWSER_LABELS,
  detectCookieBrowsers,
} from '../../engine/ytdlpBridge';
import { isTauri, pickCookiesFile } from '../../platform/io';
import { SegmentedButton, Select, Slider } from '../controls';
import { SettingsRow, SettingsSection, SettingsToggleRow } from './SettingsPrimitives';

export function AppearanceTab({
  showBottomPanel,
  onToggleBottomPanel,
  onReturnToWorkspace,
}: {
  showBottomPanel?: boolean;
  onToggleBottomPanel?: () => void;
  onReturnToWorkspace?: () => void;
} = {}) {
  const themeId = useSettingsStore((s) => s.settings.themeId);
  const uiScale = useSettingsStore((s) => s.settings.uiScale);
  const panelArrangement = useSettingsStore((s) => s.settings.panelArrangement);
  const animationsEnabled = useSettingsStore((s) => s.settings.animationsEnabled);
  const autosaveEnabled = useSettingsStore((s) => s.settings.autosaveEnabled);
  const ytdlpCookiesBrowser = useSettingsStore((s) => s.settings.ytdlpCookiesBrowser);
  const ytdlpCookiesPath = useSettingsStore((s) => s.settings.ytdlpCookiesPath);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const resetSettings = useSettingsStore((s) => s.resetSettings);

  const snapEnabled = useDocumentStore((s) => s.snapEnabled);
  const setSnapEnabled = useDocumentStore((s) => s.setSnapEnabled);

  const [draft, setDraft] = useState<SavedDocumentDraft | null>(null);
  const [detectedBrowsers, setDetectedBrowsers] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    void loadDocumentDraft().then((found) => {
      if (active) setDraft(found);
    });
    if (isTauri()) {
      void detectCookieBrowsers()
        .then((list) => {
          if (active) setDetectedBrowsers(list);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, []);

  const autoBrowserLabel = detectedBrowsers[0]
    ? COOKIE_BROWSER_LABELS[detectedBrowsers[0]] ?? detectedBrowsers[0]
    : null;

  const cookieSourceValue =
    ytdlpCookiesBrowser === 'auto'
      ? 'auto'
      : ytdlpCookiesBrowser
        ? ytdlpCookiesBrowser
        : ytdlpCookiesPath
          ? 'file'
          : 'off';

  const cookieOptions = [
    {
      value: 'auto',
      label: autoBrowserLabel ? `Авто: ${autoBrowserLabel}` : 'Авто (не найден)',
    },
    ...detectedBrowsers.map((b) => ({
      value: b,
      label: COOKIE_BROWSER_LABELS[b] ?? b,
    })),
    {
      value: 'file',
      label: ytdlpCookiesPath
        ? ytdlpCookiesPath.split(/[\\/]/).pop() || 'cookies.txt'
        : 'Файл cookies.txt…',
    },
    { value: 'off', label: 'Выключено' },
  ];

  const handleCookieSourceChange = async (val: string) => {
    if (val === 'auto') {
      updateSettings({ ytdlpCookiesBrowser: 'auto' });
    } else if (val === 'off') {
      updateSettings({ ytdlpCookiesBrowser: null, ytdlpCookiesPath: null });
    } else if (val === 'file') {
      if (ytdlpCookiesPath) {
        updateSettings({ ytdlpCookiesBrowser: null });
      } else {
        const picked = await pickCookiesFile();
        if (picked) {
          updateSettings({ ytdlpCookiesBrowser: null, ytdlpCookiesPath: picked });
        }
      }
    } else {
      updateSettings({ ytdlpCookiesBrowser: val });
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Левая колонка: Оформление */}
      <div className="flex flex-col gap-5 rounded-[26px] bg-[var(--bg-panel)] p-5">
        <SettingsSection title="Тема оформления">
          <div className="grid grid-cols-2 gap-2.5">
            {THEME_PRESETS.map((preset) => {
              const active = themeId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updateSettings({ themeId: preset.id })}
                  className={`ui-focus-ring ui-press flex items-center justify-between gap-2 rounded-[20px] px-4 py-3.5 text-left transition-colors ${
                    active
                      ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                      : 'bg-[var(--bg-shell)] text-paper-ink hover:bg-ui-control'
                  }`}
                >
                  <span className="text-[12.5px] font-semibold">{preset.label}</span>
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: preset.tokens.bg }}
                    />
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: preset.tokens.panel }}
                    />
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: preset.defaultAccent }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </SettingsSection>

        <SettingsSection title="Экран и удобство">
          <SettingsRow
            label="Масштаб интерфейса"
            hint={`${uiScale}%`}
          >
            <div className="flex items-center gap-2">
              <div className="w-36">
                <Slider
                  value={uiScale}
                  min={UI_SCALE_MIN}
                  max={UI_SCALE_MAX}
                  step={UI_SCALE_STEP}
                  onChange={(val) => updateSettings({ uiScale: val })}
                  ariaLabel="Масштаб интерфейса"
                />
              </div>
              {uiScale !== UI_SCALE_DEFAULT && (
                <button
                  type="button"
                  onClick={() => updateSettings({ uiScale: UI_SCALE_DEFAULT })}
                  aria-label="Сбросить масштаб"
                  className="ui-press flex h-8 w-8 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
              )}
            </div>
          </SettingsRow>

          <SettingsRow label="Боковые панели">
            <div className="ui-seg-track flex w-48 gap-0.5 rounded-full bg-[var(--bg-panel)] p-1">
              <SegmentedButton
                active={panelArrangement === 'default'}
                onClick={() => updateSettings({ panelArrangement: 'default' })}
              >
                Классика
              </SegmentedButton>
              <SegmentedButton
                active={panelArrangement === 'swapped'}
                onClick={() => updateSettings({ panelArrangement: 'swapped' })}
              >
                Зеркало
              </SegmentedButton>
            </div>
          </SettingsRow>

          <SettingsToggleRow
            label="Анимации"
            hint="Плавные переходы меню и вкладок"
            checked={animationsEnabled}
            onChange={(checked) => updateSettings({ animationsEnabled: checked })}
          />
        </SettingsSection>
      </div>

      {/* Правая колонка: Монтаж, YouTube cookies и проекты */}
      <div className="flex flex-col gap-5 rounded-[26px] bg-[var(--bg-panel)] p-5">
        <SettingsSection title="Монтаж">
          <SettingsToggleRow
            label="Магнитная привязка"
            hint="Притягивать клипы к курсору, маркерам и соседям"
            checked={snapEnabled}
            onChange={(checked) => setSnapEnabled(checked)}
          />
          {APP_CONFIG.features.bottomPanel && onToggleBottomPanel && (
            <SettingsToggleRow
              label="Таймлайн"
              hint="Нижняя панель дорожек (Ctrl+`)"
              checked={Boolean(showBottomPanel)}
              onChange={() => onToggleBottomPanel()}
            />
          )}
          <SettingsToggleRow
            label="Автосохранение черновика"
            checked={autosaveEnabled}
            onChange={(checked) => updateSettings({ autosaveEnabled: checked })}
          />
          {draft && (
            <div className="flex items-center justify-between gap-2 rounded-[18px] bg-[var(--m-primary-container)]/35 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-[12px] font-semibold text-paper-ink">
                  Черновик: {draft.doc.name}
                </div>
                <div className="text-[10.5px] text-paper-muted">
                  {draft.doc.clips.length} клип. · {new Date(draft.savedAt).toLocaleString()}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    loadDocument(draft.doc, draft.filePath);
                    onReturnToWorkspace?.();
                  }}
                  className="ui-cta rounded-full px-3.5 py-1.5 text-[11px] font-semibold"
                >
                  Открыть
                </button>
                <button
                  type="button"
                  aria-label="Удалить черновик"
                  onClick={() => {
                    void clearDocumentDraft().then(() => setDraft(null));
                  }}
                  className="ui-press flex h-8 w-8 items-center justify-center rounded-full bg-ui-control text-paper-muted hover:bg-paper-danger/20 hover:text-paper-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                </button>
              </div>
            </div>
          )}
        </SettingsSection>

        {isTauri() && (
          <SettingsSection title="YouTube (yt-dlp)">
            <SettingsRow
              label="Cookies для поиска и загрузки"
              hint="Сначала берутся автоматически из браузера"
            >
              <div className="flex items-center gap-1.5">
                <Select
                  ariaLabel="Источник cookies"
                  value={cookieSourceValue}
                  options={cookieOptions}
                  onChange={(val) => void handleCookieSourceChange(val)}
                  className="w-[176px]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await pickCookiesFile();
                    if (picked) {
                      updateSettings({ ytdlpCookiesBrowser: null, ytdlpCookiesPath: picked });
                    }
                  }}
                  className="ui-press ui-focus-ring flex h-8 items-center gap-1 rounded-full bg-ui-control px-3 text-[11px] font-medium text-paper-ink hover:bg-paper-hover"
                >
                  <Cookie className="h-3.5 w-3.5 text-[var(--m-primary)]" strokeWidth={1.9} />
                  <span>.txt</span>
                </button>
              </div>
            </SettingsRow>
          </SettingsSection>
        )}

        <div className="mt-auto pt-1">
          <div className="flex items-center justify-between gap-3 rounded-[18px] bg-[var(--bg-shell)] px-4 py-3">
            <span className="text-[12px] text-paper-muted">Вернуть настройки по умолчанию</span>
            <button
              type="button"
              onClick={resetSettings}
              className="ui-press flex items-center gap-1.5 rounded-full bg-paper-danger/15 px-3.5 py-1.5 text-[11.5px] font-semibold text-paper-danger hover:bg-paper-danger/25"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.9} />
              Сбросить
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
