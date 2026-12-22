import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, RefreshCw } from 'lucide-react';

export function AIModelField({
  value,
  placeholder,
  quickModels,
  fetchedModels,
  isFetching,
  fetchError,
  onChange,
  onFetch,
}: {
  value: string;
  placeholder: string;
  quickModels: string[];
  fetchedModels: string[];
  isFetching: boolean;
  fetchError: string | null;
  onChange: (model: string) => void;
  onFetch: () => void;
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDropdownOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [dropdownOpen]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-paper-muted">Модель</span>
        {fetchedModels.length > 0 && (
          <span className="text-[10px] text-paper-muted">
            Загружено: {fetchedModels.length}
          </span>
        )}
      </div>

      <div ref={dropdownRef} className="relative flex items-center gap-1.5">
        <div className="relative flex flex-1 items-center">
          <input
            type="text"
            value={value}
            spellCheck={false}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            className="ui-field h-9 w-full rounded-full pl-3.5 pr-9 text-[12px] text-paper-ink outline-none"
          />
          {fetchedModels.length > 0 && (
            <button
              type="button"
              onClick={() => setDropdownOpen((open) => !open)}
              aria-label="Выбрать из загруженных моделей"
              className="absolute right-1.5 flex h-6 w-6 items-center justify-center rounded-full text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${dropdownOpen ? 'rotate-180' : ''}`}
                strokeWidth={1.75}
              />
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={isFetching}
          onClick={() => {
            onFetch();
            setDropdownOpen(true);
          }}
          className="ui-press ui-focus-ring flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ui-control px-3.5 text-[11.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-paper-muted ${isFetching ? 'animate-spin' : ''}`}
            strokeWidth={1.85}
          />
          <span>{isFetching ? 'Загрузка…' : 'Обновить'}</span>
        </button>

        {dropdownOpen && fetchedModels.length > 0 && (
          <div className="animate-menu-in absolute left-0 right-0 top-full z-30 mt-1.5 max-h-48 overflow-y-auto rounded-[20px] bg-[var(--bg-modal)] p-1.5 ui-surface-shadow">
            {fetchedModels.map((modelId) => {
              const active = modelId === value;
              return (
                <button
                  key={modelId}
                  type="button"
                  onClick={() => {
                    onChange(modelId);
                    setDropdownOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left text-[11.5px] ${
                    active
                      ? 'bg-[var(--m-primary-container)] font-semibold text-[var(--m-on-primary-container)]'
                      : 'text-paper-ink hover:bg-paper-hover'
                  }`}
                >
                  <span className="truncate">{modelId}</span>
                  {active && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0"
                      strokeWidth={2.2}
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {quickModels.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {quickModels.map((modelId) => {
            const active = value === modelId;
            return (
              <button
                key={modelId}
                type="button"
                onClick={() => onChange(modelId)}
                className={`ui-focus-ring rounded-full px-3 py-1 text-[10.5px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--m-primary-container)] font-semibold text-[var(--m-on-primary-container)]'
                    : 'bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                }`}
              >
                {modelId}
              </button>
            );
          })}
        </div>
      )}

      {fetchError && (
        <div className="rounded-[16px] bg-paper-danger/12 px-3.5 py-2 text-[11px] text-paper-danger">
          {fetchError}
        </div>
      )}
    </div>
  );
}
