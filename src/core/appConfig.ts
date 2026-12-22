import type { ThemeId } from './themes';

export interface AppFeaturesConfig {
  toolbar: boolean;
  leftPanel: boolean;
  rightPanel: boolean;
  /** Включает опциональный слот BottomPanel (многодорожечный таймлайн). */
  bottomPanel: boolean;
  /** По умолчанию открыт ли BottomPanel при первом запуске. */
  bottomPanelDefaultOpen: boolean;
  /** Включает встроенную ИИ-подсистему (CommandBar, AiTab, AiTaskIndicator). */
  ai: boolean;
  /** Включает живой MCP-мост в Tauri. */
  mcpBridge: boolean;
  /** Включает стартовый экран HomeScreen (если false — сразу открывает пустой документ). */
  homeScreen: boolean;
  /** Включает гейт узких мобильных экранов при VITE_WEB_DEMO=true. */
  webMobileGate: boolean;
}

export interface AppConfig {
  /** Отображаемое имя приложения (TopBar, About, ошибки). */
  name: string;
  /** Машинное имя в нижнем регистре (пути, префиксы, MCP). */
  id: string;
  /** Короткое описание приложения. */
  tagline: string;
  /** URL репозитория (опционально, для AboutTab). */
  repositoryUrl: string;
  /** Расширение файла проекта без точки (например, 'timline'). */
  fileExtension: string;
  /** Описание типа файла в системных диалогах Open/Save. */
  fileFilterName: string;
  /** Префикс ключей localStorage (например, 'timline'). */
  storagePrefix: string;
  /** Имя события Tauri для MCP-запросов (синхронно с src-tauri/src/mcp_bridge.rs). */
  mcpRequestEvent: string;
  /** Имя события Tauri для жеста pinch на Linux (синхронно с src-tauri/src/lib.rs). */
  touchpadPinchEvent: string;
  /** Имя события Tauri для прогресса экспорта FFmpeg (синхронно с src-tauri/src/media.rs). */
  exportProgressEvent: string;
  /** Стартовая тема оформления. */
  defaultTheme: ThemeId;
  /** Фича-флаги слотов и подсистем. */
  features: AppFeaturesConfig;
}

export const APP_CONFIG: AppConfig = {
  name: 'Timline',
  id: 'timline',
  tagline: 'Локальный нелинейный видеоредактор',
  repositoryUrl: '',
  fileExtension: 'timline',
  fileFilterName: 'Проект Timline',
  storagePrefix: 'timline',
  mcpRequestEvent: 'timline://mcp-request',
  touchpadPinchEvent: 'timline://touchpad-pinch',
  exportProgressEvent: 'timline://export-progress',
  defaultTheme: 'obsidian',
  features: {
    toolbar: true,
    leftPanel: true,
    rightPanel: true,
    bottomPanel: true,
    bottomPanelDefaultOpen: true,
    ai: true,
    mcpBridge: true,
    homeScreen: true,
    webMobileGate: true,
  },
};

export function storageKey(suffix: string): string {
  return `${APP_CONFIG.storagePrefix}:${suffix}`;
}
