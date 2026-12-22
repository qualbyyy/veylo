import { useEffect, useRef, useState } from 'react';
import {
  Info,
  Keyboard,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { APP_CONFIG } from '../../core/appConfig';
import { IS_WEB_DEMO } from '../../platform/io';
import { AboutTab } from './AboutTab';
import { AiTab } from './AiTab';
import { AppearanceTab } from './AppearanceTab';
import { ShortcutsTab } from './ShortcutsTab';

export type SettingsTabId =
  | 'appearance'
  | 'workspace'
  | 'shortcuts'
  | 'ai'
  | 'tech'
  | 'about';

type VisibleTabId = 'appearance' | 'ai' | 'shortcuts' | 'about';

interface TabDef {
  id: VisibleTabId;
  label: string;
  Icon: typeof SlidersHorizontal;
}

const SETTINGS_TABS: TabDef[] = [
  { id: 'appearance', label: 'Основные', Icon: SlidersHorizontal },
  { id: 'ai', label: 'ИИ и MCP', Icon: Sparkles },
  { id: 'shortcuts', label: 'Клавиши', Icon: Keyboard },
  { id: 'about', label: 'О программе', Icon: Info },
];

function normalizeVisibleTab(tab: SettingsTabId | null | undefined, showAiMcpTab: boolean): VisibleTabId {
  if (tab === 'shortcuts') return 'shortcuts';
  if (tab === 'about') return 'about';
  if (tab === 'ai' && showAiMcpTab) return 'ai';
  return 'appearance';
}

export interface SettingsWorkspaceViewProps {
  initialTab?: SettingsTabId | null;
  activeTab?: SettingsTabId;
  onTabChange?: (tab: SettingsTabId) => void;
  showBottomPanel?: boolean;
  onToggleBottomPanel?: () => void;
  onReturnToWorkspace?: () => void;
  onRecordingChange?: (recording: boolean) => void;
}

export function SettingsWorkspaceView({
  initialTab = null,
  activeTab: controlledTab,
  onTabChange,
  showBottomPanel,
  onToggleBottomPanel,
  onReturnToWorkspace,
  onRecordingChange,
}: SettingsWorkspaceViewProps) {
  // Вкладка «ИИ и MCP» доступна всегда (даже если встроенный ИИ скрыт), чтобы управлять MCP-мостом отдельно
  const showAiMcpTab = !IS_WEB_DEMO && (APP_CONFIG.features.ai || APP_CONFIG.features.mcpBridge);

  const visibleTabs = showAiMcpTab
    ? SETTINGS_TABS
    : SETTINGS_TABS.filter((tab) => tab.id !== 'ai');

  const [localTab, setLocalTab] = useState<VisibleTabId>(() =>
    normalizeVisibleTab(initialTab, showAiMcpTab)
  );

  const currentTab = normalizeVisibleTab(controlledTab ?? localTab, showAiMcpTab);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (controlledTab !== undefined) return;
    setLocalTab(normalizeVisibleTab(initialTab, showAiMcpTab));
  }, [controlledTab, initialTab, showAiMcpTab]);

  const selectTab = (next: VisibleTabId) => {
    setLocalTab(next);
    onTabChange?.(next);
    onRecordingChange?.(false);
  };

  return (
    <section
      data-testid="home-settings-view"
      className="flex w-full flex-col gap-4"
    >
      {/* Компактный пилл-переключатель разделов на широком экране */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Разделы настроек"
          className="no-scrollbar inline-flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-full bg-[var(--bg-panel)] p-1.5"
        >
          {visibleTabs.map(({ id, label, Icon }, idx) => {
            const active = currentTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`settings-tab-${id}`}
                role="tab"
                aria-selected={active}
                aria-controls={`settings-panel-${id}`}
                tabIndex={active ? 0 : -1}
                type="button"
                onClick={() => selectTab(id)}
                onKeyDown={(e) => {
                  let targetIdx: number | null = null;
                  if (e.key === 'ArrowRight') {
                    targetIdx = (idx + 1) % visibleTabs.length;
                  } else if (e.key === 'ArrowLeft') {
                    targetIdx = (idx - 1 + visibleTabs.length) % visibleTabs.length;
                  } else if (e.key === 'Home') {
                    targetIdx = 0;
                  } else if (e.key === 'End') {
                    targetIdx = visibleTabs.length - 1;
                  }
                  if (targetIdx !== null) {
                    e.preventDefault();
                    const nextTab = visibleTabs[targetIdx];
                    if (nextTab) {
                      selectTab(nextTab.id);
                      tabRefs.current[targetIdx]?.focus();
                    }
                  }
                }}
                className={`ui-press ui-focus-ring flex h-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-[12.5px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--m-primary-container)] font-semibold text-[var(--m-on-primary-container)]'
                    : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <span className="hidden text-[11.5px] text-paper-muted md:inline">
          Сохраняется автоматически · Ctrl+,
        </span>
      </div>

      {/* Широкая модульная сетка без лишней рамки */}
      <div
        key={currentTab}
        role="tabpanel"
        id={`settings-panel-${currentTab}`}
        aria-labelledby={`settings-tab-${currentTab}`}
        className="animate-fade-in w-full"
      >
        {currentTab === 'appearance' && (
          <AppearanceTab
            showBottomPanel={showBottomPanel}
            onToggleBottomPanel={onToggleBottomPanel}
            onReturnToWorkspace={onReturnToWorkspace}
          />
        )}
        {showAiMcpTab && currentTab === 'ai' && <AiTab />}
        {currentTab === 'shortcuts' && (
          <ShortcutsTab onRecordingChange={onRecordingChange} />
        )}
        {currentTab === 'about' && <AboutTab />}
      </div>
    </section>
  );
}
