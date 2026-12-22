import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  Copy,
  CopyPlus,
  Download,
  Film,
  Image as ImageIcon,
  Minus,
  Music,
  Redo2,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type { MenuBarActions, MenuBarState } from '../app/useMenuModel';
import { APP_CONFIG } from '../core/appConfig';
import {
  duplicateClips,
  removeClips,
  renameDocument,
  updateClip,
} from '../core/commands';
import { useCanRedo, useCanUndo, useDocumentStore } from '../core/store';
import type { ClipKind, TimelineClip } from '../core/types';
import { IS_WEB_DEMO, isTauri } from '../platform/io';
import {
  closeAppWindow,
  isAppWindowMaximized,
  minimizeAppWindow,
  subscribeWindowMaximized,
  toggleMaximizeAppWindow,
} from '../platform/windowControls';
import { AppMark } from './AppMark';
import { HintTooltip } from './HintTooltip';
import { MenuBar } from './MenuBar';

const EMPTY_CLIPS: readonly TimelineClip[] = [];
const EMPTY_IDS: readonly string[] = [];

const ICON_BTN_CLS =
  'ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full bg-ui-control text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-ink disabled:opacity-35 disabled:hover:bg-ui-control';

const KIND_LABELS: Record<ClipKind, string> = {
  video: 'Видео',
  image: 'Фото',
  audio: 'Звук',
  title: 'Титр',
  color: 'Фон',
};

function formatShortDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  if (sec < 60) {
    return `${sec.toFixed(sec < 10 ? 1 : 0)}с`;
  }
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function ClipKindIcon({ kind }: { kind: ClipKind }) {
  switch (kind) {
    case 'audio':
      return <Music className="h-3.5 w-3.5 shrink-0 text-[var(--m-primary)]" strokeWidth={1.9} />;
    case 'image':
      return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[var(--m-primary)]" strokeWidth={1.9} />;
    case 'title':
      return <Type className="h-3.5 w-3.5 shrink-0 text-[var(--m-primary)]" strokeWidth={1.9} />;
    case 'color':
      return <Square className="h-3.5 w-3.5 shrink-0 text-[var(--m-primary)]" strokeWidth={1.9} />;
    default:
      return <Film className="h-3.5 w-3.5 shrink-0 text-[var(--m-primary)]" strokeWidth={1.9} />;
  }
}

export function TopBar({
  menuState,
  menuActions,
  showAiButton,
  isHomeOpen = false,
  isSettingsOpen = false,
  onOpenCommandBar,
  onOpenSettings,
  onOpenExport,
}: {
  menuState: MenuBarState;
  menuActions: MenuBarActions;
  showAiButton: boolean;
  isHomeOpen?: boolean;
  isSettingsOpen?: boolean;
  onOpenCommandBar: () => void;
  onOpenSettings: () => void;
  onOpenExport?: () => void;
}) {
  const docName = useDocumentStore((s) => s.doc.name);
  const seqWidth = useDocumentStore((s) => s.doc.sequence.width);
  const seqHeight = useDocumentStore((s) => s.doc.sequence.height);
  const seqFps = useDocumentStore((s) => s.doc.sequence.fps);
  const clips = useDocumentStore((s) => s.doc.clips) ?? EMPTY_CLIPS;
  const selectedClipIds = useDocumentStore((s) => s.selectedClipIds) ?? EMPTY_IDS;
  const isDirty = useDocumentStore((s) => s.isDirty);
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();

  const [maximized, setMaximized] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(docName);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const desktop = isTauri();

  const singleSelectedClip =
    selectedClipIds.length === 1
      ? clips.find((c) => c.id === selectedClipIds[0]) ?? null
      : null;

  useEffect(() => {
    setDraftName(docName);
  }, [docName]);

  useEffect(() => {
    if (isEditingName) {
      nameInputRef.current?.select();
    }
  }, [isEditingName]);

  useEffect(() => {
    if (!desktop) return;
    let unsub: (() => void) | undefined;
    void isAppWindowMaximized().then(setMaximized);
    void subscribeWindowMaximized(setMaximized).then((fn) => {
      unsub = fn;
    });
    return () => {
      unsub?.();
    };
  }, [desktop]);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== docName) {
      renameDocument(trimmed);
    } else {
      setDraftName(docName);
    }
    setIsEditingName(false);
  };

  const windowControls = desktop && (
    <div className="ml-0.5 flex items-center gap-1">
      <HintTooltip title="Свернуть" side="bottom">
        <button
          type="button"
          onClick={() => void minimizeAppWindow()}
          aria-label="Свернуть окно"
          className={ICON_BTN_CLS}
        >
          <Minus className="h-3.5 w-3.5" strokeWidth={1.85} />
        </button>
      </HintTooltip>
      <HintTooltip title={maximized ? 'Восстановить' : 'Развернуть'} side="bottom">
        <button
          type="button"
          onClick={() => void toggleMaximizeAppWindow().then(setMaximized)}
          aria-label={maximized ? 'Восстановить окно' : 'Развернуть окно'}
          className={ICON_BTN_CLS}
        >
          {maximized ? (
            <Copy className="h-3 w-3" strokeWidth={1.85} />
          ) : (
            <Square className="h-3 w-3" strokeWidth={1.85} />
          )}
        </button>
      </HintTooltip>
      <HintTooltip title="Закрыть" side="bottom">
        <button
          type="button"
          onClick={() => void closeAppWindow()}
          aria-label="Закрыть окно"
          className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full bg-ui-control text-paper-muted transition-colors hover:bg-paper-danger/20 hover:text-paper-danger"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.85} />
        </button>
      </HintTooltip>
    </div>
  );

  // Material 3 Expressive pill header for HomeScreen / Settings views
  if (isHomeOpen) {
    return (
      <div className="shrink-0 px-2.5 pt-2.5">
        <header className="grid h-[48px] grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-full bg-[var(--bg-panel)] px-2">
          <div className="flex min-w-0 items-center justify-start self-stretch">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={menuState.hasHomeScreen ? menuActions.onGoHome : undefined}
                className="ui-press ui-focus-ring flex h-8 items-center gap-2 rounded-full px-2.5 transition-colors hover:bg-ui-control"
              >
                <AppMark className="h-5 w-5" />
                <span className="font-brand text-[13px] font-bold tracking-tight text-paper-ink">
                  {APP_CONFIG.name}
                </span>
              </button>
              <MenuBar state={menuState} actions={menuActions} />
            </div>
            <div
              data-tauri-drag-region={desktop ? true : undefined}
              onDoubleClick={() => {
                if (desktop) void toggleMaximizeAppWindow();
              }}
              className="min-w-4 flex-1 self-stretch"
            />
          </div>

          <div className="flex items-center justify-end gap-1.5">
            <HintTooltip title="Настройки" shortcut="Ctrl+," side="bottom">
              <button
                type="button"
                aria-label="Настройки"
                aria-pressed={isSettingsOpen}
                onClick={onOpenSettings}
                className={`ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  isSettingsOpen
                    ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                    : 'bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                }`}
              >
                <Settings className="h-4 w-4" strokeWidth={1.85} />
              </button>
            </HintTooltip>
            {windowControls}
          </div>
        </header>
      </div>
    );
  }

  const isVisualTransformModified =
    singleSelectedClip &&
    singleSelectedClip.kind !== 'audio' &&
    (Math.abs(singleSelectedClip.transform.x) > 0.5 ||
      Math.abs(singleSelectedClip.transform.y) > 0.5 ||
      Math.abs(singleSelectedClip.transform.scale - 1) > 0.01 ||
      Math.abs(singleSelectedClip.transform.rotationDeg) > 0.5);

  return (
    <div className="shrink-0 px-2.5 pt-2.5">
      <header className="grid h-[48px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-full bg-[var(--bg-panel)] px-2">
        {/* Left: Back to projects + Project name */}
        <div className="flex min-w-0 items-center gap-2">
          <HintTooltip title="К списку проектов" side="bottom">
            <button
              type="button"
              disabled={!menuState.hasHomeScreen}
              onClick={menuState.hasHomeScreen ? menuActions.onGoHome : undefined}
              aria-label="Главный экран"
              className="ui-press ui-focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ui-control text-paper-ink transition-colors hover:bg-paper-hover disabled:cursor-default"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
            </button>
          </HintTooltip>

          <div className="flex min-w-0 items-center gap-1.5">
            {isEditingName ? (
              <input
                ref={nameInputRef}
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitName();
                  } else if (e.key === 'Escape') {
                    setDraftName(docName);
                    setIsEditingName(false);
                  }
                }}
                className="ui-field h-8 w-[180px] rounded-full px-3 text-[13px] font-semibold text-paper-ink outline-none"
              />
            ) : (
              <HintTooltip title="Переименовать проект" side="bottom">
                <button
                  type="button"
                  onClick={() => setIsEditingName(true)}
                  className="ui-focus-ring max-w-[200px] truncate rounded-full px-2 py-1 text-[13px] font-semibold text-paper-ink transition-colors hover:bg-ui-control"
                >
                  {docName}
                </button>
              </HintTooltip>
            )}
            {isDirty && (
              <HintTooltip title="Есть несохранённые изменения" side="bottom">
                <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--m-primary)]" />
              </HintTooltip>
            )}
          </div>

          <div
            data-tauri-drag-region={desktop ? true : undefined}
            onDoubleClick={() => {
              if (desktop) void toggleMaximizeAppWindow();
            }}
            className="min-w-2 flex-1 self-stretch"
          />
        </div>

        {/* Center: Selected object pill with quick actions */}
        <div
          data-tauri-drag-region={desktop ? true : undefined}
          onDoubleClick={() => {
            if (desktop) void toggleMaximizeAppWindow();
          }}
          className="hidden items-center justify-center md:flex"
        >
          {singleSelectedClip ? (
            <div
              onDoubleClick={(e) => e.stopPropagation()}
              className="flex h-8 max-w-[380px] items-center gap-1.5 rounded-full bg-[var(--bg-shell)] pl-2.5 pr-1"
            >
              <ClipKindIcon kind={singleSelectedClip.kind} />
              <span className="max-w-[150px] truncate text-[11.5px] font-semibold text-paper-ink">
                {singleSelectedClip.name}
              </span>
              <span className="shrink-0 rounded-full bg-ui-control px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-paper-muted">
                {KIND_LABELS[singleSelectedClip.kind]} · {formatShortDuration(singleSelectedClip.durationSec)}
              </span>
              {singleSelectedClip.kind !== 'audio' && Math.abs(singleSelectedClip.transform.scale - 1) > 0.01 && (
                <span className="shrink-0 rounded-full bg-[var(--m-primary-container)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--m-on-primary-container)]">
                  {Math.round(singleSelectedClip.transform.scale * 100)}%
                </span>
              )}
              <div className="ml-0.5 flex shrink-0 items-center gap-0.5">
                {isVisualTransformModified && (
                  <HintTooltip title="Сбросить положение и масштаб" side="bottom">
                    <button
                      type="button"
                      aria-label="Сбросить положение и масштаб"
                      onClick={() =>
                        updateClip(singleSelectedClip.id, {
                          transform: { x: 0, y: 0, scale: 1, rotationDeg: 0 },
                        })
                      }
                      className="ui-press ui-focus-ring flex h-6 w-6 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink"
                    >
                      <RotateCcw className="h-3 w-3" strokeWidth={2} />
                    </button>
                  </HintTooltip>
                )}
                <HintTooltip title="Дублировать" shortcut="Ctrl+D" side="bottom">
                  <button
                    type="button"
                    aria-label="Дублировать клип"
                    onClick={() => duplicateClips([singleSelectedClip.id])}
                    className="ui-press ui-focus-ring flex h-6 w-6 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink"
                  >
                    <CopyPlus className="h-3 w-3" strokeWidth={2} />
                  </button>
                </HintTooltip>
                <HintTooltip title="Удалить" shortcut="Del" side="bottom">
                  <button
                    type="button"
                    aria-label="Удалить клип"
                    onClick={() => removeClips([singleSelectedClip.id])}
                    className="ui-press ui-focus-ring flex h-6 w-6 items-center justify-center rounded-full text-paper-muted hover:bg-paper-danger/20 hover:text-paper-danger"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={2} />
                  </button>
                </HintTooltip>
              </div>
            </div>
          ) : selectedClipIds.length > 1 ? (
            <div
              onDoubleClick={(e) => e.stopPropagation()}
              className="flex h-8 items-center gap-2 rounded-full bg-[var(--bg-shell)] pl-3 pr-1"
            >
              <span className="h-2 w-2 rounded-full bg-[var(--m-primary)]" />
              <span className="text-[11.5px] font-semibold text-paper-ink">
                Выбрано: {selectedClipIds.length} клип.
              </span>
              <div className="flex items-center gap-0.5">
                <HintTooltip title="Дублировать" shortcut="Ctrl+D" side="bottom">
                  <button
                    type="button"
                    aria-label="Дублировать выбранные"
                    onClick={() => duplicateClips(selectedClipIds)}
                    className="ui-press ui-focus-ring flex h-6 w-6 items-center justify-center rounded-full text-paper-muted hover:bg-ui-control hover:text-paper-ink"
                  >
                    <CopyPlus className="h-3 w-3" strokeWidth={2} />
                  </button>
                </HintTooltip>
                <HintTooltip title="Удалить" shortcut="Del" side="bottom">
                  <button
                    type="button"
                    aria-label="Удалить выбранные"
                    onClick={() => removeClips(selectedClipIds)}
                    className="ui-press ui-focus-ring flex h-6 w-6 items-center justify-center rounded-full text-paper-muted hover:bg-paper-danger/20 hover:text-paper-danger"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={2} />
                  </button>
                </HintTooltip>
              </div>
            </div>
          ) : (
            <div
              onDoubleClick={(e) => e.stopPropagation()}
              className="flex h-8 items-center gap-2 rounded-full bg-[var(--bg-shell)] px-3.5 text-[11px] font-medium text-paper-muted"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-paper-muted/50" />
              <span>Ничего не выделено</span>
              <span className="tabular-nums opacity-70">
                {seqWidth}×{seqHeight} · {seqFps} fps
              </span>
            </div>
          )}
        </div>

        {/* Right: Undo/Redo, AI, Settings, Export pill, Window Controls */}
        <div className="flex min-w-0 items-center justify-end gap-1.5">
          <div
            data-tauri-drag-region={desktop ? true : undefined}
            onDoubleClick={() => {
              if (desktop) void toggleMaximizeAppWindow();
            }}
            className="min-w-2 flex-1 self-stretch"
          />

          <HintTooltip title="Отменить" shortcut="Ctrl+Z" side="bottom">
            <button
              type="button"
              disabled={!canUndo}
              onClick={menuActions.onUndo}
              aria-label="Отменить"
              className={ICON_BTN_CLS}
            >
              <Undo2 className="h-3.5 w-3.5" strokeWidth={1.9} />
            </button>
          </HintTooltip>
          <HintTooltip title="Повторить" shortcut="Ctrl+Shift+Z" side="bottom">
            <button
              type="button"
              disabled={!canRedo}
              onClick={menuActions.onRedo}
              aria-label="Повторить"
              className={ICON_BTN_CLS}
            >
              <Redo2 className="h-3.5 w-3.5" strokeWidth={1.9} />
            </button>
          </HintTooltip>

          {showAiButton && !IS_WEB_DEMO && (
            <HintTooltip title="ИИ-помощник и команды" shortcut="Ctrl+K" side="bottom">
              <button
                type="button"
                aria-label="ИИ-помощник"
                onClick={onOpenCommandBar}
                className="ui-press ui-focus-ring flex h-8 items-center gap-1.5 rounded-full bg-ui-control px-3 text-[11.5px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--m-primary)]" strokeWidth={1.9} />
                <span className="hidden lg:inline">ИИ</span>
              </button>
            </HintTooltip>
          )}

          <HintTooltip title="Настройки" shortcut="Ctrl+," side="bottom">
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Настройки"
              className={ICON_BTN_CLS}
            >
              <Settings className="h-3.5 w-3.5" strokeWidth={1.9} />
            </button>
          </HintTooltip>

          {onOpenExport && (
            <HintTooltip title="Экспортировать видео" side="bottom">
              <button
                type="button"
                onClick={onOpenExport}
                className="ui-cta ui-focus-ring ml-0.5 flex h-8 items-center gap-1.5 rounded-full px-4 text-[12px] font-semibold"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={2.2} />
                <span>Экспорт</span>
              </button>
            </HintTooltip>
          )}

          {windowControls}
        </div>
      </header>
    </div>
  );
}
