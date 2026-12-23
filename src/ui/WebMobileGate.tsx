import { BrandWordmark } from './BrandWordmark';
import { useEffect, useState, type ReactNode } from 'react';
import { Monitor } from 'lucide-react';
import { APP_CONFIG } from '../core/appConfig';
import { IS_WEB_DEMO, openExternalUrl } from '../platform/io';
import { AppMark } from './AppMark';

export const WEB_MOBILE_MIN_WIDTH = 768;

export function isBlockedWebViewport(width: number, isWebDemo: boolean): boolean {
  return isWebDemo && width < WEB_MOBILE_MIN_WIDTH;
}

export function WebMobileGate({ children }: { children: ReactNode }) {
  const [blocked, setBlocked] = useState(() =>
    typeof window !== 'undefined'
      ? isBlockedWebViewport(window.innerWidth, IS_WEB_DEMO && APP_CONFIG.features.webMobileGate)
      : false
  );

  useEffect(() => {
    if (!IS_WEB_DEMO || !APP_CONFIG.features.webMobileGate) return;
    const onResize = () => {
      setBlocked(isBlockedWebViewport(window.innerWidth, true));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!blocked) {
    return <>{children}</>;
  }

  return (
    <div className="flex h-screen w-screen flex-col items-center justify-center bg-[var(--bg-shell)] p-6 text-center text-paper-ink">
      <div className="w-full max-w-sm rounded-[28px] bg-[var(--bg-panel)] p-7">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[20px] bg-ui-control">
          <AppMark className="h-8 w-8" />
        </div>
        <h1 className="mt-4 text-[17px] font-semibold"><BrandWordmark className="h-[12px]" /> для компьютера</h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-paper-muted">
          Откройте редактор на экране шириной не менее {WEB_MOBILE_MIN_WIDTH} px для полноценной работы с панелями.
        </p>
        <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-ui-control px-3.5 py-1.5 text-[11px] font-medium text-paper-muted">
          <Monitor className="h-3.5 w-3.5" strokeWidth={1.85} />
          <span>Веб-демо</span>
        </div>
        {APP_CONFIG.repositoryUrl && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => void openExternalUrl(APP_CONFIG.repositoryUrl)}
              className="ui-press rounded-full bg-ui-control px-4 py-2 text-[11.5px] font-medium text-paper-ink hover:bg-paper-hover"
            >
              Репозиторий и релизы
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
