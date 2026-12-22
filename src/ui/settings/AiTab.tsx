import { Eye, EyeOff, PlugZap, Sparkles } from 'lucide-react';
import { useState } from 'react';
import {
  OPENAI_COMPATIBLE_PRESETS,
  PROVIDER_QUICK_MODELS,
} from '../../ai/models';
import { useAiModelsStore } from '../../ai/modelsStore';
import { PROVIDER_LABELS } from '../../ai/providers';
import type { AIProviderType } from '../../ai/types';
import { APP_CONFIG } from '../../core/appConfig';
import { useSettingsStore } from '../../core/settings';
import { SegmentedButton } from '../controls';
import { AIModelField } from './AIModelField';
import { SettingsSection, SettingsToggleRow } from './SettingsPrimitives';

const PROVIDERS: AIProviderType[] = ['gemini', 'anthropic', 'openai', 'ollama'];
const EMPTY_MODELS: string[] = [];

export function AiTab() {
  const ai = useSettingsStore((s) => s.settings.ai);
  const hideAi = useSettingsStore((s) => s.settings.hideAi);
  const mcpEnabled = useSettingsStore((s) => s.settings.mcpEnabled);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const updateAiSettings = useSettingsStore((s) => s.updateAiSettings);
  const fetchedModelsMap = useAiModelsStore((s) => s.fetchedModelsMap);
  const fetchingProvider = useAiModelsStore((s) => s.fetchingProvider);
  const fetchError = useAiModelsStore((s) => s.fetchError);
  const fetchModels = useAiModelsStore((s) => s.fetchModels);
  const clearFetchError = useAiModelsStore((s) => s.clearFetchError);

  const [showKey, setShowKey] = useState(false);

  const provider = ai.provider;
  const fetchedModels = fetchedModelsMap[provider] ?? EMPTY_MODELS;
  const isFetching = fetchingProvider === provider;

  const currentModel =
    provider === 'gemini'
      ? ai.geminiModel
      : provider === 'anthropic'
        ? ai.anthropicModel
        : provider === 'ollama'
          ? ai.ollamaModel
          : ai.openaiModel;

  const setCurrentModel = (model: string) => {
    if (provider === 'gemini') updateAiSettings({ geminiModel: model });
    else if (provider === 'anthropic') updateAiSettings({ anthropicModel: model });
    else if (provider === 'ollama') updateAiSettings({ ollamaModel: model });
    else updateAiSettings({ openaiModel: model });
  };

  const handleFetch = () => {
    void fetchModels(ai).catch(() => {});
  };

  return (
    <div className="space-y-4">
      {/* Независимые переключатели: скрытие встроенного ИИ НЕ трогает MCP-мост */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {APP_CONFIG.features.ai && (
          <div className="rounded-[26px] bg-[var(--bg-panel)] p-5">
            <div className="mb-3 flex items-center gap-2.5 px-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]">
                <Sparkles className="h-4 w-4" strokeWidth={1.9} />
              </div>
              <div>
                <div className="text-[13px] font-semibold text-paper-ink">Встроенный ИИ</div>
                <div className="text-[11px] text-paper-muted">Кнопка «ИИ» в шапке и окно Ctrl+K</div>
              </div>
            </div>
            <SettingsToggleRow
              label="Показывать ИИ-помощник"
              hint="При выключении MCP-мост остаётся отдельным"
              checked={!hideAi}
              onChange={(show) => updateSettings({ hideAi: !show })}
            />
          </div>
        )}

        {APP_CONFIG.features.mcpBridge && (
          <div className="rounded-[26px] bg-[var(--bg-panel)] p-5">
            <div className="mb-3 flex items-center gap-2.5 px-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]">
                <PlugZap className="h-4 w-4" strokeWidth={1.9} />
              </div>
              <div>
                <div className="text-[13px] font-semibold text-paper-ink">MCP-мост</div>
                <div className="text-[11px] text-paper-muted">Подключение внешних ИИ-агентов</div>
              </div>
            </div>
            <SettingsToggleRow
              label="Включить MCP-мост"
              hint="Работает независимо от встроенного ИИ"
              checked={mcpEnabled}
              onChange={(enabled) => updateSettings({ mcpEnabled: enabled })}
            />
          </div>
        )}
      </div>

      {/* Параметры провайдера на всю ширину в 2 колонки */}
      {APP_CONFIG.features.ai && !hideAi && (
        <div className="rounded-[26px] bg-[var(--bg-panel)] p-5">
          <SettingsSection
            title="Провайдер и модель"
            description="Ключи хранятся только локально на компьютере."
          >
            <div className="ui-seg-track flex gap-1 rounded-full bg-[var(--bg-shell)] p-1 lg:max-w-[540px]">
              {PROVIDERS.map((p) => (
                <SegmentedButton
                  key={p}
                  active={provider === p}
                  onClick={() => {
                    clearFetchError();
                    updateAiSettings({ provider: p });
                  }}
                >
                  {PROVIDER_LABELS[p]}
                </SegmentedButton>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 pt-2 lg:grid-cols-2">
              <div className="space-y-3">
                {provider === 'openai' && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {OPENAI_COMPATIBLE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            updateAiSettings({
                              openaiBaseUrl: preset.baseUrl,
                              openaiModel: preset.defaultModel,
                            })
                          }
                          className="ui-press rounded-full bg-ui-control px-3 py-1 text-[11px] font-medium text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <label className="block space-y-1.5">
                      <span className="px-1 text-[11.5px] text-paper-muted">Base URL</span>
                      <input
                        type="text"
                        value={ai.openaiBaseUrl}
                        onChange={(e) => updateAiSettings({ openaiBaseUrl: e.target.value })}
                        placeholder="https://api.openai.com/v1"
                        className="ui-field h-9 w-full rounded-full px-3.5 text-[12px] text-paper-ink outline-none"
                      />
                    </label>
                  </div>
                )}

                {provider === 'ollama' && (
                  <label className="block space-y-1.5">
                    <span className="px-1 text-[11.5px] text-paper-muted">Ollama URL</span>
                    <input
                      type="text"
                      value={ai.ollamaBaseUrl}
                      onChange={(e) => updateAiSettings({ ollamaBaseUrl: e.target.value })}
                      placeholder="http://localhost:11434"
                      className="ui-field h-9 w-full rounded-full px-3.5 text-[12px] text-paper-ink outline-none"
                    />
                  </label>
                )}

                {provider !== 'ollama' && (
                  <label className="block space-y-1.5">
                    <span className="px-1 text-[11.5px] text-paper-muted">API-ключ</span>
                    <div className="ui-field flex h-9 items-center rounded-full px-3.5">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={
                          provider === 'gemini'
                            ? ai.geminiApiKey
                            : provider === 'anthropic'
                              ? ai.anthropicApiKey
                              : ai.openaiApiKey
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (provider === 'gemini') updateAiSettings({ geminiApiKey: val });
                          else if (provider === 'anthropic') updateAiSettings({ anthropicApiKey: val });
                          else updateAiSettings({ openaiApiKey: val });
                        }}
                        placeholder="Введите API-ключ…"
                        className="min-w-0 flex-1 bg-transparent text-[12px] text-paper-ink outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        aria-label={showKey ? 'Скрыть ключ' : 'Показать ключ'}
                        className="ml-2 text-paper-muted hover:text-paper-ink"
                      >
                        {showKey ? (
                          <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                        ) : (
                          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                    </div>
                  </label>
                )}
              </div>

              <div className="space-y-1.5">
                <AIModelField
                  value={currentModel}
                  placeholder="Выберите или введите модель…"
                  quickModels={PROVIDER_QUICK_MODELS[provider]}
                  fetchedModels={fetchedModels}
                  isFetching={isFetching}
                  fetchError={fetchError}
                  onChange={setCurrentModel}
                  onFetch={handleFetch}
                />
              </div>
            </div>
          </SettingsSection>
        </div>
      )}
    </div>
  );
}
