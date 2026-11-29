// The deadline radar over the whole panel: every date the user should not miss, nearest first, in three groups
// (overdue, the next 30 days, later). Each item can start its task ("Do it now"), go to any calendar app as an .ics
// file, or be removed. Titles, places and tasks are text nodes only.
import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { addEvent, eventsStorage, radarItems, removeEvent, toIcs } from '@src/store/radar';
import type { RadarEvent, RadarItem, Urgency } from '@src/store/radar';
import { walletStorage } from '@src/store/wallet';
import type { WalletDoc } from '@src/store/wallet';
import { profileStorage } from '@src/store/profile';
import { countryCode, countryName } from '@src/store/countries';
import { useStorage } from '@src/ui/hooks';
import { currentLanguage, t } from '@src/ui/i18n';
import type { MessageKey } from '@src/ui/i18n';
import { CalendarIcon, CloseIcon, TrashIcon } from '@src/ui/icons';
import { inputCls, primaryBtn, secondaryBtn } from './Wallet';

const NO_DOCS: WalletDoc[] = [];
const NO_EVENTS: RadarEvent[] = [];

/** A document's expiry as a radar item: its title and the task that renews it, in the user's country. */
export function expiryTask(doc: WalletDoc, country?: string): { title: string; prompt: string } {
  return {
    title: t('radar.expires', { title: doc.title }),
    prompt: t('radar.expiryPrompt', { title: doc.title, date: doc.expires ?? '', country: country || 'Slovakia' }),
  };
}

/**
 * The task of a date that came without one (the agent's add_event, a date the user added): get ready for it on the
 * official sites, in the user's country. Every item on the radar can so be started with Do it now.
 */
export function eventTask(event: Pick<RadarEvent, 'title' | 'date' | 'time' | 'place'>, country?: string): string {
  const when = event.time ? `${event.date} ${event.time}` : event.date;
  return t('radar.eventPrompt', {
    title: event.title,
    date: when,
    place: event.place ? `, ${event.place}` : '',
    country: country || 'Slovakia',
  });
}

/** The radar's items, live from the wallet and the stored events. */
export function useRadar(today = new Date()): RadarItem[] {
  const docs = useStorage(walletStorage, NO_DOCS);
  const events = useStorage(eventsStorage, NO_EVENTS);
  const profile = useStorage(profileStorage, {});
  const code = countryCode(profile.current_country?.value);
  const country = code ? countryName(code, 'en') : profile.current_country?.value;
  return radarItems(docs, events, today, doc => expiryTask(doc, country)).map(item =>
    item.prompt ? item : { ...item, prompt: eventTask(item, country) },
  );
}

/** Overdue and within 30 days: the number on the header's calendar button. */
export function urgentCount(items: RadarItem[]): number {
  return items.filter(i => i.urgency !== 'later').length;
}

const GROUPS: Array<{ urgency: Urgency; label: MessageKey; tone: string }> = [
  { urgency: 'overdue', label: 'radar.overdue', tone: 'text-nb-danger-text' },
  { urgency: 'soon', label: 'radar.soon', tone: 'text-nb-warning-text' },
  { urgency: 'later', label: 'radar.later', tone: 'text-nb-muted' },
];

function when(days: number): string {
  if (days === 0) return t('radar.today');
  if (days === 1) return t('radar.tomorrow');
  return days > 0 ? t('radar.inDays', { count: days }) : t('radar.ago', { count: -days });
}

/** Saves the event as an .ics file through a link: no permission is needed for that. */
function downloadIcs(item: RadarItem) {
  const url = URL.createObjectURL(new Blob([toIcs(item)], { type: 'text/calendar' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${item.title.replace(/[^\p{L}\p{N} _-]+/gu, '').slice(0, 60) || 'event'}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function RadarDrawer({
  open,
  onOpenChange,
  items,
  onRun,
  busy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: RadarItem[];
  /** Starts the agent with the item's task, in a new conversation. */
  onRun: (prompt: string) => void;
  /** The agent is working: "Do it now" waits. */
  busy: boolean;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Content className="nb-panel fixed inset-0 z-50 flex flex-col gap-3 overflow-y-auto p-4 text-sm focus:outline-none">
          <div className="flex items-center gap-2 pl-1">
            <Dialog.Title className="flex-1 text-2xl font-semibold tracking-tight">{t('radar.title')}</Dialog.Title>
            <Dialog.Close
              className="flex size-8 items-center justify-center rounded-lg text-nb-muted hover:bg-nb-surface hover:text-nb-fg"
              aria-label={t('common.close')}>
              <CloseIcon size={18} />
            </Dialog.Close>
          </div>
          <Dialog.Description className="pl-1 text-xs text-nb-muted">{t('radar.description')}</Dialog.Description>
          {adding ? (
            <AddEvent onDone={() => setAdding(false)} />
          ) : (
            <button type="button" className={`${secondaryBtn} self-start`} onClick={() => setAdding(true)}>
              + {t('radar.add')}
            </button>
          )}
          {!items.length ? <p className="px-1 text-xs text-nb-muted">{t('radar.empty')}</p> : null}
          {GROUPS.map(group => {
            const list = items.filter(i => i.urgency === group.urgency);
            if (!list.length) return null;
            return (
              <section key={group.urgency} className="flex flex-col gap-2">
                <h3 className={`px-1 text-xs font-semibold uppercase tracking-wide ${group.tone}`}>
                  {t(group.label)} · {list.length}
                </h3>
                <ul className="flex flex-col gap-2">
                  {list.map(item => (
                    <Item key={item.id} item={item} onRun={onRun} busy={busy} />
                  ))}
                </ul>
              </section>
            );
          })}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const SOURCE: Record<RadarEvent['source'], MessageKey> = {
  wallet: 'radar.fromDoc',
  agent: 'radar.fromAgent',
  user: 'radar.fromUser',
};

function Item({ item, onRun, busy }: { item: RadarItem; onRun: (prompt: string) => void; busy: boolean }) {
  const [y, m, d] = item.date.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const month = new Intl.DateTimeFormat(currentLanguage().replace('_', '-'), { month: 'short' }).format(date);
  const tone =
    item.urgency === 'overdue'
      ? 'border-nb-danger-soft'
      : item.urgency === 'soon'
        ? 'border-nb-warning-soft'
        : 'border-nb-border';
  const chip =
    item.urgency === 'overdue'
      ? 'bg-nb-danger-soft text-nb-danger-text'
      : item.urgency === 'soon'
        ? 'bg-nb-warning-soft text-nb-warning-text'
        : 'bg-nb-surface text-nb-muted';
  return (
    <li className={`flex gap-3 rounded-2xl border bg-nb-bg p-3 shadow-sm ${tone}`} data-role="radar-item">
      <div className={`flex w-12 shrink-0 flex-col items-center justify-center rounded-xl py-1.5 ${chip}`}>
        <span className="text-lg font-semibold tabular-nums leading-none">{d}</span>
        <span className="text-[11px] uppercase">{month}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="break-words font-semibold text-nb-fg">{item.title}</p>
        <p className="text-xs text-nb-muted">
          {when(item.days)}
          {item.time ? ` · ${item.time}` : ''}
          {item.place ? ` · ${item.place}` : ''} · {t(SOURCE[item.source])}
        </p>
        {item.note ? <p className="line-clamp-2 text-xs text-nb-muted">{item.note}</p> : null}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {item.prompt ? (
            <button
              type="button"
              className={primaryBtn}
              disabled={busy}
              title={busy ? t('radar.busy') : item.prompt}
              onClick={() => onRun(item.prompt!)}>
              {t('radar.doIt')}
            </button>
          ) : null}
          <button type="button" className={secondaryBtn} onClick={() => downloadIcs(item)}>
            <CalendarIcon size={14} /> {t('radar.ics')}
          </button>
          {item.source !== 'wallet' ? (
            <button
              type="button"
              aria-label={t('radar.remove')}
              title={t('radar.remove')}
              className="ml-auto flex size-8 items-center justify-center rounded-lg text-nb-muted hover:bg-nb-surface hover:text-nb-danger-text"
              onClick={() => void removeEvent(item.id)}>
              <TrashIcon size={14} />
            </button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function AddEvent({ onDone }: { onDone: () => void }) {
  const [v, setV] = useState({ title: '', date: '', time: '', place: '', prompt: '' });
  const set = (patch: Partial<typeof v>) => setV(prev => ({ ...prev, ...patch }));
  return (
    <form
      className="flex flex-col gap-2 rounded-2xl border border-nb-border bg-nb-bg p-3 shadow-soft"
      onSubmit={e => {
        e.preventDefault();
        void addEvent({ ...v, source: 'user' }).then(added => added && onDone());
      }}>
      <label className="flex flex-col gap-1 text-xs font-medium">
        {t('radar.eventTitle')}
        <input required className={inputCls} value={v.title} onChange={e => set({ title: e.target.value })} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium">
          {t('radar.date')}
          <input
            required
            type="date"
            className={inputCls}
            value={v.date}
            onChange={e => set({ date: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          {t('radar.time')}
          <input type="time" className={inputCls} value={v.time} onChange={e => set({ time: e.target.value })} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-xs font-medium">
        {t('radar.place')}
        <input className={inputCls} value={v.place} onChange={e => set({ place: e.target.value })} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium">
        {t('radar.task')}
        <textarea rows={2} className={inputCls} value={v.prompt} onChange={e => set({ prompt: e.target.value })} />
      </label>
      <div className="flex gap-2">
        <button type="submit" className={primaryBtn}>
          {t('radar.save')}
        </button>
        <button type="button" className={secondaryBtn} onClick={onDone}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
