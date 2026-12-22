import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyCachedThemeEarly } from './core/themes';
import './index.css';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { WebMobileGate } from './ui/WebMobileGate';

applyCachedThemeEarly();

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <WebMobileGate>
          <App />
        </WebMobileGate>
      </ErrorBoundary>
    </StrictMode>
  );
}

// Скрываем стартовый splash после монтирования React.
const splash = document.getElementById('timline-splash');
if (splash) {
  splash.classList.add('is-hidden');
  window.setTimeout(() => splash.remove(), 220);
}
