// The deadline radar: every date the user should not miss, in one list. Some come from the wallet (a document that
// expires), some the agent added after a task (an appointment it booked, a vacancy's closing date), some the user
// added. Each can carry the task that answers it: "Do it now" starts the agent with that text.
import { createStorage } from './storage';
import type { WalletDoc } from './wallet';
import { isoDate } from './wallet';

export interface RadarEvent {
  id: string;
  title: string;
  /** YYYY-MM-DD, and HH:MM when it has a time. */
  date: string;
  time?: string;
  place?: string;
  note?: string;
  /** The task "Do it now" starts. */
  prompt?: string;
  source: 'wallet' | 'agent' | 'user';
  /** For a wallet event: the document's id. */
  docId?: string;
  createdAt: string;
}

export const EVENTS_KEY = 'nb.events';
export const eventsStorage = createStorage<RadarEvent[]>(EVENTS_KEY, [], { liveUpdate: true });

/** How close an event is: past, within the warning window, or later. */
export type Urgency = 'overdue' | 'soon' | 'later';

/** Days before a date when it counts as soon: a document's renewal takes weeks, an appointment needs a few days. */
export const SOON_DAYS = 30;

const DAY = 86_400_000;

/** Whole days from `today` to `date` (both YYYY-MM-DD in local time): 0 today, negative when past. */
export function daysUntil(date: string, today: Date): number {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(y, m - 1, d).getTime();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.round((target - start) / DAY);
}

export function urgencyOf(date: string, today: Date): Urgency {
  const days = daysUntil(date, today);
  return days < 0 ? 'overdue' : days <= SOON_DAYS ? 'soon' : 'later';
}

export interface RadarItem extends RadarEvent {
  days: number;
  urgency: Urgency;
}

/**
 * The radar's list: the wallet's documents that expire, and the stored events, nearest first. A document's event is
 * made from the document each time, so it follows an edit or a removal; `expiryTask` gives its task.
 */
export function radarItems(
  docs: WalletDoc[],
  events: RadarEvent[],
  today: Date,
  expiryTask: (doc: WalletDoc) => { title: string; prompt: string },
): RadarItem[] {
  const fromWallet: RadarEvent[] = docs
    .filter(d => d.expires)
    .map(d => ({
      id: `doc:${d.id}`,
      ...expiryTask(d),
      date: d.expires!,
      source: 'wallet' as const,
      docId: d.id,
      createdAt: d.addedAt,
    }));
  return [...fromWallet, ...events]
    .map(e => ({ ...e, days: daysUntil(e.date, today), urgency: urgencyOf(e.date, today) }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
}

/** Adds an event; a date in any usual form is kept as YYYY-MM-DD, and an event with no valid date is refused. */
export async function addEvent(
  event: Omit<RadarEvent, 'id' | 'createdAt' | 'date'> & { date: string },
  now = new Date(),
): Promise<RadarEvent | null> {
  const date = isoDate(event.date);
  if (!date || !event.title.trim()) return null;
  const time = event.time && /^\d{1,2}:\d{2}$/.test(event.time.trim()) ? event.time.trim().padStart(5, '0') : undefined;
  const clean: RadarEvent = {
    id: `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    title: event.title.trim().slice(0, 120),
    date,
    ...(time ? { time } : {}),
    ...(event.place?.trim() ? { place: event.place.trim().slice(0, 160) } : {}),
    ...(event.note?.trim() ? { note: event.note.trim().slice(0, 500) } : {}),
    ...(event.prompt?.trim() ? { prompt: event.prompt.trim().slice(0, 1000) } : {}),
    source: event.source,
    createdAt: now.toISOString(),
  };
  await eventsStorage.set(list => {
    // The same title on the same day is one event.
    const same = list.findIndex(e => e.date === clean.date && e.title.toLowerCase() === clean.title.toLowerCase());
    return same >= 0 ? list.map((e, i) => (i === same ? { ...clean, id: e.id } : e)) : [...list, clean];
  });
  return clean;
}

export async function removeEvent(id: string): Promise<void> {
  await eventsStorage.set(list => list.filter(e => e.id !== id));
}

/** An iCalendar file of one event, for any calendar app: a whole day, or an hour from its time. */
export function toIcs(event: Pick<RadarEvent, 'id' | 'title' | 'date' | 'time' | 'place' | 'note'>, now = new Date()) {
  const esc = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/[,;]/g, m => `\\${m}`)
      .replace(/\r?\n/g, '\\n');
  const day = event.date.replace(/-/g, '');
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  let when: string[];
  if (event.time) {
    const [h, m] = event.time.split(':');
    const start = `${day}T${h.padStart(2, '0')}${m}00`;
    const endHour = String(Math.min(23, Number(h) + 1)).padStart(2, '0');
    when = [`DTSTART:${start}`, `DTEND:${day}T${endHour}${m}00`];
  } else {
    const [y, mo, d] = event.date.split('-').map(Number);
    const next = new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10).replace(/-/g, '');
    when = [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`];
  }
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Migra Perun//Deadline radar//EN',
    'BEGIN:VEVENT',
    `UID:${event.id}@migra-perun`,
    `DTSTAMP:${stamp}`,
    ...when,
    `SUMMARY:${esc(event.title)}`,
    ...(event.place ? [`LOCATION:${esc(event.place)}`] : []),
    ...(event.note ? [`DESCRIPTION:${esc(event.note)}`] : []),
    // A reminder a day before.
    'BEGIN:VALARM',
    'TRIGGER:-P1D',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(event.title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
