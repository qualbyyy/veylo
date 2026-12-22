import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { APP_CONFIG } from '../../core/appConfig';
import { APP_VERSION, formatDiagnostics, getRuntimeDiagnostics } from '../../core/appInfo';
import { openExternalUrl } from '../../platform/io';
import { AppMark } from '../AppMark';
import { SettingsSection } from './SettingsPrimitives';

export function AboutTab() {
  const [copied, setCopied] = useState(false);
  const diag = getRuntimeDiagnostics();

  const handleCopyDiag = () => {
    const text = formatDiagnostics(diag);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      });
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <div className="flex items-center gap-4 rounded-[26px] bg-[var(--bg-panel)] p-6">
        <AppMark className="h-14 w-14 shrink-0" />
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h3 className="text-[18px] font-semibold tracking-tight text-paper-ink">
              {APP_CONFIG.name}
            </h3>
            <span className="rounded-full bg-[var(--m-primary-container)] px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--m-on-primary-container)]">
              v{APP_VERSION}
            </span>
          </div>
          <p className="mt-1 text-[12.5px] text-paper-muted">{APP_CONFIG.tagline}</p>
          {APP_CONFIG.repositoryUrl && (
            <button
              type="button"
              onClick={() => void openExternalUrl(APP_CONFIG.repositoryUrl)}
              className="mt-3 inline-flex items-center gap-1 rounded-full bg-ui-control px-3.5 py-1.5 text-[11.5px] font-medium text-paper-ink hover:bg-paper-hover"
            >
              <span>Репозиторий</span>
              <ExternalLink className="h-3 w-3" strokeWidth={1.85} />
            </button>
          )}
        </div>
      </div>

      <div className="rounded-[26px] bg-[var(--bg-panel)] p-5">
        <SettingsSection
          title="Диагностика среды"
          description="Без секретов и API-ключей — удобно прикладывать к баг-репортам."
        >
          <pre className="overflow-x-auto rounded-[18px] bg-[var(--bg-shell)] p-4 font-mono text-[10.5px] leading-relaxed text-paper-muted">
            {formatDiagnostics(diag)}
          </pre>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleCopyDiag}
              className="ui-press inline-flex items-center gap-1.5 rounded-full bg-ui-control px-4 py-2 text-[11.5px] font-medium text-paper-ink hover:bg-paper-hover"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[var(--m-primary)]" strokeWidth={2.2} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.85} />
              )}
              <span>{copied ? 'Скопировано' : 'Скопировать диагностику'}</span>
            </button>
          </div>
        </SettingsSection>
      </div>
    </div>
  );
}
