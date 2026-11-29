import { createStorage } from './storage';
import type { WalletDoc } from './wallet';
import { isoDate } from './wallet';

export interface RadarEvent {
  id: string;
  title: string;
  date: string;
  time?: string;
  place?: string;
  note?: string;
  prompt?: string;
  source: 'wallet' | 'agent' | 'user';
  docId?: string;
  createdAt: string;
}

export const EVENTS_KEY = 'nb.events';
export const eventsStorage = createStorage<RadarEvent[]>(EVENTS_KEY, [], { liveUpdate: true });

export type Urgency = 'overdue' | 'soon' | 'later';

export const SOON_DAYS = 30;

const DAY = 86_400_000;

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

export async function addEvent(
  event: Omit<RadarEvent, 'id' | 'createdAt' | 'date'> & { date: string },
  now = new Date(),
): Promise<RadarEvent | null> {
  const date = isoDate(event.date);
  if (!date || !event.title.trim()) return null;
  const time =
    event.time && /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(event.time.trim())
      ? event.time.trim().padStart(5, '0')
      : undefined;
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
    const same = list.findIndex(e => e.date === clean.date && e.title.toLowerCase() === clean.title.toLowerCase());
    return same >= 0 ? list.map((e, i) => (i === same ? { ...clean, id: e.id } : e)) : [...list, clean];
  });
  return clean;
}

export async function removeEvent(id: string): Promise<void> {
  await eventsStorage.set(list => list.filter(e => e.id !== id));
}

export function toIcs(event: Pick<RadarEvent, 'id' | 'title' | 'date' | 'time' | 'place' | 'note'>, now = new Date()) {
  const esc = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/[,;]/g, m => `\\${m}`)
      .replace(/\r\n?|\n/g, '\\n');
  const day = event.date.replace(/-/g, '');
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  let when: string[];
  if (event.time) {
    const [h, m] = event.time.split(':');
    const start = `${day}T${h.padStart(2, '0')}${m}00`;
    when = [`DTSTART:${start}`, 'DURATION:PT1H'];
  } else {
    const [y, mo, d] = event.date.split('-').map(Number);
    const next = new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10).replace(/-/g, '');
    when = [`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`];
  }
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Byrokrat//Deadline radar//EN',
    'BEGIN:VEVENT',
    `UID:${event.id}@migra-perun`,
    `DTSTAMP:${stamp}`,
    ...when,
    `SUMMARY:${esc(event.title)}`,
    ...(event.place ? [`LOCATION:${esc(event.place)}`] : []),
    ...(event.note ? [`DESCRIPTION:${esc(event.note)}`] : []),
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
