import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { applyThemeToDom } from '../src/core/themes';
import { ErrorBoundary } from '../src/ui/ErrorBoundary';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('App boot smoke & ErrorBoundary', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('mounts <App /> without console errors and renders workspace slots', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      root.render(<App />);
    });

    // На старте открыт полноэкранный HomeScreen — проверяем переход во встроенные настройки.
    const settingsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Настройки'
    );
    expect(settingsBtn).toBeDefined();
    await act(async () => {
      settingsBtn?.click();
    });
    expect(container.querySelector('[data-testid="home-settings-view"]')).not.toBeNull();
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    // Переходим к рабочей области.
    const enterBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('К рабочей области')
    );
    expect(enterBtn).toBeDefined();
    await act(async () => {
      enterBtn?.click();
    });

    expect(container.querySelector('[aria-label="Панель инструментов"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Медиатека и эффекты"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Окно предпросмотра"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Инспектор свойств"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Таймлайн"]')).not.toBeNull();
    expect(errSpy).not.toHaveBeenCalled();

    applyThemeToDom({ themeId: 'studio', uiScale: 110 });
    expect(document.documentElement.dataset.theme).toBe('studio');
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.100');
  });

  it('ErrorBoundary catches render errors and recovers on reset', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    function Bomb() {
      if (shouldThrow) throw new Error('boom-test');
      return <div data-testid="ok">Recovered</div>;
    }

    act(() => {
      root.render(
        <ErrorBoundary>
          <Bomb />
        </ErrorBoundary>
      );
    });

    expect(container.textContent).toContain('boom-test');
    expect(errSpy).toHaveBeenCalled();

    shouldThrow = false;
    const resetBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Вернуться к работе')
    );
    expect(resetBtn).toBeDefined();

    act(() => {
      resetBtn?.click();
    });

    expect(container.querySelector('[data-testid="ok"]')?.textContent).toBe('Recovered');
  });
});
