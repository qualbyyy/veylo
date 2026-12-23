import { create } from 'zustand';
import type { AIConfig, AIProviderType } from '../ai/types';
import {
  readAppConfigText,
  removeAppConfigFile,
  writeAppConfigText,
} from '../platform/io';
import { APP_CONFIG } from './appConfig';
import {
  applyThemeToDom,
  isValidHexColor,
  normalizeThemeId,
  normalizeUiScale,
  UI_SCALE_DEFAULT,
  type ThemeId,
  type UiScale,
} from './themes';
import type { TimlineDocument } from './types';

export type PanelArrangement = 'default' | 'swapped';
export type ToolbarPosition = 'left' | 'right' | 'floating';
export type ToolbarOrientation = 'vertical' | 'horizontal';
export type PreviewQuality = 'full' | 'half' | 'quarter';

export interface AppSettings {
  themeId: ThemeId;
  customCanvasBg: string | null;
  uiScale: UiScale;
  panelArrangement: PanelArrangement;
  toolbarPosition: ToolbarPosition;
  toolbarFloatingPos: { x: number; y: number } | null;
  toolbarFloatingOrientation: ToolbarOrientation;
  leftPanelWidth: number | null;
  rightPanelWidth: number | null;
  bottomPanelHeight: number | null;
  animationsEnabled: boolean;
  showGrid: boolean;
  gridSize: number;
  gridOpacity: number;
  snapToGrid: boolean;
  undoLimit: number;
  autosaveEnabled: boolean;
  autosaveIntervalSec: number;
  wheelZoomSpeed: number;
  previewQuality: PreviewQuality;
  hideAi: boolean;
  mcpEnabled: boolean;
  ytdlpCookiesBrowser: string | null;
  ytdlpCookiesPath: string | null;
  customShortcuts: Record<string, string>;
  ai: AIConfig;
}

const SETTINGS_FILE = 'settings.json';
const DRAFT_FILE = 'autosave-draft.json';

export const DEFAULT_AI_CONFIG: AIConfig = {
  provider: 'gemini',
  geminiApiKey: '',
  geminiModel: 'gemini-4-hydrogen',
  anthropicApiKey: '',
  anthropicModel: 'claude-haiku-5-5',
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaModel: 'qwen3.8',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiApiKey: '',
  openaiModel: 'gpt-6-luna',
};

export const DEFAULT_SETTINGS: AppSettings = {
  themeId: APP_CONFIG.defaultTheme,
  customCanvasBg: null,
  uiScale: UI_SCALE_DEFAULT,
  panelArrangement: 'default',
  toolbarPosition: 'left',
  toolbarFloatingPos: null,
  toolbarFloatingOrientation: 'vertical',
  leftPanelWidth: null,
  rightPanelWidth: null,
  bottomPanelHeight: null,
  animationsEnabled: true,
  showGrid: true,
  gridSize: 24,
  gridOpacity: 0.14,
  snapToGrid: false,
  undoLimit: 100,
  autosaveEnabled: true,
  autosaveIntervalSec: 30,
  wheelZoomSpeed: 1,
  previewQuality: 'half',
  hideAi: false,
  mcpEnabled: true,
  ytdlpCookiesBrowser: 'auto',
  ytdlpCookiesPath: null,
  customShortcuts: {},
  ai: DEFAULT_AI_CONFIG,
};

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function isProvider(value: unknown): value is AIProviderType {
  return (
    value === 'openai' ||
    value === 'anthropic' ||
    value === 'gemini' ||
    value === 'ollama'
  );
}

function sanitizeAiConfig(raw: unknown): AIConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_AI_CONFIG };
  const rec = raw as Record<string, unknown>;
  const provider: AIProviderType = isProvider(rec.provider) ? rec.provider : DEFAULT_AI_CONFIG.provider;
  const str = (key: keyof AIConfig, fallback: string) =>
    typeof rec[key] === 'string' ? (rec[key] as string) : fallback;
  return {
    provider,
    geminiApiKey: str('geminiApiKey', DEFAULT_AI_CONFIG.geminiApiKey),
    geminiModel: str('geminiModel', DEFAULT_AI_CONFIG.geminiModel).trim() || DEFAULT_AI_CONFIG.geminiModel,
    anthropicApiKey: str('anthropicApiKey', DEFAULT_AI_CONFIG.anthropicApiKey),
    anthropicModel: str('anthropicModel', DEFAULT_AI_CONFIG.anthropicModel).trim() || DEFAULT_AI_CONFIG.anthropicModel,
    ollamaBaseUrl: str('ollamaBaseUrl', DEFAULT_AI_CONFIG.ollamaBaseUrl).trim() || DEFAULT_AI_CONFIG.ollamaBaseUrl,
    ollamaModel: str('ollamaModel', DEFAULT_AI_CONFIG.ollamaModel).trim() || DEFAULT_AI_CONFIG.ollamaModel,
    openaiBaseUrl: str('openaiBaseUrl', DEFAULT_AI_CONFIG.openaiBaseUrl).trim() || DEFAULT_AI_CONFIG.openaiBaseUrl,
    openaiApiKey: str('openaiApiKey', DEFAULT_AI_CONFIG.openaiApiKey),
    openaiModel: str('openaiModel', DEFAULT_AI_CONFIG.openaiModel).trim() || DEFAULT_AI_CONFIG.openaiModel,
  };
}

export function sanitizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const rec = raw as Record<string, unknown>;

  const floatingRaw = rec.toolbarFloatingPos;
  let toolbarFloatingPos: { x: number; y: number } | null = null;
  if (
    floatingRaw &&
    typeof floatingRaw === 'object' &&
    typeof (floatingRaw as Record<string, unknown>).x === 'number' &&
    typeof (floatingRaw as Record<string, unknown>).y === 'number' &&
    Number.isFinite((floatingRaw as { x: number }).x) &&
    Number.isFinite((floatingRaw as { y: number }).y)
  ) {
    toolbarFloatingPos = {
      x: Math.round((floatingRaw as { x: number }).x),
      y: Math.round((floatingRaw as { y: number }).y),
    };
  }

  const customShortcuts: Record<string, string> = {};
  if (rec.customShortcuts && typeof rec.customShortcuts === 'object') {
    for (const [k, v] of Object.entries(rec.customShortcuts as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim().length > 0) {
        customShortcuts[k] = v.trim();
      }
    }
  }

  return {
    themeId: normalizeThemeId(rec.themeId),
    customCanvasBg:
      typeof rec.customCanvasBg === 'string' && isValidHexColor(rec.customCanvasBg)
        ? rec.customCanvasBg
        : null,
    uiScale: normalizeUiScale(rec.uiScale),
    panelArrangement: rec.panelArrangement === 'swapped' ? 'swapped' : 'default',
    toolbarPosition:
      rec.toolbarPosition === 'right' || rec.toolbarPosition === 'floating'
        ? rec.toolbarPosition
        : 'left',
    toolbarFloatingPos,
    toolbarFloatingOrientation:
      rec.toolbarFloatingOrientation === 'horizontal' ? 'horizontal' : 'vertical',
    leftPanelWidth:
      typeof rec.leftPanelWidth === 'number' && Number.isFinite(rec.leftPanelWidth)
        ? Math.round(clampNum(rec.leftPanelWidth, 200, 380, 260))
        : null,
    rightPanelWidth:
      typeof rec.rightPanelWidth === 'number' && Number.isFinite(rec.rightPanelWidth)
        ? Math.round(clampNum(rec.rightPanelWidth, 240, 440, 290))
        : null,
    bottomPanelHeight:
      typeof rec.bottomPanelHeight === 'number' && Number.isFinite(rec.bottomPanelHeight)
        ? Math.round(clampNum(rec.bottomPanelHeight, 120, 420, 200))
        : null,
    animationsEnabled: typeof rec.animationsEnabled === 'boolean' ? rec.animationsEnabled : true,
    showGrid: typeof rec.showGrid === 'boolean' ? rec.showGrid : true,
    gridSize: Math.round(clampNum(rec.gridSize, 8, 128, 24)),
    gridOpacity: clampNum(rec.gridOpacity, 0.04, 0.6, 0.14),
    snapToGrid: typeof rec.snapToGrid === 'boolean' ? rec.snapToGrid : false,
    undoLimit: Math.round(clampNum(rec.undoLimit, 10, 500, 100)),
    autosaveEnabled: typeof rec.autosaveEnabled === 'boolean' ? rec.autosaveEnabled : true,
    autosaveIntervalSec: Math.round(clampNum(rec.autosaveIntervalSec, 10, 300, 30)),
    wheelZoomSpeed: clampNum(rec.wheelZoomSpeed, 0.4, 2.5, 1),
    previewQuality:
      rec.previewQuality === 'full' || rec.previewQuality === 'quarter'
        ? rec.previewQuality
        : DEFAULT_SETTINGS.previewQuality,
    hideAi: typeof rec.hideAi === 'boolean' ? rec.hideAi : false,
    mcpEnabled: typeof rec.mcpEnabled === 'boolean' ? rec.mcpEnabled : true,
    ytdlpCookiesBrowser:
      rec.ytdlpCookiesBrowser === null
        ? null
        : typeof rec.ytdlpCookiesBrowser === 'string' && rec.ytdlpCookiesBrowser.trim().length > 0
          ? rec.ytdlpCookiesBrowser.trim().toLowerCase()
          : 'auto',
    ytdlpCookiesPath:
      typeof rec.ytdlpCookiesPath === 'string' && rec.ytdlpCookiesPath.trim().length > 0
        ? rec.ytdlpCookiesPath.trim()
        : null,
    customShortcuts,
    ai: sanitizeAiConfig(rec.ai),
  };
}

export interface SettingsStoreState {
  settings: AppSettings;
  loaded: boolean;
  load: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => void;
  updateAiSettings: (patch: Partial<AIConfig>) => void;
  resetSettings: () => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function persistSettingsDebounced(next: AppSettings): void {
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void writeAppConfigText(SETTINGS_FILE, JSON.stringify(next, null, 2)).catch(() => {});
  }, 150);
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  settings: { ...DEFAULT_SETTINGS },
  loaded: false,
  load: async () => {
    try {
      const raw = await readAppConfigText(SETTINGS_FILE);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        const clean = sanitizeSettings(parsed);
        applyThemeToDom({
          themeId: clean.themeId,
          customCanvasBg: clean.customCanvasBg,
          uiScale: clean.uiScale,
        });
        set({ settings: clean, loaded: true });
        return;
      }
    } catch {
      // Ignore corrupt settings and use defaults
    }
    const defaults = { ...DEFAULT_SETTINGS };
    applyThemeToDom({
      themeId: defaults.themeId,
      customCanvasBg: defaults.customCanvasBg,
      uiScale: defaults.uiScale,
    });
    set({ settings: defaults, loaded: true });
  },
  updateSettings: (patch) => {
    const merged = sanitizeSettings({ ...get().settings, ...patch });
    applyThemeToDom({
      themeId: merged.themeId,
      customCanvasBg: merged.customCanvasBg,
      uiScale: merged.uiScale,
    });
    set({ settings: merged });
    persistSettingsDebounced(merged);
  },
  updateAiSettings: (patch) => {
    const cur = get().settings;
    const mergedAi = sanitizeAiConfig({ ...cur.ai, ...patch });
    const next = { ...cur, ai: mergedAi };
    set({ settings: next });
    persistSettingsDebounced(next);
  },
  resetSettings: () => {
    const defaults = { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_AI_CONFIG } };
    applyThemeToDom({
      themeId: defaults.themeId,
      customCanvasBg: defaults.customCanvasBg,
      uiScale: defaults.uiScale,
    });
    set({ settings: defaults });
    void writeAppConfigText(SETTINGS_FILE, JSON.stringify(defaults, null, 2)).catch(() => {});
  },
}));

export interface SavedDocumentDraft {
  savedAt: string;
  filePath: string | null;
  doc: TimlineDocument;
}

export async function saveDocumentDraft(draft: SavedDocumentDraft): Promise<void> {
  await writeAppConfigText(DRAFT_FILE, JSON.stringify(draft));
}

export async function loadDocumentDraft(): Promise<SavedDocumentDraft | null> {
  try {
    const raw = await readAppConfigText(DRAFT_FILE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const rec = parsed as Record<string, unknown>;
    if (
      typeof rec.savedAt !== 'string' ||
      !rec.doc ||
      typeof rec.doc !== 'object'
    ) {
      return null;
    }
    return {
      savedAt: rec.savedAt,
      filePath: typeof rec.filePath === 'string' ? rec.filePath : null,
      doc: rec.doc as TimlineDocument,
    };
  } catch {
    return null;
  }
}

export async function clearDocumentDraft(): Promise<void> {
  await removeAppConfigFile(DRAFT_FILE);
}
