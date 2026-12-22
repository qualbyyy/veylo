import { Check } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ContextMenuModel } from '../core/contextMenu';

const VIEWPORT_MARGIN = 8;

export function ContextMenu({
  menu,
  onClose,
}: {
  menu: ContextMenuModel | null;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [position, setPosition] = useState({ x: menu?.x ?? 0, y: menu?.y ?? 0 });
  const [activeIndex, setActiveIndex] = useState(-1);

  const actionableIndices = menu
    ? menu.items
        .map((item, idx) => (item.kind === 'action' && !item.disabled ? idx : -1))
        .filter((idx) => idx >= 0)
    : [];

  useLayoutEffect(() => {
    if (!menu) return;
    setActiveIndex(-1);
    const el = menuRef.current;
    if (!el) {
      setPosition({ x: menu.x, y: menu.y });
      return;
    }
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
    setPosition({
      x: Math.min(Math.max(VIEWPORT_MARGIN, menu.x), maxX),
      y: Math.min(Math.max(VIEWPORT_MARGIN, menu.y), maxY),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (actionableIndices.length === 0) return;

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        setActiveIndex((prev) => {
          const pos = actionableIndices.indexOf(prev);
          return actionableIndices[(pos + 1) % actionableIndices.length];
        });
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        setActiveIndex((prev) => {
          const pos = actionableIndices.indexOf(prev);
          return actionableIndices[(pos <= 0 ? actionableIndices.length : pos) - 1];
        });
      } else if (event.key === 'Home') {
        event.preventDefault();
        event.stopPropagation();
        setActiveIndex(actionableIndices[0]);
      } else if (event.key === 'End') {
        event.preventDefault();
        event.stopPropagation();
        setActiveIndex(actionableIndices[actionableIndices.length - 1]);
      } else if (event.key === 'Enter' && activeIndex >= 0) {
        const item = menu.items[activeIndex];
        if (item && item.kind === 'action' && !item.disabled) {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
          item.onSelect();
        }
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        onCloseRef.current();
      }
    };
    const handleScrollOrResize = () => onCloseRef.current();

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [menu, activeIndex, actionableIndices]);

  if (!menu || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Контекстное меню"
      data-context-menu="true"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      style={{ left: position.x, top: position.y }}
      className="animate-menu-in fixed z-[110] min-w-[224px] max-w-[280px] rounded-[20px] bg-[var(--bg-modal)] p-1.5 text-paper-ink ui-surface-shadow"
    >
      {menu.items.map((item, idx) => {
        if (item.kind === 'separator') {
          return <div key={item.id} role="separator" className="my-1.5 h-px bg-ui-border-soft" />;
        }
        if (item.kind === 'header') {
          return (
            <div
              key={item.id}
              className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-paper-muted"
            >
              {item.label}
            </div>
          );
        }
        const isActive = idx === activeIndex;
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onMouseEnter={() => setActiveIndex(idx)}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
            className={`ui-focus-ring flex h-8 w-full items-center justify-between gap-4 rounded-xl px-3 text-left text-[12px] transition-colors disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent ${
              isActive && !item.disabled ? 'bg-paper-hover' : 'hover:bg-paper-hover'
            } ${item.danger ? 'text-paper-danger' : 'text-paper-ink'}`}
          >
            <span className="flex min-w-0 items-center gap-2 truncate">
              {item.checked !== undefined && (
                <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                  {item.checked && <Check className="h-3 w-3" strokeWidth={2.2} />}
                </span>
              )}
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
    </div>,
    document.body
  );
}
