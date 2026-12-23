import { BrandWordmark } from './BrandWordmark';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Clapperboard,
  FilePlus2,
  Film,
  FolderOpen,
  Home,
  LayoutGrid,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { APP_CONFIG } from '../core/appConfig';
import {
  loadRecentProjects,
  removeRecentProject,
  subscribeRecentProjects,
  type RecentProjectItem,
} from '../core/recentProjects';
import {
  clearDocumentDraft,
  loadDocumentDraft,
  type SavedDocumentDraft,
} from '../core/settings';
import type { CreateDocumentInit, TimlineDocument } from '../core/types';
import { ColorField } from './controls';
import {
  SettingsWorkspaceView,
  type SettingsTabId,
} from './settings/SettingsWorkspaceView';

export type HomeSectionId = 'home' | 'create' | 'templates' | 'settings';

export interface VideoProjectPreset {
  id: string;
  label: string;
  badge: string;
  category: 'landscape' | 'vertical' | 'square';
  width: number;
  height: number;
  fps: number;
}

const VIDEO_PRESETS: VideoProjectPreset[] = [
  {
    id: 'hd_1080p',
    label: 'YouTube / Full HD',
    badge: '16:9',
    category: 'landscape',
    width: 1920,
    height: 1080,
    fps: 30,
  },
  {
    id: 'reels_9_16',
    label: 'Shorts / Reels / TikTok',
    badge: '9:16',
    category: 'vertical',
    width: 1080,
    height: 1920,
    fps: 30,
  },
  {
    id: 'square_1_1',
    label: 'Квадрат для ленты',
    badge: '1:1',
    category: 'square',
    width: 1080,
    height: 1080,
    fps: 30,
  },
  {
    id: 'uhd_4k',
    label: '4K UHD',
    badge: '16:9',
    category: 'landscape',
    width: 3840,
    height: 2160,
    fps: 60,
  },
  {
    id: 'hd_720p',
    label: 'HD 720p (лёгкий)',
    badge: '16:9',
    category: 'landscape',
    width: 1280,
    height: 720,
    fps: 30,
  },
  {
    id: 'cinema_24',
    label: 'Кино 24 fps',
    badge: '21:9',
    category: 'landscape',
    width: 2560,
    height: 1080,
    fps: 24,
  },
  {
    id: 'portrait_4_5',
    label: 'Портрет 4:5',
    badge: '4:5',
    category: 'vertical',
    width: 1080,
    height: 1350,
    fps: 30,
  },
];

const QUICK_PRESET_IDS = ['hd_1080p', 'reels_9_16', 'square_1_1', 'uhd_4k'];
const FPS_OPTIONS = [24, 25, 30, 50, 60];

const M3_TONAL_BTN =
  'bg-ui-control text-paper-ink hover:bg-paper-hover transition-colors ui-press ui-focus-ring';

const M3_CARD_INTERACTIVE =
  'bg-[var(--bg-panel)] hover:bg-[var(--bg-field)] transition-colors ui-press ui-focus-ring';

function formatRelativeTime(timestamp: number | string): string {
  const ms = typeof timestamp === 'number' ? timestamp : Date.parse(timestamp);
  if (!Number.isFinite(ms)) return 'недавно';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'только что';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} мин назад`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'вчера';
  if (days < 7) return `${days} дн назад`;
  return new Date(ms).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
  });
}

function PresetFramePreview({
  preset,
  compact = false,
}: {
  preset: VideoProjectPreset;
  compact?: boolean;
}) {
  const maxW = compact ? 54 : 78;
  const maxH = compact ? 42 : 56;
  const ratio = preset.width / Math.max(1, preset.height);
  let w = maxW;
  let h = w / ratio;
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  w = Math.max(22, Math.round(w));
  h = Math.max(22, Math.round(h));

  return (
    <div
      className={`relative flex w-full items-center justify-center overflow-hidden rounded-[18px] bg-[var(--bg-shell)] ${
        compact ? 'h-[76px]' : 'h-[96px]'
      }`}
    >
      <div
        style={{ width: w, height: h }}
        className="relative flex items-center justify-center rounded-[10px] bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)] transition-transform duration-150 group-hover:scale-[1.06]"
      >
        <Film className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
      </div>
      <span className="absolute right-2 top-2 rounded-full bg-ui-control px-2 py-0.5 text-[10px] font-semibold leading-none text-paper-muted">
        {preset.badge}
      </span>
    </div>
  );
}

export interface HomeScreenProps {
  isOpen: boolean;
  section: HomeSectionId;
  onSectionChange: (section: HomeSectionId) => void;
  activeSettingsTab: SettingsTabId;
  onSettingsTabChange: (tab: SettingsTabId) => void;
  activeDocumentName: string;
  onReturnToWorkspace: () => void;
  onCreateProject: (init?: CreateDocumentInit) => void;
  onOpenProject: () => void;
  onOpenRecent: (item: RecentProjectItem) => void;
  onRestoreDraft?: (doc: TimlineDocument, filePath: string | null) => void;
  showBottomPanel?: boolean;
  onToggleBottomPanel?: () => void;
}

export function HomeScreen({
  isOpen,
  section,
  onSectionChange,
  activeSettingsTab,
  onSettingsTabChange,
  activeDocumentName,
  onReturnToWorkspace,
  onCreateProject,
  onOpenProject,
  onOpenRecent,
  onRestoreDraft,
  showBottomPanel,
  onToggleBottomPanel,
}: HomeScreenProps) {
  const [templateFilter, setTemplateFilter] = useState<
    'all' | 'landscape' | 'vertical' | 'square'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isRecordingShortcut, setIsRecordingShortcut] = useState(false);
  const [recentItems, setRecentItems] = useState<RecentProjectItem[]>(() =>
    loadRecentProjects()
  );
  const [draft, setDraft] = useState<SavedDocumentDraft | null>(null);

  // Inline "Новый проект" builder state
  const [selectedPresetId, setSelectedPresetId] = useState<string>('hd_1080p');
  const [projectName, setProjectName] = useState('Новый проект');
  const [seqWidth, setSeqWidth] = useState(1920);
  const [seqHeight, setSeqHeight] = useState(1080);
  const [seqFps, setSeqFps] = useState(30);
  const [seqBg, setSeqBg] = useState('#09090b');

  useEffect(() => {
    if (!isOpen) {
      setIsRecordingShortcut(false);
      return;
    }
    setSearchQuery('');
    setRecentItems(loadRecentProjects());
    const unsub = subscribeRecentProjects(() => setRecentItems(loadRecentProjects()));
    let cancelled = false;
    void loadDocumentDraft().then((found) => {
      if (!cancelled) setDraft(found);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [isOpen]);

  useEffect(() => {
    setSearchQuery('');
    if (section !== 'settings') {
      setIsRecordingShortcut(false);
    }
  }, [section]);

  useEffect(() => {
    if (!isOpen || isRecordingShortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        onReturnToWorkspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isRecordingShortcut, onReturnToWorkspace]);

  const quickPresets = useMemo(
    () =>
      QUICK_PRESET_IDS.map((id) => VIDEO_PRESETS.find((p) => p.id === id)).filter(
        (p): p is VideoProjectPreset => Boolean(p)
      ),
    []
  );

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return VIDEO_PRESETS.filter((p) => {
      if (templateFilter !== 'all' && p.category !== templateFilter) return false;
      if (!q) return true;
      return (
        p.label.toLowerCase().includes(q) ||
        `${p.width}×${p.height}`.includes(q) ||
        p.badge.toLowerCase().includes(q)
      );
    });
  }, [templateFilter, searchQuery]);

  const filteredRecent = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recentItems;
    return recentItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.format.toLowerCase().includes(q)
    );
  }, [recentItems, searchQuery]);

  if (!isOpen) return null;

  const applyBuilderPreset = (preset: VideoProjectPreset) => {
    setSelectedPresetId(preset.id);
    setProjectName(preset.label);
    setSeqWidth(preset.width);
    setSeqHeight(preset.height);
    setSeqFps(preset.fps);
  };

  const createFromPreset = (preset: VideoProjectPreset) => {
    onCreateProject({
      name: preset.label,
      sequence: {
        width: preset.width,
        height: preset.height,
        fps: preset.fps,
      },
      exportSettings: {
        width: preset.width,
        height: preset.height,
        fps: preset.fps,
      },
    });
  };

  const handleSubmitCustomProject = () => {
    const safeW = Math.min(7680, Math.max(128, Math.round(seqWidth) || 1920));
    const safeH = Math.min(4320, Math.max(128, Math.round(seqHeight) || 1080));
    const safeFps = Math.min(120, Math.max(12, Math.round(seqFps) || 30));
    const safeBg = /^#[0-9a-fA-F]{6}$/.test(seqBg) ? seqBg : '#09090b';
    onCreateProject({
      name: projectName.trim() || 'Новый проект',
      sequence: {
        width: safeW,
        height: safeH,
        fps: safeFps,
        backgroundColor: safeBg,
      },
      exportSettings: {
        width: safeW,
        height: safeH,
        fps: safeFps,
      },
    });
  };

  return (
    <div
      data-testid="timline-home-screen"
      className="relative flex min-h-0 flex-1 gap-2.5 overflow-hidden bg-[var(--bg-shell)] p-2.5 text-paper-ink"
    >
      {/* Left Navigation Rail (Material 3 Expressive tonal island) */}
      <aside className="flex w-[224px] shrink-0 flex-col rounded-[24px] bg-[var(--bg-panel)] p-3">
        <div className="flex flex-col gap-2">
          <button
            type="button"
            aria-current={section === 'create' ? 'page' : undefined}
            onClick={() => onSectionChange('create')}
            className="ui-cta ui-focus-ring flex h-10 w-full items-center justify-center gap-2 rounded-full px-4 text-[12.5px] font-semibold"
          >
            <FilePlus2 className="h-4 w-4" strokeWidth={2.1} />
            Новый проект
          </button>
          <button
            type="button"
            onClick={onOpenProject}
            className={`flex h-9 w-full items-center justify-center gap-2 rounded-full px-4 text-[12.5px] font-medium ${M3_TONAL_BTN}`}
          >
            <FolderOpen className="h-4 w-4 text-paper-muted" strokeWidth={1.9} />
            Открыть файл…
          </button>
        </div>

        <nav className="mt-4 flex flex-col gap-1" aria-label="Разделы главного меню">
          {(
            [
              { id: 'home', label: 'Главная', icon: Home },
              { id: 'templates', label: 'Форматы видео', icon: LayoutGrid },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSectionChange(id)}
                className={`ui-focus-ring ui-press flex h-10 w-full items-center gap-3 rounded-full px-3.5 text-left text-[12.5px] transition-colors ${
                  active
                    ? 'bg-[var(--m-primary-container)] font-semibold text-[var(--m-on-primary-container)]'
                    : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex-1" />

        <div className="flex flex-col gap-1">
          <button
            type="button"
            aria-current={section === 'settings' ? 'page' : undefined}
            onClick={() => onSectionChange('settings')}
            className={`ui-focus-ring ui-press flex h-10 w-full items-center gap-3 rounded-full px-3.5 text-left text-[12.5px] transition-colors ${
              section === 'settings'
                ? 'bg-[var(--m-primary-container)] font-semibold text-[var(--m-on-primary-container)]'
                : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
            }`}
          >
            <Settings className="h-4 w-4 shrink-0" strokeWidth={1.9} />
            <span>Настройки</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="panel-scroll flex min-w-0 flex-1 flex-col overflow-y-auto px-4 py-4 lg:px-6">
        <div className={`mx-auto flex w-full flex-1 flex-col gap-6 ${section === 'settings' ? 'max-w-[1280px]' : 'max-w-[1160px]'}`}>
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-[22px] font-semibold tracking-tight text-paper-ink">
                {section === 'home' && 'Начало работы'}
                {section === 'create' && 'Новый проект'}
                {section === 'templates' && 'Форматы видео'}
                {section === 'settings' && <>Настройки <BrandWordmark className="h-[15px]" /></>}
              </h1>
              <p className="mt-0.5 text-[12.5px] text-paper-muted">
                {section === 'home' &&
                  'Выберите готовый формат, откройте недавний проект или перетащите .veylo в окно'}
                {section === 'create' &&
                  'Укажите размер кадра, частоту кадров и фон перед началом монтажа'}
                {section === 'templates' &&
                  'Готовые пресеты для YouTube, Shorts, Reels, TikTok и широкоэкранного видео'}
                {section === 'settings' &&
                  'Оформление, монтаж, YouTube cookies, ИИ, отдельный MCP-мост и клавиши'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {(section === 'home' || section === 'templates') && (
                <div className="ui-field flex h-9 w-[220px] items-center gap-2 rounded-full px-3.5">
                  <Search className="h-3.5 w-3.5 shrink-0 text-paper-muted" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && searchQuery) {
                        e.preventDefault();
                        e.stopPropagation();
                        setSearchQuery('');
                      }
                    }}
                    placeholder={
                      section === 'templates' ? 'Поиск форматов…' : 'Поиск проектов…'
                    }
                    className="w-full bg-transparent text-[12px] text-paper-ink outline-none placeholder:text-paper-muted"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Очистить поиск"
                      onClick={() => setSearchQuery('')}
                      className="ui-focus-ring rounded-full text-paper-muted hover:text-paper-ink"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={onReturnToWorkspace}
                className={`flex h-9 items-center gap-2 rounded-full pl-3.5 pr-3 text-[12px] font-medium ${M3_TONAL_BTN}`}
              >
                <span className="max-w-[140px] truncate text-paper-muted">
                  {activeDocumentName}
                </span>
                <span className="text-paper-ink">К рабочей области</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </div>
          </div>

          {/* Autosave Draft Recovery Banner */}
          {section === 'home' && draft && onRestoreDraft && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] bg-[var(--m-primary-container)]/45 px-5 py-3.5">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]">
                  <RotateCcw className="h-4 w-4" strokeWidth={2} />
                </div>
                <div>
                  <div className="text-[13px] font-semibold text-paper-ink">
                    Найден черновик «{draft.doc.name}»
                  </div>
                  <div className="text-[11.5px] text-paper-muted">
                    Сохранён {formatRelativeTime(draft.savedAt)} · {draft.doc.clips.length} клип.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRestoreDraft(draft.doc, draft.filePath)}
                  className="ui-cta ui-focus-ring h-8 rounded-full px-4 text-[12px] font-semibold"
                >
                  Восстановить
                </button>
                <button
                  type="button"
                  aria-label="Удалить черновик"
                  onClick={() => {
                    void clearDocumentDraft();
                    setDraft(null);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-full ${M3_TONAL_BTN}`}
                >
                  <X className="h-3.5 w-3.5 text-paper-muted" />
                </button>
              </div>
            </div>
          )}

          {/* SECTION: HOME */}
          {section === 'home' && (
            <>
              {/* Quick Start Presets */}
              <section>
                <div className="mb-3 flex items-baseline justify-between px-0.5">
                  <h2 className="text-[13.5px] font-semibold text-paper-ink">
                    Быстрый старт
                  </h2>
                  <button
                    type="button"
                    onClick={() => onSectionChange('templates')}
                    className="ui-focus-ring rounded-full px-2.5 py-1 text-[11.5px] font-medium text-[var(--m-primary)] transition-colors hover:bg-[var(--m-primary-container)]/40"
                  >
                    Все форматы
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {quickPresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => createFromPreset(preset)}
                      className={`group flex flex-col gap-2.5 rounded-[22px] p-2 text-left ${M3_CARD_INTERACTIVE}`}
                    >
                      <PresetFramePreview preset={preset} compact />
                      <div className="flex flex-col gap-0.5 px-1.5 pb-1">
                        <div className="truncate text-[12.5px] font-semibold text-paper-ink">
                          {preset.label}
                        </div>
                        <div className="text-[10.5px] tabular-nums text-paper-muted">
                          {preset.width}×{preset.height} · {preset.fps} fps
                        </div>
                      </div>
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => onSectionChange('create')}
                    className={`group flex flex-col gap-2.5 rounded-[22px] p-2 text-left ${M3_CARD_INTERACTIVE}`}
                  >
                    <div className="flex h-[76px] w-full items-center justify-center rounded-[18px] bg-[var(--bg-shell)]">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-ui-control text-paper-muted transition-colors group-hover:bg-[var(--m-primary-container)] group-hover:text-[var(--m-on-primary-container)]">
                        <SlidersHorizontal className="h-4 w-4" strokeWidth={1.9} />
                      </div>
                    </div>
                    <div className="flex flex-col gap-0.5 px-1.5 pb-1">
                      <div className="text-[12.5px] font-semibold text-paper-ink">
                        Свой формат
                      </div>
                      <div className="text-[10.5px] text-paper-muted">
                        Настроить вручную
                      </div>
                    </div>
                  </button>
                </div>
              </section>

              {/* Recent Projects */}
              <section className="flex-1">
                <div className="mb-3 flex items-baseline justify-between px-0.5">
                  <h2 className="text-[13.5px] font-semibold text-paper-ink">
                    Недавние проекты
                  </h2>
                  {recentItems.length > 0 && (
                    <span className="rounded-full bg-[var(--bg-panel)] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-paper-muted">
                      {recentItems.length} шт.
                    </span>
                  )}
                </div>

                {filteredRecent.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-[26px] bg-[var(--bg-panel)] px-6 py-12 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-shell)] text-paper-muted">
                      <Clapperboard className="h-6 w-6" strokeWidth={1.65} />
                    </div>
                    <div className="text-[13.5px] font-semibold text-paper-ink">
                      {searchQuery
                        ? 'Ничего не найдено по запросу'
                        : 'Здесь появятся ваши недавние проекты'}
                    </div>
                    <p className="max-w-[380px] text-[12px] text-paper-muted">
                      {searchQuery
                        ? 'Попробуйте другое название или очистите строку поиска.'
                        : `Выберите формат выше или откройте файл .${APP_CONFIG.fileExtension} — можно просто перетащить его в окно.`}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredRecent.map((item) => (
                      <div
                        key={item.id}
                        className="group relative flex flex-col rounded-[22px] bg-[var(--bg-panel)] p-2 transition-colors hover:bg-[var(--bg-field)]"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenRecent(item)}
                          className="ui-focus-ring flex flex-1 flex-col gap-2.5 rounded-[18px] text-left"
                        >
                          <div className="relative flex h-[104px] w-full items-center justify-center rounded-[18px] bg-[var(--bg-shell)] p-3">
                            <span className="absolute right-2.5 top-2.5 rounded-full bg-ui-control px-2 py-0.5 text-[10px] font-semibold uppercase leading-none text-paper-ink">
                              .{item.format}
                            </span>
                            <div className="flex h-12 w-20 items-center justify-center rounded-xl bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)] transition-transform duration-150 group-hover:scale-[1.05]">
                              <Film className="h-4 w-4" strokeWidth={1.8} />
                            </div>
                          </div>
                          <div className="flex flex-col gap-0.5 px-1.5 pb-1">
                            <div className="truncate text-[13px] font-semibold text-paper-ink">
                              {item.name}
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[11px] text-paper-muted">
                              <span className="truncate tabular-nums">
                                {typeof item.itemCount === 'number'
                                  ? `${item.itemCount} клип.`
                                  : `.${item.format}`}
                              </span>
                              <span className="shrink-0">
                                {formatRelativeTime(item.openedAt)}
                              </span>
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          aria-label="Убрать из недавних"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRecentItems(removeRecentProject(item.id));
                          }}
                          className="ui-focus-ring absolute left-4 top-4 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--bg-panel)] text-paper-muted opacity-0 transition-opacity hover:bg-paper-danger/20 hover:text-paper-danger group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {/* SECTION: CREATE PROJECT (Inline builder) */}
          {section === 'create' && (
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-[1.15fr_1fr]">
              <div className="flex flex-col gap-3">
                <div className="px-1 text-[11.5px] font-semibold uppercase tracking-wider text-paper-muted">
                  Популярные форматы
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {VIDEO_PRESETS.map((preset) => {
                    const active = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyBuilderPreset(preset)}
                        className={`ui-focus-ring ui-press flex items-center justify-between gap-2 rounded-[20px] px-4 py-3 text-left transition-colors ${
                          active
                            ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                            : 'bg-[var(--bg-panel)] text-paper-ink hover:bg-[var(--bg-field)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-semibold">
                            {preset.label}
                          </div>
                          <div
                            className={`mt-0.5 text-[11px] tabular-nums ${
                              active ? 'opacity-80' : 'text-paper-muted'
                            }`}
                          >
                            {preset.width}×{preset.height} · {preset.fps} fps
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            active
                              ? 'bg-[var(--m-on-primary-container)]/15'
                              : 'bg-ui-control text-paper-muted'
                          }`}
                        >
                          {preset.badge}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSubmitCustomProject();
                }}
                className="flex flex-col gap-4 rounded-[24px] bg-[var(--bg-panel)] p-5"
              >
                {/* Live proportional frame preview */}
                {(() => {
                  const safeW = Math.max(128, seqWidth || 1920);
                  const safeH = Math.max(128, seqHeight || 1080);
                  const ratio = safeW / safeH;
                  let pw = 104;
                  let ph = pw / ratio;
                  if (ph > 68) {
                    ph = 68;
                    pw = ph * ratio;
                  }
                  pw = Math.max(24, Math.round(pw));
                  ph = Math.max(24, Math.round(ph));
                  return (
                    <div className="relative flex h-[104px] items-center justify-center overflow-hidden rounded-[18px] bg-[var(--bg-shell)]">
                      <div
                        style={{
                          width: pw,
                          height: ph,
                          backgroundColor: seqBg || '#09090b',
                        }}
                        className="rounded-lg shadow-[var(--shadow-artboard)] transition-all duration-150"
                      />
                      <span className="absolute bottom-2.5 right-3 rounded-full bg-ui-control px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-paper-muted">
                        {safeW}×{safeH} · {seqFps} fps
                      </span>
                    </div>
                  );
                })()}

                <div className="text-[11.5px] font-semibold uppercase tracking-wider text-paper-muted">
                  Параметры видео
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-[11.5px] text-paper-muted">Название проекта</span>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    className="ui-field h-9 rounded-full px-3.5 text-[12.5px] text-paper-ink outline-none"
                  />
                </label>

                <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[11.5px] text-paper-muted">Ширина</span>
                    <div className="ui-field flex h-9 items-center rounded-full px-3.5">
                      <input
                        type="number"
                        min={128}
                        max={7680}
                        value={seqWidth === 0 ? '' : seqWidth}
                        onChange={(e) => setSeqWidth(Number(e.target.value) || 0)}
                        onBlur={() => {
                          if (!seqWidth || seqWidth < 128) setSeqWidth(1920);
                        }}
                        className="w-full bg-transparent text-[12.5px] tabular-nums text-paper-ink outline-none"
                      />
                      <span className="ml-1 shrink-0 text-[10.5px] text-paper-muted">px</span>
                    </div>
                  </label>
                  <button
                    type="button"
                    aria-label="Поменять ширину и высоту"
                    onClick={() => {
                      const w = seqWidth;
                      setSeqWidth(seqHeight);
                      setSeqHeight(w);
                    }}
                    className={`flex h-9 w-9 items-center justify-center rounded-full ${M3_TONAL_BTN}`}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 text-paper-muted" />
                  </button>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[11.5px] text-paper-muted">Высота</span>
                    <div className="ui-field flex h-9 items-center rounded-full px-3.5">
                      <input
                        type="number"
                        min={128}
                        max={4320}
                        value={seqHeight === 0 ? '' : seqHeight}
                        onChange={(e) => setSeqHeight(Number(e.target.value) || 0)}
                        onBlur={() => {
                          if (!seqHeight || seqHeight < 128) setSeqHeight(1080);
                        }}
                        className="w-full bg-transparent text-[12.5px] tabular-nums text-paper-ink outline-none"
                      />
                      <span className="ml-1 shrink-0 text-[10.5px] text-paper-muted">px</span>
                    </div>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11.5px] text-paper-muted">Частота кадров</span>
                    <div className="ui-seg-track grid grid-cols-5 rounded-full p-1">
                      {FPS_OPTIONS.map((fps) => (
                        <button
                          key={fps}
                          type="button"
                          onClick={() => setSeqFps(fps)}
                          className={`ui-focus-ring h-7 rounded-full text-[11px] font-medium tabular-nums transition-colors ${
                            seqFps === fps
                              ? 'ui-seg-active font-semibold'
                              : 'text-paper-muted hover:text-paper-ink'
                          }`}
                        >
                          {fps}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11.5px] text-paper-muted">Фон кадра</span>
                    <ColorField value={seqBg} onChange={setSeqBg} />
                  </div>
                </div>

                <div className="mt-auto pt-2">
                  <button
                    type="submit"
                    className="ui-cta ui-focus-ring flex h-10 w-full items-center justify-center gap-2 rounded-full px-5 text-[13px] font-semibold"
                  >
                    <FilePlus2 className="h-4 w-4" strokeWidth={2.2} />
                    Создать проект
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* SECTION: TEMPLATES */}
          {section === 'templates' && (
            <section className="flex flex-col gap-4">
              <div className="inline-flex self-start rounded-full bg-[var(--bg-panel)] p-1">
                {(
                  [
                    { id: 'all', label: 'Все' },
                    { id: 'landscape', label: 'Горизонтальные' },
                    { id: 'vertical', label: 'Вертикальные' },
                    { id: 'square', label: 'Квадрат' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTemplateFilter(f.id)}
                    className={`ui-focus-ring h-8 rounded-full px-4 text-[12px] font-medium transition-colors ${
                      templateFilter === f.id
                        ? 'bg-[var(--m-primary-container)] font-semibold text-[var(--m-on-primary-container)]'
                        : 'text-paper-muted hover:text-paper-ink'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {filteredTemplates.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => createFromPreset(preset)}
                    className={`group flex flex-col gap-2.5 rounded-[22px] p-2 text-left ${M3_CARD_INTERACTIVE}`}
                  >
                    <PresetFramePreview preset={preset} />
                    <div className="flex flex-col gap-0.5 px-1.5 pb-1">
                      <div className="truncate text-[12.5px] font-semibold text-paper-ink">
                        {preset.label}
                      </div>
                      <div className="text-[11px] tabular-nums text-paper-muted">
                        {preset.width}×{preset.height} · {preset.fps} fps
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* SECTION: SETTINGS */}
          {section === 'settings' && (
            <SettingsWorkspaceView
              activeTab={activeSettingsTab}
              onTabChange={onSettingsTabChange}
              showBottomPanel={showBottomPanel}
              onToggleBottomPanel={onToggleBottomPanel}
              onReturnToWorkspace={onReturnToWorkspace}
              onRecordingChange={setIsRecordingShortcut}
            />
          )}
        </div>
      </main>
    </div>
  );
}
