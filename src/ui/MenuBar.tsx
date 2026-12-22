import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MenuBarActions, MenuBarState } from '../app/useMenuModel';
import {
  copyClips,
  cutClips,
  duplicateClips,
  hasClipboardClips,
  pasteClipsAtTime,
  splitClipAtTime,
} from '../core/commands';
import { useDocumentStore } from '../core/store';
import { playbackEngine } from '../engine/playbackEngine';

type MenuGroupId = 'file' | 'edit' | 'view' | 'help';

export function MenuBar({
  state,
  actions,
}: {
  state: MenuBarState;
  actions: MenuBarActions;
}) {
  const [openMenu, setOpenMenu] = useState<MenuGroupId | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openMenu]);

  const groups: Array<{
    id: MenuGroupId;
    label: string;
    items: Array<
      | {
          id: string;
          label: string;
          shortcut?: string;
          disabled?: boolean;
          checked?: boolean;
          onSelect: () => void;
        }
      | 'sep'
    >;
  }> = [
    {
      id: 'file',
      label: 'Файл',
      items: [
        { id: 'new', label: 'Новый проект', shortcut: 'Ctrl+N', onSelect: actions.onNew },
        { id: 'open', label: 'Открыть…', shortcut: 'Ctrl+O', onSelect: actions.onOpen },
        'sep',
        { id: 'save', label: 'Сохранить', shortcut: 'Ctrl+S', onSelect: actions.onSave },
        {
          id: 'saveAs',
          label: 'Сохранить как…',
          shortcut: 'Ctrl+Shift+S',
          onSelect: actions.onSaveAs,
        },
        ...(state.hasHomeScreen
          ? [
              'sep' as const,
              { id: 'home', label: 'На главный экран', onSelect: actions.onGoHome },
            ]
          : []),
      ],
    },
    {
      id: 'edit',
      label: 'Правка',
      items: [
        {
          id: 'undo',
          label: 'Отменить',
          shortcut: 'Ctrl+Z',
          disabled: !state.canUndo,
          onSelect: actions.onUndo,
        },
        {
          id: 'redo',
          label: 'Повторить',
          shortcut: 'Ctrl+Shift+Z',
          disabled: !state.canRedo,
          onSelect: actions.onRedo,
        },
        'sep',
        {
          id: 'cut',
          label: 'Вырезать клипы',
          shortcut: 'Ctrl+X',
          disabled: !state.hasSelection,
          onSelect: () => cutClips(useDocumentStore.getState().selectedClipIds),
        },
        {
          id: 'copy',
          label: 'Копировать клипы',
          shortcut: 'Ctrl+C',
          disabled: !state.hasSelection,
          onSelect: () => copyClips(useDocumentStore.getState().selectedClipIds),
        },
        {
          id: 'paste',
          label: 'Вставить клипы',
          shortcut: 'Ctrl+V',
          disabled: !hasClipboardClips(),
          onSelect: () => pasteClipsAtTime(playbackEngine.getTimeSec()),
        },
        {
          id: 'duplicate',
          label: 'Дублировать',
          shortcut: 'Ctrl+D',
          disabled: !state.hasSelection,
          onSelect: () => duplicateClips(useDocumentStore.getState().selectedClipIds),
        },
        'sep',
        {
          id: 'split',
          label: 'Разрезать в позиции курсора',
          shortcut: 'Ctrl+B',
          onSelect: () => {
            const st = useDocumentStore.getState();
            const t = playbackEngine.getTimeSec();
            const targetId =
              st.selectedClipIds[0] ??
              st.doc.clips.find((c) => c.startSec < t && t < c.startSec + c.durationSec)?.id;
            if (targetId) splitClipAtTime(targetId, t);
          },
        },
        { id: 'add', label: 'Добавить титр', onSelect: actions.onAddItem },
        {
          id: 'delete',
          label: 'Удалить выбранное',
          shortcut: 'Del',
          disabled: !state.hasSelection,
          onSelect: actions.onDeleteSelected,
        },
      ],
    },
    {
      id: 'view',
      label: 'Вид',
      items: [
        { id: 'zoomIn', label: 'Приблизить', shortcut: 'Ctrl++', onSelect: actions.onZoomIn },
        { id: 'zoomOut', label: 'Отдалить', shortcut: 'Ctrl+-', onSelect: actions.onZoomOut },
        { id: 'zoom100', label: 'Вписать кадр в окно', shortcut: 'Ctrl+0', onSelect: actions.onZoom100 },
        'sep',
        {
          id: 'left',
          label: 'Медиатека и эффекты',
          checked: state.showLeftPanel,
          onSelect: actions.onToggleLeftPanel,
        },
        {
          id: 'right',
          label: 'Инспектор',
          checked: state.showRightPanel,
          onSelect: actions.onToggleRightPanel,
        },
        ...(state.hasBottomPanel
          ? [
              {
                id: 'bottom',
                label: 'Таймлайн',
                shortcut: 'Ctrl+`',
                checked: state.showBottomPanel,
                onSelect: actions.onToggleBottomPanel,
              },
            ]
          : []),
      ],
    },
    {
      id: 'help',
      label: 'Справка',
      items: [
        {
          id: 'settings',
          label: 'Настройки…',
          shortcut: 'Ctrl+,',
          onSelect: actions.onOpenSettings,
        },
        { id: 'about', label: 'О программе', onSelect: actions.onOpenAbout },
      ],
    },
  ];

  return (
    <div ref={rootRef} role="menubar" aria-label="Главное меню" className="relative flex items-center gap-0.5">
      {groups.map((group) => {
        const isOpen = openMenu === group.id;
        return (
          <div key={group.id} className="relative">
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              onClick={() => setOpenMenu(isOpen ? null : group.id)}
              onMouseEnter={() => {
                if (openMenu) setOpenMenu(group.id);
              }}
              className={`ui-press ui-focus-ring h-7 rounded-full px-3 text-[12px] font-medium transition-colors ${
                isOpen
                  ? 'bg-[var(--m-primary-container)] text-[var(--m-on-primary-container)]'
                  : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
              }`}
            >
              {group.label}
            </button>
            {isOpen && (
              <div
                role="menu"
                aria-label={group.label}
                data-context-menu="true"
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                className="animate-menu-in absolute left-0 top-full z-[65] mt-1.5 min-w-[232px] rounded-[20px] bg-[var(--bg-modal)] p-1.5 ui-surface-shadow"
              >
                {group.items.map((item, idx) => {
                  if (item === 'sep') {
                    return <div key={`sep-${idx}`} role="separator" className="my-1.5 h-px bg-ui-border-soft" />;
                  }
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        setOpenMenu(null);
                        item.onSelect();
                      }}
                      className="ui-focus-ring flex h-8 w-full items-center justify-between gap-4 rounded-xl px-2.5 text-left text-[12px] text-paper-ink hover:bg-paper-hover disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent"
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate">
                        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                          {item.checked && <Check className="h-3 w-3" strokeWidth={2.2} />}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.shortcut && (
                        <span className="shrink-0 font-display text-[10px] text-paper-muted">
                          {item.shortcut}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
