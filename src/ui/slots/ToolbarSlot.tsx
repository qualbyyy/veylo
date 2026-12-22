import {
  Flag,
  GripHorizontal,
  Hand,
  Maximize2,
  MousePointer2,
  Scissors,
  Search,
  SlidersHorizontal,
  Square,
  Type,
} from 'lucide-react';
import { addClip, addMarker } from '../../core/commands';
import { useSettingsStore, type ToolbarOrientation, type ToolbarPosition } from '../../core/settings';
import { useDocumentStore } from '../../core/store';
import type { ToolId } from '../../core/types';
import { playbackEngine } from '../../engine/playbackEngine';
import { HintTooltip } from '../HintTooltip';

const TOOLS: Array<{
  id: ToolId;
  label: string;
  shortcut: string;
  description: string;
  icon: typeof MousePointer2;
}> = [
  {
    id: 'select',
    label: 'Выделение',
    shortcut: 'V',
    description: 'Выбор, перетаскивание клипов по дорожкам и обрезка краёв',
    icon: MousePointer2,
  },
  {
    id: 'razor',
    label: 'Лезвие',
    shortcut: 'C',
    description: 'Разрезание клипа в месте клика на таймлайне',
    icon: Scissors,
  },
  {
    id: 'trim',
    label: 'Обрезка со сдвигом',
    shortcut: 'B',
    description: 'Тримминг краёв клипа с автоматическим сдвигом соседних клипов',
    icon: SlidersHorizontal,
  },
  {
    id: 'hand',
    label: 'Рука',
    shortcut: 'H',
    description: 'Прокрутка таймлайна и панорамирование предпросмотра',
    icon: Hand,
  },
  {
    id: 'zoom',
    label: 'Масштаб',
    shortcut: 'Z',
    description: 'Клик — приблизить, Alt+клик — отдалить',
    icon: Search,
  },
];

export function ToolbarSlot({
  position,
  orientation,
  onFitToView,
  onFloatingDragStart,
  className = '',
}: {
  position: ToolbarPosition;
  orientation: ToolbarOrientation;
  onFitToView: () => void;
  onFloatingDragStart?: (e: React.PointerEvent) => void;
  className?: string;
}) {
  const activeTool = useDocumentStore((s) => s.activeTool);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const isHorizontal = position === 'floating' && orientation === 'horizontal';
  const tipSide = position === 'right' ? 'left' : isHorizontal ? 'bottom' : 'right';

  const handleToggleOrientation = () => {
    if (position !== 'floating') return;
    void updateSettings({
      toolbarFloatingOrientation: orientation === 'horizontal' ? 'vertical' : 'horizontal',
    });
  };

  return (
    <aside
      aria-label="Панель инструментов"
      className={`flex shrink-0 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-1.5 ${
        isHorizontal ? 'flex-row' : 'w-[46px] flex-col'
      } ${className}`}
    >
      {position === 'floating' && (
        <HintTooltip
          title="Переместить панель"
          description="Двойной клик меняет ориентацию"
          side={tipSide}
        >
          <button
            type="button"
            aria-label="Переместить панель инструментов"
            onPointerDown={onFloatingDragStart}
            onDoubleClick={handleToggleOrientation}
            className="ui-focus-ring flex h-6 w-6 cursor-grab items-center justify-center rounded-md text-paper-muted hover:bg-paper-hover hover:text-paper-ink active:cursor-grabbing"
          >
            <GripHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </HintTooltip>
      )}

      {TOOLS.map((tool) => {
        const Icon = tool.icon;
        const active = activeTool === tool.id;
        return (
          <HintTooltip
            key={tool.id}
            title={tool.label}
            shortcut={tool.shortcut}
            description={tool.description}
            side={tipSide}
          >
            <button
              type="button"
              aria-label={tool.label}
              aria-pressed={active}
              onClick={() => setActiveTool(tool.id)}
              className={`ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                active
                  ? 'bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
                  : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </HintTooltip>
        );
      })}

      <div
        className={`bg-ui-border-soft ${isHorizontal ? 'mx-0.5 h-5 w-px' : 'my-0.5 h-px w-5'}`}
      />

      <HintTooltip
        title="Добавить титр"
        description="Создать текстовый слой в позиции курсора"
        side={tipSide}
      >
        <button
          type="button"
          aria-label="Добавить титр"
          onClick={() =>
            addClip({
              kind: 'title',
              startSec: playbackEngine.getTimeSec(),
              durationSec: 4,
              text: 'Новый титр',
            })
          }
          className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
        >
          <Type className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </HintTooltip>

      <HintTooltip
        title="Добавить цветовой фон"
        description="Создать фоновый слой в позиции курсора"
        side={tipSide}
      >
        <button
          type="button"
          aria-label="Добавить фон"
          onClick={() =>
            addClip({
              kind: 'color',
              startSec: playbackEngine.getTimeSec(),
              durationSec: 5,
              color: '#1e293b',
            })
          }
          className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
        >
          <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </HintTooltip>

      <HintTooltip
        title="Поставить маркер"
        shortcut="M"
        description="Отметить текущую позицию на таймлайне"
        side={tipSide}
      >
        <button
          type="button"
          aria-label="Поставить маркер"
          onClick={() => addMarker({ timeSec: playbackEngine.getTimeSec() })}
          className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
        >
          <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </HintTooltip>

      <div
        className={`bg-ui-border-soft ${isHorizontal ? 'mx-0.5 h-5 w-px' : 'my-0.5 h-px w-5'}`}
      />

      <HintTooltip
        title="Вписать кадр в окно"
        shortcut="Ctrl+0"
        description="Подогнать масштаб предпросмотра под размер окна"
        side={tipSide}
      >
        <button
          type="button"
          aria-label="Вписать кадр в окно"
          onClick={onFitToView}
          className="ui-press ui-focus-ring flex h-8 w-8 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
        >
          <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </HintTooltip>
    </aside>
  );
}
