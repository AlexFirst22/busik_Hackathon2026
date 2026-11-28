// While the agent works through the steps of a plan, the composer folds into this bar, so the steps have the room.
// The bar opens the composer again, and keeps Stop within reach; an open composer has a line to fold it back.
import { t } from '@src/ui/i18n';

const pill = 'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium shadow-sm transition-colors';

function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" width={13} height={13} aria-hidden fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronIcon({ up }: { up: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={13} height={13} aria-hidden fill="none" stroke="currentColor" strokeWidth={2}>
      <path d={up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The folded composer: open it to write, or stop the run. */
export function ComposerBar({ onOpen, onStop, active }: { onOpen: () => void; onStop: () => void; active: boolean }) {
  return (
    <div className="flex items-center gap-2 border-t border-nb-border/60 px-3 py-2">
      <button
        type="button"
        aria-expanded={false}
        className={`${pill} flex-1 justify-center border border-nb-border bg-nb-bg text-nb-fg hover:bg-nb-surface`}
        onClick={onOpen}>
        <PencilIcon />
        <span>{t('composer.open')}</span>
        <ChevronIcon up />
      </button>
      {active ? (
        <button type="button" className={`${pill} bg-nb-danger text-white hover:bg-nb-danger/90`} onClick={onStop}>
          <span aria-hidden className="size-2.5 rounded-[2px] bg-white" />
          <span>{t('composer.stop')}</span>
        </button>
      ) : null}
    </div>
  );
}

/** Above an open composer during a plan: folds it back. */
export function FoldComposer({ onFold }: { onFold: () => void }) {
  return (
    <div className="flex justify-center px-3 pt-1">
      <button
        type="button"
        aria-expanded
        className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-nb-muted hover:bg-nb-surface hover:text-nb-fg"
        onClick={onFold}>
        <ChevronIcon up={false} />
        <span>{t('composer.fold')}</span>
      </button>
    </div>
  );
}
