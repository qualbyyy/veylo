import { APP_CONFIG } from '../../core/appConfig';
import { useDocumentStore } from '../../core/store';
import { useSettingsStore } from '../../core/settings';
import {
  SettingsNumberRow,
  SettingsSection,
  SettingsToggleRow,
} from './SettingsPrimitives';

export function WorkspaceTab({
  showBottomPanel,
  onToggleBottomPanel,
}: {
  showBottomPanel?: boolean;
  onToggleBottomPanel?: () => void;
}) {
  const wheelZoomSpeed = useSettingsStore((s) => s.settings.wheelZoomSpeed);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const snapEnabled = useDocumentStore((s) => s.snapEnabled);
  const setSnapEnabled = useDocumentStore((s) => s.setSnapEnabled);

  return (
    <div className="space-y-5">
      <SettingsSection title="Таймлайн и навигация">
        <SettingsToggleRow
          label="Магнитная привязка клипов"
          hint="Автоматически притягивать края клипов к курсору, маркерам и соседним клипам"
          checked={snapEnabled}
          onChange={(checked) => setSnapEnabled(checked)}
        />
        <SettingsNumberRow
          label="Скорость масштабирования (Ctrl + колесо)"
          value={Math.round(wheelZoomSpeed * 100)}
          min={50}
          max={250}
          step={10}
          unit="%"
          onChange={(val) => updateSettings({ wheelZoomSpeed: val / 100 })}
        />
      </SettingsSection>

      {APP_CONFIG.features.bottomPanel && onToggleBottomPanel && (
        <SettingsSection
          title="Панель таймлайна"
          description="Отображение многодорожечного таймлайна в нижней части окна (Ctrl+`)"
        >
          <SettingsToggleRow
            label="Показывать таймлайн"
            checked={Boolean(showBottomPanel)}
            onChange={() => onToggleBottomPanel()}
          />
        </SettingsSection>
      )}
    </div>
  );
}
