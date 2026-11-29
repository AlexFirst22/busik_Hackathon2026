// The document wallet over the whole panel: "Add a document" reads a photo into fields (digitize.ts), the user checks
// and corrects every field, and only then it is kept, on this computer. The list shows each document with its validity.
// Values read from a photo are text nodes only.
import * as Dialog from '@radix-ui/react-dialog';
import { useRef, useState } from 'react';
import type { ProviderConfig } from '@src/store/settings';
import type { ModelRef } from '@src/store/types';
import { addDoc, DOC_KINDS, removeDoc, walletStorage } from '@src/store/wallet';
import type { DocKind, WalletDoc, WalletField } from '@src/store/wallet';
import { daysUntil, urgencyOf } from '@src/store/radar';
import { useStorage } from '@src/ui/hooks';
import { t } from '@src/ui/i18n';
import type { MessageKey } from '@src/ui/i18n';
import { ChevronIcon, CloseIcon, ImageIcon, SpinnerIcon, TrashIcon } from '@src/ui/icons';
import { digitize, NoVisionModel, scaledJpeg } from './digitize';

const NO_DOCS: WalletDoc[] = [];

const btn =
  'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium leading-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nb-accent disabled:opacity-40';
export const primaryBtn = `${btn} border border-nb-primary-border bg-nb-primary text-nb-on-primary hover:bg-nb-primary-hover`;
export const secondaryBtn = `${btn} border border-nb-border bg-nb-bg text-nb-fg hover:bg-nb-surface`;
export const inputCls =
  'w-full min-w-0 rounded-lg border border-nb-border bg-nb-bg px-2.5 py-1.5 text-[13px] text-nb-fg placeholder:text-nb-muted focus:border-nb-accent focus:outline-none focus:ring-1 focus:ring-nb-accent';

interface Draft {
  kind: DocKind;
  title: string;
  issued: string;
  expires: string;
  fields: WalletField[];
  thumb?: string;
}

/** The badge of a validity date: red when past, amber within 30 days, else gray. */
export function ExpiryBadge({ date }: { date: string }) {
  const today = new Date();
  const urgency = urgencyOf(date, today);
  const days = daysUntil(date, today);
  const tone =
    urgency === 'overdue'
      ? 'bg-nb-danger-soft text-nb-danger-text'
      : urgency === 'soon'
        ? 'bg-nb-warning-soft text-nb-warning-text'
        : 'bg-nb-surface text-nb-muted';
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${tone}`}>
      {urgency === 'overdue' ? t('wallet.expired', { date }) : t('wallet.validUntil', { date, days })}
    </span>
  );
}

export function WalletDrawer({
  open,
  onOpenChange,
  providers,
  keys,
  prefer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  providers: ProviderConfig[];
  keys: Record<string, string>;
  /** The conversation's model, tried first when it sees images. */
  prefer?: ModelRef | null;
}) {
  const docs = useStorage(walletStorage, NO_DOCS);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const read = async (file: File) => {
    setProblem(null);
    if (!file.type.startsWith('image/')) return setProblem(t('wallet.notImage'));
    setReading(true);
    try {
      const [big, thumb] = await Promise.all([scaledJpeg(file, 1600), scaledJpeg(file, 240, 0.7)]);
      const found = await digitize(
        { base64: big.base64, mediaType: 'image/jpeg', name: file.name },
        { providers, keys, prefer },
      );
      setDraft({
        kind: found.kind,
        title: found.title,
        issued: found.issued ?? '',
        expires: found.expires ?? '',
        fields: found.fields,
        thumb: thumb.url,
      });
    } catch (error) {
      setProblem(
        error instanceof NoVisionModel
          ? t('wallet.noVision')
          : t('wallet.failed', { reason: error instanceof Error ? error.message : String(error) }),
      );
    } finally {
      setReading(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    await addDoc({
      kind: draft.kind,
      title: draft.title,
      fields: draft.fields,
      ...(draft.issued ? { issued: draft.issued } : {}),
      ...(draft.expires ? { expires: draft.expires } : {}),
      ...(draft.thumb ? { thumb: draft.thumb } : {}),
    });
    setDraft(null);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Content className="nb-panel fixed inset-0 z-50 flex flex-col gap-3 overflow-y-auto p-4 text-sm focus:outline-none">
          <div className="flex items-center gap-2 pl-1">
            <Dialog.Title className="flex-1 text-2xl font-semibold tracking-tight">{t('wallet.title')}</Dialog.Title>
            <Dialog.Close
              className="flex size-8 items-center justify-center rounded-lg text-nb-muted hover:bg-nb-surface hover:text-nb-fg"
              aria-label={t('common.close')}>
              <CloseIcon size={18} />
            </Dialog.Close>
          </div>
          <Dialog.Description className="pl-1 text-xs text-nb-muted">{t('wallet.description')}</Dialog.Description>

          <input
            ref={picker}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void read(file);
            }}
          />
          {draft ? (
            <Review draft={draft} onChange={setDraft} onSave={() => void save()} onCancel={() => setDraft(null)} />
          ) : (
            <button
              type="button"
              disabled={reading}
              onClick={() => picker.current?.click()}
              className="flex items-center gap-3 rounded-2xl border border-dashed border-nb-border bg-nb-bg p-4 text-left hover:border-nb-accent hover:bg-nb-surface disabled:cursor-wait">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-nb-positive-faint text-nb-positive-text dark:bg-nb-positive-soft">
                {reading ? <SpinnerIcon size={20} className="motion-safe:animate-spin" /> : <ImageIcon size={20} />}
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-nb-fg">
                  {reading ? t('wallet.reading') : t('wallet.add')}
                </span>
                <span className="block text-xs text-nb-muted">{t('wallet.addHint')}</span>
              </span>
            </button>
          )}
          {problem ? (
            <p
              role="alert"
              className="rounded-lg border border-nb-warning-soft bg-nb-warning-faint px-3 py-2 text-xs text-nb-warning-text">
              {problem}
            </p>
          ) : null}

          {docs.length ? (
            <ul className="flex flex-col gap-2" aria-label={t('wallet.title')}>
              {docs.map(doc => (
                <DocCard key={doc.id} doc={doc} />
              ))}
            </ul>
          ) : !draft ? (
            <p className="px-1 text-xs text-nb-muted">{t('wallet.empty')}</p>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The form a read document comes back in: every field can be corrected, removed or added before it is kept. */
function Review({
  draft,
  onChange,
  onSave,
  onCancel,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const setField = (i: number, patch: Partial<WalletField>) =>
    set({ fields: draft.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-nb-border bg-nb-bg p-4 shadow-soft"
      onSubmit={e => {
        e.preventDefault();
        onSave();
      }}>
      <div className="flex items-start gap-3">
        {draft.thumb ? (
          <img src={draft.thumb} alt="" className="h-16 w-auto rounded-md border border-nb-border object-cover" />
        ) : null}
        <p className="rounded-lg bg-nb-warning-faint px-2.5 py-1.5 text-xs text-nb-warning-text">{t('wallet.check')}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 flex flex-col gap-1 text-xs font-medium">
          {t('wallet.docTitle')}
          <input className={inputCls} value={draft.title} onChange={e => set({ title: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          {t('wallet.kind')}
          <select className={inputCls} value={draft.kind} onChange={e => set({ kind: e.target.value as DocKind })}>
            {DOC_KINDS.map(k => (
              <option key={k} value={k}>
                {t(`wallet.kind.${k}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
        <span />
        <label className="flex flex-col gap-1 text-xs font-medium">
          {t('wallet.issued')}
          <input
            type="date"
            className={inputCls}
            value={draft.issued}
            onChange={e => set({ issued: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          {t('wallet.expires')}
          <input
            type="date"
            className={inputCls}
            value={draft.expires}
            onChange={e => set({ expires: e.target.value })}
          />
        </label>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs font-semibold text-nb-fg">{t('wallet.fields')}</legend>
        {draft.fields.map((f, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <input
              aria-label={t('wallet.fieldLabel')}
              className={`${inputCls} basis-2/5`}
              value={f.label}
              onChange={e => setField(i, { label: e.target.value, key: f.key || e.target.value })}
            />
            <input
              aria-label={t('wallet.fieldValue')}
              className={`${inputCls} basis-3/5`}
              value={f.value}
              onChange={e => setField(i, { value: e.target.value })}
            />
            <button
              type="button"
              aria-label={t('wallet.delete')}
              title={t('wallet.delete')}
              className="flex size-7 shrink-0 items-center justify-center rounded-lg text-nb-muted hover:bg-nb-surface hover:text-nb-danger-text"
              onClick={() => set({ fields: draft.fields.filter((_, j) => j !== i) })}>
              <TrashIcon size={14} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="self-start text-xs text-nb-link hover:underline"
          onClick={() => set({ fields: [...draft.fields, { key: '', label: '', value: '' }] })}>
          + {t('wallet.addField')}
        </button>
      </fieldset>
      <p className="text-[11px] text-nb-muted">{t('wallet.local')}</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primaryBtn}>
          {t('wallet.save')}
        </button>
        <button type="button" className={secondaryBtn} onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}

function DocCard({ doc }: { doc: WalletDoc }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-nb-border bg-nb-bg p-3 shadow-sm">
      <div className="flex items-start gap-3">
        {doc.thumb ? (
          <img src={doc.thumb} alt="" className="h-12 w-16 shrink-0 rounded-md border border-nb-border object-cover" />
        ) : (
          <span className="flex h-12 w-16 shrink-0 items-center justify-center rounded-md bg-nb-surface text-nb-muted">
            <ImageIcon size={18} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold text-nb-fg">{doc.title}</p>
          <p className="text-xs text-nb-muted">
            {t(`wallet.kind.${doc.kind}` as MessageKey)} · {t('wallet.fieldCount', { count: doc.fields.length })}
          </p>
          {doc.expires ? (
            <div className="mt-1">
              <ExpiryBadge date={doc.expires} />
            </div>
          ) : null}
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-label={t('wallet.fields')}
          className="flex size-7 items-center justify-center rounded-lg text-nb-muted hover:bg-nb-surface"
          onClick={() => setOpen(o => !o)}>
          <ChevronIcon size={14} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
        </button>
      </div>
      {open ? (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-nb-surface p-2.5 text-xs">
            {doc.issued ? (
              <>
                <dt className="text-nb-muted">{t('wallet.issued')}</dt>
                <dd>{doc.issued}</dd>
              </>
            ) : null}
            {doc.fields.map(f => (
              <div key={f.key} className="contents">
                <dt className="text-nb-muted">{f.label}</dt>
                <dd className="break-words">{f.value}</dd>
              </div>
            ))}
          </dl>
          {confirming ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="flex-1">{t('wallet.deleteConfirm')}</span>
              <button type="button" className="text-nb-danger-text underline" onClick={() => void removeDoc(doc.id)}>
                {t('wallet.delete')}
              </button>
              <button type="button" className="underline" onClick={() => setConfirming(false)}>
                {t('common.cancel')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="flex items-center gap-1 self-start text-xs text-nb-muted hover:text-nb-danger-text"
              onClick={() => setConfirming(true)}>
              <TrashIcon size={12} /> {t('wallet.delete')}
            </button>
          )}
        </>
      ) : null}
    </li>
  );
}
