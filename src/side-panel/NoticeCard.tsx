import type { ReactNode } from 'react';
import { t } from '@src/ui/i18n';
import { CloseIcon } from '@src/ui/icons';

export function NoticeCard({
  title,
  children,
  action,
  onClose,
  alert,
}: {
  title: string;
  children: ReactNode;
  action?: { label: string; run: () => void };
  onClose?: () => void;
  alert?: boolean;
}) {
  return (
    <section
      role={alert ? 'alert' : undefined}
      aria-label={title}
      className="flex flex-col gap-1.5 rounded-2xl border border-nb-border bg-nb-bg p-3.5 text-sm shadow-soft">
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 font-semibold text-nb-fg">{title}</h2>
        {onClose ? (
          <button
            type="button"
            aria-label={t('common.close')}
            className="-m-1 rounded p-1 text-nb-muted hover:bg-nb-surface hover:text-nb-fg"
            onClick={onClose}>
            <CloseIcon size={12} />
          </button>
        ) : null}
      </div>
      <p className="leading-relaxed text-nb-muted">{children}</p>
      {action ? (
        <div className="pt-1">
          <button
            type="button"
            className="rounded-lg border border-nb-primary-border bg-nb-primary px-3 py-1.5 text-xs font-medium text-nb-on-primary shadow-sm transition-colors hover:bg-nb-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nb-accent"
            onClick={action.run}>
            {action.label}
          </button>
        </div>
      ) : null}
    </section>
  );
}
