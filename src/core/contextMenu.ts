export type ContextMenuAction = {
  kind: 'action';
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  onSelect: () => void;
};

export type ContextMenuSeparator = {
  kind: 'separator';
  id: string;
};

export type ContextMenuHeader = {
  kind: 'header';
  id: string;
  label: string;
};

export type ContextMenuItem = ContextMenuAction | ContextMenuSeparator | ContextMenuHeader;

export interface ContextMenuModel {
  x: number;
  y: number;
  items: ContextMenuItem[];
}

export function runTextContextAction(
  el: HTMLInputElement | HTMLTextAreaElement,
  action: 'cut' | 'copy' | 'paste' | 'selectAll'
): void {
  el.focus();
  if (action === 'selectAll') {
    el.select();
    return;
  }
  if (action === 'copy' || action === 'cut') {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const text = el.value.slice(start, end);
    if (text && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    if (action === 'cut' && end > start && !el.readOnly && !el.disabled) {
      const next = el.value.slice(0, start) + el.value.slice(end);
      const setter = Object.getOwnPropertyDescriptor(
        el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
        'value'
      )?.set;
      setter?.call(el, next);
      el.setSelectionRange(start, start);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return;
  }
  if (action === 'paste' && !el.readOnly && !el.disabled) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      void navigator.clipboard
        .readText()
        .then((clip) => {
          const start = el.selectionStart ?? el.value.length;
          const end = el.selectionEnd ?? start;
          const next = el.value.slice(0, start) + clip + el.value.slice(end);
          const setter = Object.getOwnPropertyDescriptor(
            el instanceof HTMLTextAreaElement
              ? HTMLTextAreaElement.prototype
              : HTMLInputElement.prototype,
            'value'
          )?.set;
          setter?.call(el, next);
          const caret = start + clip.length;
          el.setSelectionRange(caret, caret);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        })
        .catch(() => {});
    }
  }
}

export function buildEditableContextMenu(
  el: HTMLInputElement | HTMLTextAreaElement,
  x: number,
  y: number
): ContextMenuModel {
  const hasSelection = (el.selectionEnd ?? 0) > (el.selectionStart ?? 0);
  const editable = !el.readOnly && !el.disabled;
  return {
    x,
    y,
    items: [
      {
        kind: 'action',
        id: 'cut',
        label: 'Вырезать',
        shortcut: 'Ctrl+X',
        disabled: !editable || !hasSelection,
        onSelect: () => runTextContextAction(el, 'cut'),
      },
      {
        kind: 'action',
        id: 'copy',
        label: 'Копировать',
        shortcut: 'Ctrl+C',
        disabled: !hasSelection,
        onSelect: () => runTextContextAction(el, 'copy'),
      },
      {
        kind: 'action',
        id: 'paste',
        label: 'Вставить',
        shortcut: 'Ctrl+V',
        disabled: !editable,
        onSelect: () => runTextContextAction(el, 'paste'),
      },
      { kind: 'separator', id: 'sep-1' },
      {
        kind: 'action',
        id: 'select-all',
        label: 'Выделить всё',
        shortcut: 'Ctrl+A',
        onSelect: () => runTextContextAction(el, 'selectAll'),
      },
    ],
  };
}

export interface ViewportContextMenuActions {
  canUndo: boolean;
  canRedo: boolean;
  canPaste?: boolean;
  onAddItem: () => void;
  onAddColor?: () => void;
  onPaste?: () => void;
  onFitView?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenSettings: () => void;
}

export function buildViewportContextMenu(
  x: number,
  y: number,
  actions: ViewportContextMenuActions
): ContextMenuModel {
  const items: ContextMenuItem[] = [
    {
      kind: 'action',
      id: 'add-item',
      label: 'Добавить титр',
      onSelect: actions.onAddItem,
    },
  ];
  if (actions.onAddColor) {
    items.push({
      kind: 'action',
      id: 'add-color',
      label: 'Добавить цветовой фон',
      onSelect: actions.onAddColor,
    });
  }
  if (actions.onPaste) {
    items.push({
      kind: 'action',
      id: 'paste',
      label: 'Вставить клипы',
      shortcut: 'Ctrl+V',
      disabled: !actions.canPaste,
      onSelect: actions.onPaste,
    });
  }
  if (actions.onFitView) {
    items.push(
      { kind: 'separator', id: 'sep-view' },
      {
        kind: 'action',
        id: 'fit-view',
        label: 'Вписать кадр в окно',
        shortcut: 'Ctrl+0',
        onSelect: actions.onFitView,
      }
    );
  }
  items.push(
    { kind: 'separator', id: 'sep-1' },
    {
      kind: 'action',
      id: 'undo',
      label: 'Отменить',
      shortcut: 'Ctrl+Z',
      disabled: !actions.canUndo,
      onSelect: actions.onUndo,
    },
    {
      kind: 'action',
      id: 'redo',
      label: 'Повторить',
      shortcut: 'Ctrl+Shift+Z',
      disabled: !actions.canRedo,
      onSelect: actions.onRedo,
    },
    { kind: 'separator', id: 'sep-2' },
    {
      kind: 'action',
      id: 'settings',
      label: 'Настройки…',
      shortcut: 'Ctrl+,',
      onSelect: actions.onOpenSettings,
    }
  );
  return { x, y, items };
}

export interface ClipContextMenuActions {
  clipName: string;
  count: number;
  muted: boolean;
  disabled: boolean;
  hasEffects: boolean;
  canSplit: boolean;
  onSplit: () => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onCut: () => void;
  onToggleMute: () => void;
  onToggleDisable: () => void;
  onResetEffects: () => void;
  onResetTransform: () => void;
  onRippleDelete: () => void;
  onDelete: () => void;
}

export function buildClipContextMenu(
  x: number,
  y: number,
  actions: ClipContextMenuActions
): ContextMenuModel {
  const title = actions.count > 1 ? `Выбрано клипов: ${actions.count}` : actions.clipName;
  return {
    x,
    y,
    items: [
      { kind: 'header', id: 'hdr-clip', label: title },
      {
        kind: 'action',
        id: 'clip-split',
        label: 'Разрезать в позиции курсора',
        shortcut: 'Ctrl+B',
        disabled: !actions.canSplit,
        onSelect: actions.onSplit,
      },
      {
        kind: 'action',
        id: 'clip-duplicate',
        label: 'Дублировать',
        shortcut: 'Ctrl+D',
        onSelect: actions.onDuplicate,
      },
      { kind: 'separator', id: 'sep-edit' },
      {
        kind: 'action',
        id: 'clip-cut',
        label: 'Вырезать',
        shortcut: 'Ctrl+X',
        onSelect: actions.onCut,
      },
      {
        kind: 'action',
        id: 'clip-copy',
        label: 'Копировать',
        shortcut: 'Ctrl+C',
        onSelect: actions.onCopy,
      },
      { kind: 'separator', id: 'sep-state' },
      {
        kind: 'action',
        id: 'clip-mute',
        label: actions.muted ? 'Включить звук клипа' : 'Выключить звук клипа',
        checked: actions.muted,
        onSelect: actions.onToggleMute,
      },
      {
        kind: 'action',
        id: 'clip-disable',
        label: actions.disabled ? 'Включить клип' : 'Скрыть клип',
        checked: actions.disabled,
        onSelect: actions.onToggleDisable,
      },
      {
        kind: 'action',
        id: 'clip-reset-fx',
        label: 'Сбросить эффекты',
        disabled: !actions.hasEffects,
        onSelect: actions.onResetEffects,
      },
      {
        kind: 'action',
        id: 'clip-reset-tr',
        label: 'Сбросить трансформацию',
        onSelect: actions.onResetTransform,
      },
      { kind: 'separator', id: 'sep-del' },
      {
        kind: 'action',
        id: 'clip-ripple-del',
        label: 'Удалить со сдвигом',
        shortcut: 'Shift+Del',
        danger: true,
        onSelect: actions.onRippleDelete,
      },
      {
        kind: 'action',
        id: 'clip-del',
        label: 'Удалить',
        shortcut: 'Del',
        danger: true,
        onSelect: actions.onDelete,
      },
    ],
  };
}

export interface TrackContextMenuActions {
  trackName: string;
  muted: boolean;
  solo: boolean;
  hidden: boolean;
  locked: boolean;
  canDelete: boolean;
  isAudio: boolean;
  onAddVideoTrack: () => void;
  onAddOverlayTrack: () => void;
  onAddAudioTrack: () => void;
  onToggleMute: () => void;
  onToggleSolo: () => void;
  onToggleHidden: () => void;
  onToggleLocked: () => void;
  onDeleteTrack: () => void;
}

export function buildTrackContextMenu(
  x: number,
  y: number,
  actions: TrackContextMenuActions
): ContextMenuModel {
  const items: ContextMenuItem[] = [
    { kind: 'header', id: 'hdr-track', label: actions.trackName },
    {
      kind: 'action',
      id: 'trk-mute',
      label: 'Заглушить дорожку',
      checked: actions.muted,
      onSelect: actions.onToggleMute,
    },
    {
      kind: 'action',
      id: 'trk-solo',
      label: 'Соло дорожки',
      checked: actions.solo,
      onSelect: actions.onToggleSolo,
    },
  ];
  if (!actions.isAudio) {
    items.push({
      kind: 'action',
      id: 'trk-hide',
      label: 'Скрыть дорожку',
      checked: actions.hidden,
      onSelect: actions.onToggleHidden,
    });
  }
  items.push(
    {
      kind: 'action',
      id: 'trk-lock',
      label: 'Заблокировать дорожку',
      checked: actions.locked,
      onSelect: actions.onToggleLocked,
    },
    { kind: 'separator', id: 'sep-add' },
    {
      kind: 'action',
      id: 'trk-add-v',
      label: 'Добавить видеодорожку',
      onSelect: actions.onAddVideoTrack,
    },
    {
      kind: 'action',
      id: 'trk-add-o',
      label: 'Добавить дорожку титров',
      onSelect: actions.onAddOverlayTrack,
    },
    {
      kind: 'action',
      id: 'trk-add-a',
      label: 'Добавить аудиодорожку',
      onSelect: actions.onAddAudioTrack,
    },
    { kind: 'separator', id: 'sep-del' },
    {
      kind: 'action',
      id: 'trk-del',
      label: 'Удалить дорожку',
      danger: true,
      disabled: !actions.canDelete,
      onSelect: actions.onDeleteTrack,
    }
  );
  return { x, y, items };
}

export interface TimelineLaneContextMenuActions {
  canPaste: boolean;
  onPasteHere: () => void;
  onAddTitleHere: () => void;
  onAddColorHere: () => void;
  onAddMarkerHere: () => void;
  onZoomToFit: () => void;
}

export function buildTimelineLaneContextMenu(
  x: number,
  y: number,
  actions: TimelineLaneContextMenuActions
): ContextMenuModel {
  return {
    x,
    y,
    items: [
      {
        kind: 'action',
        id: 'lane-paste',
        label: 'Вставить сюда',
        shortcut: 'Ctrl+V',
        disabled: !actions.canPaste,
        onSelect: actions.onPasteHere,
      },
      { kind: 'separator', id: 'sep-1' },
      {
        kind: 'action',
        id: 'lane-title',
        label: 'Добавить титр здесь',
        onSelect: actions.onAddTitleHere,
      },
      {
        kind: 'action',
        id: 'lane-color',
        label: 'Добавить цветовой фон здесь',
        onSelect: actions.onAddColorHere,
      },
      {
        kind: 'action',
        id: 'lane-marker',
        label: 'Поставить маркер здесь',
        shortcut: 'M',
        onSelect: actions.onAddMarkerHere,
      },
      { kind: 'separator', id: 'sep-2' },
      {
        kind: 'action',
        id: 'lane-fit',
        label: 'Вписать весь монтаж',
        shortcut: 'Shift+Z',
        onSelect: actions.onZoomToFit,
      },
    ],
  };
}

export interface MediaAssetContextMenuActions {
  assetName: string;
  onAddToTimeline: () => void;
  onDelete: () => void;
}

export function buildMediaAssetContextMenu(
  x: number,
  y: number,
  actions: MediaAssetContextMenuActions
): ContextMenuModel {
  return {
    x,
    y,
    items: [
      { kind: 'header', id: 'hdr-asset', label: actions.assetName },
      {
        kind: 'action',
        id: 'asset-add',
        label: 'Добавить на таймлайн',
        onSelect: actions.onAddToTimeline,
      },
      { kind: 'separator', id: 'sep-1' },
      {
        kind: 'action',
        id: 'asset-del',
        label: 'Удалить из медиатеки',
        danger: true,
        onSelect: actions.onDelete,
      },
    ],
  };
}
