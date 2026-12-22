import { APP_CONFIG } from './appConfig';

export type ShortcutCategory = 'file' | 'edit' | 'playback' | 'view' | 'tools';

export type ShortcutActionId =
  | 'file.new'
  | 'file.open'
  | 'file.save'
  | 'file.saveAs'
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.delete'
  | 'edit.rippleDelete'
  | 'edit.copy'
  | 'edit.cut'
  | 'edit.paste'
  | 'edit.splitAtPlayhead'
  | 'edit.duplicate'
  | 'edit.addMarker'
  | 'playback.toggle'
  | 'playback.shuttleReverse'
  | 'playback.shuttlePause'
  | 'playback.shuttleForward'
  | 'playback.stepBack'
  | 'playback.stepForward'
  | 'playback.jumpStart'
  | 'playback.jumpEnd'
  | 'view.zoomIn'
  | 'view.zoomOut'
  | 'view.zoom100'
  | 'view.timelineZoomToFit'
  | 'view.togglePanels'
  | 'view.toggleBottomPanel'
  | 'app.openSettings'
  | 'app.commandBar'
  | 'tool.select'
  | 'tool.razor'
  | 'tool.trim'
  | 'tool.hand'
  | 'tool.zoom';

export interface ShortcutDefinition {
  id: ShortcutActionId;
  label: string;
  category: ShortcutCategory;
  defaultCombo: string;
  altCombos?: string[];
  editable?: boolean;
  note?: string;
}

export const SHORTCUT_CATEGORY_LABELS: Record<ShortcutCategory, string> = {
  file: 'Файл',
  edit: 'Монтаж и правка',
  playback: 'Воспроизведение',
  view: 'Вид и настройки',
  tools: 'Инструменты',
};

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  {
    id: 'file.new',
    label: 'Новый проект',
    category: 'file',
    defaultCombo: 'Ctrl+KeyN',
  },
  {
    id: 'file.open',
    label: `Открыть проект (.${APP_CONFIG.fileExtension})`,
    category: 'file',
    defaultCombo: 'Ctrl+KeyO',
  },
  {
    id: 'file.save',
    label: 'Сохранить проект',
    category: 'file',
    defaultCombo: 'Ctrl+KeyS',
  },
  {
    id: 'file.saveAs',
    label: 'Сохранить проект как…',
    category: 'file',
    defaultCombo: 'Ctrl+Shift+KeyS',
  },
  {
    id: 'edit.undo',
    label: 'Отменить действие',
    category: 'edit',
    defaultCombo: 'Ctrl+KeyZ',
  },
  {
    id: 'edit.redo',
    label: 'Повторить действие',
    category: 'edit',
    defaultCombo: 'Ctrl+Shift+KeyZ',
    altCombos: ['Ctrl+KeyY'],
  },
  {
    id: 'edit.delete',
    label: 'Удалить выбранные клипы',
    category: 'edit',
    defaultCombo: 'Delete',
    altCombos: ['Backspace'],
  },
  {
    id: 'edit.rippleDelete',
    label: 'Удалить с риплом (со сдвигом)',
    category: 'edit',
    defaultCombo: 'Shift+Delete',
    altCombos: ['Shift+Backspace'],
  },
  {
    id: 'edit.copy',
    label: 'Копировать выбранные клипы',
    category: 'edit',
    defaultCombo: 'Ctrl+KeyC',
  },
  {
    id: 'edit.cut',
    label: 'Вырезать выбранные клипы',
    category: 'edit',
    defaultCombo: 'Ctrl+KeyX',
  },
  {
    id: 'edit.paste',
    label: 'Вставить клипы на playhead',
    category: 'edit',
    defaultCombo: 'Ctrl+KeyV',
  },
  {
    id: 'edit.splitAtPlayhead',
    label: 'Разрезать клип на playhead',
    category: 'edit',
    defaultCombo: 'Ctrl+KeyB',
  },
  {
    id: 'edit.duplicate',
    label: 'Дублировать выбранные клипы',
    category: 'edit',
    defaultCombo: 'Ctrl+KeyD',
  },
  {
    id: 'edit.addMarker',
    label: 'Добавить маркер на playhead',
    category: 'edit',
    defaultCombo: 'KeyM',
  },
  {
    id: 'playback.toggle',
    label: 'Воспроизвести / пауза',
    category: 'playback',
    defaultCombo: 'Space',
  },
  {
    id: 'playback.shuttleReverse',
    label: 'Шаттл назад (J)',
    category: 'playback',
    defaultCombo: 'KeyJ',
  },
  {
    id: 'playback.shuttlePause',
    label: 'Пауза (K)',
    category: 'playback',
    defaultCombo: 'KeyK',
  },
  {
    id: 'playback.shuttleForward',
    label: 'Шаттл вперёд / ускорение (L)',
    category: 'playback',
    defaultCombo: 'KeyL',
  },
  {
    id: 'playback.stepBack',
    label: 'Назад на 1 кадр',
    category: 'playback',
    defaultCombo: 'ArrowLeft',
  },
  {
    id: 'playback.stepForward',
    label: 'Вперёд на 1 кадр',
    category: 'playback',
    defaultCombo: 'ArrowRight',
  },
  {
    id: 'playback.jumpStart',
    label: 'В начало таймлайна',
    category: 'playback',
    defaultCombo: 'Home',
  },
  {
    id: 'playback.jumpEnd',
    label: 'В конец таймлайна',
    category: 'playback',
    defaultCombo: 'End',
  },
  {
    id: 'view.zoomIn',
    label: 'Увеличить масштаб предпросмотра',
    category: 'view',
    defaultCombo: 'Ctrl+Equal',
  },
  {
    id: 'view.zoomOut',
    label: 'Уменьшить масштаб предпросмотра',
    category: 'view',
    defaultCombo: 'Ctrl+Minus',
  },
  {
    id: 'view.zoom100',
    label: 'Масштаб предпросмотра 100%',
    category: 'view',
    defaultCombo: 'Ctrl+Digit0',
  },
  {
    id: 'view.timelineZoomToFit',
    label: 'Вписать весь монтаж в таймлайн',
    category: 'view',
    defaultCombo: 'Shift+KeyZ',
  },
  {
    id: 'view.togglePanels',
    label: 'Скрыть / показать боковые панели',
    category: 'view',
    defaultCombo: 'Tab',
  },
  {
    id: 'view.toggleBottomPanel',
    label: 'Показать / скрыть таймлайн',
    category: 'view',
    defaultCombo: 'Ctrl+Backquote',
  },
  {
    id: 'app.openSettings',
    label: 'Открыть настройки',
    category: 'view',
    defaultCombo: 'Ctrl+Comma',
  },
  {
    id: 'app.commandBar',
    label: 'Командная строка ИИ',
    category: 'view',
    defaultCombo: 'Ctrl+KeyK',
  },
  {
    id: 'tool.select',
    label: 'Выделение (Select)',
    category: 'tools',
    defaultCombo: 'KeyV',
  },
  {
    id: 'tool.razor',
    label: 'Лезвие / резка (Razor)',
    category: 'tools',
    defaultCombo: 'KeyC',
  },
  {
    id: 'tool.trim',
    label: 'Обрезка (Trim)',
    category: 'tools',
    defaultCombo: 'KeyB',
  },
  {
    id: 'tool.hand',
    label: 'Рука (Hand)',
    category: 'tools',
    defaultCombo: 'KeyH',
  },
  {
    id: 'tool.zoom',
    label: 'Масштаб (Zoom)',
    category: 'tools',
    defaultCombo: 'KeyZ',
  },
];

const BARE_MODIFIER_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
]);

const CODE_LABELS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Quote: "'",
  Semicolon: ';',
  Slash: '/',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Space: 'Space',
  Tab: 'Tab',
  Delete: 'Del',
  Backspace: 'Backspace',
  ArrowLeft: '←',
  ArrowRight: '→',
  Home: 'Home',
  End: 'End',
};

export type ShortcutKeyEventLike = Pick<
  KeyboardEvent,
  'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
>;

export function eventToShortcutCombo(event: ShortcutKeyEventLike): string | null {
  if (!event.code || BARE_MODIFIER_CODES.has(event.code)) {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(event.code);
  return parts.join('+');
}

export function formatShortcutCombo(combo: string): string {
  if (!combo) return '—';
  return combo
    .split('+')
    .map((part) => {
      if (part.startsWith('Key')) return part.slice(3);
      if (part.startsWith('Digit')) return part.slice(5);
      return CODE_LABELS[part] ?? part;
    })
    .join('+');
}

export function getEffectiveShortcut(
  actionId: ShortcutActionId,
  overrides?: Record<string, string>
): string {
  const def = SHORTCUT_DEFINITIONS.find((d) => d.id === actionId);
  if (!def) return '';
  if (def.editable === false) return def.defaultCombo;
  const custom = overrides?.[actionId];
  return typeof custom === 'string' && custom.length > 0 ? custom : def.defaultCombo;
}

export function matchShortcut(
  event: ShortcutKeyEventLike,
  overrides?: Record<string, string>
): ShortcutActionId | null {
  const combo = eventToShortcutCombo(event);
  if (!combo) return null;

  for (const def of SHORTCUT_DEFINITIONS) {
    const primary = getEffectiveShortcut(def.id, overrides);
    if (primary === combo) {
      return def.id;
    }
    const isOverridden = def.editable !== false && Boolean(overrides?.[def.id]);
    if (!isOverridden && def.altCombos?.includes(combo)) {
      return def.id;
    }
  }
  return null;
}

export function findShortcutConflict(
  actionId: ShortcutActionId,
  combo: string,
  overrides?: Record<string, string>
): ShortcutDefinition | null {
  if (!combo) return null;
  for (const def of SHORTCUT_DEFINITIONS) {
    if (def.id === actionId) continue;
    const primary = getEffectiveShortcut(def.id, overrides);
    if (primary === combo) {
      return def;
    }
    const isOverridden = def.editable !== false && Boolean(overrides?.[def.id]);
    if (!isOverridden && def.altCombos?.includes(combo)) {
      return def;
    }
  }
  return null;
}
