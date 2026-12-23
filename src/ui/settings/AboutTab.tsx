import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { APP_CONFIG } from '../../core/appConfig';
import { APP_VERSION, formatDiagnostics, getRuntimeDiagnostics } from '../../core/appInfo';
import { openExternalUrl } from '../../platform/io';
import { BrandWordmark } from '../BrandWordmark';

export function AboutTab() {
  const [copied, setCopied] = useState(false);
  const diag = getRuntimeDiagnostics();

  const handleCopyDiag = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(formatDiagnostics(diag)).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      });
    }
  };

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      <section className="rounded-[26px] bg-[var(--bg-panel)] p-6 sm:p-7">
        <img src="./veylo-project.svg" alt="" className="h-16 w-16 rounded-[18px]" />
        <h3 className="mt-5 text-paper-ink"><BrandWordmark className="h-[19px]" /></h3>
        <p className="mt-1 text-[13px] leading-relaxed text-paper-muted">Видеоредактор для ваших идей</p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <span className="rounded-full bg-[var(--m-primary-container)] px-3 py-1.5 text-[11px] font-medium text-[var(--m-on-primary-container)]">Версия {APP_VERSION}</span>
          {APP_CONFIG.repositoryUrl && (
            <button type="button" onClick={() => void openExternalUrl(APP_CONFIG.repositoryUrl)} className="ui-press inline-flex items-center gap-1.5 rounded-full bg-ui-control px-3.5 py-1.5 text-[11.5px] font-medium text-paper-ink hover:bg-paper-hover">
              Репозиторий <ExternalLink className="h-3 w-3" strokeWidth={1.85} />
            </button>
          )}
        </div>
      </section>

      <section className="rounded-[26px] bg-[var(--bg-panel)] p-6 sm:p-7">
        <h3 className="text-[17px] font-semibold text-paper-ink">Диагностика</h3>
        <p className="mt-1 text-[12px] leading-relaxed text-paper-muted">Эти сведения помогут разобраться с проблемой. API-ключи и секреты не включены.</p>
        <dl className="mt-5 overflow-hidden rounded-[18px] bg-[var(--bg-shell)] px-4 py-1">
          {[
            ['Среда', diag.runtime],
            ['Платформа', diag.platform],
            ['Язык', diag.language],
            ['Окно', `${diag.viewport} · ${diag.devicePixelRatio}×`],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-[12px]">
              <dt className="text-paper-muted">{label}</dt>
              <dd className="min-w-0 break-all text-right text-paper-ink">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-paper-muted">Полные данные скопируются вместе с User-Agent</span>
          <button type="button" onClick={handleCopyDiag} className="ui-press inline-flex items-center gap-2 rounded-full bg-[var(--m-primary-container)] px-4 py-2.5 text-[12px] font-medium text-[var(--m-on-primary-container)] hover:brightness-110">
            {copied ? <Check className="h-4 w-4" strokeWidth={2} /> : <Copy className="h-4 w-4" strokeWidth={1.85} />}
            {copied ? 'Скопировано' : 'Скопировать'}
          </button>
        </div>
      </section>
    </div>
  );
}
